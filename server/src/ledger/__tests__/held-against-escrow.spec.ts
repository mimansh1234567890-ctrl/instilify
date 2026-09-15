import { LedgerAccountType, LedgerDirection } from '@prisma/client';

import { MetricsService } from '../../observability/metrics.service';
import { LedgerService } from '../ledger.service';

/**
 * How much of an escrow is still held.
 *
 * This used to be answered twice, in two different ways. `WebhooksService` read
 * the ledger. `DisputesService` took `escrow.amount` as the opening balance and
 * subtracted the ESCROW_HELD debits whose posting said `refType: 'escrow'` —
 * which is every posting except the ones that matter here, because a refund
 * posts under `refType: 'refund'`.
 *
 * So money that had already left was still counted as held. Resolve one dispute
 * in the brand's favour, and while its refund was in flight a second dispute on
 * the same escrow was shown the whole pot again — and awarding it paid out a
 * second time.
 *
 * The fix was to delete both local copies and keep one implementation. These
 * tests pin what it must count, and the fake below honours the `where` it is
 * given rather than returning a fixed list, so narrowing the query back down to
 * `refType: 'escrow'` fails them instead of passing silently.
 */

const HELD = LedgerAccountType.ESCROW_HELD;
const { DEBIT, CREDIT } = LedgerDirection;

type Row = {
  accountType: LedgerAccountType;
  refType: string;
  refId: string;
  direction: LedgerDirection;
  amount: bigint;
};

/** A funding credit, a release debit, a refund debit — as the services post them. */
const funded = (escrowId: string, amount: bigint): Row => ({
  accountType: HELD,
  refType: 'escrow',
  refId: escrowId,
  direction: CREDIT,
  amount,
});
const released = (escrowId: string, amount: bigint): Row => ({
  accountType: HELD,
  refType: 'escrow',
  refId: escrowId,
  direction: DEBIT,
  amount,
});
const refunded = (refundId: string, amount: bigint): Row => ({
  accountType: HELD,
  refType: 'refund',
  refId: refundId,
  direction: DEBIT,
  amount,
});

/**
 * Enough of Prisma to answer the one query this method makes, filtering the way
 * the database would: by account type, and by the posting's (refType, refId) —
 * either an exact id or one of a list.
 */
function makeDb(rows: Row[], refundsByEscrow: Record<string, string[]> = {}) {
  const matchesRef = (row: Row, clause: { refType: string; refId: unknown }) => {
    if (row.refType !== clause.refType) return false;
    const refId = clause.refId as string | { in: string[] };
    return typeof refId === 'string' ? row.refId === refId : refId.in.includes(row.refId);
  };

  return {
    refund: {
      findMany: jest.fn(({ where }: { where: { escrowId: string } }) =>
        Promise.resolve((refundsByEscrow[where.escrowId] ?? []).map((id) => ({ id }))),
      ),
    },
    ledgerEntry: {
      findMany: jest.fn(({ where }: { where: any }) => {
        // A single clause and a list of alternatives are both valid Prisma, and
        // the narrower query is exactly the defect — so accept either shape.
        // Otherwise reintroducing the bug fails these tests by throwing on a
        // missing `OR`, which proves nothing about the balance.
        const clauses = where.posting.OR ?? [where.posting];
        return Promise.resolve(
          rows
            .filter((row) => row.accountType === where.account.type)
            .filter((row) => clauses.some((clause: any) => matchesRef(row, clause)))
            .map(({ direction, amount }) => ({ direction, amount })),
        );
      }),
    },
  };
}

const heldAgainst = (rows: Row[], refunds: Record<string, string[]> = {}, escrowId = 'esc-1') => {
  const db = makeDb(rows, refunds);
  const service = new LedgerService(db as never, new MetricsService());
  return { db, held: service.heldAgainstEscrow(escrowId) };
};

describe('heldAgainstEscrow', () => {
  it('is the funded amount while nothing has moved', async () => {
    const { held } = heldAgainst([funded('esc-1', 1_000_000n)]);
    await expect(held).resolves.toBe(1_000_000n);
  });

  it('counts a release out of it', async () => {
    const { held } = heldAgainst([funded('esc-1', 1_000_000n), released('esc-1', 400_000n)]);
    await expect(held).resolves.toBe(600_000n);
  });

  it('COUNTS A REFUND OUT OF IT — the defect: a refund posts under its own refType', async () => {
    const { held } = heldAgainst(
      [funded('esc-1', 1_000_000n), refunded('ref-1', 400_000n)],
      { 'esc-1': ['ref-1'] },
    );
    // Not 1_000_000n. The old reading missed the refund and offered the whole
    // pot to the next dispute.
    await expect(held).resolves.toBe(600_000n);
  });

  it('reaches zero when a release and a refund together empty it', async () => {
    const { held } = heldAgainst(
      [funded('esc-1', 1_000_000n), released('esc-1', 600_000n), refunded('ref-1', 400_000n)],
      { 'esc-1': ['ref-1'] },
    );
    await expect(held).resolves.toBe(0n);
  });

  it('ignores another escrow, and another escrow’s refund', async () => {
    const { held } = heldAgainst(
      [
        funded('esc-1', 1_000_000n),
        funded('esc-2', 9_000_000n),
        released('esc-2', 9_000_000n),
        refunded('ref-other', 500_000n),
      ],
      { 'esc-1': [], 'esc-2': ['ref-other'] },
    );
    await expect(held).resolves.toBe(1_000_000n);
  });

  it('ignores accounts that are not the held one', async () => {
    const elsewhere: Row = {
      accountType: LedgerAccountType.PLATFORM_FEE,
      refType: 'escrow',
      refId: 'esc-1',
      direction: CREDIT,
      amount: 50_000n,
    };
    const { held } = heldAgainst([funded('esc-1', 1_000_000n), elsewhere]);
    await expect(held).resolves.toBe(1_000_000n);
  });

  it('is zero for an escrow with no postings at all', async () => {
    const { held } = heldAgainst([]);
    await expect(held).resolves.toBe(0n);
  });

  it('reads through the client it is handed, so a caller inside a transaction sees its own writes', async () => {
    const committed = makeDb([funded('esc-1', 1_000_000n)]);
    const tx = makeDb([funded('esc-1', 1_000_000n), refunded('ref-1', 250_000n)], {
      'esc-1': ['ref-1'],
    });
    const service = new LedgerService(committed as never, new MetricsService());

    await expect(service.heldAgainstEscrow('esc-1', tx as never)).resolves.toBe(750_000n);
    expect(tx.ledgerEntry.findMany).toHaveBeenCalled();
    expect(committed.ledgerEntry.findMany).not.toHaveBeenCalled();
  });
});
