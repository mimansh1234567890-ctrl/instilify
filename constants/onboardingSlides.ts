import type { gradients, palette } from './theme';

export type OnboardingSlide = {
  icon: string;
  gradientKey: keyof typeof gradients;
  title: string;
  desc: string;
  accentKey: keyof typeof palette;
};

/**
 * The first four screens anybody sees, and the reason they sign up.
 *
 * Three of them promised things the product does not do. That matters more here
 * than anywhere else in the app: everything after this is judged against what
 * these slides said, and a brand that funds an escrow expecting an AI to have
 * matched them has been misled at the only moment they were paying attention.
 *
 * What each one claimed, and what is actually true:
 *
 *   "AI-Powered Creator Discovery ... intelligent matching engine"
 *     `lib/features.ts` says `ai: false`, with the reason "No AI backend
 *     exists." Discovery is real — search, filters, niche and audience — and it
 *     is not AI.
 *
 *   "Smart contracts ... funds release automatically on milestone completion"
 *     There are no smart contracts; escrow is a double-entry ledger in
 *     Postgres. And nothing releases automatically — a brand approves the
 *     milestone, which is the protection, not a limitation.
 *
 *   "updated in real-time"
 *     Analytics are read when the screen asks for them.
 *
 * The fourth was accurate and is unchanged.
 */
export const ONBOARDING_SLIDES: OnboardingSlide[] = [
  {
    // Not a sparkle. There is nothing generative behind this screen.
    icon: 'search',
    gradientKey: 'primary',
    title: 'Find the Right\nCreators Fast',
    desc: 'Search by niche, audience size and platform, then shortlist and invite — without scrolling through people who were never a fit.',
    accentKey: 'primary',
  },
  {
    icon: 'shield-checkmark',
    gradientKey: 'mint',
    title: 'Escrow-Protected\nPayments',
    desc: 'The brand funds the work up front and it is held safely. Money moves to the creator when the brand approves the milestone — every rupee tracked in a double-entry ledger.',
    accentKey: 'mint',
  },
  {
    icon: 'bar-chart',
    gradientKey: 'blush',
    title: 'See What Your\nCampaigns Did',
    desc: 'Spend, deliverables and creator performance in one place, so you know where the budget went before you plan the next one.',
    accentKey: 'pink',
  },
  {
    icon: 'chatbubbles',
    gradientKey: 'gold',
    title: 'Seamless\nCollaboration',
    desc: 'Built-in chat, contract management, and content approval — everything in one place.',
    accentKey: 'amber',
  },
];
