/**
 * What a creator earns on an attributed sale.
 *
 * Pure functions, in their own file, because this is the arithmetic that
 * decides what a real person is paid. Everything here takes and returns
 * paise as a bigint and a rate in basis points; no float touches money at
 * any point.
 *
 * `ReferralCode.commissionRate` is a Float today, and that is the defect
 * this file exists not to repeat: 20% of ₹1,999.99 is 39999.8 paise, and
 * there is no such thing as eight tenths of a paisa. Rounding it in
 * JavaScript's float arithmetic gives a different answer depending on the
 * number, and a payout that disagrees with its own audit row by a paisa is
 * a payout somebody has to explain.
 */

/** 10000 basis points is 100%. */
export const BPS_DENOMINATOR = 10_000n;

/**
 * A rate above 100% is a typo, not a decision.
 *
 * The platform fee guard uses the same shape (`MAX_PLATFORM_FEE_BPS`). A
 * commission genuinely can be high — some seeding campaigns pay most of the
 * margin away — so the ceiling is the full 100% rather than a guess at what
 * is reasonable.
 */
export const MAX_COMMISSION_BPS = 10_000;

export class InvalidCommissionRate extends Error {}
export class InvalidSaleAmount extends Error {}

export function assertValidBps(bps: number): void {
  if (!Number.isInteger(bps)) {
    throw new InvalidCommissionRate('A commission rate must be whole basis points.');
  }
  if (bps < 0 || bps > MAX_COMMISSION_BPS) {
    throw new InvalidCommissionRate(
      `A commission rate must be between 0 and ${MAX_COMMISSION_BPS} basis points.`,
    );
  }
}

/**
 * The creator's share of one sale, in paise.
 *
 * Rounds **down**. A half-paisa has to go somewhere, and the brand funded a
 * finite pool: rounding up on every sale means a pool that runs out one
 * commission early, and the creator who is short is whoever happened to be
 * last. Rounding down means the remainder stays with the brand, which is
 * the party that can see it.
 *
 * bigint division already truncates toward zero, and both operands are
 * non-negative here, so no explicit floor is needed — but the property is
 * asserted in the tests rather than left to be re-derived.
 */
export function commissionOn(saleMinor: bigint, bps: number): bigint {
  assertValidBps(bps);
  if (saleMinor < 0n) {
    throw new InvalidSaleAmount('A sale cannot be negative. A reversal is a clawback, not a sale.');
  }
  return (saleMinor * BigInt(bps)) / BPS_DENOMINATOR;
}

/**
 * Which rate applies to this creator on this campaign.
 *
 * A campaign advertises a rate and a particular creator negotiates a
 * different one. The override wins when it exists — including when it is
 * lower, which is the case a `??` on a falsy zero would silently get wrong.
 */
export function rateFor(campaignBps: number, overrideBps: number | null | undefined): number {
  const bps = overrideBps ?? campaignBps;
  assertValidBps(bps);
  return bps;
}

/**
 * Whether a sale is still inside the window it can be attributed in.
 *
 * Both bounds matter. A sale before the click did not come from it, and a
 * clock skewed backwards on one machine should not silently pay a
 * commission on a sale that had already happened.
 */
export function withinAttributionWindow(
  attributedAt: Date,
  saleAt: Date,
  windowDays: number,
): boolean {
  if (!Number.isInteger(windowDays) || windowDays < 0) return false;
  const ms = saleAt.getTime() - attributedAt.getTime();
  if (ms < 0) return false;
  return ms <= windowDays * 24 * 60 * 60 * 1000;
}

/** When a confirmed sale stops being refundable and becomes payable. */
export function payableAt(saleAt: Date, holdDays: number): Date {
  const d = new Date(saleAt.getTime());
  d.setUTCDate(d.getUTCDate() + Math.max(0, Math.trunc(holdDays)));
  return d;
}

export type PoolPosition = {
  fundedMinor: bigint;
  accruedMinor: bigint;
  releasedMinor: bigint;
};

/**
 * What is left in the pool to accrue against.
 *
 * Released money has already left, and accrued money is spoken for — so the
 * headroom is what was funded minus everything already claimed against it,
 * not funded minus released. Reading it the other way would let a campaign
 * accrue commissions it has no money behind, and the creator would find out
 * at payout.
 */
export function poolHeadroom({ fundedMinor, accruedMinor, releasedMinor }: PoolPosition): bigint {
  const claimed = accruedMinor + releasedMinor;
  const left = fundedMinor - claimed;
  return left > 0n ? left : 0n;
}

export type AccrualDecision =
  | { accrue: true; amountMinor: bigint; capped: boolean }
  | { accrue: false; reason: 'pool-empty' };

/**
 * How much of this commission the pool can actually cover.
 *
 * Capping rather than refusing, when a sale is worth more than the pool has
 * left. The creator earned the whole amount and is owed the whole amount —
 * but the platform can only promise what a brand has funded, and promising
 * more would be the same lie as an escrow that says it holds money it does
 * not. `capped` is returned so the caller can say so out loud instead of
 * quietly paying less than the rate implies.
 */
export function accrualFor(commissionMinor: bigint, pool: PoolPosition): AccrualDecision {
  const headroom = poolHeadroom(pool);
  if (headroom === 0n) return { accrue: false, reason: 'pool-empty' };
  if (commissionMinor <= headroom) {
    return { accrue: true, amountMinor: commissionMinor, capped: false };
  }
  return { accrue: true, amountMinor: headroom, capped: true };
}
