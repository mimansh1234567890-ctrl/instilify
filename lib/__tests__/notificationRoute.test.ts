import type { Notification } from '@/constants/mockData';

import { routeFor } from '../notificationRoute';

/**
 * Where a notification takes you.
 *
 * Every one of them opened a modal that repeated its own text and offered a
 * close button — so "a brand wants to work with you" had no route to the offer.
 * The ids were on the server payload the whole time; the client dropped them
 * in `fromServer`, so there was nothing to route on.
 *
 * Tested as a pure function because the routing is the part that was wrong.
 */
const note = (data?: Record<string, unknown>): Notification => ({
  id: 'n1',
  type: 'campaign',
  title: 'Something happened',
  body: '…',
  time: 'just now',
  read: false,
  data,
});

it('opens the negotiation for an invitation', () => {
  expect(routeFor(note({ applicationId: 'app-1' }))).toEqual({
    pathname: '/negotiate',
    params: { applicationId: 'app-1' },
  });
});

it('opens the work for a milestone, not the campaign around it', () => {
  // A milestone notification carries its campaign too; landing on the campaign
  // would be a worse answer than landing on the thing being asked for.
  expect(routeFor(note({ milestoneId: 'ms-1', campaignId: 'camp-1' }))).toEqual({
    pathname: '/milestone',
    params: { milestoneId: 'ms-1', campaignId: 'camp-1' },
  });
});

it('sends a payment notification to the campaign, not to a settled price', () => {
  // "Your payment is secured" carries an applicationId as well, and the
  // negotiation is over — the work is what matters now.
  expect(routeFor(note({ escrowId: 'esc-1', applicationId: 'app-1', campaignId: 'camp-1' }))).toEqual({
    pathname: '/campaign-detail',
    params: { id: 'camp-1' },
  });
});

it('opens the review, not the campaign it came from', () => {
  // A review notification carries the campaign as well, so before this it
  // answered "somebody rated you" by opening the brief you worked from.
  expect(routeFor(note({ reviewId: 'rev-1', campaignId: 'camp-1' }))).toEqual({
    pathname: '/reviews',
  });
});

it('falls back to the campaign when that is all there is', () => {
  expect(routeFor(note({ campaignId: 'camp-1' }))).toEqual({
    pathname: '/campaign-detail',
    params: { id: 'camp-1' },
  });
});

it('returns nothing when there is nothing to open', () => {
  // A system message is its own content; the caller shows the text.
  expect(routeFor(note())).toBeNull();
  expect(routeFor(note({}))).toBeNull();
});

it('ignores ids that are not usable strings', () => {
  // A malformed payload must not produce a route to nowhere.
  expect(routeFor(note({ applicationId: '' }))).toBeNull();
  expect(routeFor(note({ applicationId: 42 as unknown as string }))).toBeNull();
});
