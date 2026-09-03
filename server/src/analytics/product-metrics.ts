import { MIN_SAMPLES, median } from './reliability';

/**
 * Whether the marketplace is working.
 *
 * ── The gap this fills ─────────────────────────────────────────────────
 *
 * There is no PostHog, no Mixpanel, no product analytics of any kind. The
 * Prometheus metrics answer whether the server is alive, which is a different
 * question from whether anybody is getting a deal done.
 *
 * These are the three numbers a two-sided marketplace runs on, and all three
 * are already sitting in rows nobody has read together:
 *
 *   - **Fill rate** — a brand asked for eight creators. Did it get eight?
 *     This is the promise. Everything else is decoration if it is low.
 *   - **Time to first match** — how long a brand waits between publishing and
 *     somebody credible saying yes. The number that predicts whether they
 *     come back.
 *   - **Activation** — of the people who signed up, how many did the thing
 *     the product exists for.
 *
 * ── Why not just install PostHog ───────────────────────────────────────
 *
 * A tracking script measures clicks. These questions are answered by the
 * database, which already holds every one of the events involved — a funded
 * escrow, an accepted application, a published campaign. Sending them to a
 * third party first and reading them back would add a dependency and a
 * sampling error to numbers we can compute exactly.
 *
 * ── The rules, same as everywhere else here ────────────────────────────
 *
 * Every rate is nullable and carries a reason. A fill rate of "0%" over no
 * campaigns is a lie about a product nobody has used yet, and it is the kind
 * of lie that gets put in a deck.
 */

export type Rate = {
  /** 0–1, or null when there is nothing to divide. */
  value: number | null;
  /** The denominator, so a rate over three campaigns cannot pass as a trend. */
  of: number;
  reason: string | null;
};

export type Duration = {
  medianHours: number | null;
  samples: number;
  reason: string | null;
};

export type ProductMetrics = {
  fillRate: Rate;
  /** Campaigns that filled every slot, as a share of those that had a fair chance. */
  fullyFilled: Rate;
  timeToFirstMatch: Duration;
  brandActivation: Rate;
  creatorActivation: Rate;
  caveats: string[];
};

export type MetricsInput = {
  /**
   * One entry per campaign that has had a fair chance to fill.
   *
   * "Fair chance" is doing real work here. A campaign published this morning
   * has an honest fill rate of zero and it means nothing — including live
   * campaigns would make the headline number a function of how many were
   * launched this week. Only campaigns whose deadline has passed, or that
   * ended, are counted.
   */
  filled: { wanted: number; got: number }[];
  /** Campaigns excluded because they are still open. */
  stillOpen: number;
  /** Hours from publishing to the first accepted creator. */
  matchHours: number[];
  /** Published campaigns that have not matched anybody yet. */
  unmatched: number;
  brands: { signedUp: number; activated: number };
  creators: { signedUp: number; activated: number };
  /**
   * Whether the match clock started when the campaign was created rather than
   * when it went live.
   *
   * True today, and said out loud rather than left in a comment:
   * `Campaign.publishedAt` exists in the schema and nothing anywhere writes
   * it — verified against the development database, where 8 campaigns and 4
   * ACTIVE ones have zero non-null values between them. Filtering on it would
   * make every figure here structurally empty, which is the worst outcome: a
   * metric that can never fire looks identical to a marketplace with no
   * activity.
   */
  matchClockStartsAtCreation: boolean;
};

function rate(numerator: number, denominator: number, nothing: string): Rate {
  if (denominator === 0) return { value: null, of: 0, reason: nothing };
  return { value: Math.round((numerator / denominator) * 1000) / 1000, of: denominator, reason: null };
}

export function productMetrics(input: MetricsInput): ProductMetrics {
  const { filled, stillOpen, matchHours, unmatched, brands, creators } = input;
  const caveats: string[] = [];

  /**
   * Slots filled over slots asked for, across every campaign at once.
   *
   * Weighted by campaign size rather than averaging per-campaign percentages:
   * a campaign that wanted twenty and got two is a bigger failure than one that
   * wanted one and got none, and averaging the two rates would say the
   * opposite.
   *
   * `got` is capped at `wanted` so a campaign that over-filled cannot lift the
   * rate above 1 and hide another that under-filled.
   */
  const wanted = filled.reduce((sum, c) => sum + c.wanted, 0);
  const got = filled.reduce((sum, c) => sum + Math.min(c.got, c.wanted), 0);

  const fillRate = rate(got, wanted, 'No campaign has closed yet, so nothing has had a chance to fill.');
  const fullyFilled = rate(
    filled.filter((c) => c.got >= c.wanted).length,
    filled.length,
    'No campaign has closed yet.',
  );

  const timeToFirstMatch: Duration =
    matchHours.length >= MIN_SAMPLES
      ? { medianHours: Math.round(median(matchHours) * 10) / 10, samples: matchHours.length, reason: null }
      : {
          medianHours: null,
          samples: matchHours.length,
          reason:
            matchHours.length === 0
              ? 'No campaign has matched a creator yet.'
              : `Only ${matchHours.length} matched so far — too few to be typical.`,
        };

  /**
   * Activation is deliberately strict on both sides.
   *
   * A brand that created a campaign has not activated; a brand that *funded*
   * one has, because that is the moment it committed money and the moment the
   * product either works or does not. A creator who applied has not activated;
   * a creator who was accepted has, because applying is effort with no outcome
   * and counting it would let the number rise while nobody got paid.
   *
   * Both definitions make the figure look worse than a generous one would.
   * That is the point: this exists to be acted on, not shown to anybody.
   */
  const brandActivation = rate(brands.activated, brands.signedUp, 'No brands have signed up yet.');
  const creatorActivation = rate(creators.activated, creators.signedUp, 'No creators have signed up yet.');

  if (stillOpen > 0) {
    caveats.push(
      `${stillOpen} campaign${stillOpen === 1 ? ' is' : 's are'} still open and not counted — ` +
        'a campaign published this week has an honest fill rate of zero and it means nothing.',
    );
  }

  if (unmatched > 0 && matchHours.length > 0) {
    caveats.push(
      `${unmatched} published campaign${unmatched === 1 ? ' has' : 's have'} matched nobody at all. ` +
        'Those are absent from the median rather than counted as slow, so the figure below is ' +
        'the wait for campaigns that worked.',
    );
  }

  /**
   * The clock's start, stated whenever it is not the publish moment.
   *
   * A wait measured from creation includes however long the brief sat in
   * draft, so the figure reads worse than the truth. That is the safe
   * direction — but only if somebody is told, because otherwise it is read as
   * how slow the marketplace is.
   */
  if (input.matchClockStartsAtCreation && matchHours.length > 0) {
    caveats.push(
      'The wait is measured from when the campaign was created, not when it went live — ' +
        'nothing records a publish time yet, so a brief that sat in draft counts that time too.',
    );
  }

  if (filled.length > 0 && filled.length < 10) {
    caveats.push(
      `The fill rate is over ${filled.length} campaign${filled.length === 1 ? '' : 's'}. ` +
        'That is a fact about those campaigns, not a rate.',
    );
  }

  return { fillRate, fullyFilled, timeToFirstMatch, brandActivation, creatorActivation, caveats };
}
