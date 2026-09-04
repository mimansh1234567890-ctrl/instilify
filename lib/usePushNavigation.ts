import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';

import { routeFor } from './notificationRoute';

/**
 * Taking somebody where the push said they were needed.
 *
 * ── What was missing ───────────────────────────────────────────────────
 *
 * `notificationRoute.ts` is careful work with its own test file: the most
 * specific id wins, a review notification lands on the review rather than the
 * campaign it came from, an escrow notification lands on the campaign rather
 * than a settled price. It was called from exactly one place — the in-app
 * notification list.
 *
 * No `addNotificationResponseReceivedListener` existed anywhere in the app. So
 * pushes were registered, sent, delivered and recorded, and tapping one opened
 * Instilify to wherever it happened to be. The routing existed, was tested,
 * and the surface that most needed it skipped it.
 *
 * ── The two ways a tap arrives, and why the second is the hard one ─────
 *
 * A tap while the app is running fires the listener. A tap that *launches* the
 * app does not — it is waiting in `getLastNotificationResponseAsync`, and an
 * implementation that only registers the listener works perfectly in testing
 * and does nothing for the case that matters, because a notification is
 * usually the reason the app is being opened at all.
 *
 * ── Why it waits ──────────────────────────────────────────────────────
 *
 * The root layout's gate redirects on every segment change until the session
 * has resolved: no user goes to `/login`, an incomplete profile to
 * `/profile-setup`, and a signed-in user sitting on a public route to
 * `/(tabs)`. Navigating to a deal before that settles means the gate replaces
 * it a tick later, and the push appears to do nothing — which is the bug this
 * file exists to fix, arriving by a different route.
 *
 * So the caller passes `ready`, and a launch tap is held until it is true.
 */
export function usePushNavigation(ready: boolean) {
  const router = useRouter();

  /**
   * A launch tap is consumed once.
   *
   * `getLastNotificationResponseAsync` keeps returning the same response for
   * the life of the process, so without this a re-render after `ready` flips
   * would navigate again — and a person who had walked away from the deal
   * would be dragged back to it.
   */
  const launchHandled = useRef(false);

  useEffect(() => {
    if (!ready) return;

    /** Shapes a push payload into what `routeFor` reads. */
    const go = (data: unknown) => {
      const route = routeFor({ data } as Parameters<typeof routeFor>[0]);
      /*
       * Null is a real answer, not a failure. A notification with no ids — an
       * announcement, say — has nowhere specific to go, and the notification
       * list is where its text lives.
       */
      router.push(route ? (route as never) : ('/notifications' as never));
    };

    let cancelled = false;

    /*
     * The listener goes on first, before the launch response is asked for.
     *
     * Asking first and registering after leaves a gap — short, but real — in
     * which a tap arriving while that promise is in flight reaches nothing.
     * Registration is synchronous and the launch response is not, so this
     * ordering is free.
     */
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      go(response.notification.request.content.data);
    });

    // And the tap that launched the app, if there was one.
    Promise.resolve(Notifications.getLastNotificationResponseAsync())
      .then((response) => {
        if (cancelled || launchHandled.current || !response) return;
        launchHandled.current = true;
        go(response.notification.request.content.data);
      })
      .catch(() => {
        // A platform that cannot answer this is one where the app simply
        // opens normally. Never a reason to fail a launch.
      });

    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [ready, router]);
}
