/**
 * What actually ships.
 *
 * The audit counted 57 of 92 screens containing `notReady` — features that
 * look finished, navigate like finished features, and then apologise when you
 * touch them. That is worse than not shipping them: a user cannot tell which
 * parts of the product are real, so they stop trusting the parts that are.
 *
 * `notReady` remains the right answer for a single control inside a working
 * screen. This is for the other case — a whole feature with no backend at all.
 * Those are gated here rather than deleted, so the work is not lost and the
 * flag is the single place that decides what a build contains.
 *
 * A feature turns on when its backend exists and is tested. Not before.
 */

export type Feature =
  | 'integrations'
  | 'taxCentre'
  | 'ai'
  | 'leaderboard'
  | 'achievements'
  | 'creatorWrapped'
  | 'competitorAnalysis'
  | 'hashtagResearch'
  | 'growthTracker'
  | 'socialAnalytics'
  | 'audienceDemographics'
  | 'revenueAnalytics'
  | 'contentPerformance'
  | 'campaignAnalytics'
  | 'globalSearch'
  | 'contentReviewQueue'
  | 'referrals'
  | 'securityLog'
  | 'activityFeed'
  | 'dealTracker'
  | 'brandDirectory'
  | 'savedContent'
  | 'mockMilestones'
  | 'mockReviews'
  | 'mockProposals'
  | 'mockCrm'
  | 'contractCreate'
  | 'invoiceCreate'
  | 'crmContacts'
  | 'bioLink'
  | 'contentScheduler'
  | 'mediaKitEditor'
  | 'collabFinder'
  | 'rateCard'
  | 'subscriptions'
  | 'paymentMethods'
  | 'reporting'
  | 'organizations'
  | 'calendarFeature'
  | 'contentLibrary'
  | 'portfolioFeature'
  | 'aiAssistant';

/**
 * Everything here is off because none of it has a server behind it.
 *
 * Verified against the server modules, not assumed: there is no integrations
 * module, no tax engine, no AI module, and no analytics ingestion. Turning any
 * of these on today would render invented numbers.
 */
const ENABLED: Record<Feature, boolean> = {
  integrations: false,
  taxCentre: false,
  ai: false,
  leaderboard: false,
  achievements: false,
  creatorWrapped: false,
  competitorAnalysis: false,
  hashtagResearch: false,
  growthTracker: false,
  socialAnalytics: false,
  /**
   * Audience demographics — gender split, age bands, top cities.
   *
   * Every number on that screen is written into the file: 62% female, 38% aged
   * 18–24, Mumbai 22%. Instilify does not connect to Instagram or YouTube, so
   * there is no source for any of it — and a brand deciding a ₹1 lakh spend on
   * invented demographics is the most expensive lie the product could tell.
   * `CreatorProfile.audienceData` exists in the schema with nothing writing it.
   */
  audienceDemographics: false,
  // Every one of these renders invented figures. `socialAnalytics` was already
  // false while the screens it describes shipped anyway, which is the exact
  // gap this flag exists to close.
  revenueAnalytics: false,
  contentPerformance: false,
  campaignAnalytics: false,
  globalSearch: false,
  contentReviewQueue: false,
  referrals: false,
  securityLog: false,
  activityFeed: false,
  dealTracker: false,
  brandDirectory: false,
  savedContent: false,
  // These three are worse than merely fake: real equivalents now exist
  // (`milestone`, `leave-review` / `creator-detail`), so leaving them
  // reachable shows a user hardcoded work and hardcoded reviews next to their
  // real ones.
  mockMilestones: false,
  mockReviews: false,
  mockProposals: false,
  mockCrm: false,
  contractCreate: false,
  invoiceCreate: false,
  crmContacts: false,
  bioLink: false,
  contentScheduler: false,
  mediaKitEditor: false,
  collabFinder: false,
  rateCard: false,
  subscriptions: false,
  paymentMethods: false,
  reporting: false,
  organizations: false,
  calendarFeature: false,
  contentLibrary: false,
  portfolioFeature: false,
  aiAssistant: false,
};

/** Why each one is off, shown to the user rather than hidden in a comment. */
export const FEATURE_REASONS: Record<Feature, string> = {
  integrations: 'No integrations are connected yet, so there is nothing here to configure.',
  taxCentre: 'Tax handling needs an accountant and a tax engine before it can be trusted.',
  ai: 'No AI backend exists. Rather than generate plausible-looking output, this is off.',
  leaderboard: 'Rankings need enough completed campaigns to be meaningful.',
  achievements: 'Badges need real milestones behind them to mean anything.',
  creatorWrapped: 'This needs a full year of real activity to summarise.',
  competitorAnalysis: 'This needs social data the platform does not collect.',
  hashtagResearch: 'This needs a social data source that is not connected.',
  growthTracker: 'This needs social analytics ingestion, which does not exist.',
  socialAnalytics: 'Social platform data is not ingested yet.',
  audienceDemographics:
    'Instilify does not connect to Instagram or YouTube, so there is no source for a gender split or a city breakdown. Inventing them would be handing you fabricated evidence for a spending decision.',
  revenueAnalytics: 'Revenue reporting needs completed campaigns to report on. The Financial Centre shows what is real.',
  contentPerformance: 'Post performance needs social data the platform does not collect.',
  campaignAnalytics: 'Campaign reporting is not computed yet. The deal timeline shows what actually happened.',
  dealTracker: 'Your live deals are on the campaign screen; this duplicate was never wired up.',
  globalSearch:
    'Search across campaigns, creators and invoices needs a search endpoint that does not exist yet. Discover and the campaign marketplace both search real data.',
  contentReviewQueue:
    'A cross-campaign review queue needs an endpoint that does not exist yet. Approving work happens per milestone, against real submissions.',
  referrals:
    'Referrals need a backend that issues codes, tracks who joined and pays a bonus. None of it exists — there is no referral model, no endpoint and no API method.',
  securityLog:
    'A per-account security log needs an endpoint that records sign-ins, devices and IP addresses. AuditLog exists server-side for money and deal events, but nothing exposes a user-facing session history yet.',
  activityFeed:
    'A single feed of everything that has happened needs an endpoint that does not exist yet. The deal timeline shows the same events per deal, from real audit rows.',
  brandDirectory: 'Brand profiles are not built yet.',
  savedContent: 'Saved Creators is the real version of this.',
  mockMilestones: 'Open a campaign and use its milestones — this older screen showed placeholder work.',
  mockReviews: 'Reviews live on a creator profile now, built from completed deals.',
  mockProposals: 'Offers replaced this. Negotiate from the application instead.',
  mockCrm: 'Saved Creators is the real version of this, built from campaigns you actually completed.',
  contractCreate:
    'Drafting a contract in the app is not built. A contract is only worth signing if signing means something, and e-signature does not exist yet — the wizard here saved nothing.',
  invoiceCreate:
    'Invoicing is not built. An invoice marked PAID here would be bookkeeping only, with no money behind it, which is the wrong thing to show on a platform that actually moves money.',
  crmContacts:
    'Outreach templates need a contact system and a sending path, neither of which exists.',
  bioLink:
    'A link-in-bio page is a different product. Your public creator card is the shareable page that exists.',
  contentScheduler:
    'Scheduling posts needs a connection to Instagram or YouTube, which the platform does not have.',
  mediaKitEditor:
    'The media-kit editor composed claims nobody checked. Your public creator card is built from deals that actually settled.',
  collabFinder:
    'Creator-to-creator collaboration is not built. Discover finds creators for campaigns.',
  rateCard:
    'Packaged rate cards are not built. Your rate appears on your public card, and every deal is negotiated.',
  subscriptions:
    'There are no paid plans. Instilify takes a percentage of completed deals, and nothing else.',
  paymentMethods:
    'Stored payment methods are not built. Each escrow is funded through checkout at the time.',
  reporting:
    'Reporting needs completed campaigns to report on. The Financial Centre and the deal timeline show what is real.',
  organizations:
    'Group conversations need teams, which are not built. One-to-one chat works.',
  calendarFeature:
    'A calendar needs scheduled work to show. Milestone due dates live on the milestone itself.',
  contentLibrary:
    'A unified library is not built. Deliverables live on their milestone, where the dispute process can find them.',
  portfolioFeature:
    'Portfolio items are not built. Your public creator card shows work you chose to feature from completed campaigns.',
  aiAssistant:
    'There is no AI behind this. It would produce convincing text with nothing checking it, on a platform where a wrong number costs somebody money.',
};

export function isEnabled(feature: Feature): boolean {
  return ENABLED[feature];
}

/** The honest list, for the final audit and for anyone reading the roadmap. */
export function disabledFeatures(): Feature[] {
  return (Object.keys(ENABLED) as Feature[]).filter((f) => !ENABLED[f]);
}
