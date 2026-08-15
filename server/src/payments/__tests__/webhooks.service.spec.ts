import { LedgerAccountType, LedgerDirection } from '@prisma/client';

import { MetricsService } from '../../observability/metrics.service';
import { WebhooksService } from '../webhooks.service';
import type { NormalisedEvent } from '../payment-provider.interface';

/**
 * Providers retry on any non-2xx and deliver out of order, so a repeated event
 * is routine rather than an edge case. These pin that a redelivery cannot pay
 * anyone twice, and that an event we do not model is recorded rather than
 * guessed at.
 */

function makeService(
  opts: {
    existing?: unknown;
    postThrows?: boolean;
    withdrawals?: number;
    /** The escrow row a payment webhook is checked against. */
    escrowRow?: { amount: bigint } | null;
    /** The withdrawal a payout webhook matches on, or null if none. */
    withdrawal?: {
      id: string;
      userId: string;
      amount: bigint;
      currency: string;
      status: string;
    } | null;
  } = {},
) {
  const prisma = {
    webhookEvent: {
      findUnique: jest.fn().mockResolvedValue(opts.existing ?? null),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
    },
    withdrawal: {
      updateMany: jest.fn().mockResolvedValue({ count: opts.withdrawals ?? 1 }),
      findFirst: jest.fn().mockResolvedValue(
        opts.withdrawal === undefined
          ? { id: 'wd-1', userId: 'creator-1', amount: 50_000n, currency: 'INR', status: 'PENDING' }
          : opts.withdrawal,
      ),
    },
    wallet: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    escrow: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUnique: jest
        .fn()
        .mockResolvedValue(opts.escrowRow === undefined ? { amount: 1_000_000n } : opts.escrowRow),
    },
    transaction: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
  };
  const ledger = {
    accountFor: jest.fn().mockImplementation(({ type }) => Promise.resolve(`acct-${type}`)),
    post: opts.postThrows
      ? jest.fn().mockRejectedValue(new Error('ledger refused'))
      : jest.fn().mockResolvedValue({ id: 'post-1' }),
  };
  return { service: new WebhooksService(prisma as never, ledger as never, new MetricsService()), prisma, ledger };
}

const paymentSucceeded: NormalisedEvent = {
  id: 'evt_1',
  type: 'payment.succeeded',
  providerRef: 'pi_1',
  money: { amount: 1000000n, currency: 'INR' },
  metadata: { campaignId: 'camp-1' },
  raw: {},
};

describe('handle', () => {
  it('posts a funding event to the ledger', async () => {
    const { service, ledger } = makeService();
    const out = await service.handle('cashfree', paymentSucceeded);

    expect(out.status).toBe('processed');
    const posted = ledger.post.mock.calls[0][0];
    expect(posted.legs).toHaveLength(2);
    // Money leaves the provider's cash account and is held against the campaign.
    expect(posted.legs[0].direction).toBe(LedgerDirection.DEBIT);
    expect(posted.legs[1].direction).toBe(LedgerDirection.CREDIT);
    expect(posted.legs[0].amount).toBe(1000000n);
  });

  it('keys the ledger posting by the provider event id', async () => {
    // This is the second line of defence: even if two deliveries race past the
    // WebhookEvent check, the ledger can only post once for this key.
    const { service, ledger } = makeService();
    await service.handle('cashfree', paymentSucceeded);
    expect(ledger.post.mock.calls[0][0].idempotencyKey).toBe('cashfree:evt_1');
  });

  it('does nothing the second time the same event arrives', async () => {
    const { service, ledger } = makeService({ existing: { status: 'PROCESSED' } });
    const out = await service.handle('cashfree', paymentSucceeded);

    expect(out.status).toBe('duplicate');
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('records the event before acting on it', async () => {
    // If processing throws, the row is the evidence it arrived.
    const { service, prisma } = makeService();
    await service.handle('cashfree', paymentSucceeded);
    expect(prisma.webhookEvent.create).toHaveBeenCalled();
  });

  it('marks a failure and rethrows, so the provider retries', async () => {
    // Swallowing the error would tell the provider it was handled, and the
    // money movement would be lost with no retry.
    const { service, prisma } = makeService({ postThrows: true });
    await expect(service.handle('cashfree', paymentSucceeded)).rejects.toThrow('ledger refused');

    const update = prisma.webhookEvent.update.mock.calls[0][0];
    expect(update.data.status).toBe('FAILED');
    expect(update.data.error).toContain('ledger refused');
  });

  it('records a settled payout without moving money a second time', async () => {
    // requestPayout already posted these exact legs when it reserved the
    // money, keyed on the withdrawal. This handler posted them again under the
    // event's key — a different key, so not deduplicated — and the creator's
    // available balance was debited twice for one payout.
    const { service, ledger, prisma } = makeService();
    const outcome = await service.handle('cashfree', {
      id: 'evt_2',
      type: 'payout.paid',
      providerRef: 'tr_1',
      money: { amount: 500000n, currency: 'INR' },
      metadata: { userId: 'creator-1' },
      raw: {},
    });

    expect(ledger.post).not.toHaveBeenCalled();
    expect(prisma.withdrawal.updateMany.mock.calls[0][0].where.providerTxId).toBe('tr_1');
    expect(outcome.status).toBe('processed');
  });

  it('ignores a settled payout it cannot match to a pending withdrawal', async () => {
    const { service, ledger } = makeService({ withdrawals: 0 });
    const outcome = await service.handle('cashfree', {
      id: 'evt_2b',
      type: 'payout.paid',
      providerRef: 'tr_unknown',
      money: { amount: 500000n, currency: 'INR' },
      metadata: { userId: 'creator-1' },
      raw: {},
    });
    expect(ledger.post).not.toHaveBeenCalled();
    expect(outcome.status).toBe('ignored');
  });

  it('reverses escrow on a refund', async () => {
    const { service, ledger } = makeService();
    await service.handle('cashfree', {
      id: 'evt_3',
      type: 'refund.succeeded',
      providerRef: 're_1',
      money: { amount: 250000n, currency: 'INR' },
      metadata: {},
      raw: {},
    });
    expect(ledger.post.mock.calls[0][0].description).toBe('Refund to brand');
  });

  it('records failed payments without posting — nothing moved', async () => {
    const { service, ledger } = makeService();
    const out = await service.handle('cashfree', {
      id: 'evt_4',
      type: 'payment.failed',
      metadata: {},
      raw: {},
    });
    expect(out.status).toBe('ignored');
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('stores an unmodelled event rather than guessing at money movement', async () => {
    const { service, ledger, prisma } = makeService();
    const out = await service.handle('cashfree', { id: 'evt_5', type: 'unknown', metadata: {}, raw: {} });

    expect(out.status).toBe('ignored');
    expect(ledger.post).not.toHaveBeenCalled();
    expect(prisma.webhookEvent.create).toHaveBeenCalled();
  });

  it('ignores a payout with no user attached rather than crediting nobody', async () => {
    const { service, ledger } = makeService();
    const out = await service.handle('cashfree', {
      id: 'evt_6',
      type: 'payout.paid',
      money: { amount: 100n, currency: 'INR' },
      metadata: {},
      raw: {},
    });
    expect(out.status).toBe('ignored');
    expect(ledger.post).not.toHaveBeenCalled();
  });
});

/**
 * A payout that fails at the provider has to give the money back.
 *
 * `requestPayout` debits the creator's available balance *before* calling the
 * provider — that debit is a reservation. A transfer that throws synchronously
 * is reversed there. One the provider accepts and then fails asynchronously
 * arrives here, and this used to return IGNORED with the comment "nothing
 * moved". Something had moved: the creator's balance was down, platform cash
 * was up, and no payout existed to explain either.
 */
describe('payout.failed returns the reservation', () => {
  const payoutFailed: NormalisedEvent = {
    id: 'evt_pf',
    type: 'payout.failed',
    providerRef: 'po_1',
    money: undefined,
    metadata: {},
    raw: {},
  };

  it('credits the creator back for exactly what was reserved', async () => {
    const { service, ledger } = makeService();
    await service.handle('cashfree', payoutFailed);
    const post = ledger.post.mock.calls[0][0];
    const credit = post.legs.find((l: any) => l.direction === LedgerDirection.CREDIT);
    expect(credit.amount).toBe(50_000n);
    expect(credit.accountId).toBe(`acct-${LedgerAccountType.USER_AVAILABLE}`);
  });

  it('takes it back out of platform cash, so the ledger still balances', async () => {
    const { service, ledger } = makeService();
    await service.handle('cashfree', payoutFailed);
    const post = ledger.post.mock.calls[0][0];
    const debit = post.legs.find((l: any) => l.direction === LedgerDirection.DEBIT);
    expect(debit.accountId).toBe(`acct-${LedgerAccountType.PLATFORM_CASH}`);
    expect(debit.amount).toBe(50_000n);
  });

  it('shares the reversal key with the synchronous path, so it cannot refund twice', async () => {
    const { service, ledger } = makeService();
    await service.handle('cashfree', payoutFailed);
    expect(ledger.post.mock.calls[0][0].idempotencyKey).toBe('withdrawal-reversal:wd-1');
  });

  it('marks the withdrawal failed with a reason the creator can read', async () => {
    const { service, prisma } = makeService();
    await service.handle('cashfree', payoutFailed);
    const update = prisma.withdrawal.updateMany.mock.calls[0][0];
    expect(update.data.status).toBe('FAILED');
    expect(update.data.failedReason).toMatch(/back in your balance/);
  });

  it('puts the wallet cache back too, so the screen agrees with the ledger', async () => {
    const { service, prisma } = makeService();
    await service.handle('cashfree', payoutFailed);
    expect(prisma.wallet.updateMany.mock.calls[0][0].data.balance).toEqual({ increment: 50_000n });
  });

  it('does nothing for a withdrawal that already settled', async () => {
    const { service, ledger } = makeService({
      withdrawal: { id: 'wd-1', userId: 'creator-1', amount: 50_000n, currency: 'INR', status: 'COMPLETED' },
    });
    await service.handle('cashfree', payoutFailed);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('does nothing when no withdrawal matches', async () => {
    const { service, ledger } = makeService({ withdrawal: null });
    await service.handle('cashfree', payoutFailed);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('does nothing without a provider reference to match on', async () => {
    const { service, ledger } = makeService();
    await service.handle('cashfree', { ...payoutFailed, providerRef: undefined as never });
    expect(ledger.post).not.toHaveBeenCalled();
  });
});

/**
 * A paid amount that is not the amount we asked for.
 *
 * The signature already proves the provider sent it, so this is not forgery —
 * it is the order and the escrow having drifted apart. Posting the paid figure
 * would fund an escrow the deal never agreed to, and leave ESCROW_HELD unable
 * to empty to zero when it settles.
 */
describe('a payment must match the escrow it claims to fund', () => {
  const funding: NormalisedEvent = {
    id: 'evt_fund',
    type: 'payment.succeeded',
    providerRef: 'pi_2',
    money: { amount: 1_000_000n, currency: 'INR' },
    metadata: { campaignId: 'camp-1', escrowId: 'esc-1' },
    raw: {},
  };

  it('posts when the amount is what the escrow says', async () => {
    const { service, ledger } = makeService();
    await service.handle('cashfree', funding);
    expect(ledger.post).toHaveBeenCalled();
  });

  it('refuses a mismatched amount rather than funding the wrong figure', async () => {
    // Rethrown on purpose: a mismatch is not transient, so the provider
    // retrying and the event sitting FAILED is how an operator finds out.
    // Silently accepting the paid figure, or silently dropping a real payment,
    // are both worse than a loud stuck event.
    const { service, ledger } = makeService({ escrowRow: { amount: 900_000n } });
    await expect(service.handle('cashfree', funding)).rejects.toThrow('does not match escrow');
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('records the mismatch on the event so it is findable', async () => {
    const { service, prisma } = makeService({ escrowRow: { amount: 900_000n } });
    await expect(service.handle('cashfree', funding)).rejects.toThrow();
    const update = prisma.webhookEvent.update.mock.calls.at(-1)[0];
    expect(update.data.status).toBe('FAILED');
    expect(update.data.error).toMatch(/does not match escrow/);
  });

  it('does not mark the escrow funded on a mismatch', async () => {
    const { service, prisma } = makeService({ escrowRow: { amount: 900_000n } });
    await expect(service.handle('cashfree', funding)).rejects.toThrow();
    expect(prisma.escrow.updateMany).not.toHaveBeenCalled();
  });

  it('ignores an event naming an escrow that does not exist', async () => {
    const { service, ledger } = makeService({ escrowRow: null });
    await service.handle('cashfree', funding);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('still handles an event with no escrow id, as older ones had', async () => {
    const { service, ledger } = makeService();
    await service.handle('cashfree', { ...funding, metadata: { campaignId: 'camp-1' } });
    expect(ledger.post).toHaveBeenCalled();
  });
});
