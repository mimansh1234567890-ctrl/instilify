import { dealLinkFor } from '../../server/src/notifications/deal-link';
import { routeFor } from '../notificationRoute';
import type { Notification } from '@/constants/mockData';

/**
 * The email link and the push destination are the same screen, or they are a bug.
 *
 * There are two answers to "where does this notification go": `routeFor` in the
 * app, which the in-app tap uses, and `dealLinkFor` on the server, which builds
 * the button in the email. They were written from each other and their ordering
 * is load-bearing — a milestone notification also carries its campaign, an
 * escrow notification also carries its application — so the rule is not
 * "contains the right id" but "picks the same one, in the same order".
 *
 * `deal-link.ts` said this file existed and guarded that. It did not: the
 * comment and the commit message both described a test nobody had written, so
 * the two tables were free to drift and the first anyone would learn of it is a
 * creator tapping an email and landing on the wrong screen.
 *
 * Imported rather than read as text on purpose. A regex over two source files
 * tests that they look alike; calling both tests that they decide alike, which
 * is the only property that matters.
 */

/** The server speaks in paths; the app speaks in pathname plus params. */
function serverRoute(data: Record<string, unknown>) {
  const link = dealLinkFor(data);
  if (!link) return null;
  const [pathname, query] = link.path.split('?');
  const params: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(query ?? '')) params[k] = v;
  return { pathname, params };
}

function appRoute(data: Record<string, unknown>) {
  const route = routeFor({ data } as unknown as Notification);
  if (!route) return null;
  return { pathname: route.pathname, params: route.params ?? {} };
}

/** Every combination of the five ids the two tables branch on. */
const IDS = ['applicationId', 'campaignId', 'milestoneId', 'escrowId', 'reviewId'] as const;

function combinations(): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (let mask = 0; mask < 1 << IDS.length; mask++) {
    const data: Record<string, unknown> = {};
    IDS.forEach((id, i) => {
      if (mask & (1 << i)) data[id] = `${id}-1`;
    });
    out.push(data);
  }
  return out;
}

describe('the email button and the in-app tap', () => {
  it('agree on every combination of ids a notification can carry', () => {
    const disagreements = combinations()
      .map((data) => ({ data, server: serverRoute(data), app: appRoute(data) }))
      .filter((r) => JSON.stringify(r.server) !== JSON.stringify(r.app));

    expect(disagreements).toEqual([]);
  });

  it('covers all 32 combinations, so the matrix cannot quietly shrink', () => {
    expect(combinations()).toHaveLength(32);
  });

  it('sends a milestone notification to the work, not to its campaign', () => {
    // The specific precedence that is easiest to lose: the more specific id
    // wins even though the campaign is right there beside it.
    const data = { milestoneId: 'm1', campaignId: 'c1' };
    expect(serverRoute(data)).toEqual({
      pathname: '/milestone',
      params: { milestoneId: 'm1', campaignId: 'c1' },
    });
    expect(appRoute(data)).toEqual(serverRoute(data));
  });

  it('sends an escrow notification to the campaign, not to the settled offer', () => {
    // "Your payment is secured" carries an applicationId too, and the price is
    // no longer the thing to look at.
    const data = { applicationId: 'a1', escrowId: 'e1', campaignId: 'c1' };
    expect(serverRoute(data)?.pathname).toBe('/campaign-detail');
    expect(appRoute(data)).toEqual(serverRoute(data));
  });

  it('gives an announcement no button rather than inventing a destination', () => {
    expect(serverRoute({})).toBeNull();
    expect(appRoute({})).toBeNull();
  });
});
