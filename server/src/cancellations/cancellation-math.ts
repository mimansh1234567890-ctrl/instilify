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
 *   amount = creatorAmount + platformFee     (set once, at funding)
 *   ESCROW_HELD received `amount`
 *   releases debit ESCROW_HELD by releasedAmount, cumulative
 *
 * So at cancellation, ESCROW_HELD still holds `amount − releasedAmount`, and
 * that has to be split between the platform and the brand exactly.
 */

export type EscrowMoney = {
  /** What the brand funded. */
  amount: bigint;
  /** The creator's share, net of fee. Set at funding. */
  creatorAmount: bigint;
  /** Withheld once, at funding. */
  platformFee: bigint;
  /** Cumulative released to the creator so far. */
  releasedAmount: bigint;
};

export type CancellationSplit = {
  /** Stays with the creator. Already moved; no new posting. */
  creatorKeeps: bigint;
  /** The platform's share of the work that actually happened. */
  feeEarned: bigint;
  /** Returned to the brand, once the provider confirms it. */
  refundToBrand: bigint;
};

/**
 * The fee is earned in proportion to the work that was paid for.
 *
 * A deal cancelled with nothing released earns the platform nothing — charging
 * a fee for a deal that produced no payment would be indefensible. A deal
 * cancelled with half the work released earns half the fee.
 *
 * Integer division floors, which rounds in the brand's favour by at most one
 * paisa. That is the correct direction: the platform should never round its own
 * cut up, and the remainder lands in the refund where it belongs.
 */
export function splitOnCancellation(escrow: EscrowMoney): CancellationSplit {
  const { amount, creatorAmount, platformFee, releasedAmount } = escrow;

  // A zero creator share would make the proportion undefined. It also cannot
  // happen — funding refuses a zero amount — so this is a guard, not a case.
  if (creatorAmount <= 0n) {
    return { creatorKeeps: 0n, feeEarned: 0n, refundToBrand: amount - releasedAmount };
  }

  const feeEarned = (platformFee * releasedAmount) / creatorAmount;
  const refundToBrand = amount - releasedAmount - feeEarned;

  return { creatorKeeps: releasedAmount, feeEarned, refundToBrand };
}

/**
 * The invariant, checked rather than assumed.
 *
 * Everything that went into ESCROW_HELD must come out of it: what the creator
 * was paid, what the platform earned, and what goes back to the brand have to
 * add up to the funded amount exactly. A cancellation that does not balance is
 * refused before it moves anything — an unbalanced posting would be caught by
 * the ledger, but by then the provider refund has already been requested.
 */
export function reconciles(escrow: EscrowMoney, split: CancellationSplit): boolean {
  return split.creatorKeeps + split.feeEarned + split.refundToBrand === escrow.amount;
}
