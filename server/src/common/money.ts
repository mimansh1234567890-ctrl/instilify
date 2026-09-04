/**
 * The rupee ⇄ paise boundary, server side.
 *
 * Every monetary column is BigInt in minor units. These are the only functions
 * that should ever multiply or divide by 100 — an ad-hoc `/ 100` somewhere in
 * a service is how ₹9,500 once rendered as ₹9,50,000.
 *
 * Mirrors `lib/money.ts` in the app, deliberately: the same names on both
 * sides make a mismatched unit obvious in review.
 */

/**
 * Minor units per major unit. INR and USD both use 100.
 *
 * Was `100n` and referenced by nothing, so the comment above about mirroring
 * `lib/money.ts` described an intention rather than a fact — both conversions
 * below used a bare literal. A bigint could not be used by either of them,
 * which is presumably why it was left behind.
 */
const MINOR = 100;

/**
 * Rupees (as typed by a human) → paise.
 *
 * Rejects anything finer than a paisa. That is not pedantry: 1.005 has no
 * exact binary representation, so the nearest double is 1.00499999999999989,
 * and rounding it silently yields 100 paise when the caller meant 101. There
 * is no way to recover the intent from the double, so the honest response is
 * to refuse rather than to guess and be wrong half the time.
 */
export function toMinor(major: number): bigint {
  if (!Number.isFinite(major)) throw new Error('Amount must be a finite number');

  const scaled = major * MINOR;
  const rounded = Math.round(scaled);
  // A tolerance, not an equality check: 19.99 * 100 is 1998.9999999999998,
  // which is a representation artefact rather than sub-paisa precision.
  if (Math.abs(scaled - rounded) > 1e-6) {
    throw new Error(`Amount ${major} is finer than a paisa`);
  }
  return BigInt(rounded);
}

/**
 * Paise → rupees, for display only.
 *
 * Returns a Number, which is correct at the edge and wrong anywhere else — do
 * not feed the result back into a calculation.
 */
export function fromMinor(minor: bigint | number): number {
  return Number(minor) / MINOR;
}

/**
 * Paise → the string a person should be shown: `₹5,700`.
 *
 * `fromMinor` alone returns a bare Number, and every notification that
 * interpolated one told people things like "5700 is now held in escrow" —
 * which is ₹5,700, ₹57 and 5700 paise all at once as far as the reader can
 * tell. Eleven user-facing messages did that across offers, escrow funding,
 * refunds, cancellations, releases and campaign invitations.
 *
 * The receipt page had already worked this out and kept the fix to itself, as
 * a closure one function deep. Same formatting, hoisted to where the rest of
 * the product can reach it.
 *
 * `en-IN` grouping on purpose: ₹12,50,000, not ₹1,250,000. Display only —
 * never feed this back into a calculation.
 */
export function rupees(minor: bigint | number): string {
  return `₹${fromMinor(minor).toLocaleString('en-IN')}`;
}

/** Absolute value. `Math.abs` does not accept a BigInt. */
export function absMinor(value: bigint): bigint {
  return value < 0n ? -value : value;
}

/**
 * A ratio between two amounts, as a Number.
 *
 * BigInt division truncates — `7n / 2n` is `3n` — so a percentage computed in
 * BigInt space silently loses its fraction. Converting first is right here
 * precisely because the result is not money.
 */
export function ratio(numerator: bigint, denominator: bigint): number {
  if (denominator === 0n) return 0;
  return Number(numerator) / Number(denominator);
}

/**
 * Splits an amount by a percentage without losing a paisa.
 *
 * The remainder goes to the larger part rather than disappearing: a 5% fee on
 * ₹99.99 is 499.95 paise, and the half-paisa has to land somewhere. Rounding
 * both parts independently is what makes fee + net stop equalling the total.
 */
export function splitByPercent(total: bigint, percent: number): { fee: bigint; net: bigint } {
  return splitByBps(total, Math.round(percent * 100));
}

/**
 * The same split, expressed in the unit the rate is actually stored in.
 *
 * Basis points are integers, so the rate never passes through a float on its
 * way to money. `splitByPercent` took a `number` and rounded it here, which is
 * fine for the 5 it was always called with and not fine as a configurable
 * value: 2.675 percent is not representable in binary, and the rounding that
 * hides it belongs nowhere near an amount someone is owed.
 *
 * Division floors, so the fee rounds *down* and the remainder stays with the
 * counterparty. That direction is deliberate and is relied upon by
 * `splitOnCancellation`: the platform never rounds its own cut upward.
 */
export function splitByBps(total: bigint, bps: number): { fee: bigint; net: bigint } {
  if (!Number.isInteger(bps)) throw new Error(`fee bps must be an integer, got ${bps}`);
  if (bps < 0 || bps > 10_000) throw new Error(`fee bps out of range: ${bps}`);
  const fee = (total * BigInt(bps)) / 10_000n;
  return { fee, net: total - fee };
}
