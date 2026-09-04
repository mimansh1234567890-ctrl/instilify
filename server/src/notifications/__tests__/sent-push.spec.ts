import { NotificationType } from '@prisma/client';

import { NotificationsService } from '../notifications.service';

/**
 * Whether the push actually went.
 *
 * `Notification.sentPush` existed as a column and nothing wrote it, so every
 * notification ever created read `false` and "did they get told?" had no
 * answer. It answers now, and the answer has to be narrow: Expo *accepted*
 * this one for delivery. Not that a phone lit up, which nobody can know from
 * a server.
 *
 * The case that matters is the error ticket. `sendPushNotificationsAsync`
 * resolves happily while handing back `{ status: 'error' }` — an unregistered
 * device, a token from another project, a message too large — so recording a
 * send on "the call did not throw" would mark exactly the undelivered ones as
 * delivered.
 */
describe('recording that the push went', () => {
  const NOTIFICATION = { id: 'n-1' };
  const TOKEN = 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]';

  function build(opts: {
    ticket?: unknown;
    sendThrows?: boolean;
    pushToken?: string | null;
    preferences?: Record<string, boolean> | null;
  } = {}) {
    const update = jest.fn().mockResolvedValue({});
    const prisma = {
      notification: {
        create: jest.fn().mockResolvedValue(NOTIFICATION),
        count: jest.fn().mockResolvedValue(3),
        update,
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({
          pushToken: opts.pushToken === undefined ? TOKEN : opts.pushToken,
        }),
      },
      notificationPreference: {
        findUnique: jest.fn().mockResolvedValue(opts.preferences ?? null),
      },
    };
    const config = { get: jest.fn().mockReturnValue(undefined) };
    const service = new NotificationsService(prisma as never, config as never);

    const send = jest.fn().mockImplementation(() => {
      if (opts.sendThrows) return Promise.reject(new Error('network down'));
      return Promise.resolve([opts.ticket ?? { status: 'ok', id: 'ticket-1' }]);
    });
    // The SDK instance the constructor built; replacing its one method keeps
    // the real `Expo.isExpoPushToken` check in play.
    (service as unknown as { expo: { sendPushNotificationsAsync: unknown } }).expo = {
      sendPushNotificationsAsync: send,
    };

    return { service, prisma, update, send };
  }

  const create = (service: NotificationsService) =>
    service.create('user-1', NotificationType.MILESTONE, 'Approved', 'Your work was approved');

  it('marks it sent when Expo accepts the ticket', async () => {
    const { service, update } = build();
    await create(service);

    expect(update).toHaveBeenCalledWith({ where: { id: 'n-1' }, data: { sentPush: true } });
  });

  it('does not mark it sent on an error ticket', async () => {
    // The whole point. This resolves rather than throwing, so "it did not
    // throw" would have recorded a delivery that never happened.
    const { service, update } = build({
      ticket: { status: 'error', message: 'DeviceNotRegistered', details: { error: 'DeviceNotRegistered' } },
    });
    await create(service);

    expect(update).not.toHaveBeenCalled();
  });

  it('does not mark it sent when the call throws', async () => {
    const { service, update } = build({ sendThrows: true });
    await create(service);

    expect(update).not.toHaveBeenCalled();
  });

  it('does not mark it sent when there is no token to send to', async () => {
    const { service, update, send } = build({ pushToken: null });
    await create(service);

    expect(send).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('does not mark it sent when the category is turned off', async () => {
    // The in-app record is still written — a preference governs the
    // interruption, never the history — but nothing was pushed, so nothing is
    // recorded as pushed.
    const { service, update, send } = build({
      preferences: {
        pushCampaign: true, pushApplication: true, pushMessage: true,
        pushContract: true, pushReview: true, pushMilestone: false, pushSystem: true,
      },
    });
    const notification = await create(service);

    expect(notification).toEqual(NOTIFICATION);
    expect(send).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('still pushes money even with every switch off', async () => {
    // PAYMENT and ESCROW have no column, so there is nothing to turn off.
    const { service, update } = build({
      preferences: {
        pushCampaign: false, pushApplication: false, pushMessage: false,
        pushContract: false, pushReview: false, pushMilestone: false, pushSystem: false,
      },
    });
    await service.create('user-1', NotificationType.ESCROW, 'Released', 'Money is on its way');

    expect(update).toHaveBeenCalledWith({ where: { id: 'n-1' }, data: { sentPush: true } });
  });
});
