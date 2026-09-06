/**
 * Where a deal email's button should take somebody.
 *
 * ── What was missing ───────────────────────────────────────────────────
 *
 * `DealNotifier` sends an email for every deal event, and `EmailService`
 * renders its call-to-action only `if (actionUrl)`. Nothing anywhere set one:
 * across offers, webhooks, cancellations and contracts there are a dozen
 * `notify({...})` call sites and not one passes `actionUrl`.
 *
 * So every deal email went out saying "your work was approved" and gave the
 * reader nowhere to go. The button was not broken — it was never rendered.
 *
 * ── Derived, not passed ────────────────────────────────────────────────
 *
 * The obvious fix is to add `actionUrl` at each of those dozen call sites, and
 * it is the wrong one: a thirteenth event would arrive without a link and
 * nobody would notice, which is exactly how this happened.
 *
 * The ids are already on the notification — `applicationId`, `campaignId`,
 * `milestoneId`, `escrowId`, `reviewId` — because the in-app routing needs
 * them. So the link is derived from the same data, once, and a new event
 * carrying ids gets a working button without anybody remembering to add one.
 *
 * ── Kept in step with the app ──────────────────────────────────────────
 *
 * The order below mirrors `lib/notificationRoute.ts` exactly, and it has to:
 * the email link and the push destination should be the same screen, and two
 * definitions of "where does this notification go" would drift within a month.
 * `lib/__tests__/dealLinkParity.test.ts` reads both files and fails when they
 * disagree.
 */

export type DealLink = { path: string; label: string };

const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.length > 0 ? v : undefined;

/**
 * The path, or null when there is nothing specific to open.
 *
 * Null is a real answer — an announcement has no object behind it — and the
 * caller renders the email without a button rather than inventing a
 * destination.
 */
export function dealLinkFor(data: Record<string, unknown> | undefined): DealLink | null {
  const d = data ?? {};
  const applicationId = str(d.applicationId);
  const campaignId = str(d.campaignId);
  const milestoneId = str(d.milestoneId);
  const escrowId = str(d.escrowId);
  const reviewId = str(d.reviewId);

  // Most specific first: a milestone notification carries its campaign too,
  // and landing on the campaign would be a worse answer than the work.
  if (milestoneId) {
    return {
      path: `/milestone?milestoneId=${milestoneId}${campaignId ? `&campaignId=${campaignId}` : ''}`,
      label: 'Open the work',
    };
  }

  // A review is about the reader, not the deal it came from.
  if (reviewId) return { path: '/reviews', label: 'Read the review' };

  // Except once money is involved: an escrow notification carries an
  // applicationId too, and "your payment is secured" belongs on the campaign
  // rather than on a settled price.
  if (applicationId && !escrowId) {
    return { path: `/negotiate?applicationId=${applicationId}`, label: 'Open the offer' };
  }

  if (campaignId) return { path: `/campaign-detail?id=${campaignId}`, label: 'Open the campaign' };

  return null;
}

/**
 * The absolute link, for an email client that has no notion of an app route.
 *
 * Built against the *site*, not the API. `PUBLIC_URL` is where the server
 * answers; this has to be the domain the app claims in its associated-domains
 * and intent filters, so a tap opens Instilify rather than a web page that
 * does not exist.
 *
 * Not added to `env.validation.ts`, deliberately: that file is another agent's
 * in-flight work at the time of writing. It should be validated there when
 * their change lands — until then a missing value degrades to the production
 * domain rather than to localhost, so an email never ships a link to a machine
 * nobody can reach.
 */
export function absoluteDealLink(
  data: Record<string, unknown> | undefined,
  base: string | undefined,
): DealLink | null {
  const link = dealLinkFor(data);
  if (!link) return null;

  const root = (base ?? 'https://instilify.com').replace(/\/+$/, '');
  return { ...link, path: `${root}${link.path}` };
}
