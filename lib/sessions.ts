import type { AuthSession } from './api';

/**
 * How a signed-in device is described to a person.
 *
 * ── The rule this file exists to hold ──────────────────────────────────
 *
 * Only what the server actually sent. The screen this replaced listed three
 * devices, a browser, and a failed login from Hyderabad — every one of them a
 * literal. On a page whose whole job is telling someone whether their account
 * is safe, an invented device is worse than a blank: they act on it, and the
 * action is revoking the wrong session or ignoring a real one.
 *
 * So there is deliberately no user-agent parsing here. Turning
 * "Mozilla/5.0 (iPhone…)" into "iPhone" is a guess dressed as a fact, and the
 * server already has a `device` field for when it knows.
 */

/** What to show for a session, with nothing filled in. */
export function describeSession(session: AuthSession): string {
  if (session.device) return session.device;
  if (session.userAgent) return session.userAgent;
  return 'Device details unavailable';
}

/** The IP, or an honest absence — never a guessed location. */
export function describeLocation(session: AuthSession): string | null {
  return session.ipAddress ?? null;
}

/**
 * Relative time, for "last used".
 *
 * Coarse on purpose: a session used four minutes ago and one used six are the
 * same fact to someone deciding whether to revoke it, and false precision
 * invites reading meaning into noise.
 */
export function lastUsedLabel(session: AuthSession, now: number = Date.now()): string {
  const then = new Date(session.lastUsedAt).getTime();
  if (Number.isNaN(then)) return 'Unknown';

  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 60) return 'Just now';

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;

  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/**
 * The caller's own session first, then most recently used.
 *
 * "Current" comes from the server's `current` flag and nothing else — inferring
 * it from position would be wrong the moment the ordering changed, and the one
 * session a person must not accidentally revoke is their own.
 */
export function orderSessions(sessions: AuthSession[]): AuthSession[] {
  return [...sessions].sort((a, b) => {
    if (a.current !== b.current) return a.current ? -1 : 1;
    return new Date(b.lastUsedAt).getTime() - new Date(a.lastUsedAt).getTime();
  });
}

/** How many devices other than this one can still reach the account. */
export function otherSessionCount(sessions: AuthSession[]): number {
  return sessions.filter((s) => !s.current).length;
}
