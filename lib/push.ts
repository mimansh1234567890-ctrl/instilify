import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { api } from './api';

/**
 * Registering this device to receive push notifications.
 *
 * The server half has been finished for a while: `NotificationsService.create`
 * sends through `expo-server-sdk` whenever the user has a `pushToken`, and
 * `PUT /users/me/push-token` stores one. Nothing ever called it, because the
 * app had no notifications dependency and no registration code — so every deal
 * event reached the in-app list and the inbox, and a phone that was not open
 * stayed silent.
 *
 * **This has never been verified on a device, and it cannot be from here.**
 * Two things have to be true first and neither is code: the project needs an
 * EAS project id (`eas init`), because `getExpoPushTokenAsync` refuses without
 * one, and it needs a development build, because Expo Go dropped remote push
 * support. Until then this function will return a `reason` saying exactly that
 * rather than failing silently — which is the whole point of returning a
 * result instead of a boolean.
 */

export type PushRegistration =
  | { ok: true; token: string }
  | { ok: false; reason: string; fixable: 'owner' | 'user' | 'unknown' };

/**
 * Android needs a channel before anything will arrive, and creating it late
 * means the first notification is the one that gets dropped.
 */
async function ensureAndroidChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Deal updates',
    importance: Notifications.AndroidImportance.DEFAULT,
    vibrationPattern: [0, 250, 250, 250],
  });
}

/** The EAS project id, which `getExpoPushTokenAsync` requires. */
function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? (Constants as any)?.easConfig?.projectId;
}

export async function registerForPush(): Promise<PushRegistration> {
  // A simulator cannot receive a push, and asking anyway produces a confusing
  // error rather than a useful one.
  if (!Device.isDevice) {
    return { ok: false, reason: 'Push notifications only work on a real device, not a simulator.', fixable: 'unknown' };
  }

  const id = projectId();
  if (!id) {
    // The current state of this project. Named precisely so the first device
    // test does not turn into a hunt.
    return {
      ok: false,
      reason: 'This build has no EAS project id, so a push token cannot be issued. Run `eas init`.',
      fixable: 'owner',
    };
  }

  try {
    await ensureAndroidChannel();

    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    // Only ask if we have not been refused already — re-prompting a user who
    // said no is how an app gets its notifications permanently disabled.
    if (status !== 'granted' && existing.canAskAgain) {
      status = (await Notifications.requestPermissionsAsync()).status;
    }
    if (status !== 'granted') {
      return { ok: false, reason: 'Notifications are turned off for Instilify in your phone settings.', fixable: 'user' };
    }

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id });
    if (!token) {
      return { ok: false, reason: 'The push service did not return a token.', fixable: 'unknown' };
    }

    // The server stores it against the user; every deal notification checks for
    // it before sending.
    await api.updatePushToken(token);
    return { ok: true, token };
  } catch (err) {
    // Surfaced rather than swallowed. A registration that fails quietly is
    // indistinguishable from one that works and delivers nothing, and that is
    // the state this feature was already in.
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'Could not register for notifications.',
      fixable: 'unknown',
    };
  }
}

/**
 * How a notification behaves when it arrives while the app is open.
 *
 * Set once, at module load, because Expo requires it before any notification
 * is received rather than at the moment one is.
 */
export function configureForegroundBehaviour() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: true,
    }),
  });
}
