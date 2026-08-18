import { NobleCryptoPlugin, ScureBase32Plugin, TOTP } from 'otplib';

import { encryptSecret, hashRecoveryCode } from '../secret-crypto';
import { TWO_FACTOR_LIMITS, TwoFactorService } from '../two-factor.service';

const KEY = 'a-test-encryption-key-of-sufficient-length';
const totp = new TOTP({ crypto: new NobleCryptoPlugin(), base32: new ScureBase32Plugin() });

/**
 * Real otplib and real crypto; only the database is a stand-in. Mocking the
 * TOTP maths would test the mock, and the properties that matter here — replay
 * rejection, the conditional claim — are exactly the ones a mock would fake.
 */
function makeService(row: Record<string, unknown> | null) {
  const state = row ? { ...row } : null;

  const prisma = {
    twoFactor: {
      findUnique: jest.fn(async () => (state ? { ...state } : null)),
      upsert: jest.fn(
        async ({ create, update }: { create: object; update: object }) => ({
          ...(state ?? {}),
          ...(state ? update : create),
        }),
      ),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(state as object, data);
        return { ...state };
      }),
      deleteMany: jest.fn(async () => ({ count: state ? 1 : 0 })),
      // The conditional claim, honoured the way Postgres would: the row is
      // only written when the guard column still holds what the caller read.
      updateMany: jest.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        if (!state) return { count: 0 };
        if ('consumedTotpStep' in where && state.consumedTotpStep !== where.consumedTotpStep) {
          return { count: 0 };
        }
        if ('backupCodeHashes' in where) {
          const expected = (where.backupCodeHashes as { equals: string[] }).equals;
          const actual = state.backupCodeHashes as string[];
          if (expected.length !== actual.length || expected.some((h, i) => h !== actual[i])) {
            return { count: 0 };
          }
        }
        Object.assign(state as object, data);
        return { count: 1 };
      }),
    },
  };

  const config = { get: jest.fn(() => KEY) };
  const service = new TwoFactorService(prisma as never, config as never);
  return { service, prisma, state };
}

async function enrolledRow(overrides: Record<string, unknown> = {}) {
  const secret = totp.generateSecret();
  return {
    secret,
    row: {
      userId: 'u1',
      secretEnc: encryptSecret(secret, KEY),
      enabled: true,
      consumedTotpStep: 0n,
      failedAttempts: 0,
      lockedUntil: null,
      backupCodeHashes: [] as string[],
      ...overrides,
    },
  };
}

describe('TOTP enrolment', () => {
  it('does not enable 2FA until a code proves possession', async () => {
    const { service, state } = makeService({ userId: 'u1', enabled: false });
    await service.beginEnrolment('u1', 'a@b.com');
    // Enabling here would lock a user out of their own login the moment they
    // closed the setup screen without finishing.
    expect((state as Record<string, unknown>).enabled).not.toBe(true);
  });

  it('returns the secret once, and a provisioning URI', async () => {
    const { service } = makeService(null);
    const out = await service.beginEnrolment('u1', 'a@b.com');
    expect(typeof out.secret).toBe('string');
    expect(String(out.uri)).toMatch(/^otpauth:\/\/totp\//);
    expect(String(out.uri)).toContain('Instilify');
  });

  it('refuses to start again once enabled', async () => {
    const { row } = await enrolledRow();
    const { service } = makeService(row);
    await expect(service.beginEnrolment('u1', 'a@b.com')).rejects.toThrow(/already enabled/);
  });

  it('refuses when the server has no encryption key', async () => {
    const prisma = { twoFactor: { findUnique: jest.fn(async () => null) } };
    const service = new TwoFactorService(prisma as never, { get: () => undefined } as never);
    // Must not degrade into storing something in the clear.
    await expect(service.beginEnrolment('u1', 'a@b.com')).rejects.toThrow(/not configured/);
  });
});

describe('TOTP verification', () => {
  it('accepts a correct current code', async () => {
    const { secret, row } = await enrolledRow();
    const { service } = makeService(row);
    await expect(service.consumeToken('u1', await totp.generate({ secret }))).resolves.toBeUndefined();
  });

  it('rejects a wrong code and counts the attempt', async () => {
    const { row } = await enrolledRow();
    const { service, state } = makeService(row);
    await expect(service.consumeToken('u1', '000000')).rejects.toThrow(/not valid/);
    expect((state as Record<string, unknown>).failedAttempts).toBe(1);
  });

  it('refuses to accept the same time step twice', async () => {
    const { secret, row } = await enrolledRow();
    const { service } = makeService(row);
    const code = await totp.generate({ secret });

    await service.consumeToken('u1', code);
    // A code is valid for its whole window, so without this a code observed
    // over someone's shoulder works again inside those thirty seconds.
    await expect(service.consumeToken('u1', code)).rejects.toThrow(/not valid/);
  });

  it('lets exactly one of two concurrent requests use the same code', async () => {
    const { secret, row } = await enrolledRow();
    const { service } = makeService(row);
    const code = await totp.generate({ secret });

    const results = await Promise.allSettled([
      service.consumeToken('u1', code),
      service.consumeToken('u1', code),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('locks the account after the configured number of wrong codes', async () => {
    const { row } = await enrolledRow({ failedAttempts: TWO_FACTOR_LIMITS.MAX_FAILED_ATTEMPTS - 1 });
    const { service, state } = makeService(row);

    await expect(service.consumeToken('u1', '000000')).rejects.toThrow(/not valid/);
    expect((state as Record<string, unknown>).lockedUntil).toBeInstanceOf(Date);
  });

  it('refuses even a correct code while locked out', async () => {
    const { secret, row } = await enrolledRow({
      lockedUntil: new Date(Date.now() + 60_000),
    });
    const { service } = makeService(row);
    await expect(service.consumeToken('u1', await totp.generate({ secret })))
      .rejects.toThrow(/Too many incorrect codes/);
  });

  it('accepts again once the lockout has expired', async () => {
    const { secret, row } = await enrolledRow({ lockedUntil: new Date(Date.now() - 1_000) });
    const { service } = makeService(row);
    await expect(service.consumeToken('u1', await totp.generate({ secret }))).resolves.toBeUndefined();
  });

  it('clears the failure count after a success', async () => {
    const { secret, row } = await enrolledRow({ failedAttempts: 3 });
    const { service, state } = makeService(row);
    await service.consumeToken('u1', await totp.generate({ secret }));
    expect((state as Record<string, unknown>).failedAttempts).toBe(0);
  });

  it('fails closed when the stored secret cannot be decrypted', async () => {
    const { row } = await enrolledRow();
    // The shape a key rotation would produce. This must not read as "no second
    // factor" and let the caller through.
    const { service } = makeService({ ...row, secretEnc: 'v1:aaaa:bbbb:cccc' });
    await expect(service.consumeToken('u1', '123456')).rejects.toThrow(/not valid/);
  });
});

describe('recovery codes', () => {
  it('issues codes only after enrolment is confirmed', async () => {
    const { secret, row } = await enrolledRow({ enabled: false });
    const { service, state } = makeService(row);

    const out = await service.confirmEnrolment('u1', await totp.generate({ secret }));
    expect(out.recoveryCodes).toHaveLength(10);
    expect((state as Record<string, unknown>).enabled).toBe(true);
    // Only hashes are kept, so nothing can produce these again.
    expect((state as Record<string, string[]>).backupCodeHashes).not.toContain(out.recoveryCodes[0]);
  });

  it('spends a code once', async () => {
    const codes = ['abcde-fghij'];
    const { row } = await enrolledRow({ backupCodeHashes: codes.map(hashRecoveryCode) });
    const { service } = makeService(row);

    await expect(service.consumeRecoveryCode('u1', codes[0])).resolves.toBeUndefined();
    await expect(service.consumeRecoveryCode('u1', codes[0])).rejects.toThrow(/not valid/);
  });

  it('lets exactly one of two concurrent requests spend the same code', async () => {
    const code = 'abcde-fghij';
    const { row } = await enrolledRow({ backupCodeHashes: [hashRecoveryCode(code)] });
    const { service } = makeService(row);

    const results = await Promise.allSettled([
      service.consumeRecoveryCode('u1', code),
      service.consumeRecoveryCode('u1', code),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('rejects a code that was never issued', async () => {
    const { row } = await enrolledRow({ backupCodeHashes: [hashRecoveryCode('real-code')] });
    const { service } = makeService(row);
    await expect(service.consumeRecoveryCode('u1', 'made-up-code')).rejects.toThrow(/not valid/);
  });

  it('invalidates every previous code on regeneration', async () => {
    const old = 'abcde-fghij';
    const { row } = await enrolledRow({ backupCodeHashes: [hashRecoveryCode(old)] });
    const { service } = makeService(row);

    const { recoveryCodes } = await service.regenerateRecoveryCodes('u1');
    expect(recoveryCodes).toHaveLength(10);
    await expect(service.consumeRecoveryCode('u1', old)).rejects.toThrow(/not valid/);
  });
});

describe('status and disable', () => {
  it('never reports secret material', async () => {
    const { row } = await enrolledRow({ backupCodeHashes: [hashRecoveryCode('a'), hashRecoveryCode('b')] });
    const { service } = makeService(row);

    const status = await service.status('u1');
    expect(status).toEqual({ enabled: true, enabledAt: null, recoveryCodesRemaining: 2 });
    expect(JSON.stringify(status)).not.toContain('secretEnc');
    expect(JSON.stringify(status)).not.toMatch(/[0-9a-f]{64}/); // no hashes
  });

  it('removes the record rather than flagging it disabled', async () => {
    const { row } = await enrolledRow();
    const { service, prisma } = makeService(row);
    await service.disable('u1');
    // A disabled row still holding a secret is a stale credential waiting for
    // a bug to re-enable it.
    expect(prisma.twoFactor.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
  });
});
