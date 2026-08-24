/**
 * The web build's push module. It registers nothing, on purpose.
 *
 * ── Why this file exists at all ────────────────────────────────────────
 *
 * `push.ts` imports `expo-notifications` at the top level, and `_layout.tsx`
 * imports `push.ts` — so simply loading the app's root layout evaluated the
 * native notifications module. Expo Router renders that layout on the server
 * for web, where there is no `localStorage`, and the module's own
 * initialisation reads it:
 *
 *   [expo-notifications] Error reading persisted server registration info:
 *   TypeError: localStorage.getItem is not a function
 *
 * Twice on every page load, before any component ran.
 *
 * ── Why a platform file rather than a guard inside push.ts ─────────────
 *
 * A `Platform.OS === 'web'` check inside a function is too late: the failure
 * happens when the module is *evaluated*, not when anything is called. Metro
 * resolves `.web.ts` ahead of `.ts` for the web platform, so this file means
 * `expo-notifications` is never reached there — rather than reached and then
 * asked to behave.
 *
 * Polyfilling `localStorage` would have silenced the message while leaving a
 * native module running against a fake store, and catching the error would have
 * hidden whatever else that module later complains about. Neither is a fix.
 *
 * Native is untouched: iOS and Android continue to resolve `push.ts`.
 */

/** Kept identical to the native module so callers need no platform branch. */
export type PushRegistration =
  | { ok: true; token: string }
  | { ok: false; reason: string; fixable: 'owner' | 'user' | 'unknown' };

/**
 * Answers the same shape the native one does, with a truthful reason.
 *
 * Deliberately not `ok: true`. A browser tab has no push token, and reporting
 * a registration that did not happen is how a user ends up believing they will
 * be told about a deal and hearing nothing.
 */
export async function registerForPush(): Promise<PushRegistration> {
  return {
    ok: false,
    reason: 'Push notifications are only available in the Instilify app, not the web version.',
    fixable: 'unknown',
  };
}

/**
 * Nothing to configure.
 *
 * The native version sets how a notification behaves while the app is open.
 * There are no notifications here to behave.
 */
export function configureForegroundBehaviour(): void {}
