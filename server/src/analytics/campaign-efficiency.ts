/**
 * What a campaign cost per unit of what it got.
 *
 * CPM and CPE are the two figures a brand judges a deal by, and both are
 * ratios — which means the interesting cases are all the ones where the
 * denominator is missing, disputed or zero. A brand shown "CPM ₹0" for a
 * campaign whose posts have not been measured yet will conclude it performed
 * infinitely well, which is the opposite of what the data says.
 *
 * So every figure here is nullable, and null travels with a reason.
 *
 * Money is paise as bigint throughout. The ratios come out as paise too —
 * cost per thousand views is still money — and are computed as integers so a
 * float never touches a number a brand may put in a deck.
 */

export type EfficiencyInput = {
  /** Paise actually released to creators, not what was budgeted or funded. */
  spentMinor: bigint;
  views: bigint;
  /** Likes, comments, shares and saves added together. */
  engagements: bigint;
  /** How many posts contributed measurements. */
  measuredPosts: number;
  /** Posts that exist and have no outcome recorded yet. */
  unmeasuredPosts: number;
};

export type Efficiency = {
  spentMinor: bigint;
  views: bigint;
  engagements: bigint;
  /** Paise per thousand views. Null when nothing has been measured. */
  cpmMinor: bigint | null;
  /** Paise per engagement. Null when nothing has been measured. */
  cpeMinor: bigint | null;
  /** Why a figure is null, or how far to trust one that is not. */
  caveats: string[];
  /** Measured posts as a share of all posts, so partial coverage is visible. */
  coverage: { measured: number; total: number } | null;
};

/**
 * Rounds to the nearest paisa rather than truncating.
 *
 * A CPM is a headline figure a brand compares between creators, not an
 * amount anyone is charged, so nearest is more faithful than the deliberate
 * round-down used where money is actually moving.
 */
function perUnit(spentMinor: bigint, units: bigint, scale: bigint): bigint {
  const numerator = spentMinor * scale * 2n + units;
  return numerator / (units * 2n);
}

export function campaignEfficiency(input: EfficiencyInput): Efficiency {
  const caveats: string[] = [];
  const { spentMinor, views, engagements, measuredPosts, unmeasuredPosts } = input;

  const total = measuredPosts + unmeasuredPosts;
  const coverage = total > 0 ? { measured: measuredPosts, total } : null;

  if (measuredPosts === 0) {
    return {
      spentMinor,
      views,
      engagements,
      cpmMinor: null,
      cpeMinor: null,
      caveats: [
        total === 0
          ? 'Nothing has been published on this campaign yet.'
          : `None of the ${total} posts has a performance snapshot yet, so cost per view cannot be worked out.`,
      ],
      coverage,
    };
  }

  if (unmeasuredPosts > 0) {
    caveats.push(
      `${measuredPosts} of ${total} posts have been measured. The figures below cover those only.`,
    );
  }

  if (spentMinor === 0n) {
    // Not an error — seeding campaigns pay in product. But a CPM of zero on a
    // campaign that cost nothing is arithmetic, not performance.
    caveats.push('No money was released on this campaign, so the cost per view is zero by arithmetic rather than by performance.');
  }

  const cpmMinor = views > 0n ? perUnit(spentMinor, views, 1000n) : null;
  if (views === 0n) {
    caveats.push('The measured posts recorded no views, so cost per thousand views cannot be worked out.');
  }

  const cpeMinor = engagements > 0n ? perUnit(spentMinor, engagements, 1n) : null;
  if (engagements === 0n) {
    caveats.push('The measured posts recorded no likes, comments, shares or saves, so cost per engagement cannot be worked out.');
  }

  return { spentMinor, views, engagements, cpmMinor, cpeMinor, caveats, coverage };
}

/**
 * Adds engagement the way a brand means it.
 *
 * Clicks are deliberately excluded: they measure a link, not the audience's
 * response to the content, and a campaign with a tracking link would
 * otherwise look several times more engaging than the same campaign without
 * one.
 */
export function engagementsOf(o: {
  likes: bigint;
  comments: bigint;
  shares: bigint;
  saves: bigint;
}): bigint {
  return o.likes + o.comments + o.shares + o.saves;
}
