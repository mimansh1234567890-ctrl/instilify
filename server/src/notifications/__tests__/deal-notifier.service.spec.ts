import { NotificationType } from '@prisma/client';

import { DealNotifier } from '../deal-notifier.service';

/**
 * The two rules that keep notifications from being either noise or a hazard:
 * the same event does not fire twice, and a failed notification never takes
 * down the thing it was announcing.
 */

function makeNotifier(opts: { duplicate?: unknown; createThrows?: boolean; recipient?: { email: string; name: string } | null } = {}) {
  const prisma = {
    notification: {
      findFirst: jest.fn().mockResolvedValue(opts.duplicate ?? null),
      update: jest.fn().mockResolvedValue({}),
    },
    campaign: { findUnique: jest.fn().mockResolvedValue({ brandId: 'brand-1' }) },
    campaignApplication: { findFirst: jest.fn().mockResolvedValue({ creatorId: 'creator-1' }) },
    user: {
      findUnique: jest
        .fn()
        .mockResolvedValue(opts.recipient === undefined ? { email: 'c@example.com', name: 'Creator' } : opts.recipient),
    },
  };
  const notifications = {
    create: jest.fn().mockImplementation(() => {
      if (opts.createThrows) return Promise.reject(new Error('expo token expired'));
      return Promise.resolve({ id: 'n1' });
    }),
  };
  const email = { sendDealEvent: jest.fn().mockResolvedValue(undefined) };
  // The link base an email's button is built against. Left undefined here so
  // the default applies, which is the production domain rather than localhost.
  const config = { get: jest.fn().mockReturnValue(undefined) };
  return {
    notifier: new DealNotifier(prisma as never, notifications as never, { fire: jest.fn().mockResolvedValue(0) } as never, email as never, config as never),
    prisma,
    notifications,
    email,
  };
}

const event = {
  userId: 'creator-1',
  key: 'milestone.approved:ms-1',
  type: NotificationType.MILESTONE,
  title: 'Your work was approved',
  body: 'Accepted.',
};

describe('deduplication', () => {
  it('sends when nothing like it landed recently', async () => {
    const { notifier, notifications } = makeNotifier();
    await notifier.notify(event);
    expect(notifications.create).toHaveBeenCalled();
  });

  it('stays quiet when the same event already fired', async () => {
    const { notifier, notifications } = makeNotifier({ duplicate: { id: 'n0' } });
    await notifier.notify(event);
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('matches on the event key, not the title', async () => {
    // Two different milestones share a title; collapsing them would silence a
    // notification the creator genuinely needs.
    const { notifier, prisma } = makeNotifier();
    await notifier.notify(event);
    expect(prisma.notification.findFirst.mock.calls[0][0].where.data).toEqual({
      path: ['key'],
      equals: 'milestone.approved:ms-1',
    });
  });

  it('carries the key through so the next check can see it', async () => {
    const { notifier, notifications } = makeNotifier();
    await notifier.notify(event);
    expect(notifications.create.mock.calls[0][4]).toMatchObject({ key: event.key });
  });

  it('scopes the window rather than deduplicating for ever', async () => {
    const { notifier, prisma } = makeNotifier();
    await notifier.notify(event);
    expect(prisma.notification.findFirst.mock.calls[0][0].where.createdAt.gte).toBeInstanceOf(Date);
  });
});

describe('a notification never breaks the deal it announces', () => {
  it('swallows a send failure instead of throwing', async () => {
    // Approving a milestone must not fail because a push token expired.
    const { notifier } = makeNotifier({ createThrows: true });
    await expect(notifier.notify(event)).resolves.toBeUndefined();
  });

  it('swallows a lookup failure too', async () => {
    const { notifier, prisma } = makeNotifier();
    prisma.notification.findFirst = jest.fn().mockRejectedValue(new Error('db down'));
    await expect(notifier.notify(event)).resolves.toBeUndefined();
  });
});

describe('finding who to tell', () => {
  it('tells the brand when the creator acted', async () => {
    const { notifier } = makeNotifier();
    await expect(notifier.counterpartyOf('camp-1', 'creator-1')).resolves.toBe('brand-1');
  });

  it('tells the creator on the deal when the brand acted', async () => {
    const { notifier } = makeNotifier();
    await expect(notifier.counterpartyOf('camp-1', 'brand-1')).resolves.toBe('creator-1');
  });

  it('returns nothing rather than guessing when the campaign is gone', async () => {
    const { notifier, prisma } = makeNotifier();
    prisma.campaign.findUnique = jest.fn().mockResolvedValue(null);
    await expect(notifier.counterpartyOf('camp-1', 'brand-1')).resolves.toBeNull();
  });
});

/**
 * Whether the announcement actually went.
 *
 * `Notification.sentEmail` existed as a column and nothing wrote it, so it read
 * `false` on every notification ever created. "Was this emailed?" is the first
 * question asked when somebody says they were never told about a release, and
 * it had no answer anywhere.
 */
describe('recording that the email went', () => {
  it('marks the notification emailed after a send that returned', async () => {
    const { notifier, prisma, email } = makeNotifier();
    await notifier.notify(event as never);

    expect(email.sendDealEvent).toHaveBeenCalled();
    expect(prisma.notification.update).toHaveBeenCalledWith({
      where: { id: 'n1' },
      data: { sentEmail: true },
    });
  });

  it('does not mark it emailed when there is no address to send to', async () => {
    const { notifier, prisma, email } = makeNotifier({ recipient: null });
    await notifier.notify(event as never);

    expect(email.sendDealEvent).not.toHaveBeenCalled();
    expect(prisma.notification.update).not.toHaveBeenCalled();
  });

  it('does not mark it emailed when the send is refused', async () => {
    // The catch in `notify` swallows this deliberately — the deal matters more
    // than announcing it — so nothing else would notice a false record here.
    const { notifier, prisma, email } = makeNotifier();
    email.sendDealEvent.mockRejectedValueOnce(new Error('mailbox full'));

    await notifier.notify(event as never);

    expect(prisma.notification.update).not.toHaveBeenCalled();
  });
});

/**
 * The button in a deal email.
 *
 * `EmailService` renders its call-to-action only `if (actionUrl)`, and across
 * offers, webhooks, cancellations and contracts not one `notify({...})` call
 * site set one — so every deal email went out saying what happened and giving
 * the reader nowhere to go. The button was never broken; it was never
 * rendered.
 *
 * Adding it at each of those dozen call sites would leave the thirteenth
 * without a link and nobody would notice, which is how this happened. So it is
 * derived from the ids the notification already carries, and these assert that
 * derivation through the notifier rather than around it.
 */
describe('the link a deal email carries', () => {
  const withData = (data: Record<string, unknown>) => ({ ...event, data });

  const linkFrom = (email: { sendDealEvent: jest.Mock }) =>
    email.sendDealEvent.mock.calls[0][1] as { actionUrl?: string; actionLabel?: string };

  it('points at the work when a milestone is named', async () => {
    // Most specific wins: a milestone notification carries its campaign too,
    // and landing on the campaign is a worse answer than the work.
    const { notifier, email } = makeNotifier();
    await notifier.notify(withData({ milestoneId: 'ms-1', campaignId: 'c-1' }) as never);

    expect(linkFrom(email).actionUrl).toBe(
      'https://instilify.com/milestone?milestoneId=ms-1&campaignId=c-1',
    );
    expect(linkFrom(email).actionLabel).toBe('Open the work');
  });

  it('points at the campaign once money is involved', async () => {
    // An escrow notification carries an applicationId too, and "your payment
    // is secured" belongs on the campaign rather than on a settled price.
    const { notifier, email } = makeNotifier();
    await notifier.notify(
      withData({ applicationId: 'app-1', escrowId: 'e-1', campaignId: 'c-1' }) as never,
    );

    expect(linkFrom(email).actionUrl).toBe('https://instilify.com/campaign-detail?id=c-1');
  });

  it('points at the offer when there is a negotiation', async () => {
    const { notifier, email } = makeNotifier();
    await notifier.notify(withData({ applicationId: 'app-1' }) as never);

    expect(linkFrom(email).actionUrl).toBe('https://instilify.com/negotiate?applicationId=app-1');
  });

  it('sends no button when there is nothing to open', async () => {
    // An announcement has no object behind it, and inventing a destination is
    // worse than an email that simply says what happened.
    const { notifier, email } = makeNotifier();
    await notifier.notify(event as never);

    expect(linkFrom(email).actionUrl).toBeUndefined();
    expect(email.sendDealEvent).toHaveBeenCalled();
  });

  it('lets a caller override the derived link', async () => {
    // The derivation is a default, not a rule. An event that knows better
    // still wins.
    const { notifier, email } = makeNotifier();
    await notifier.notify({
      ...withData({ campaignId: 'c-1' }),
      actionUrl: 'https://instilify.com/somewhere-else',
      actionLabel: 'Somewhere else',
    } as never);

    expect(linkFrom(email).actionUrl).toBe('https://instilify.com/somewhere-else');
    expect(linkFrom(email).actionLabel).toBe('Somewhere else');
  });
});
