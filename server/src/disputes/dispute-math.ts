/**
 * What a disputed deal still owes the department when staff settle it.
 *
 * ── Why a dispute needs this at all ────────────────────────────────────
 *
 * A dispute award disposes of the *whole* remaining hold: staff divide what is
 * left between the two parties and nothing may stay behind. That rule is
 * deliberate, and it is why a disputed deal earns Instilify nothing — the
 * platform fee is inside the hold and is given away with everything else.
 *
 * The fee being forfeited is a business decision the company is entitled to
 * make. The s.194-O deduction is not. It was taken out of the creator's own
 * money at funding, it is owed to the department against their PAN, and paying
 * it to whoever wins the dispute means the creator can never claim it, the
 * department is never paid, and the shortfall is Instilify's with interest.
 *
 * So the award still disposes of the whole hold — one rupee less would strand
 * money — but the part of it that is tax leaves as tax.
 *
 * ── Why GST is deliberately not here ───────────────────────────────────
 *
 * GST is charged *on the commission*. A disputed deal charges no commission,
 * so there is no supply to tax and nothing is owed: the GST withheld at
 * funding is simply part of the hold and is awarded like the rest. Deducting
 * it anyway would be collecting tax on a sale that did not happen.
 */

export type DisputedEscrow = {
  /** The creator's share as priced at funding, net of every withholding. */
  creatorAmount: bigint;
  /** Cumulative already released to the creator before the dispute. */
  releasedAmount: bigint;
  /** TDS withheld at funding on the whole deal. */
  tdsAmount: bigint;
  /** The rate that produced it, snapshotted. Applied to a fresh award. */
  tdsBps: number;
};

export type DisputeWithholding = {
  /** Leaves ESCROW_HELD for the creator's spendable balance. */
  creatorReceives: bigint;
  /** Leaves ESCROW_HELD for TDS_PAYABLE. */
  tdsWithheld: bigint;
  /**
   * True when the award was too small to carry the deduction owed on money
   * released before the dispute, so the deduction was capped at what was
   * actually moving. The remainder is a real shortfall and someone has to know.
   */
  capped: boolean;
};

/**
 * Splits a creator's award into what they receive and what is deducted.
 *
 * Two deductions, added together:
 *
 *   - **on the award itself**, at the escrow's snapshotted rate, because the
 *     award is a fresh credit to the creator;
 *   - **on what was already released**, in the same proportion the
 *     cancellation maths uses, because that money was credited net of a
 *     deduction that was never posted — a release only posts the withholdings
 *     when it *completes* the escrow, and a disputed escrow never does.
 *
 * The total is capped at the award, because tax can only be taken out of money
 * that is actually moving. A creator awarded nothing cannot have a deduction
 * collected from them here; that shortfall is the platform's, and `capped`
 * says so rather than letting the arithmetic go negative.
 */
export function withholdOnDisputeAward(
  escrow: DisputedEscrow,
  toCreator: bigint,
): DisputeWithholding {
  if (toCreator <= 0n) {
    return { creatorReceives: 0n, tdsWithheld: 0n, capped: escrow.tdsAmount > 0n && escrow.releasedAmount > 0n };
  }
  if (escrow.tdsAmount <= 0n && escrow.tdsBps <= 0) {
    return { creatorReceives: toCreator, tdsWithheld: 0n, capped: false };
  }

  const onAward = (toCreator * BigInt(escrow.tdsBps)) / 10_000n;
  const onReleased =
    escrow.creatorAmount > 0n
      ? (escrow.tdsAmount * escrow.releasedAmount) / escrow.creatorAmount
      : 0n;

  /**
   * Never more than the escrow withheld at funding.
   *
   * An award can exceed the creator's original share — it carries the
   * forfeited fee and the GST with it — so the two deductions above can add up
   * to more than `tdsAmount`. Taking that much would deduct at a rate this deal
   * was never priced at, out of money that is in ESCROW_HELD as somebody
   * else's share, and would leave the integrity checker rightly reporting more
   * tax leaving the escrow than ever entered it as tax.
   *
   * The snapshot is the ceiling, for the same reason it is the ceiling
   * everywhere else: a deduction has to be explainable by the rate the deal
   * was funded under.
   */
  const owed = min(onAward + onReleased, escrow.tdsAmount);

  /**
   * And never more than is actually moving. Tax cannot be collected out of an
   * award that is not being made; the shortfall is the platform's, and
   * `capped` is how anyone finds out.
   */
  const tdsWithheld = min(owed, toCreator);

  return { creatorReceives: toCreator - tdsWithheld, tdsWithheld, capped: tdsWithheld < owed };
}

const min = (a: bigint, b: bigint) => (a < b ? a : b);
