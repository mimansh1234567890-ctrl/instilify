import { withholdOnDisputeAward, type DisputedEscrow } from '../dispute-math';

/**
 * The deduction a dispute may not waive.
 *
 * A disputed deal earns Instilify nothing: the fee sits inside the hold and is
 * awarded away with the rest, and no commission means no GST. The s.194-O
 * deduction is the one part of the hold that was never the platform's — it came
 * out of the creator's own money at funding and is owed to the department
 * against their PAN. Paying it to whoever won the dispute meant nobody could
 * ever claim it and `escrow.tdsAmount` went on describing a deduction that had
 * not happened.
 */

/** ₹1,00,000 at 0.1%: ₹100 withheld, ₹94,000 to the creator. */
const taxed = (over: Partial<DisputedEscrow> = {}): DisputedEscrow => ({
  creatorAmount: 9_400_000n,
  releasedAmount: 0n,
  tdsAmount: 10_000n,
  tdsBps: 10,
  ...over,
});

describe('an unregistered platform', () => {
  it('withholds nothing, exactly as before any of this existed', () => {
    const escrow = taxed({ tdsAmount: 0n, tdsBps: 0 });
    expect(withholdOnDisputeAward(escrow, 5_000_000n)).toEqual({
      creatorReceives: 5_000_000n,
      tdsWithheld: 0n,
      capped: false,
    });
  });
});

describe('the creator is awarded something', () => {
  it('deducts at the rate the deal was funded under', () => {
    // The award is a fresh credit to the creator, so it is deducted like one.
    const split = withholdOnDisputeAward(taxed(), 5_000_000n);
    expect(split.tdsWithheld).toBe(5_000n); // 0.1% of ₹50,000
    expect(split.creatorReceives).toBe(4_995_000n);
    expect(split.capped).toBe(false);
  });

  it('still disposes of the whole award', () => {
    /**
     * The award rule is that nothing may stay in ESCROW_HELD. Splitting it into
     * a payout and a liability must not change the total that leaves.
     */
    for (const award of [1n, 97n, 5_000_000n, 9_400_000n, 10_000_000n]) {
      const split = withholdOnDisputeAward(taxed(), award);
      expect(split.creatorReceives + split.tdsWithheld).toBe(award);
    }
  });

  it('also collects the deduction on money released before the dispute', () => {
    /**
     * A release only posts the withholdings when it *completes* the escrow, and
     * a disputed escrow never completes — so the deduction on an earlier
     * partial release is still sitting in ESCROW_HELD, unposted, and would
     * otherwise be awarded away.
     */
    const escrow = taxed({ releasedAmount: 4_700_000n }); // half
    const split = withholdOnDisputeAward(escrow, 5_000_000n);
    // ₹50 on the released half, plus ₹50 on the ₹50,000 award.
    expect(split.tdsWithheld).toBe(10_000n);
    expect(split.creatorReceives).toBe(4_990_000n);
  });
});

describe('the two ceilings', () => {
  it('never withholds more than the escrow withheld at funding', () => {
    /**
     * An award carries the forfeited fee and the GST with it, so it can exceed
     * the creator's original share and the two deductions can add up to more
     * than was ever taken. Taking that much would deduct at a rate the deal was
     * never priced at, out of somebody else's share of the hold.
     */
    const escrow = taxed({ releasedAmount: escrowHalf() });
    const split = withholdOnDisputeAward(escrow, 10_000_000n);
    expect(split.tdsWithheld).toBeLessThanOrEqual(escrow.tdsAmount);
    expect(split.tdsWithheld).toBe(escrow.tdsAmount);
  });

  it('never withholds more than is actually moving, and says when it could not', () => {
    /**
     * Tax cannot be collected out of an award that is not being made. A creator
     * released ₹47,000 and then awarded nothing leaves a real shortfall — the
     * platform's, with interest — and the only useful thing this function can
     * do is refuse to go negative and report it.
     */
    const escrow = taxed({ releasedAmount: 4_700_000n });
    const split = withholdOnDisputeAward(escrow, 0n);
    expect(split.creatorReceives).toBe(0n);
    expect(split.tdsWithheld).toBe(0n);
    expect(split.capped).toBe(true);
  });

  it('reports a partial collection as capped', () => {
    const escrow = taxed({ releasedAmount: 9_400_000n }); // everything released
    const split = withholdOnDisputeAward(escrow, 1_000n); // ₹10 awarded
    expect(split.tdsWithheld).toBe(1_000n);
    expect(split.creatorReceives).toBe(0n);
    expect(split.capped).toBe(true);
  });

  it('never goes negative or invents money, at any award', () => {
    for (const released of [0n, 1n, 4_700_000n, 9_400_000n]) {
      for (const award of [0n, 1n, 3n, 97n, 5_000_000n, 10_000_000n]) {
        const split = withholdOnDisputeAward(taxed({ releasedAmount: released }), award);
        expect(split.creatorReceives).toBeGreaterThanOrEqual(0n);
        expect(split.tdsWithheld).toBeGreaterThanOrEqual(0n);
        expect(split.creatorReceives + split.tdsWithheld).toBe(award);
        expect(split.tdsWithheld).toBeLessThanOrEqual(10_000n);
      }
    }
  });
});

/** Half the creator's share, as a released figure. */
function escrowHalf(): bigint {
  return 9_400_000n / 2n;
}
