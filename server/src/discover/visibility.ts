/**
 * What a stranger may see of a creator's profile row.
 *
 * Discovery returned `{ ...creatorProfile }` in four places. A Prisma `include`
 * with no `select` fetches the whole row, so those spreads published every rate
 * the creator had set, every per-platform follower count, their demographics,
 * and `totalEarnings` — which no public path returns anywhere, under any
 * setting.
 *
 * Meanwhile `UsersService.findPublicProfile` was carefully honouring
 * `showAudienceSize` and `showRates` on the profile screen. The same numbers
 * came back from the search results the brand clicked through from.
 *
 * `PrivacyPreference.discoverable` decides whether a creator appears at all and
 * is enforced in the queries. These two decide what a row says once it does.
 *
 * Omitted rather than zeroed, as on the profile screen: a zero is a statement
 * about the account, and a caller cannot tell it apart from a refusal.
 */

import { Prisma } from '@prisma/client';

/** Set by the creator; shown only if they have not turned rates off. */
const RATE_FIELDS = new Set([
  'ratePerPost',
  'ratePerStory',
  'ratePerReel',
  'ratePerVideo',
  'minimumBudget',
]);

/**
 * Audience size, in all the forms it takes.
 *
 * Dropping `totalFollowers` alone would be theatre: the per-platform counts say
 * the same thing, `verifiedFollowers` says it with evidence, and `audienceData`
 * carries demographics. `avgEngagement` is a rate over that audience.
 */
const AUDIENCE_FIELDS = new Set([
  'totalFollowers',
  'avgEngagement',
  'verifiedFollowers',
  'instagramFollowers',
  'tiktokFollowers',
  'youtubeSubscribers',
  'twitterFollowers',
  'followerProofUrl',
  'audienceData',
]);

/**
 * Not governed by any flag, because no flag grants it. There is no setting a
 * creator can turn on that publishes what they have earned, so the answer to
 * anyone who is not them is no.
 */
const NEVER_PUBLIC = new Set(['totalEarnings']);

export type VisibilityFlags = {
  showRates?: boolean | null;
  showAudienceSize?: boolean | null;
} | null | undefined;

/**
 * Absent means default, and the default is to show.
 *
 * A `PrivacyPreference` row exists only once someone has changed a setting, so
 * reading its absence as "hide" would blank every existing creator the moment
 * this shipped.
 */
export function flagsOf(flags: VisibilityFlags) {
  return {
    showRates: flags?.showRates ?? true,
    showAudienceSize: flags?.showAudienceSize ?? true,
  };
}

type WithUser = { user?: { privacy?: VisibilityFlags } & Record<string, unknown> };

/**
 * Prune one creator profile row for a stranger.
 *
 * Reads the flags off `row.user.privacy` — selected in the same query as the
 * row, so the decision cannot be made against a stale or forgotten second read
 * — and drops `privacy` from the output, since it is the platform's working
 * note rather than anything a caller asked for.
 */
export function visibleCreator<T extends Record<string, any>>(row: T): Partial<T> {
  const { showRates, showAudienceSize } = flagsOf((row as WithUser).user?.privacy);

  const visible: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (NEVER_PUBLIC.has(key)) continue;
    if (!showRates && RATE_FIELDS.has(key)) continue;
    if (!showAudienceSize && AUDIENCE_FIELDS.has(key)) continue;
    visible[key] = value;
  }

  const user = (row as WithUser).user;
  if (user) {
    const { privacy: _privacy, socialAccounts, ...rest } = user as Record<string, any>;
    visible.user = {
      ...rest,
      /*
       * A connected account's snapshots are follower counts with the provider's
       * name on them — the strongest audience figures on the row. That the
       * account is connected is not itself audience size, so the account stays
       * and the numbers go.
       */
      ...(socialAccounts === undefined
        ? {}
        : {
            socialAccounts: showAudienceSize
              ? socialAccounts
              : socialAccounts.map(({ snapshots: _snapshots, ...account }: any) => account),
          }),
    };
  }

  return visible as Partial<T>;
}

/** `true` when this row's owner lets strangers see how big their audience is. */
export function showsAudience(row: WithUser): boolean {
  return flagsOf(row.user?.privacy).showAudienceSize;
}

/**
 * The `select` every discovery query needs so the decision above can be made.
 * Spread into the `user` select rather than restated, so a new call site cannot
 * quietly omit it and fall back to showing everything.
 */
export const PRIVACY_SELECT = {
  privacy: { select: { showRates: true, showAudienceSize: true } },
} as const;

/**
 * Creators who have not turned discovery off.
 *
 * The null branch is the default: a row exists only once someone has changed a
 * setting, so its absence has to mean discoverable.
 */
export const DISCOVERABLE: Prisma.UserWhereInput = {
  OR: [{ privacy: { is: null } }, { privacy: { discoverable: true } }],
};

/**
 * Creators who let strangers see how big their audience is — the query-side
 * form of `showsAudience`, for the boards that rank by exactly that.
 *
 * Absent still means default, and the default is to show: this must not read as
 * "only creators who have never saved a preference", which would drop everyone
 * who ever touched the settings screen.
 */
export const SHOWS_AUDIENCE: Prisma.UserWhereInput = {
  OR: [{ privacy: { is: null } }, { privacy: { showAudienceSize: true } }],
};

/**
 * The same, for what a creator charges.
 *
 * `RATE_FIELDS` above decides whether a rate is printed. This decides whether a
 * rate may be *searched on*, which is the half that was missing: omitting a
 * number from the response while still filtering rows by it makes the filter an
 * oracle. A brand can raise `maxRate` until a creator appears and has then read
 * the figure they chose not to publish, to whatever precision they care to
 * spend requests on. `minimumBudget` is in the same set and the same rule
 * applies to it.
 */
export const SHOWS_RATES: Prisma.UserWhereInput = {
  OR: [{ privacy: { is: null } }, { privacy: { showRates: true } }],
};
