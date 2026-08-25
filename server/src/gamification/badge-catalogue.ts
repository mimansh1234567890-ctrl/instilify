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
  | 'trustScore';

export const BADGE_STAT_KEYS: readonly BadgeStatKey[] = [
  'completedCampaigns',
  'reviews',
  'earnings',
  'followers',
  'trustScore',
];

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
];
