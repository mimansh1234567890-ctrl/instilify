/**
 * What was withheld, and why — kept as a record, read by nothing.
 *
 * ── The state of this file ─────────────────────────────────────────────
 *
 * No screen reads it. Every `FeatureGate` was removed once the endpoints
 * behind those screens were shown to answer, and `components/FeatureGate.tsx`
 * now has no consumers either. What remains is the reasoning, which is worth
 * keeping: the reasons are the argument, and they are the part that would
 * otherwise be relearned the hard way.
 *
 * It stays honest only if entries are corrected when they stop being true,
 * and six of the eight had stopped. `ai` and `aiAssistant` said no AI backend
 * existed while `POST /chat/ai` and `server/src/chat/ai-assistant.service.ts`
 * were both live; `hashtagResearch` said the data source was not connected
 * while `GET /discover/hashtags/:hashtag` answered; `socialAnalytics` said
 * nothing was ingested while `SocialSyncService` was writing snapshots that
 * the growth endpoint reads; `creatorWrapped` and `dealTracker` were behind
 * working endpoints too.
 *
 * The drift was not an oversight — features.test.ts asserted four of those
 * were off, on the same premise, and so locked the record to a state the
 * codebase had left. A test that pins a claim has to be revisited when the
 * claim is what changed.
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
 * Availability as of the last time each was checked against the server.
 *
 * "Available" here means the endpoint exists and answers — not that the
 * feature is good, and not that it has data. `socialAnalytics` is the clearest
 * case of the difference: the ingestion is built and scheduled, and it returns
 * nothing at all until a creator has connected an account through OAuth,
 * which needs platform app credentials this deployment may not have.
 */
const ENABLED: Record<Feature, boolean> = {
  ai: true,
  aiAssistant: true,
  creatorWrapped: true,
  dealTracker: true,
  hashtagResearch: true,
  organizations: true,
  socialAnalytics: true,
  /**
   * Available as of 9 Sep 2026, with one caveat worth reading.
   *
   * `/account/subscription` answers: plans, seats, trials and cancellation are
   * built and enforced. **Nothing charges anybody** — every paid tier's price is
   * `null` because none has been published, and there is no provider call. A
   * tier is granted, not bought.
   *
   * So the screen is worth showing, and any copy on it must not promise a
   * payment step that does not exist.
   */
  subscriptions: true,
};

/** Why each one stands where it does. */
export const FEATURE_REASONS: Record<Feature, string> = {
  ai: 'Available. Caption and contract drafting run against a live model endpoint; results are suggestions and are not checked by anything.',
  aiAssistant:
    'Available through POST /chat/ai. It was withheld because it would produce convincing text with nothing checking it, on a platform where a wrong number costs somebody money — that caution still applies to what it says.',
  creatorWrapped:
    'Available. Built from the counts the year actually produced, and shows nothing for a year with no completed deals.',
  dealTracker:
    'Available through /crm/deals. It duplicates what the campaign screen shows, which is why it was withheld rather than because it was broken.',
  hashtagResearch: 'Available through GET /discover/hashtags/:hashtag.',
  organizations:
    'Available. Left in this list so the reason is on record: it was off because nothing could create an organisation, so every team endpoint answered 400 to everybody.',
  socialAnalytics:
    'Ingestion is built and scheduled — SocialSyncService writes the snapshots the growth endpoint reads. It shows nothing until an account is connected, and connecting needs platform app credentials.',
  subscriptions:
    'Available. Plans, seats, trials and cancellation are built and enforced. Nothing charges anybody: no price has been published, so every paid tier reads “Pricing not announced yet” and a tier is granted rather than bought. The platform still earns from the percentage it takes on completed deals.',
};

export function isEnabled(feature: Feature): boolean {
  return ENABLED[feature];
}

/** The honest list, for the final audit and for anyone reading the roadmap. */
export function disabledFeatures(): Feature[] {
  return (Object.keys(ENABLED) as Feature[]).filter((f) => !ENABLED[f]);
}
