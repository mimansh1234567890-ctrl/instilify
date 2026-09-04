import { EscrowStatus } from '@prisma/client';

import {
  NothingToSettle,
  RELEASE_HAPPENED,
  maySettle,
  planSettlement,
  type Accrual,
} from '../settlement';

const a = (id: string, minor: bigint): Accrual => ({ id, commissionMinor: minor });

describe('planning a settlement', () => {
  it('closes what the release covers, oldest first', () => {
    // Not largest first: that clears more balance per release and leaves the
    // oldest sale unpaid indefinitely.
    const plan = planSettlement({
      accruals: [a('mar', 30_000n), a('apr', 20_000n), a('may', 50_000n)],
      releasedMinor: 55_000n,
      alreadySettledMinor: 0n,
    });

    expect(plan.settle).toEqual(['mar', 'apr']);
    expect(plan.settledMinor).toBe(50_000n);
    expect(plan.remainingMinor).toBe(50_000n);
    expect(plan.note).toMatch(/2 of 3 commissions settled/);
  });

  it('says nothing when the release covers everything', () => {
    const plan = planSettlement({
      accruals: [a('one', 30_000n), a('two', 20_000n)],
      releasedMinor: 50_000n,
      alreadySettledMinor: 0n,
    });
    expect(plan.settle).toEqual(['one', 'two']);
    expect(plan.remainingMinor).toBe(0n);
    expect(plan.note).toBeNull();
  });

  it('settles whole accruals only, and stops rather than skipping ahead', () => {
    // A commission is one sale. Half-closing one leaves a row whose amount no
    // longer matches what was paid against it, and the next clawback would
    // have to reason about a partial reversal of a partial payment.
    //
    // 60,000 does not cover the 100,000 in front. It could afford the 10,000
    // behind it — and taking that would pay the newer sale and leave the older
    // one waiting, which is the ordering this refuses to break. So it settles
    // nothing and says why.
    expect(() =>
      planSettlement({
        accruals: [a('big', 100_000n), a('small', 10_000n)],
        releasedMinor: 60_000n,
        alreadySettledMinor: 0n,
      }),
    ).toThrow(/smaller than the next commission/);
  });

  describe('refusals', () => {
    it('refuses when the release is smaller than the next commission', () => {
      expect(() =>
        planSettlement({
          accruals: [a('one', 100_000n)],
          releasedMinor: 10_000n,
          alreadySettledMinor: 0n,
        }),
      ).toThrow(/smaller than the next commission/);
    });

    it('refuses when nothing has been released', () => {
      expect(() =>
        planSettlement({ accruals: [a('one', 100n)], releasedMinor: 0n, alreadySettledMinor: 0n }),
      ).toThrow(/Nothing has been released/);
    });

    it('refuses when there are no confirmed commissions', () => {
      expect(() =>
        planSettlement({ accruals: [], releasedMinor: 100_000n, alreadySettledMinor: 0n }),
      ).toThrow(NothingToSettle);
    });
  });

  describe('settling twice', () => {
    it('is refused once the release is fully used', () => {
      // Two calls, two sets of accruals marked paid, one payment — this is
      // the double-count the headroom exists to stop.
      expect(() =>
        planSettlement({
          accruals: [a('later', 20_000n)],
          releasedMinor: 50_000n,
          alreadySettledMinor: 50_000n,
        }),
      ).toThrow(/already been settled/);
    });

    it('uses only what is left of a partly used release', () => {
      const plan = planSettlement({
        accruals: [a('one', 20_000n), a('two', 20_000n)],
        releasedMinor: 50_000n,
        alreadySettledMinor: 30_000n,
      });
      // 20,000 of headroom covers exactly one.
      expect(plan.settle).toEqual(['one']);
      expect(plan.remainingMinor).toBe(20_000n);
    });
  });
});

describe('whether an escrow may settle at all', () => {
  const escrow = (over: Partial<{ brandId: string; creatorId: string; status: EscrowStatus }> = {}) => ({
    brandId: 'brand-1',
    creatorId: 'creator-1',
    status: EscrowStatus.RELEASED,
    ...over,
  });

  it('allows a released escrow from the right brand to the right creator', () => {
    expect(maySettle(escrow(), 'brand-1', 'creator-1')).toEqual({ ok: true });
    expect(maySettle(escrow({ status: EscrowStatus.PARTIAL_RELEASE }), 'brand-1', 'creator-1'))
      .toEqual({ ok: true });
  });

  it('refuses a funded escrow, because nobody has been paid', () => {
    // The condition that matters most: an escrow at FUNDED still holds its
    // money, and closing commissions against it records a payment nobody made.
    const v = maySettle(escrow({ status: EscrowStatus.FUNDED }), 'brand-1', 'creator-1');
    expect(v.ok).toBe(false);
    expect(v).toHaveProperty('reason', expect.stringMatching(/still holds its money/));
  });

  it.each([EscrowStatus.PENDING_PAYMENT, EscrowStatus.REFUNDED])(
    'refuses a %s escrow',
    (status) => {
      expect(maySettle(escrow({ status }), 'brand-1', 'creator-1').ok).toBe(false);
    },
  );

  it('refuses an escrow paying a different creator', () => {
    const v = maySettle(escrow(), 'brand-1', 'creator-2');
    expect(v.ok).toBe(false);
    expect(v).toHaveProperty('reason', expect.stringMatching(/different creator/));
  });

  it('answers the same for another brand’s escrow as for a missing one', () => {
    // So an id cannot be probed for existence.
    const stranger = maySettle(escrow(), 'brand-2', 'creator-1');
    const missing = maySettle(null, 'brand-1', 'creator-1');
    expect(stranger).toEqual(missing);
    expect(missing).toHaveProperty('reason', 'Escrow not found');
  });

  it('counts only the two states where money actually left', () => {
    expect([...RELEASE_HAPPENED].sort()).toEqual(
      [EscrowStatus.PARTIAL_RELEASE, EscrowStatus.RELEASED].sort(),
    );
  });
});
