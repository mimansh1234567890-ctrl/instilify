/**
 * A cached user with no tokens is not a session.
 *
 * The app restores a cached user immediately so the first frame after launch
 * is not blank, then verifies it against the server. That verification was
 * guarded by `if (token)`, so when there was no token it did not run at all —
 * and the restored user stayed. The route guard admits anyone with a non-null
 * user, so the app opened onto the creator dashboard with every request
 * answering 401.
 *
 * Observed in the browser before the fix: "Demo Creator", "₹0 available",
 * "₹0 held for you", "0 Open campaigns", while the server was returning
 * heldForYou: 142500 for that account and the database held one FUNDED escrow
 * of ₹1,500 on Autumn kit launch.
 */

const stored: Record<string, string | undefined> = {};

jest.mock('../storage', () => ({
  getItem: jest.fn(async (k: string) => stored[k] ?? null),
  setItem: jest.fn(async (k: string, v: string) => {
    stored[k] = v;
  }),
  removeItem: jest.fn(async (k: string) => {
    delete stored[k];
  }),
}));

import { api } from '../api';

describe('api.hasSession', () => {
  beforeEach(async () => {
    for (const k of Object.keys(stored)) delete stored[k];
    await api.clearTokens();
  });

  it('is false when there is nothing to authenticate with', () => {
    expect(api.hasSession()).toBe(false);
  });

  it('is true while an access token is held', async () => {
    await api.setTokens('access-abc', 'refresh-xyz');
    expect(api.hasSession()).toBe(true);
  });

  it('is still true on only a refresh token, because the next request renews', async () => {
    // The distinction the bug turned on: an expired access token alongside a
    // live refresh token is a session, and must not sign anyone out.
    await api.setTokens('access-abc', 'refresh-xyz');
    (api as unknown as { accessToken: string | null }).accessToken = null;
    expect(api.getAccessToken()).toBeNull();
    expect(api.hasSession()).toBe(true);
  });

  it('is false once the tokens are cleared', async () => {
    await api.setTokens('access-abc', 'refresh-xyz');
    await api.clearTokens();
    expect(api.hasSession()).toBe(false);
  });
});
