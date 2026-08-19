/**
 * Where this site points.
 *
 * The site's only job is to explain the Instilify app and send people to it,
 * so every outbound link lives here rather than being scattered as `href="#"`
 * across the page — 14 of them were, including both store buttons.
 *
 * Flip `PUBLISHED` once the apps are live on the stores. Until then the store
 * buttons render as "coming soon" instead of pretending to be downloads that
 * lead nowhere.
 */
export const PUBLISHED = false;

/**
 * The canonical origin, used for OpenGraph URLs and the sitemap.
 *
 * Overridable so a preview deployment does not advertise production URLs as
 * its own canonical.
 */
export const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://instilify.com';

/** From app.json — ios.bundleIdentifier and android.package. */
const APP_ID = 'com.instilify.app';

export const store = {
  ios: `https://apps.apple.com/app/instilify/id0000000000`,
  android: `https://play.google.com/store/apps/details?id=${APP_ID}`,
};

export const contact = {
  support: 'mailto:support@instilify.com',
  sales: 'mailto:hello@instilify.com',
};

export const social = {
  x: 'https://x.com/instilify',
  instagram: 'https://instagram.com/instilify',
  linkedin: 'https://linkedin.com/company/instilify',
};

/**
 * Pages that do not exist yet. Rendering them as plain text rather than links
 * keeps the footer honest — a legal link that 404s is worse than no link,
 * and "Privacy Policy" in particular is one people actually click.
 */
export const comingSoon = [
  'Changelog',
  'About',
  'Careers',
  'Blog',
  'Privacy Policy',
  'Terms of Service',
  'Refund Policy',
] as const;

export function isComingSoon(label: string): boolean {
  return (comingSoon as readonly string[]).includes(label);
}

/**
 * Pre-launch interest goes to an inbox rather than a form posting nowhere.
 * A mailto is honest about what happens and needs no backend — swap it for a
 * real signup once there is somewhere to store the address.
 */
export const earlyAccessMail =
  'mailto:hello@instilify.com' +
  '?subject=' + encodeURIComponent('Early access to Instilify') +
  '&body=' + encodeURIComponent("Hi — I'd like to know when Instilify launches.\n\nI am a (creator / brand):\n");
