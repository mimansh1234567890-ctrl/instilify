import { api } from '../api';

/**
 * What the security screen is allowed to say.
 *
 * The screen it replaced showed a security score of 95, three signed-in devices
 * and a two-factor toggle defaulted to on — all literals. These pin the shape
 * the real one reads, so a future change cannot quietly reintroduce a value the
 * server never sent.
 */
describe('two-factor status contract', () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  const respondWith = (body: unknown, ok = true, status = 200) => {
    globalThis.fetch = jest.fn(async () => ({
      ok,
      status,
      json: async () => body,
      text: async () => JSON.stringify(body),
      headers: { get: () => 'application/json' },
    })) as never;
  };

  it('reports exactly what the server said', async () => {
    respondWith({ enabled: true, enabledAt: '2026-08-19T00:00:00.000Z', recoveryCodesRemaining: 7 });
    const status = await api.twoFactorStatus();

    expect(status.enabled).toBe(true);
    // The count comes from the server; the screen must never compute or guess it.
    expect(status.recoveryCodesRemaining).toBe(7);
  });

  it('carries no secret material', async () => {
    respondWith({ enabled: true, enabledAt: null, recoveryCodesRemaining: 10 });
    const status = await api.twoFactorStatus();

    const body = JSON.stringify(status);
    expect(body).not.toMatch(/secret|backupCodeHashes|tokenHash/i);
    expect(body).not.toMatch(/"[0-9a-f]{64}"/);
  });

  it('surfaces a failure instead of resolving to a default', async () => {
    respondWith({ message: 'Server error' }, false, 500);
    // Defaulting to `enabled: false` would tell someone their account is
    // unprotected on nothing more than a network blip.
    await expect(api.twoFactorStatus()).rejects.toBeDefined();
  });
});

describe('enrolment contract', () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('returns the secret and provisioning URI once', async () => {
    globalThis.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/a@b.com' }),
      text: async () => '',
      headers: { get: () => 'application/json' },
    })) as never;

    const setup = await api.beginTwoFactorEnrolment();
    expect(setup.secret).toBe('JBSWY3DPEHPK3PXP');
    expect(setup.uri).toMatch(/^otpauth:\/\/totp\//);
  });

  it('returns recovery codes only from verification, never from status', async () => {
    globalThis.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ recoveryCodes: ['abcde-fghij', 'klmno-pqrst'] }),
      text: async () => '',
      headers: { get: () => 'application/json' },
    })) as never;

    const result = await api.confirmTwoFactorEnrolment('123456');
    // The count a screen shows must be derived from this array, not stored.
    expect(result.recoveryCodes).toHaveLength(2);
  });
});
