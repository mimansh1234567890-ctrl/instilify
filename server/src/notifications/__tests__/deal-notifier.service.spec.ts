import { NotificationType } from '@prisma/client';

import { DealNotifier } from '../deal-notifier.service';

/**
 * The two rules that keep notifications from being either noise or a hazard:
 * the same event does not fire twice, and a failed notification never takes
 * down the thing it was announcing.
 */

function makeNotifier(opts: { duplicate?: unknown; createThrows?: boolean; recipient?: { email: string; name: string } | null } = {}) {
  const prisma = {
    notification: { findFirst: jest.fn().mockResolvedValue(opts.duplicate ?? null) },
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
  return {
    notifier: new DealNotifier(prisma as never, notifications as never, email as never),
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
