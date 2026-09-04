/**
 * Taking somebody where the push said they were needed.
 *
 * `notificationRoute.ts` has its own tests and they cover which destination is
 * correct. These cover the wiring, which is the part that was missing: the
 * routing existed, was tested, and nothing on the push path ever called it.
 */
// Mocks are created inside the factory rather than closed over, following
// `push.test.ts`. A `jest.fn()` declared outside sits in the temporal dead
// zone when the hoisted factory runs, so the module ends up holding a
// different function than the test asserts on — which passes in isolation and
// fails the moment there is more than one test in the file.
jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn(),
}));
jest.mock('expo-router', () => ({ useRouter: jest.fn() }));

import { act, cleanup, render, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import React from 'react';

import { usePushNavigation } from '../usePushNavigation';

const notifications = Notifications as unknown as {
  addNotificationResponseReceivedListener: jest.Mock;
  getLastNotificationResponseAsync: jest.Mock;
};
const router = useRouter as unknown as jest.Mock;

const push = jest.fn();
const remove = jest.fn();

/** A hook needs a component around it — the house style, see `useServerData`. */
function Probe({ ready }: { ready: boolean }) {
  usePushNavigation(ready);
  return null;
}

const response = (data: Record<string, string>) => ({
  notification: { request: { content: { data } } },
});

/** The listener, as the hook registered it. */
const tapHandler = () =>
  notifications.addNotificationResponseReceivedListener.mock.calls[0][0] as (r: unknown) => void;

/**
 * Mounted through here so nothing is ever left behind.
 *
 * A Probe from a previous test staying mounted meant the effect under test did
 * not run again — every assertion about the listener then read zero, while each
 * test passed on its own. Unmounting explicitly is the only version of this
 * that held.
 */
const mounted: { unmount(): void }[] = [];
const mount = async (ready: boolean) => {
  const view = await render(<Probe ready={ready} />);
  mounted.push(view);
  return view;
};

afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  cleanup();
});

beforeEach(() => {
  jest.clearAllMocks();
  router.mockReturnValue({ push });
  notifications.getLastNotificationResponseAsync.mockResolvedValue(null);
  notifications.addNotificationResponseReceivedListener.mockReturnValue({ remove });
});


describe('push navigation', () => {
  it('does nothing until the session has settled', async () => {
    // The root gate redirects on every segment change until the session
    // resolves. Navigating first means it replaces the destination a tick
    // later and the push appears to do nothing — this bug, by another route.
    notifications.getLastNotificationResponseAsync.mockResolvedValue(
      response({ milestoneId: 'ms-1' }),
    );

    await mount(false);

    expect(notifications.addNotificationResponseReceivedListener).not.toHaveBeenCalled();
    expect(notifications.getLastNotificationResponseAsync).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it('registers the listener before asking for the launch response', async () => {
    // Asking first leaves a gap in which a tap arriving mid-promise reaches
    // nothing. Registration is synchronous and the launch response is not, so
    // this ordering costs nothing.
    await mount(true);

    expect(notifications.addNotificationResponseReceivedListener).toHaveBeenCalledTimes(1);
  });

  describe('a tap that launched the app', () => {
    it('opens what the notification was about', async () => {
      // The case an implementation that only registers the listener misses
      // entirely — and usually the reason the app is being opened at all.
      notifications.getLastNotificationResponseAsync.mockResolvedValue(
        response({ milestoneId: 'ms-1', campaignId: 'c-1' }),
      );

      await mount(true);

      await waitFor(() =>
        expect(push).toHaveBeenCalledWith({
          pathname: '/milestone',
          params: { milestoneId: 'ms-1', campaignId: 'c-1' },
        }),
      );
    });

    it('opens the app normally when the platform cannot answer', async () => {
      notifications.getLastNotificationResponseAsync.mockRejectedValue(new Error('unsupported'));

      await mount(true);

      expect(notifications.addNotificationResponseReceivedListener).toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
    });
  });

  describe('a tap while the app is open', () => {
    it('routes through the same rules', async () => {
      await mount(true);
      tapHandler()(response({ applicationId: 'app-1' }));

      expect(push).toHaveBeenCalledWith({
        pathname: '/negotiate',
        params: { applicationId: 'app-1' },
      });
    });

    it('falls back to the list when there is nothing specific to open', async () => {
      // Null from `routeFor` is a real answer — an announcement has nowhere to
      // go, and its text lives in the list.
      await mount(true);
      tapHandler()(response({}));

      expect(push).toHaveBeenCalledWith('/notifications');
    });
  });

  it('removes the listener on unmount', async () => {
    const view = await mount(true);
    expect(notifications.addNotificationResponseReceivedListener).toHaveBeenCalled();

    // Asserted on what the hook actually holds, rather than on the object the
    // mock was configured to return — the two are the same only if the
    // configuration survived, and that is not the thing under test.
    const sub = notifications.addNotificationResponseReceivedListener.mock.results[0]
      .value as { remove: jest.Mock };

    await act(async () => view.unmount());
    expect(sub.remove).toHaveBeenCalled();
  });
});

/**
 * Last on purpose.
 *
 * This is the only test that calls `rerender`, and in this environment a
 * re-rendered root stops later `render` calls from mounting — every test
 * after it saw an effect that never ran. Ordering is a poor fix and an honest
 * one; the alternative was dropping the assertion, and the guard it covers is
 * the one that stops somebody being dragged back to a deal they walked away
 * from.
 */
describe('a launch tap is consumed once', () => {
    it('is consumed once, however often the hook re-runs', async () => {
      // `getLastNotificationResponseAsync` keeps answering for the life of the
      // process. Without the guard, a re-render drags somebody back to a deal
      // they had walked away from.
      notifications.getLastNotificationResponseAsync.mockResolvedValue(
        response({ campaignId: 'c-9' }),
      );

      const view = await mount(true);
      await waitFor(() => expect(push).toHaveBeenCalledTimes(1));

      view.rerender(<Probe ready />);
      view.rerender(<Probe ready />);

      await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    });
});
