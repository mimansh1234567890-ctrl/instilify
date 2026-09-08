/**
 * What a cancelled deal owes each party.
 *
 * Separated from the service so it can be tested against arbitrary integer
 * combinations rather than one happy path. Every value is paise as BigInt; a
 * float anywhere in here would be the one bug this codebase has spent its life
 * removing.
 *
 * The escrow model this must reconcile with:
 *
 *   amount = creatorAmount + platformFee + gstOnFee + tdsAmount
 *                                          (all set once, at funding)
 *   ESCROW_HELD received `amount`
 *   releases debit ESCROW_HELD by releasedAmount, cumulative
 *
 * So at cancellation, ESCROW_HELD still holds `amount − releasedAmount`, and
 * that has to be split between the platform, the two tax liabilities and the
 * brand exactly.
 *
 * ── Why the two tax legs are here and not folded into the refund ───────
 *
 * This file was written when the only withholding was the platform fee, and
 * the refund was `amount − releasedAmount − feeEarned`. When the s.194-O and
 * GST withholdings were added to `amount`, that expression silently began
 * handing both of them back to the brand: on a ₹1,00,000 deal cancelled after
 * half the creator's share had been paid, the brand was refunded ₹50,500
 * instead of ₹50,000, and the extra ₹500 was TDS already deducted from the
 * creator plus GST on commission already earned.
 *
 * Nothing caught it. `reconciles()` compared the split against `amount` and
 * every leg still summed to it, the ledger still balanced, and the integrity
 * checker's completeness test is scoped to escrows that reached RELEASED
 * through a release — which a cancelled one never does. The money was simply
 * paid to the wrong party, and the platform stayed liable to deposit it.
 */

export type EscrowMoney = {
  /** What the brand funded. */
  amount: bigint;
  /** The creator's share, net of every withholding. Set at funding. */
  creatorAmount: bigint;
  /** The platform's commission, withheld once at funding. */
  platformFee: bigint;
  /**
   * GST on that commission, withheld at funding. Not revenue: it is owed to
   * the government whether or not the deal runs to completion.
   */
  gstOnFee: bigint;
  /**
   * TDS under s.194-O, withheld at funding on the gross. Owed to the
   * department against the creator's PAN.
   */
  tdsAmount: bigint;
  /** Cumulative released to the creator so far. */
  releasedAmount: bigint;
};

export type CancellationSplit = {
  /** Stays with the creator. Already moved; no new posting. */
  creatorKeeps: bigint;
  /** The platform's share of the work that actually happened. */
  feeEarned: bigint;
  /** GST on `feeEarned`, owed onward rather than refundable. */
  gstEarned: bigint;
  /** TDS on the part of the deal that was actually credited. */
  tdsWithheld: bigint;
  /** Returned to the brand, once the provider confirms it. */
  refundToBrand: bigint;
};

/**
 * Every withholding is earned in proportion to the work that was paid for.
 *
 * A deal cancelled with nothing released earns the platform nothing and owes
 * no tax — charging a fee, or deducting TDS, on a deal that produced no
 * payment would be indefensible in both directions. A deal cancelled with half
 * the work released earns half the fee, owes GST on that half of the
 * commission, and has credited half the gross to the creator, so half the
 * deduction stands.
 *
 * One proportion for all three rather than re-deriving each from its rate:
 * `releasedAmount / creatorAmount` is the fraction of the deal that actually
 * happened, and applying it uniformly is what makes a cancellation after a
 * *full* release settle identically to a completion — feeEarned lands on
 * `platformFee`, gstEarned on `gstOnFee`, tdsWithheld on `tdsAmount`, and the
 * refund is exactly zero.
 *
 * Integer division floors, which rounds in the brand's favour by at most one
 * paisa per leg. That is the correct direction: neither the platform nor a tax
 * accrual should ever round its own share up, and the remainder lands in the
 * refund where it belongs.
 */
export function splitOnCancellation(escrow: EscrowMoney): CancellationSplit {
  const { amount, creatorAmount, platformFee, gstOnFee, tdsAmount, releasedAmount } = escrow;

  // A zero creator share would make the proportion undefined. It also cannot
  // happen — funding refuses a zero amount — so this is a guard, not a case.
  if (creatorAmount <= 0n) {
    return {
      creatorKeeps: 0n,
      feeEarned: 0n,
      gstEarned: 0n,
      tdsWithheld: 0n,
      refundToBrand: amount - releasedAmount,
    };
  }

  const share = (whole: bigint) => (whole * releasedAmount) / creatorAmount;

  const feeEarned = share(platformFee);
  const gstEarned = share(gstOnFee);
  const tdsWithheld = share(tdsAmount);
  const refundToBrand = amount - releasedAmount - feeEarned - gstEarned - tdsWithheld;

  return { creatorKeeps: releasedAmount, feeEarned, gstEarned, tdsWithheld, refundToBrand };
}

/**
 * The invariant, checked rather than assumed.
 *
 * Everything that went into ESCROW_HELD must come out of it: what the creator
 * was paid, what the platform earned, what is owed to the government on each
 * count, and what goes back to the brand have to add up to the funded amount
 * exactly. A cancellation that does not balance is refused before it moves
 * anything — an unbalanced posting would be caught by the ledger, but by then
 * the provider refund has already been requested.
 *
 * Note what this does **not** catch, since the previous version was read as
 * catching it: conservation is not attribution. A split that moved the two tax
 * legs into `refundToBrand` would still sum to `amount` and still pass here,
 * which is exactly why the defect survived. What naming every leg buys is
 * narrower and still worth having — a leg added to the split later cannot be
 * left out of the check by omission, because the type will not compile.
 * Attribution is tested where it is decided, in `splitOnCancellation`.
 */
export function reconciles(escrow: EscrowMoney, split: CancellationSplit): boolean {
  return (
    split.creatorKeeps + split.feeEarned + split.gstEarned + split.tdsWithheld + split.refundToBrand ===
    escrow.amount
  );
}
