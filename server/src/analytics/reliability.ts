/**
 * What it is like to work with somebody.
 *
 * ── The question this exists to answer ─────────────────────────────────
 *
 * A brand deciding between two creators can see follower counts, a rate card
 * and a star rating. None of those answers the thing that actually decides
 * whether a campaign is painful: do they reply, do they deliver when they said,
 * and how many rounds does it take.
 *
 * The platform has been recording the answer all along and never asked it.
 * `Offer.createdAt` and `Offer.respondedAt` are both written. So are
 * `Milestone.dueDate`, `Milestone.submittedAt` and `Milestone.revisionCount`.
 * Nothing read them together.
 *
 * This is also the only kind of figure here a competitor cannot copy: it is
 * made of settled work between two parties on this platform, and it does not
 * exist anywhere else.
 *
 * ── The rules ─────────────────────────────────────────────────────────
 *
 * Every figure is nullable, and null travels with a plain-English reason —
 * the convention `campaign-efficiency.ts` set, for the same reason. A creator
 * shown "replies in 0h" because they have never had an offer would look
 * outstanding, which is the opposite of what the data says.
 *
 * Medians, never means. One holiday, one hospital stay or one disastrous
 * client turns a mean into a description of that week rather than of a person.
 *
 * And a floor under the sample size. Two deals cannot establish a habit, and
 * publishing a figure from them puts a number on a new creator that they then
 * have to live down. Below the floor the figures are null and the count is
 * stated, which is the honest reading: not "unreliable", just "not known yet".
 */

/** Below this, a figure describes an incident rather than a habit. */
export const MIN_SAMPLES = 3;

const HOUR_MS = 3_600_000;

export type ReliabilityInput = {
  /**
   * Milliseconds between an offer arriving and this person answering it.
   *
   * Only offers they received and actually answered. An offer someone else
   * made and this person ignored says something too, but it says it about a
   * deal that never happened, and mixing the two would let a creator improve
   * their reply time by never replying.
   */
  replyMs: number[];
  /**
   * One entry per milestone that has both a deadline and a submission, as
   * milliseconds early (positive) or late (negative).
   */
  deliveryMs: number[];
  /** Revision rounds on each completed milestone. */
  revisions: number[];
  /** Milestones delivered but with no deadline recorded, so not judgeable. */
  milestonesWithoutDeadline: number;
};

export type Figure<T> = {
  value: T | null;
  /** How many settled records this is made of. */
  samples: number;
  /** Present exactly when `value` is null. */
  reason: string | null;
};

export type Reliability = {
  /** Typical hours to answer an offer, to one decimal. */
  replyHours: Figure<number>;
  /** Share of deadlines met, 0–1. */
  onTimeRate: Figure<number>;
  /** Typical revision rounds per milestone. */
  revisions: Figure<number>;
  /** Things worth knowing about the figures above, in plain English. */
  caveats: string[];
};

/**
 * The middle value, averaging the two middle ones on an even count.
 *
 * Sorted numerically and not with the default comparator, which sorts
 * `[9, 80, 700]` as `[700, 80, 9]` — a bug that would have made every creator
 * with a three-figure hour count look like their fastest day.
 */
export function median(values: number[]): number {
  if (values.length === 0) throw new RangeError('median of nothing');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  return sorted.length % 2 === 1
    ? sorted[Math.floor(mid)]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** A figure that is null because there is not enough of it yet. */
function tooFew<T>(samples: number, what: string): Figure<T> {
  return {
    value: null,
    samples,
    reason:
      samples === 0
        ? `No ${what} yet.`
        : `Only ${samples} ${samples === 1 ? 'record' : 'records'} so far — too few to be typical.`,
  };
}

export function reliabilityFrom(input: ReliabilityInput): Reliability {
  const { replyMs, deliveryMs, revisions, milestonesWithoutDeadline } = input;
  const caveats: string[] = [];

  const replyHours: Figure<number> =
    replyMs.length >= MIN_SAMPLES
      ? {
          // One decimal: the difference between 2.4h and 2.37h is not
          // something the underlying data can support a claim about.
          value: Math.round((median(replyMs) / HOUR_MS) * 10) / 10,
          samples: replyMs.length,
          reason: null,
        }
      : tooFew(replyMs.length, 'answered offers');

  const onTimeRate: Figure<number> =
    deliveryMs.length >= MIN_SAMPLES
      ? {
          // On the deadline counts as on time. A submission timestamped to the
          // same millisecond as the due date is met, not missed.
          value:
            Math.round((deliveryMs.filter((ms) => ms >= 0).length / deliveryMs.length) * 100) / 100,
          samples: deliveryMs.length,
          reason: null,
        }
      : tooFew(deliveryMs.length, 'milestones with a deadline');

  const revisionFigure: Figure<number> =
    revisions.length >= MIN_SAMPLES
      ? { value: median(revisions), samples: revisions.length, reason: null }
      : tooFew(revisions.length, 'completed milestones');

  /**
   * Said out loud rather than silently narrowing the denominator.
   *
   * An on-time rate computed over the four milestones that had deadlines,
   * while eleven others had none, is a true statement about a quarter of the
   * work presented as a statement about all of it.
   */
  if (milestonesWithoutDeadline > 0 && deliveryMs.length >= MIN_SAMPLES) {
    caveats.push(
      `${milestonesWithoutDeadline} more ${
        milestonesWithoutDeadline === 1 ? 'milestone had' : 'milestones had'
      } no deadline set, so ${
        milestonesWithoutDeadline === 1 ? 'it is' : 'they are'
      } not counted here.`,
    );
  }

  if (milestonesWithoutDeadline > 0 && deliveryMs.length < MIN_SAMPLES) {
    caveats.push(
      'Deadlines are optional on a milestone, and most of this work was agreed without one.',
    );
  }

  return { replyHours, onTimeRate, revisions: revisionFigure, caveats };
}
