import type { AuthSession } from '../api';
import {
  describeLocation,
  describeSession,
  lastUsedLabel,
  orderSessions,
  otherSessionCount,
} from '../sessions';

const session = (over: Partial<AuthSession> = {}): AuthSession => ({
  id: 'a',
  device: null,
  userAgent: null,
  ipAddress: null,
  createdAt: '2026-08-19T00:00:00.000Z',
  lastUsedAt: '2026-08-19T00:00:00.000Z',
  expiresAt: '2026-08-26T00:00:00.000Z',
  current: false,
  ...over,
});

/**
 * The screen this replaced listed three devices, a browser and a failed login
 * from Hyderabad — all literals. These pin the rule that stops that returning.
 */
describe('describing a device', () => {
  it('uses the server’s device field when it has one', () => {
    expect(describeSession(session({ device: 'Pixel 8' }))).toBe('Pixel 8');
  });

  it('falls back to the raw user agent rather than interpreting it', () => {
    const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)';
    // Turning this into "iPhone" would be a guess presented as a fact, and the
    // person may revoke the wrong session because of it.
    expect(describeSession(session({ userAgent: ua }))).toBe(ua);
  });

  it('says it does not know when the server sent nothing', () => {
    expect(describeSession(session())).toBe('Device details unavailable');
  });

  it('never invents a location', () => {
    expect(describeLocation(session())).toBeNull();
    expect(describeLocation(session({ ipAddress: '203.0.113.4' }))).toBe('203.0.113.4');
  });
});

describe('last used', () => {
  const now = new Date('2026-08-19T12:00:00.000Z').getTime();
  const at = (iso: string) => lastUsedLabel(session({ lastUsedAt: iso }), now);

  it('reads as just now within the minute', () => {
    expect(at('2026-08-19T11:59:30.000Z')).toBe('Just now');
  });

  it('counts minutes, hours and days', () => {
    expect(at('2026-08-19T11:30:00.000Z')).toBe('30 minutes ago');
    expect(at('2026-08-19T09:00:00.000Z')).toBe('3 hours ago');
    expect(at('2026-08-17T12:00:00.000Z')).toBe('2 days ago');
  });

  it('says unknown rather than rendering an invalid date', () => {
    expect(lastUsedLabel(session({ lastUsedAt: 'not-a-date' }), now)).toBe('Unknown');
  });
});

describe('ordering', () => {
  it('puts the caller’s own session first', () => {
    const ordered = orderSessions([
      session({ id: 'other', lastUsedAt: '2026-08-19T10:00:00.000Z' }),
      session({ id: 'mine', current: true, lastUsedAt: '2026-08-01T00:00:00.000Z' }),
    ]);
    // The one session a person must not revoke by accident.
    expect(ordered[0].id).toBe('mine');
  });

  it('decides current from the server flag, not from position', () => {
    const ordered = orderSessions([
      session({ id: 'first', lastUsedAt: '2026-08-19T11:00:00.000Z' }),
      session({ id: 'second', current: true }),
    ]);
    expect(ordered[0].current).toBe(true);
    expect(ordered[0].id).toBe('second');
  });

  it('orders the rest by most recently used', () => {
    const ordered = orderSessions([
      session({ id: 'old', lastUsedAt: '2026-08-10T00:00:00.000Z' }),
      session({ id: 'new', lastUsedAt: '2026-08-19T00:00:00.000Z' }),
    ]);
    expect(ordered.map((s) => s.id)).toEqual(['new', 'old']);
  });

  it('does not mutate the array it was given', () => {
    const input = [session({ id: 'a' }), session({ id: 'b', current: true })];
    orderSessions(input);
    expect(input.map((s) => s.id)).toEqual(['a', 'b']);
  });
});

describe('counting other devices', () => {
  it('excludes the current one', () => {
    expect(
      otherSessionCount([session({ current: true }), session(), session()]),
    ).toBe(2);
  });

  it('is zero when this is the only device', () => {
    expect(otherSessionCount([session({ current: true })])).toBe(0);
  });

  it('is zero for an empty list rather than guessing', () => {
    expect(otherSessionCount([])).toBe(0);
  });
});
