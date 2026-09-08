/**
 * The badge catalogue, and the measurements badges are judged against.
 *
 * This lives beside the service rather than in `prisma/seed.ts` for one
 * reason: a criteria key that does not match a stat key makes a badge
 * silently unearnable — `checkAndAward` reads `stats[key]`, gets `undefined`,
 * and disqualifies the badge forever. Nothing throws and nothing logs. Typing
 * the criteria against `BadgeStatKey` turns that into a compile error, and
 * `badge-catalogue.spec.ts` checks the service still returns exactly these
 * keys at runtime.
 */

/** Every measurement `collectBadgeStats` produces. */
export type BadgeStatKey =
  | 'completedCampaigns'
  | 'reviews'
  | 'earnings'
  | 'followers'
  | 'trustScore'
  /**
   * Converted referrals this account is party to, on **either** side.
   *
   * One stat rather than two because the badge it feeds is the same badge for
   * both people: whoever vouched, and whoever was vouched for, have between
   * them produced one deal that actually settled. Splitting it would need two
   * badges to express what is one fact, and the catalogue's criteria are ANDed
   * — there is no way to say "either of these" with a single entry.
   */
  | 'referralConversions';

export const BADGE_STAT_KEYS: readonly BadgeStatKey[] = [
  'completedCampaigns',
  'reviews',
  'earnings',
  'followers',
  'trustScore',
  'referralConversions',
];

/**
 * The one badge that changes a search result, named once.
 *
 * Awarding it also sets `CreatorProfile.verifiedPro`, and a name matched by
 * string literal in two files is a rename away from a badge that is granted and
 * never ranks.
 */
export const VERIFIED_PRO = 'Verified Pro';

export interface BadgeDefinition {
  name: string;
  description: string;
  category: string;
  /** Every threshold must be met. `earnings` counts released escrows, not rupees. */
  criteria: Partial<Record<BadgeStatKey, number>>;
}

export const BADGE_CATALOGUE: readonly BadgeDefinition[] = [
  { name: 'First Campaign', description: 'Complete your first campaign.', category: 'campaigns', criteria: { completedCampaigns: 1 } },
  { name: 'Ten Campaigns', description: 'Complete ten campaigns.', category: 'campaigns', criteria: { completedCampaigns: 10 } },
  { name: 'Fifty Campaigns', description: 'Complete fifty campaigns.', category: 'campaigns', criteria: { completedCampaigns: 50 } },
  { name: 'First Payout', description: 'Have your first escrow released.', category: 'earnings', criteria: { earnings: 1 } },
  { name: 'Ten Payouts', description: 'Have ten escrows released.', category: 'earnings', criteria: { earnings: 10 } },
  { name: 'First Review', description: 'Receive your first review.', category: 'reviews', criteria: { reviews: 1 } },
  { name: 'Well Reviewed', description: 'Receive twenty-five reviews.', category: 'reviews', criteria: { reviews: 25 } },
  { name: 'Ten Thousand Strong', description: 'Reach 10,000 followers across connected accounts.', category: 'audience', criteria: { followers: 10000 } },
  { name: 'Hundred Thousand Strong', description: 'Reach 100,000 followers across connected accounts.', category: 'audience', criteria: { followers: 100000 } },
  { name: 'Trusted Creator', description: 'Reach a trust score of 80.', category: 'trust', criteria: { trustScore: 80 } },
  /**
   * The referral loop's reward, and the only badge that changes where somebody
   * appears in a search.
   *
   * Earned by an invitation that ended in a **settled deal**, never by the
   * invitation itself. That is the whole point: a badge granted at sign-up
   * would be farmable with an email address, and it would rank the farmer above
   * a creator who has delivered. Requiring the referred party to complete a
   * funded escrow means the cheapest way to earn it is to bring somebody who
   * really works.
   *
   * Both sides earn it, because both are needed for that to happen.
   */
  { name: VERIFIED_PRO, description: 'An invitation of yours ended in a completed, paid deal — or somebody\'s invitation of you did.', category: 'trust', criteria: { referralConversions: 1 } },
];
