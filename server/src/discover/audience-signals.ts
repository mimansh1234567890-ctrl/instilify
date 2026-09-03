/**
 * What the follower history actually shows, and what it cannot.
 *
 * ── Why this is not an "audience quality score" ────────────────────────
 *
 * The brief asked for one: a number identifying fake followers from
 * engagement rates. `AudienceSnapshot` stores followers, following,
 * mediaCount and totalViews — no likes, no comments — so an engagement rate
 * across someone's audience cannot be computed from it.
 *
 * `ContentOutcome` does hold likes, comments, shares and saves, and an
 * earlier draft of this comment wrongly said nothing in the codebase
 * collected them. But those are per-post figures for content delivered
 * through Instilify: a handful of sponsored posts, chosen by the creator to
 * run here, is not a sample anyone can characterise a whole audience from.
 * Dividing one by a follower count and calling the result authenticity would
 * be a number with almost nothing behind it, shown to a brand deciding who
 * to pay.
 *
 * That is the exact thing this product keeps removing. So this reports what
 * two snapshots genuinely say and names what it cannot see, and the caller
 * is expected to show both.
 *
 * A jump in followers is the one signal that survives having no engagement
 * data: bought followers arrive in a batch, and a batch is visible in a
 * count over time. It is evidence a person can weigh, not a verdict — real
 * accounts spike too, when a post travels.
 */

export type Snapshot = {
  followers: number;
  following: number;
  mediaCount: number;
  fetchedAt: Date;
  /** Only PLATFORM_API means a platform said so. */
  source: string;
};

const PLATFORM = 'PLATFORM_API';

/** A day's worth of milliseconds, as the growth rates below are per day. */
const DAY = 86_400_000;

export type Spike = {
  from: number;
  to: number;
  gained: number;
  /** Percent of the earlier count, rounded to one place. */
  percent: number;
  overDays: number;
  at: Date;
};

export type AudienceSignals = {
  /** Null when there is no platform-verified history to read. */
  latestFollowers: number | null;
  /** How many verified snapshots the window below is built from. */
  snapshots: number;
  windowDays: number | null;
  /** Net change across the window, which can be negative. */
  netChange: number | null;
  spikes: Spike[];
  /** Following ÷ followers, when both are known and followers is not zero. */
  followRatio: number | null;
  /** What this cannot tell anyone, in words meant to be shown. */
  limits: string[];
};

/**
 * The threshold a jump has to clear to be worth showing.
 *
 * Twenty percent in a day. Chosen to be loud rather than clever: a lower bar
 * would flag every creator whose post travelled, and a list of false alarms
 * is read as noise and then ignored, which is worse than not having it.
 */
export const SPIKE_PERCENT = 20;

/** The gap two snapshots must be within for a jump to be attributable to one event. */
export const SPIKE_MAX_DAYS = 2;

/**
 * Only what a platform said.
 *
 * A creator-reported figure is not evidence about a creator's own audience,
 * and mixing the two would let anyone flatten their own history by typing a
 * number.
 */
function verified(snapshots: Snapshot[]): Snapshot[] {
  return snapshots
    .filter((s) => s.source === PLATFORM)
    .slice()
    .sort((a, b) => a.fetchedAt.getTime() - b.fetchedAt.getTime());
}

export function audienceSignals(snapshots: Snapshot[]): AudienceSignals {
  const rows = verified(snapshots);

  const limits = [
    'Follower history only. Engagement is recorded per sponsored post, not across this account’s audience, so authenticity cannot be assessed from it.',
  ];

  if (rows.length === 0) {
    return {
      latestFollowers: null,
      snapshots: 0,
      windowDays: null,
      netChange: null,
      spikes: [],
      followRatio: null,
      limits: [
        ...limits,
        'No platform-verified history for this account, so nothing below is measured.',
      ],
    };
  }

  const first = rows[0];
  const last = rows[rows.length - 1];
  const windowMs = last.fetchedAt.getTime() - first.fetchedAt.getTime();

  const spikes: Spike[] = [];
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1];
    const b = rows[i];
    const gained = b.followers - a.followers;
    if (gained <= 0 || a.followers <= 0) continue;

    const overMs = b.fetchedAt.getTime() - a.fetchedAt.getTime();
    const overDays = overMs / DAY;
    // A jump spread over a fortnight is growth, not an event.
    if (overDays > SPIKE_MAX_DAYS) continue;

    const percent = (gained / a.followers) * 100;
    if (percent < SPIKE_PERCENT) continue;

    spikes.push({
      from: a.followers,
      to: b.followers,
      gained,
      percent: Math.round(percent * 10) / 10,
      overDays: Math.round(overDays * 10) / 10,
      at: b.fetchedAt,
    });
  }

  if (rows.length === 1) {
    limits.push('Only one snapshot, so no change over time can be shown.');
  }

  return {
    latestFollowers: last.followers,
    snapshots: rows.length,
    windowDays: rows.length > 1 ? Math.round((windowMs / DAY) * 10) / 10 : null,
    netChange: rows.length > 1 ? last.followers - first.followers : null,
    spikes,
    followRatio:
      last.followers > 0 ? Math.round((last.following / last.followers) * 100) / 100 : null,
    limits,
  };
}

/**
 * One line for a brand, or null when there is nothing to say.
 *
 * Null rather than "looks fine": silence is honest where a reassurance would
 * not be, and this function has no basis for reassurance.
 */
export function spikeNote(signals: AudienceSignals): string | null {
  if (signals.spikes.length === 0) return null;
  const worst = signals.spikes.reduce((a, b) => (b.percent > a.percent ? b : a));
  const when = worst.at.toISOString().slice(0, 10);
  const over =
    worst.overDays <= 1 ? 'in a day' : `over ${worst.overDays} days`;
  return `Followers rose ${worst.percent}% ${over} on ${when}, from ${worst.from.toLocaleString('en-IN')} to ${worst.to.toLocaleString('en-IN')}. Worth asking about; real posts travel too.`;
}
