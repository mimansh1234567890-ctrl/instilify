import { BadRequestException } from '@nestjs/common';
import { LedgerAccountType, LedgerDirection } from '@prisma/client';

import { MetricsService } from '../../observability/metrics.service';
import { LedgerService } from '../ledger.service';

/**
 * The ledger's value is entirely in its rules, so the rules are what get
 * pinned: postings balance, entries are positive, replays do not double-post,
 * and balances come from summing entries rather than from a column.
 */

const DEBIT = LedgerDirection.DEBIT;
const CREDIT = LedgerDirection.CREDIT;

function makeService(opts: { existingPosting?: unknown; groupBy?: unknown[]; account?: unknown } = {}) {
  const prisma = {
    ledgerAccount: {
      findFirst: jest.fn().mockResolvedValue(opts.account ?? null),
      create: jest.fn().mockResolvedValue({ id: 'acct-new' }),
    },
    ledgerPosting: {
      findUnique: jest.fn().mockResolvedValue(opts.existingPosting ?? null),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'post-1', ...data })),
    },
    ledgerEntry: {
      groupBy: jest.fn().mockResolvedValue(opts.groupBy ?? []),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  return { service: new LedgerService(prisma as never, new MetricsService()), prisma };
}

const legs = (debit: bigint, credit: bigint) => [
  { accountId: 'a', direction: DEBIT, amount: debit },
  { accountId: 'b', direction: CREDIT, amount: credit },
];

describe('post', () => {
  it('writes a posting when debits equal credits', async () => {
    const { service, prisma } = makeService();
    await service.post({ idempotencyKey: 'k1', legs: legs(1000n, 1000n) });
    expect(prisma.ledgerPosting.create).toHaveBeenCalled();
  });

  it('refuses a posting that does not balance', async () => {
    // An unbalanced posting is a bug that becomes an untraceable discrepancy.
    const { service, prisma } = makeService();
    await expect(service.post({ idempotencyKey: 'k1', legs: legs(1000n, 900n) })).rejects.toThrow(
      /does not balance/,
    );
    expect(prisma.ledgerPosting.create).not.toHaveBeenCalled();
  });

  it('refuses zero and negative leg amounts', async () => {
    const { service } = makeService();
    for (const bad of [0n, -500n]) {
      await expect(
        service.post({
          idempotencyKey: 'k',
          legs: [
            { accountId: 'a', direction: DEBIT, amount: bad },
            { accountId: 'b', direction: CREDIT, amount: bad },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    }
  });

  it('refuses a single-sided posting', async () => {
    const { service } = makeService();
    await expect(
      service.post({ idempotencyKey: 'k', legs: [{ accountId: 'a', direction: DEBIT, amount: 100n }] }),
    ).rejects.toThrow(/at least two legs/);
  });

  it('balances across more than two legs', async () => {
    // A release splits into creator payout plus platform fee.
    const { service, prisma } = makeService();
    await service.post({
      idempotencyKey: 'k-split',
      legs: [
        { accountId: 'escrow', direction: DEBIT, amount: 10000n },
        { accountId: 'creator', direction: CREDIT, amount: 9500n },
        { accountId: 'platform', direction: CREDIT, amount: 500n },
      ],
    });
    expect(prisma.ledgerPosting.create).toHaveBeenCalled();
  });

  it('returns the original posting when the same key is replayed', async () => {
    // This is what makes a duplicated provider webhook safe.
    const existing = { id: 'post-1', idempotencyKey: 'k1', entries: [] };
    const { service, prisma } = makeService({ existingPosting: existing });
    const result = await service.post({ idempotencyKey: 'k1', legs: legs(1000n, 1000n) });
    expect(result).toBe(existing);
    expect(prisma.ledgerPosting.create).not.toHaveBeenCalled();
  });
});

describe('balanceOf', () => {
  it('credits increase and debits decrease', async () => {
    const { service } = makeService({
      groupBy: [
        { direction: CREDIT, _sum: { amount: 10000n } },
        { direction: DEBIT, _sum: { amount: 2500n } },
      ],
    });
    expect(await service.balanceOf('acct')).toBe(7500n);
  });

  it('is zero for an account with no entries', async () => {
    const { service } = makeService({ groupBy: [] });
    expect(await service.balanceOf('acct')).toBe(0n);
  });

  it('can go negative, which is a real state worth seeing', async () => {
    const { service } = makeService({
      groupBy: [{ direction: DEBIT, _sum: { amount: 500n } }],
    });
    expect(await service.balanceOf('acct')).toBe(-500n);
  });
});

describe('accountFor', () => {
  it('reuses an existing account rather than creating a second one', async () => {
    const { service, prisma } = makeService({ account: { id: 'acct-1' } });
    const id = await service.accountFor({ type: LedgerAccountType.USER_AVAILABLE, userId: 'u1' });
    expect(id).toBe('acct-1');
    expect(prisma.ledgerAccount.create).not.toHaveBeenCalled();
  });

  it('creates one when none exists', async () => {
    const { service, prisma } = makeService({ account: null });
    await service.accountFor({ type: LedgerAccountType.USER_AVAILABLE, userId: 'u1' });
    expect(prisma.ledgerAccount.create).toHaveBeenCalled();
  });

  it('treats platform accounts as belonging to nobody', async () => {
    const { service, prisma } = makeService({ account: null });
    await service.accountFor({ type: LedgerAccountType.PLATFORM_FEE });
    expect(prisma.ledgerAccount.create.mock.calls[0][0].data.userId).toBeNull();
  });
});

describe('reconcile', () => {
  it('reports balanced books when every posting balanced', async () => {
    const { service } = makeService({
      groupBy: [
        { direction: CREDIT, _sum: { amount: 50000n } },
        { direction: DEBIT, _sum: { amount: 50000n } },
      ],
    });
    expect(await service.reconcile()).toEqual({ balanced: true, difference: 0n });
  });

  it('reports the difference when something wrote entries outside post()', async () => {
    const { service } = makeService({
      groupBy: [
        { direction: CREDIT, _sum: { amount: 50000n } },
        { direction: DEBIT, _sum: { amount: 49000n } },
      ],
    });
    expect(await service.reconcile()).toEqual({ balanced: false, difference: 1000n });
  });
});
