/**
 * The contract between signing in and the second factor.
 *
 * `login` used to call `setTokens(data.accessToken, data.refreshToken)` no
 * matter what came back. When the server started returning a pending ticket and
 * no tokens for two-factor accounts, that stored `undefined` under the
 * access-token key — so turning on two-factor left the app believing it was
 * signed in while holding nothing it could authenticate with. These pin the
 * behaviour that replaced it.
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

const responses: Record<string, unknown> = {};
globalThis.fetch = jest.fn(async (url: string) => {
  const path = String(url).replace(/^.*\/\/[^/]+/, '');
  const key = Object.keys(responses).find((k) => path.endsWith(k));
  return {
    ok: true,
    status: 200,
    json: async () => responses[key ?? ''] ?? {},
    text: async () => JSON.stringify(responses[key ?? ''] ?? {}),
    headers: { get: () => 'application/json' },
  };
}) as never;

describe('signing in when a second factor is required', () => {
  beforeEach(() => {
    for (const k of Object.keys(stored)) delete stored[k];
    for (const k of Object.keys(responses)) delete responses[k];
    jest.resetModules();
  });

  it('stores no tokens when the server asks for a second factor', async () => {
    responses['/auth/login'] = { twoFactorRequired: true, pendingToken: 'ticket-1', expiresIn: 300 };
    const { api } = require('../api');

    const result = await api.login('a@b.com', 'password123');

    expect(result).toEqual({ twoFactorRequired: true, pendingToken: 'ticket-1', expiresIn: 300 });
    // The regression: nothing may be written, and certainly not `undefined`.
    expect(Object.values(stored)).not.toContain(undefined);
    expect(stored['instilify.accessToken']).toBeUndefined();
  });

  it('stores tokens for an account without a second factor', async () => {
    responses['/auth/login'] = { accessToken: 'access-1', refreshToken: 'refresh-1' };
    const { api } = require('../api');

    const result = await api.login('a@b.com', 'password123');

    expect(result).toEqual({ twoFactorRequired: false });
    expect(stored['instilify.accessToken']).toBe('access-1');
  });

  it('stores tokens only once the second factor is accepted', async () => {
    responses['/auth/login'] = { twoFactorRequired: true, pendingToken: 'ticket-2', expiresIn: 300 };
    responses['/auth/2fa/complete'] = { accessToken: 'access-2', refreshToken: 'refresh-2' };
    const { api } = require('../api');

    await api.login('a@b.com', 'password123');
    expect(stored['instilify.accessToken']).toBeUndefined();

    await api.completeTwoFactor('ticket-2', { code: '123456' });
    expect(stored['instilify.accessToken']).toBe('access-2');
  });

  it('never persists the pending ticket, which is not a credential', async () => {
    responses['/auth/login'] = { twoFactorRequired: true, pendingToken: 'ticket-3', expiresIn: 300 };
    const { api } = require('../api');

    await api.login('a@b.com', 'password123');
    expect(JSON.stringify(stored)).not.toContain('ticket-3');
  });

  it('applies the same rule to Google sign-in', async () => {
    // Google proves identity; it does not satisfy a configured second factor.
    responses['/auth/google'] = { twoFactorRequired: true, pendingToken: 'ticket-4', isNew: false };
    const { api } = require('../api');

    const result = await api.googleAuth('google-id-token');

    expect(result.twoFactorRequired).toBe(true);
    expect(stored['instilify.accessToken']).toBeUndefined();
  });
});
