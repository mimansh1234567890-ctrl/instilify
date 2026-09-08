import { splitOnCancellation, reconciles, type EscrowMoney } from '../cancellation-math';

/**
 * The arithmetic of ending a deal early.
 *
 * Tested against arbitrary integer combinations rather than one worked example,
 * because the property that matters is not "does ₹3,000 split correctly" but
 * "does every rupee that entered the escrow leave it". A cancellation that
 * loses a paisa somewhere would show up as an escrow account that never returns
 * to zero, months later, with nothing to trace it to.
 */

/**
 * An untaxed escrow: amount = creatorAmount + platformFee, fee withheld once.
 *
 * Still the shape of every escrow funded before the withholding migration, and
 * of every deployment without a TAN or a GSTIN, so the existing cases below
 * are the regression test for "this change did nothing to a platform that is
 * not registered".
 */
const escrowOf = (amount: bigint, feePercent = 5, released = 0n): EscrowMoney => {
  const platformFee = (amount * BigInt(feePercent * 100)) / 10000n;
  return {
    amount,
    platformFee,
    gstOnFee: 0n,
    tdsAmount: 0n,
    creatorAmount: amount - platformFee,
    releasedAmount: released,
  };
};

/**
 * A registered platform's escrow: 5% fee, 18% GST on it, 0.1% s.194-O TDS on
 * the gross. Built the way `splitWithholdings` builds one, with `creatorAmount`
 * as the remainder so the four parts sum to `amount` exactly.
 */
const taxedEscrowOf = (amount: bigint, released = 0n): EscrowMoney => {
  const platformFee = (amount * 500n) / 10_000n;
  const gstOnFee = (platformFee * 1_800n) / 10_000n;
  const tdsAmount = (amount * 10n) / 10_000n;
  return {
    amount,
    platformFee,
    gstOnFee,
    tdsAmount,
    creatorAmount: amount - platformFee - gstOnFee - tdsAmount,
    releasedAmount: released,
  };
};

describe('the split', () => {
  it('earns the platform nothing when nothing was released', () => {
    // Charging a fee on a deal that produced no payment would be indefensible.
    const escrow = escrowOf(300_000n);
    const split = splitOnCancellation(escrow);
    expect(split.feeEarned).toBe(0n);
    expect(split.creatorKeeps).toBe(0n);
    expect(split.refundToBrand).toBe(300_000n);
  });

  it('earns half the fee when half the work was paid for', () => {
    const escrow = escrowOf(300_000n, 5, 142_500n); // half of creatorAmount 285,000
    const split = splitOnCancellation(escrow);
    expect(split.feeEarned).toBe(7_500n); // half of 15,000
    expect(split.creatorKeeps).toBe(142_500n);
    expect(split.refundToBrand).toBe(150_000n);
  });

  it('leaves nothing to refund when everything was already released', () => {
    const escrow = escrowOf(300_000n, 5, 285_000n);
    const split = splitOnCancellation(escrow);
    expect(split.feeEarned).toBe(15_000n);
    expect(split.refundToBrand).toBe(0n);
  });

  it('never refunds money the creator has already been paid', () => {
    const escrow = escrowOf(300_000n, 5, 285_000n);
    const split = splitOnCancellation(escrow);
    expect(split.refundToBrand).toBeGreaterThanOrEqual(0n);
    expect(split.creatorKeeps).toBe(285_000n);
  });
});

describe('reconciliation across the whole range', () => {
  const amounts = [100n, 9_900n, 100_000n, 300_000n, 9_999_900n, 123_456_789n, 1n, 3n, 7n];
  const fractions = [0, 0.01, 0.13, 0.25, 0.5, 0.7777, 0.99, 1];

  it('every rupee that entered the escrow leaves it', () => {
    for (const amount of amounts) {
      for (const fraction of fractions) {
        const base = escrowOf(amount);
        const released = (base.creatorAmount * BigInt(Math.round(fraction * 10_000))) / 10_000n;
        const escrow = { ...base, releasedAmount: released };
        const split = splitOnCancellation(escrow);

        expect(reconciles(escrow, split)).toBe(true);
        // And no leg is ever negative, which would be money invented.
        expect(split.feeEarned).toBeGreaterThanOrEqual(0n);
        expect(split.refundToBrand).toBeGreaterThanOrEqual(0n);
        expect(split.creatorKeeps).toBeGreaterThanOrEqual(0n);
      }
    }
  });

  it('rounds in the brand\'s favour, never the platform\'s', () => {
    // Integer division floors the fee, so the leftover paisa lands in the
    // refund. The platform must never round its own cut up.
    for (const amount of amounts) {
      const base = escrowOf(amount);
      if (base.creatorAmount === 0n) continue;
      const escrow = { ...base, releasedAmount: base.creatorAmount / 3n };
      const split = splitOnCancellation(escrow);
      const exact = (Number(base.platformFee) * Number(escrow.releasedAmount)) / Number(base.creatorAmount);
      expect(Number(split.feeEarned)).toBeLessThanOrEqual(exact + 1e-9);
    }
  });

  it('handles a one-paisa deal without inventing money', () => {
    const escrow = escrowOf(1n);
    const split = splitOnCancellation(escrow);
    expect(reconciles(escrow, split)).toBe(true);
  });

  it('survives a zero creator share rather than dividing by it', () => {
    const escrow: EscrowMoney = {
      amount: 100n,
      creatorAmount: 0n,
      platformFee: 100n,
      gstOnFee: 0n,
      tdsAmount: 0n,
      releasedAmount: 0n,
    };
    expect(() => splitOnCancellation(escrow)).not.toThrow();
    expect(splitOnCancellation(escrow).refundToBrand).toBe(100n);
  });
});

describe('reconciles()', () => {
  it('catches a split that does not add up', () => {
    const escrow = escrowOf(300_000n);
    expect(
      reconciles(escrow, {
        creatorKeeps: 0n,
        feeEarned: 0n,
        gstEarned: 0n,
        tdsWithheld: 0n,
        refundToBrand: 299_999n,
      }),
    ).toBe(false);
  });

});

describe('the two tax withholdings on a cancelled deal', () => {
  /**
   * ── The bug ────────────────────────────────────────────────────────────
   *
   * `refundToBrand` was `amount − releasedAmount − feeEarned`. Once GST and
   * TDS became part of `amount`, both fell into the refund: the brand was
   * handed money the platform still owed the government, and the creator's
   * deduction was paid to the counterparty. Nothing caught it, because the
   * legs still summed to `amount` and the ledger still balanced.
   */
  it('does not refund the government its money along with the brand its own', () => {
    const escrow = taxedEscrowOf(100_000_00n); // ₹1,00,000
    expect(escrow.platformFee).toBe(500_000n); // ₹5,000
    expect(escrow.gstOnFee).toBe(90_000n); //     ₹900
    expect(escrow.tdsAmount).toBe(10_000n); //    ₹100
    expect(escrow.creatorAmount).toBe(9_400_000n); // ₹94,000

    // Half the creator's share paid out, then the deal is cancelled.
    const half = { ...escrow, releasedAmount: escrow.creatorAmount / 2n };
    const split = splitOnCancellation(half);

    expect(split.feeEarned).toBe(250_000n); // ₹2,500 — half the commission
    expect(split.gstEarned).toBe(45_000n); //  ₹450   — GST on that half
    expect(split.tdsWithheld).toBe(5_000n); // ₹50    — TDS on the credited half

    // ₹50,000, not the ₹50,500 the old expression produced. The ₹500
    // difference is exactly the two tax legs.
    expect(split.refundToBrand).toBe(5_000_000n);
    expect(reconciles(half, split)).toBe(true);
  });

  it('withholds nothing when the deal produced no payment', () => {
    // No credit to the creator means no TDS, and no commission means no GST.
    // Charging either on a deal that paid nobody would be indefensible.
    const escrow = taxedEscrowOf(100_000_00n, 0n);
    const split = splitOnCancellation(escrow);

    expect(split.feeEarned).toBe(0n);
    expect(split.gstEarned).toBe(0n);
    expect(split.tdsWithheld).toBe(0n);
    expect(split.refundToBrand).toBe(escrow.amount);
    expect(reconciles(escrow, split)).toBe(true);
  });

  it('settles a fully-released cancellation exactly as a completion would', () => {
    /**
     * The property that makes one proportion right for all three legs: when
     * everything was released, each leg lands on the figure snapshotted at
     * funding and the refund is exactly zero. Any other rule would make the
     * same deal worth a different amount depending on which door it left by.
     */
    const escrow = taxedEscrowOf(100_000_00n);
    const done = { ...escrow, releasedAmount: escrow.creatorAmount };
    const split = splitOnCancellation(done);

    expect(split.feeEarned).toBe(escrow.platformFee);
    expect(split.gstEarned).toBe(escrow.gstOnFee);
    expect(split.tdsWithheld).toBe(escrow.tdsAmount);
    expect(split.refundToBrand).toBe(0n);
  });

  it('never hands back more tax than the escrow withheld, at any fraction', () => {
    /**
     * The invariant the integrity checker relies on: whatever leaves
     * ESCROW_HELD as tax, by whichever route, can never exceed what the escrow
     * withheld at funding. Awkward amounts and fractions on purpose — every leg
     * floors independently, so the remainders have to land in the refund.
     */
    for (const amount of [1n, 97n, 9_999n, 100_000_00n, 123_456_789n]) {
      const base = taxedEscrowOf(amount);
      if (base.creatorAmount <= 0n) continue;
      for (const numerator of [0n, 1n, 3n, 7n, 13n, 20n]) {
        const released = (base.creatorAmount * numerator) / 20n;
        const escrow = { ...base, releasedAmount: released };
        const split = splitOnCancellation(escrow);

        expect(reconciles(escrow, split)).toBe(true);
        expect(split.gstEarned).toBeLessThanOrEqual(base.gstOnFee);
        expect(split.tdsWithheld).toBeLessThanOrEqual(base.tdsAmount);
        expect(split.feeEarned).toBeLessThanOrEqual(base.platformFee);
        for (const leg of [split.feeEarned, split.gstEarned, split.tdsWithheld, split.refundToBrand]) {
          expect(leg).toBeGreaterThanOrEqual(0n);
        }
      }
    }
  });
});
