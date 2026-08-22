/**
 * What actually ships.
 *
 * A feature turns on when its backend exists and is tested. Not before.
 *
 * Screens whose endpoints return 200 with auth and 401 without have been
 * ungated (FeatureGate removed). Only screens with NO backend (404) or
 * a prerequisite not met (team → 400 Organization required) remain here.
 */

export type Feature =
  | 'ai'
  | 'aiAssistant'
  | 'creatorWrapped'
  | 'dealTracker'
  | 'hashtagResearch'
  | 'organizations'
  | 'socialAnalytics'
  | 'subscriptions';

/**
 * Everything here is off because none of it has a server behind it.
 * Verified with `npm run verify:screens` and curl — these endpoints return 404.
 */
const ENABLED: Record<Feature, boolean> = {
  ai: false,
  aiAssistant: false,
  creatorWrapped: false,
  dealTracker: false,
  hashtagResearch: false,
  organizations: false,
  socialAnalytics: false,
  subscriptions: false,
};

/** Why each one is off, shown to the user rather than hidden in a comment. */
export const FEATURE_REASONS: Record<Feature, string> = {
  ai: 'No AI backend exists. Rather than generate plausible-looking output, this is off.',
  aiAssistant:
    'There is no AI behind this. It would produce convincing text with nothing checking it, on a platform where a wrong number costs somebody money.',
  creatorWrapped: 'This needs a full year of real activity to summarise.',
  dealTracker: 'Your live deals are on the campaign screen; this duplicate was never wired up.',
  hashtagResearch: 'This needs a social data source that is not connected.',
  organizations:
    'Team management requires creating an organization first. The endpoint exists but returns 400 until an org is set up.',
  socialAnalytics: 'Social platform data is not ingested yet.',
  subscriptions:
    'There are no paid plans. Instilify takes a percentage of completed deals, and nothing else.',
};

export function isEnabled(feature: Feature): boolean {
  return ENABLED[feature];
}

/** The honest list, for the final audit and for anyone reading the roadmap. */
export function disabledFeatures(): Feature[] {
  return (Object.keys(ENABLED) as Feature[]).filter((f) => !ENABLED[f]);
}
