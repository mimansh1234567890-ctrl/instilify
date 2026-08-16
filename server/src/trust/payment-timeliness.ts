/**
 * How quickly a brand pays for work it has already accepted.
 *
 * ── What this measures, and why not the obvious thing ──────────────────
 *
 * The tempting interval is `Escrow.fundedAt → release`. It is wrong. Funding
 * happens at the start of a deal; release happens after the creator submits and
 * the brand approves. So that span contains the creator's own working time,
 * their revisions, and any delay in delivering — and attributing all of it to
 * the brand would produce a number that punishes brands for slow creators.
 *
 * The interval the brand actually controls begins the moment they say the work
 * is acceptable:
 *
 *     Milestone.approvedAt  →  Milestone.paidAt
 *
 * Both timestamps are written by existing code and neither can be faked:
 * `approvedAt` is set by the approval transition, and `paidAt` is written
 * *inside the release transaction*, conditional on the milestone still being
 * APPROVED. A milestone cannot be marked paid without money actually moving
 * from ESCROW_HELD to the creator's available balance.
 *
 * ── Why there is no percentage ─────────────────────────────────────────
 *
 * "Payment timeliness: 94%" requires a deadline to be late against. **Instilify
 * has no agreed payment term anywhere in its data model** — no net-N, no
 * contractual payment window, nothing on the offer, contract or campaign. The
 * only occurrences of the phrase in the repository are placeholder strings on
 * two screens that are gated off.
 *
 * So a percentage could only be produced by inventing a threshold and then
 * grading real brands against a number nobody agreed to. That is precisely the
 * kind of signal that is worse than no signal: it looks like evidence and is
 * an opinion.
 *
 * What is reported instead is what the data actually knows — how long it
 * typically takes, and across how many payments. If a payment term is ever
 * added to the deal model, a percentage becomes computable and honest, and this
 * file is where it belongs.
 */

/** One payment that actually happened, from approval to money moving. */
export type PaymentObservation = {
  approvedAt: Date;
  paidAt: Date;
};

export type Timeliness =
  | {
      known: false;
      /** Payments observed so far, which may be zero. */
      payments: number;
      reason: 'no-payments' | 'not-enough-payments';
    }
  | {
      known: true;
      payments: number;
      /** Median hours from approval to release. */
      medianHours: number;
      /** The slowest of the observations, so a good median cannot hide a tail. */
      slowestHours: number;
      /** Plain words for the profile. Derived from the median, never typed. */
      summary: string;
    };

/**
 * Below this, a median is one or two deals wearing a statistic.
 *
 * Five is a judgement, not a discovery, and it is stated rather than buried: at
 * four observations a single slow payment moves the middle value by more than
 * the number is worth. Lower thresholds make new brands look measured when they
 * are not.
 */
export const MIN_PAYMENTS = 5;

/** Hours, rounded to something a person reads. */
function hoursBetween(from: Date, to: Date): number {
  return (to.getTime() - from.getTime()) / 3_600_000;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * The median rather than the mean.
 *
 * One deal that sat unpaid over a holiday would drag an average far enough to
 * misrepresent a brand who pays promptly the rest of the time. The median says
 * what usually happens, which is the question a creator is actually asking.
 */
export function paymentTimeliness(observations: PaymentObservation[]): Timeliness {
  /**
   * A negative interval means the clocks disagree, not that a brand paid before
   * approving. Dropped rather than clamped to zero — a zero would flatter them.
   */
  const hours = observations
    .filter((o) => o.paidAt.getTime() >= o.approvedAt.getTime())
    .map((o) => hoursBetween(o.approvedAt, o.paidAt));

  if (hours.length === 0) {
    return { known: false, payments: 0, reason: 'no-payments' };
  }
  if (hours.length < MIN_PAYMENTS) {
    return { known: false, payments: hours.length, reason: 'not-enough-payments' };
  }

  const med = median(hours);
  return {
    known: true,
    payments: hours.length,
    medianHours: Math.round(med * 10) / 10,
    slowestHours: Math.round(Math.max(...hours) * 10) / 10,
    summary: describe(med),
  };
}

/** Bands, because "17.4 hours" is a measurement and "same day" is an answer. */
function describe(medianHours: number): string {
  if (medianHours <= 24) return 'Usually pays within a day of approving work';
  if (medianHours <= 72) return 'Usually pays within three days of approving work';
  if (medianHours <= 168) return 'Usually pays within a week of approving work';
  if (medianHours <= 336) return 'Usually pays within two weeks of approving work';
  return 'Usually takes over two weeks to pay after approving work';
}

/**
 * A ratio only when the denominator can carry one.
 *
 * Two cancellations out of three deals is a number; two out of two hundred is a
 * different number wearing the same shape. Below the threshold the honest
 * answer is that it is not known yet — never zero, which would read as a clean
 * record a brand has not earned.
 */
export function rate(
  numerator: number,
  denominator: number,
  minimum: number,
): { known: false } | { known: true; percent: number; of: number } {
  if (denominator < minimum) return { known: false };
  return { known: true, percent: Math.round((numerator / denominator) * 1000) / 10, of: denominator };
}
