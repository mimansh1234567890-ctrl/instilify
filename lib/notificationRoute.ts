import type { Notification } from '@/constants/mockData';

/**
 * Where a notification should take you.
 *
 * Every notification opened `/modal` and repeated its own text back — being
 * told "a brand wants to work with you" and then handed a close button. The
 * server has always attached the ids (`applicationId`, `campaignId`,
 * `milestoneId`, `escrowId`); the client dropped them on the way in, so there
 * was nothing to route on even if the screen had wanted to.
 *
 * Kept as a pure function of the notification so it can be tested without
 * mounting anything — the routing is the part that was wrong, not the pixels.
 *
 * The order matters: the most specific id wins, because a milestone
 * notification also carries the campaign it belongs to and landing on the
 * campaign would be a worse answer than landing on the work.
 */

export type Route = { pathname: string; params?: Record<string, string> };

const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.length > 0 ? v : undefined;

export function routeFor(n: Notification): Route | null {
  const d = n.data ?? {};
  const applicationId = str(d.applicationId);
  const campaignId = str(d.campaignId);
  const milestoneId = str(d.milestoneId);
  const escrowId = str(d.escrowId);
  const reviewId = str(d.reviewId);

  if (milestoneId) {
    return { pathname: '/milestone', params: { milestoneId, ...(campaignId && { campaignId }) } };
  }

  /**
   * A review is about the reader, not about the deal it came from.
   *
   * These notifications carry a `campaignId` too, so without this they fell
   * through to the campaign — answering "somebody rated you" with the brief
   * you worked from. The review is the thing to read, and to reply to.
   */
  if (reviewId) {
    return { pathname: '/reviews' };
  }

  /**
   * An application id means there is a negotiation to open.
   *
   * Except once the money is involved — an escrow notification carries an
   * applicationId too, and "your payment is secured" should land on the
   * campaign where the work is, not on a settled price.
   */
  if (applicationId && !escrowId) {
    return { pathname: '/negotiate', params: { applicationId } };
  }

  if (campaignId) {
    return { pathname: '/campaign-detail', params: { id: campaignId } };
  }

  // Nothing to open. The caller falls back to showing the text, which is what
  // every notification used to do.
  return null;
}
