/**
 * What actually ships.
 *
 * A feature turns on when its backend exists and is tested. Not before.
 *
 * ── The state of this file ─────────────────────────────────────────────
 *
 * No screen reads it any more: every FeatureGate was removed once the
 * endpoints behind those screens were shown to answer. What remains is a
 * record of why each thing was withheld, which is worth keeping — the
 * reasons are the argument, and they are the part that would otherwise be
 * relearned the hard way.
 *
 * It stays honest only if entries are corrected when they stop being true.
 * `organizations` was false because nothing could create one; that is no
 * longer the case, and leaving it would have made this file a description of
 * a product that no longer exists.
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
  // Organisations can be created now, and everything behind them — team
  // membership, roles, the agency views — is wired and tested.
  organizations: true,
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
    'Available. Left in this list so the reason is on record: it was off because nothing could create an organisation, so every team endpoint answered 400 to everybody.',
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
