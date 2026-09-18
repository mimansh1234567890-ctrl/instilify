import { IntegrityService } from '../integrity.service';

/**
 * The nightly sweep must not grow with the ledger.
 *
 * `escrowMovements` read every ESCROW_HELD entry in one query and kept one
 * object per row. The ledger is append-only, so that followed the number of
 * times money had ever moved, with no ceiling — it worked until the sweep ran
 * out of heap, which is the worst possible moment for the thing that checks the
 * money to stop running.
 *
 * It now reads in pages and sums into one bucket per (escrow, kind, sign). The
 * e2e suite proves the invariants still fire; this file proves the two
 * properties that suite cannot see, because it would need tens of thousands of
 * postings to reach a page boundary:
 *
 *   1. paging visits every row exactly once, and
 *   2. what survives the scan is proportional to escrows, not to postings.
 */

/** Reaches the private method under test without exporting it for a test's sake. */
const movementsOf = (service: IntegrityService): Promise<unknown[]> =>
  (service as unknown as { escrowMovements(): Promise<unknown[]> }).escrowMovements();

type Row = {
  id: string;
  direction: 'CREDIT' | 'DEBIT';
  amount: bigint;
  posting: { id: string; refType: string; refId: string; idempotencyKey: string };
};

/**
 * A ledger that answers cursor pages the way Prisma does.
 *
 * Deliberately a real implementation of `take` / `cursor` / `skip` rather than
 * a stub that returns everything: the bug this guards against is a cursor that
 * skips or repeats rows, and a stub would never show it.
 */
function fakePrisma(rows: Row[]) {
  const calls: { take: number; cursor?: string }[] = [];

  return {
    calls,
    ledgerEntry: {
      findMany: jest.fn(async (args: any) => {
        const take: number = args.take;
        const cursorId: string | undefined = args.cursor?.id;
        calls.push({ take, cursor: cursorId });

        const sorted = [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        let from = 0;
        if (cursorId !== undefined) {
          from = sorted.findIndex((r) => r.id === cursorId) + (args.skip ?? 0);
        }
        return sorted.slice(from, from + take);
      }),
    },
    refund: { findMany: jest.fn(async () => []) },
  };
}

/** `posting-N` against one escrow, crediting a rupee each time. */
function funding(n: number, escrowId = 'escrow-1'): Row {
  return {
    // Zero-padded: ids sort as strings, and `id-9` before `id-10` would make
    // the fake disagree with the database about what a page is.
    id: `entry-${String(n).padStart(8, '0')}`,
    direction: 'CREDIT',
    amount: 100n,
    posting: {
      id: `posting-${n}`,
      refType: 'escrow',
      refId: escrowId,
      idempotencyKey: `escrow-fund:${escrowId}:${n}`,
    },
  };
}

function service(rows: Row[]) {
  const prisma = fakePrisma(rows);
  return {
    prisma,
    service: new IntegrityService(prisma as never, {} as never, {} as never),
  };
}

describe('the sweep reads the ledger in pages', () => {
  it('visits every entry exactly once across several pages', async () => {
    // 12,001 entries against one escrow: two full pages of 5,000 and a short
    // one, which is the shape that catches an off-by-one in the cursor.
    const rows = Array.from({ length: 12_001 }, (_, i) => funding(i));
    const { service: svc, prisma } = service(rows);

    const movements = (await movementsOf(svc)) as { escrowId: string; delta: bigint }[];

    // Every rupee is counted, and counted once. A cursor that repeated a row
    // would read high here; one that skipped a row would read low.
    const total = movements.reduce((sum, m) => sum + m.delta, 0n);
    expect(total).toBe(100n * 12_001n);

    // Two full reads and a short one, then it stops.
    expect(prisma.calls.length).toBe(3);
    expect(prisma.calls[0].cursor).toBeUndefined();
    expect(prisma.calls.slice(1).every((c) => typeof c.cursor === 'string')).toBe(true);
  });

  it('asks once more when the last page is exactly full, rather than stopping early', async () => {
    // 10,000 is the case an off-by-one gets wrong: the second page is full, so
    // the loop cannot know it is the last one and has to ask again.
    const rows = Array.from({ length: 10_000 }, (_, i) => funding(i));
    const { service: svc, prisma } = service(rows);

    const movements = (await movementsOf(svc)) as { delta: bigint }[];
    expect(movements.reduce((sum, m) => sum + m.delta, 0n)).toBe(100n * 10_000n);
    expect(prisma.calls.length).toBe(3);
  });

  it('keeps a number of movements that follows escrows, not postings', async () => {
    const rows = Array.from({ length: 12_001 }, (_, i) => funding(i));
    const { service: svc } = service(rows);

    const movements = await movementsOf(svc);

    // One escrow, one kind, one sign — one bucket. The old implementation
    // returned 12,001 objects for exactly this input.
    expect(movements).toHaveLength(1);
  });

  /**
   * The sign is part of the bucket key, and this is what that buys.
   *
   * `escrowHeldSound` counts only funding movements whose delta is positive.
   * `classify` happens to guarantee that today — funding is the one kind it
   * will not return for a debit — so netting would give the same answer by
   * luck rather than by construction. A refund posting has no such guarantee
   * and can go either way, so it is the honest case to pin: two signs against
   * one escrow stay two buckets carrying their own signed sums, which is what
   * makes this aggregation equal to the row-by-row version it replaced for
   * *any* consumer that filters on sign, now or later.
   */
  it('keeps the two signs of one kind apart rather than netting them', async () => {
    const refundEntry = (n: number, direction: 'CREDIT' | 'DEBIT', amount: bigint): Row => ({
      id: `entry-${String(n).padStart(8, '0')}`,
      direction,
      amount,
      posting: {
        id: `posting-${n}`,
        refType: 'refund',
        refId: 'refund-1',
        idempotencyKey: `refund-post:${n}`,
      },
    });

    const rows = [
      refundEntry(1, 'CREDIT', 700n),
      refundEntry(2, 'CREDIT', 300n),
      refundEntry(3, 'DEBIT', 250n),
    ];
    const prisma = fakePrisma(rows);
    prisma.refund.findMany = jest.fn(async () => [
      { id: 'refund-1', escrowId: 'escrow-r' },
    ]) as never;
    const svc = new IntegrityService(prisma as never, {} as never, {} as never);

    const movements = (await movementsOf(svc)) as { kind: string; delta: bigint }[];

    expect(movements).toHaveLength(2);
    expect(movements.map((m) => m.delta).sort((a, b) => (a < b ? -1 : 1))).toEqual([-250n, 1000n]);
    // And the net is still right, which is what every summing consumer reads.
    expect(movements.reduce((sum, m) => sum + m.delta, 0n)).toBe(750n);
  });

  it('separates escrows and kinds', async () => {
    const rows: Row[] = [
      funding(1, 'escrow-a'),
      funding(2, 'escrow-a'),
      funding(3, 'escrow-b'),
      {
        // A release out of escrow-a: a different kind and the opposite sign.
        id: 'entry-00000004',
        direction: 'DEBIT',
        amount: 60n,
        posting: {
          id: 'posting-4',
          refType: 'escrow',
          refId: 'escrow-a',
          idempotencyKey: 'escrow-release:escrow-a:1',
        },
      },
    ];
    const { service: svc } = service(rows);

    const movements = (await movementsOf(svc)) as {
      escrowId: string;
      kind: string;
      delta: bigint;
    }[];

    // escrow-a funding, escrow-a release, escrow-b funding.
    expect(movements).toHaveLength(3);

    const a = movements.filter((m) => m.escrowId === 'escrow-a');
    expect(a.find((m) => m.delta > 0n)!.delta).toBe(200n);
    expect(a.find((m) => m.delta < 0n)!.delta).toBe(-60n);
    expect(movements.find((m) => m.escrowId === 'escrow-b')!.delta).toBe(100n);
  });

  it('stops after one read when the ledger is empty', async () => {
    const { service: svc, prisma } = service([]);
    await expect(movementsOf(svc)).resolves.toEqual([]);
    expect(prisma.calls.length).toBe(1);
  });

  it('says how many unclassified postings it did not list, rather than quietly dropping them', async () => {
    // 1,200 postings that match no known movement kind. Each is a CRITICAL
    // violation, so this is a catastrophe — and the sweep that reports it must
    // not be the thing that falls over.
    const rows: Row[] = Array.from({ length: 1_200 }, (_, i) => ({
      id: `entry-${String(i).padStart(8, '0')}`,
      // A DEBIT: a credit against an escrow is funding by definition, and it
      // is money *leaving* for an unnameable reason that matters.
      direction: 'DEBIT' as const,
      amount: 5n,
      posting: {
        id: `posting-${i}`,
        refType: 'escrow',
        refId: 'escrow-x',
        idempotencyKey: `something-nobody-classified:${i}`,
      },
    }));
    const { service: svc } = service(rows);

    const movements = (await movementsOf(svc)) as { kind: string; overflow?: number }[];
    const unclassified = movements.filter((m) => m.kind === 'unclassified');

    // A thousand listed individually, plus one row that accounts for the rest.
    expect(unclassified).toHaveLength(1_001);
    expect(unclassified.filter((m) => m.overflow).map((m) => m.overflow)).toEqual([200]);
  });
});
