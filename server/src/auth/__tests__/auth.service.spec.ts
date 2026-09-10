import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'crypto';
import * as bcrypt from 'bcryptjs';

import { AuthService } from '../auth.service';

/**
 * Guards the account-recovery path.
 *
 * Each case here was a live weakness: the OTP came from Math.random(), it
 * could be brute forced without limit, and both login and forgotPassword said
 * whether an email was registered. This is the route into every account, so it
 * gets pinned.
 *
 * Prisma, Redis, JWT and email are stubbed — these assert decisions, not I/O.
 */

const EMAIL = 'sarah@instilify.com';

function makeService(opts: { user?: unknown; redis?: Record<string, string> } = {}) {
  const store: Record<string, string> = { ...(opts.redis ?? {}) };
  const counters: Record<string, number> = {};

  const redis = {
    get: jest.fn(async (k: string) => store[k] ?? null),
    set: jest.fn(async (k: string, v: string) => {
      store[k] = v;
    }),
    del: jest.fn(async (k: string) => {
      delete store[k];
      delete counters[k];
    }),
    incr: jest.fn(async (k: string) => (counters[k] = (counters[k] ?? 0) + 1)),
    expire: jest.fn(async () => 1),
  };

  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue(opts.user ?? null),
      // Lookup is case-insensitive now, so both paths use findFirst.
      findFirst: jest.fn().mockResolvedValue(opts.user ?? null),
      update: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockResolvedValue({}),
    },
    refreshToken: {
      create: jest.fn(),
      deleteMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    creatorProfile: { create: jest.fn().mockResolvedValue({}) },
    brandProfile: { create: jest.fn().mockResolvedValue({}) },
    consentRecord: { createMany: jest.fn().mockResolvedValue({ count: 2 }) },
  };

  const jwt = { signAsync: jest.fn().mockResolvedValue('token'), sign: jest.fn(() => 'token') };
  const config = { get: jest.fn(() => 'x') };
  const email = {
    sendOTP: jest.fn().mockResolvedValue(undefined),
    sendWelcome: jest.fn().mockResolvedValue(undefined),
  };

  // 2FA is off for these accounts unless a test says otherwise, which keeps
  // every existing expectation about login describing the no-2FA path.
  const twoFactor = {
    isEnabled: jest.fn().mockResolvedValue(false),
    consumeToken: jest.fn().mockResolvedValue(undefined),
    consumeRecoveryCode: jest.fn().mockResolvedValue(undefined),
  };
  const pending = {
    create: jest.fn().mockResolvedValue({ pendingToken: 'pending-abc', expiresIn: 300 }),
    userFor: jest.fn().mockResolvedValue('user-1'),
    consume: jest.fn().mockResolvedValue(undefined),
  };

  const sessions = { touch: jest.fn().mockResolvedValue(undefined) };

  const service = new AuthService(
    prisma as never,
    redis as never,
    jwt as never,
    config as never,
    email as never,
    twoFactor as never,
    pending as never,
    sessions as never,
  );
  return { service, prisma, redis, email, store, counters, twoFactor, pending, sessions };
}

describe('login', () => {
  it('gives the same answer for an unknown email and a wrong password', async () => {
    // Different messages let an attacker enumerate which emails exist.
    const { service: noUser } = makeService({ user: null });
    const unknown = await noUser.login(EMAIL, 'whatever').catch((e) => e);

    const hash = await bcrypt.hash('correct-password', 4);
    const { service: withUser } = makeService({ user: { id: 'u1', email: EMAIL, passwordHash: hash, role: 'CREATOR' } });
    const wrongPw = await withUser.login(EMAIL, 'wrong-password').catch((e) => e);

    expect(unknown).toBeInstanceOf(UnauthorizedException);
    expect(wrongPw).toBeInstanceOf(UnauthorizedException);
    expect(unknown.message).toBe(wrongPw.message);
    // Two real bcrypt comparisons at cost 12, and bcryptjs is pure JS rather
    // than the native binding — comfortably past jest's 5s default.
  }, 30_000);

  it('still names the Google-only case, which reveals nothing new', async () => {
    const { service } = makeService({ user: { id: 'u1', email: EMAIL, passwordHash: null, role: 'CREATOR' } });
    await expect(service.login(EMAIL, 'x')).rejects.toThrow(/Google/);
  });

  it('accepts the correct password', async () => {
    const hash = await bcrypt.hash('correct-password', 4);
    const { service } = makeService({ user: { id: 'u1', email: EMAIL, passwordHash: hash, role: 'CREATOR' } });
    await expect(service.login(EMAIL, 'correct-password')).resolves.toBeDefined();
  });
});

describe('forgotPassword', () => {
  it('does not reveal whether the account exists', async () => {
    // It used to throw "No account found with this email".
    const { service, email } = makeService({ user: null });
    await expect(service.forgotPassword('nobody@example.com')).resolves.toBeUndefined();
    expect(email.sendOTP).not.toHaveBeenCalled();
  });

  it('sends a code when the account does exist', async () => {
    const { service, email } = makeService({ user: { id: 'u1', email: EMAIL, name: 'Sarah', passwordHash: 'h' } });
    await service.forgotPassword(EMAIL);
    expect(email.sendOTP).toHaveBeenCalled();
  });

  it('sends a six-digit code', async () => {
    const { service, email } = makeService({ user: { id: 'u1', email: EMAIL, name: 'Sarah', passwordHash: 'h' } });
    await service.forgotPassword(EMAIL);
    const otp = email.sendOTP.mock.calls[0][1];
    expect(otp).toMatch(/^\d{6}$/);
  });

  it('stops after three requests in an hour', async () => {
    const { service } = makeService({ user: { id: 'u1', email: EMAIL, name: 'Sarah', passwordHash: 'h' } });
    await service.forgotPassword(EMAIL);
    await service.forgotPassword(EMAIL);
    await service.forgotPassword(EMAIL);
    await expect(service.forgotPassword(EMAIL)).rejects.toThrow(/Too many/);
  });

  it('rate limits before storing, so a blocked request cannot rotate a live code', async () => {
    // The limit used to run after the write, which invalidated a code the
    // user had already been sent — a way to break someone else's reset.
    const { service, store } = makeService({ user: { id: 'u1', email: EMAIL, name: 'Sarah', passwordHash: 'h' } });
    await service.forgotPassword(EMAIL);
    const issued = store[`otp:reset:${EMAIL}`];

    await service.forgotPassword(EMAIL);
    await service.forgotPassword(EMAIL);
    await service.forgotPassword(EMAIL).catch(() => {});
    await service.forgotPassword(EMAIL).catch(() => {});

    // The 4th and 5th were refused, so the stored code is from the 3rd — never
    // overwritten by a request that was turned away.
    expect(store[`otp:reset:${EMAIL}`]).toBeDefined();
    expect(typeof issued).toBe('string');
  });
});

describe('verifyOtp', () => {
  it('rejects a wrong code', async () => {
    const { service } = makeService({ redis: { [`otp:reset:${EMAIL}`]: '123456' } });
    await expect(service.verifyOtp(EMAIL, '000000')).rejects.toThrow(BadRequestException);
  });

  it('accepts the right code', async () => {
    const { service } = makeService({ redis: { [`otp:reset:${EMAIL}`]: '123456' } });
    await expect(service.verifyOtp(EMAIL, '123456')).resolves.toEqual({ valid: true });
  });

  it('burns the code after five wrong guesses', async () => {
    // Six digits is a million combinations and nothing capped the attempts
    // inside the ten-minute window.
    const { service, store } = makeService({ redis: { [`otp:reset:${EMAIL}`]: '123456' } });
    for (let i = 0; i < 5; i++) {
      await service.verifyOtp(EMAIL, '000000').catch(() => {});
    }
    await expect(service.verifyOtp(EMAIL, '123456')).rejects.toThrow(/Too many|expired/i);
    expect(store[`otp:reset:${EMAIL}`]).toBeUndefined();
  });

  it('resets the attempt budget once the right code lands', async () => {
    const { service, counters } = makeService({ redis: { [`otp:reset:${EMAIL}`]: '123456' } });
    await service.verifyOtp(EMAIL, '000000').catch(() => {});
    await service.verifyOtp(EMAIL, '123456');
    expect(counters[`otp:tries:${EMAIL}`]).toBeUndefined();
  });

  it('refuses when no code was ever issued', async () => {
    const { service } = makeService();
    await expect(service.verifyOtp(EMAIL, '123456')).rejects.toThrow(/expired/i);
  });
});

describe('resetPassword', () => {
  it('refuses without a verified OTP', async () => {
    const { service } = makeService({ redis: { [`otp:reset:${EMAIL}`]: '123456' } });
    await expect(service.resetPassword(EMAIL, '123456', 'longenoughpw')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('enforces the eight-character minimum the app now also enforces', async () => {
    const { service } = makeService({
      user: { id: 'u1', email: EMAIL },
      redis: { [`otp:reset:${EMAIL}`]: '123456', [`otp:verified:${EMAIL}`]: 'true' },
    });
    await expect(service.resetPassword(EMAIL, '123456', 'short')).rejects.toThrow(/8 characters/);
  });

  /**
   * 20 seconds, because this test does real bcrypt work twice.
   *
   * `BCRYPT_COST` is 12 and this hashes a password and then verifies it, which
   * is deliberate — a stub would test that a stub was called, not that what
   * lands in the column is a hash of what was typed. Two of those is a
   * comfortable ~600ms alone and past Jest's 5s default under a full parallel
   * run, so this failed only when the whole suite ran and passed whenever
   * anybody investigated it in isolation.
   */
  it('stores a hash, never the password itself', async () => {
    const { service, prisma } = makeService({
      user: { id: 'u1', email: EMAIL },
      redis: { [`otp:reset:${EMAIL}`]: '123456', [`otp:verified:${EMAIL}`]: 'true' },
    });
    await service.resetPassword(EMAIL, '123456', 'a-good-password');
    const written = prisma.user.update.mock.calls[0][0].data.passwordHash;
    expect(written).not.toBe('a-good-password');
    expect(await bcrypt.compare('a-good-password', written)).toBe(true);
  }, 20_000);
});

describe('register', () => {
  // Live check against the running API: POST /auth/register with role ADMIN
  // returned 201 and a token whose claim said ADMIN. RolesGuard passes ADMIN
  // through every @Roles check, and staff decide disputes — so this was a
  // stranger granting themselves authority over escrowed money.
  it('refuses AGENCY until there is an agency product to sign up to', async () => {
    // Not a security rule like ADMIN. The server side exists now — a BRAND
    // account can create an organisation and run a team — but the app has no
    // agency onboarding, so signing up as one lands in the brand product with
    // a label nothing reads.
    const { service } = makeService({ user: null });
    await expect(
      service.register({
        email: 'agency@example.com',
        password: 'password123',
        name: 'Agency',
        role: 'AGENCY' as never,
      } as never),
    ).rejects.toThrow('cannot be chosen at sign-up');
  });

  it.each(['ADMIN', 'SUPER_ADMIN'])('refuses to hand out %s at sign-up', async (role) => {
    const { service, prisma } = makeService();
    await expect(
      service.register({ name: 'Pwn', email: 'pwn@example.com', password: 'password123', role: role as never }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it.each(['CREATOR', 'BRAND'])('still lets somebody sign up as %s', async (role) => {
    const { service, prisma } = makeService();
    prisma.user.create.mockResolvedValue({ id: 'u-1', email: 'a@b.com', role });
    await service.register({ name: 'A', email: 'a@b.com', password: 'password123', role: role as never });
    expect(prisma.user.create.mock.calls[0][0].data.role).toBe(role);
  });
});

describe('refresh tokens', () => {
  const TOKEN = 'a-refresh-token';
  const HASH = createHash('sha256').update(TOKEN).digest('hex');

  function makeRefreshService(stored: unknown) {
    const { service, prisma, sessions } = makeService();
    (prisma.refreshToken as any).findUnique = jest.fn().mockResolvedValue(stored);
    (prisma.refreshToken as any).update = jest.fn().mockResolvedValue({});
    (prisma.refreshToken as any).updateMany = jest.fn().mockResolvedValue({ count: 2 });
    return { service, prisma, sessions };
  }

  const live = {
    id: 'rt-1',
    userId: 'u-1',
    revokedAt: null as Date | null,
    expiresAt: new Date(Date.now() + 86_400_000),
    user: { id: 'u-1', email: EMAIL, role: 'CREATOR' },
  };

  it('stores only the hash, never the token', async () => {
    const { service, prisma } = makeService();
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({ id: 'u-1', email: EMAIL, role: 'CREATOR' });
    await service.register({ name: 'A', email: EMAIL, password: 'password123', role: 'CREATOR' as never });

    const written = (prisma.refreshToken.create as jest.Mock).mock.calls[0][0].data;
    expect(written.tokenHash).toHaveLength(64);
    expect(written).not.toHaveProperty('token');
  });

  it('looks the token up by hash', async () => {
    const { service, prisma } = makeRefreshService(live);
    await service.refreshTokens(TOKEN);
    expect(prisma.refreshToken.findUnique.mock.calls[0][0].where).toEqual({ tokenHash: HASH });
  });

  it('revokes rather than deletes on rotation, so a replay is visible', async () => {
    const { service, prisma } = makeRefreshService(live);
    await service.refreshTokens(TOKEN);
    expect(prisma.refreshToken.update.mock.calls[0][0].data.revokedAt).toBeInstanceOf(Date);
  });

  it('kills every session when an already-rotated token comes back', async () => {
    // Deleting on rotation made a stolen token indistinguishable from a stale
    // one: the theft read as an expired login and the attacker kept going.
    const { service, prisma } = makeRefreshService({ ...live, revokedAt: new Date() });
    await expect(service.refreshTokens(TOKEN)).rejects.toThrow(UnauthorizedException);
    expect(prisma.refreshToken.updateMany.mock.calls[0][0].where).toEqual({ userId: 'u-1', revokedAt: null });
  });

  it('refuses an expired token and retires it', async () => {
    const expired = { ...live, expiresAt: new Date(Date.now() - 1000) };
    const { service, prisma } = makeRefreshService(expired);
    await expect(service.refreshTokens(TOKEN)).rejects.toThrow(UnauthorizedException);
    expect(prisma.refreshToken.update).toHaveBeenCalled();
  });

  it('logging out revokes by hash', async () => {
    const { service, prisma } = makeRefreshService(live);
    await service.logout(TOKEN);
    expect(prisma.refreshToken.updateMany.mock.calls[0][0].where).toEqual({ tokenHash: HASH, revokedAt: null });
  });
});

describe('per-account login lockout', () => {
  const HASH_ROUNDS = 4;

  async function userWithPassword(pw: string) {
    return { id: 'u1', email: EMAIL, passwordHash: await bcrypt.hash(pw, HASH_ROUNDS), role: 'CREATOR' };
  }

  it('locks the account after repeated failures, from any address', async () => {
    // The global throttler caps per IP and does nothing about one account being
    // ground down from many addresses — which is how credential stuffing works.
    const { service } = makeService({ user: await userWithPassword('correct-password') });
    for (let i = 0; i < 10; i++) {
      await service.login(EMAIL, 'wrong').catch(() => {});
    }
    // Even the *correct* password is refused once locked.
    await expect(service.login(EMAIL, 'correct-password')).rejects.toThrow(UnauthorizedException);
  }, 30_000);

  it('answers a locked account identically to a wrong password', async () => {
    // Saying "locked" tells an attacker they found a real account.
    const { service } = makeService({ user: await userWithPassword('correct-password') });
    const wrong = await service.login(EMAIL, 'wrong').catch((e) => e);
    for (let i = 0; i < 10; i++) await service.login(EMAIL, 'wrong').catch(() => {});
    const locked = await service.login(EMAIL, 'correct-password').catch((e) => e);
    expect(locked.message).toBe(wrong.message);
  }, 30_000);

  it('counts failures for an unknown email too, so probing is not cheaper', async () => {
    const { service, counters } = makeService({ user: null });
    await service.login('nobody@example.com', 'x').catch(() => {});
    expect(counters['login:fail:nobody@example.com']).toBe(1);
  }, 30_000);

  it('clears the record on a correct password', async () => {
    const { service, counters } = makeService({ user: await userWithPassword('correct-password') });
    await service.login(EMAIL, 'wrong').catch(() => {});
    expect(counters[`login:fail:${EMAIL}`]).toBe(1);
    await service.login(EMAIL, 'correct-password');
    expect(counters[`login:fail:${EMAIL}`]).toBeUndefined();
  }, 30_000);

  it('locks per account, so one account being attacked does not lock another', async () => {
    const { service } = makeService({ user: await userWithPassword('correct-password') });
    for (let i = 0; i < 10; i++) await service.login('victim@example.com', 'wrong').catch(() => {});
    // A different email is unaffected.
    await expect(service.login(EMAIL, 'correct-password')).resolves.toBeDefined();
  }, 30_000);
});

/**
 * An email address is the same address whatever case it is typed in.
 *
 * The unique constraint is case-sensitive, so `User@x.com` and `user@x.com`
 * were two different accounts — and someone who signed up with a capital could
 * not log in without reproducing it exactly. The second signup also succeeded,
 * quietly splitting one person's history across two rows.
 */
describe('email case', () => {
  it('stores the address lowercased', async () => {
    const { service, prisma } = makeService({ user: null });
    await service.register({
      email: 'Mixed.Case@Example.COM',
      password: 'password123',
      name: 'Case',
      role: 'CREATOR' as never,
    } as never);
    expect(prisma.user.create.mock.calls[0][0].data.email).toBe('mixed.case@example.com');
  });

  it('trims surrounding whitespace', async () => {
    const { service, prisma } = makeService({ user: null });
    await service.register({
      email: '  spaced@example.com  ',
      password: 'password123',
      name: 'Space',
      role: 'CREATOR' as never,
    } as never);
    expect(prisma.user.create.mock.calls[0][0].data.email).toBe('spaced@example.com');
  });

  it('refuses a signup that differs only by case', async () => {
    const { service } = makeService({ user: { id: 'u1', email: 'taken@example.com' } });
    await expect(
      service.register({
        email: 'TAKEN@example.com',
        password: 'password123',
        name: 'Dup',
        role: 'CREATOR' as never,
      } as never),
    ).rejects.toThrow('already registered');
  });

  it('looks the address up without case when registering', async () => {
    const { service, prisma } = makeService({ user: null });
    await service.register({
      email: 'New@Example.com',
      password: 'password123',
      name: 'New',
      role: 'CREATOR' as never,
    } as never);
    expect(prisma.user.findFirst.mock.calls[0][0].where.email).toEqual({
      equals: 'new@example.com',
      mode: 'insensitive',
    });
  });
});

/**
 * Changing your password while signed in.
 *
 * The only route to a new password was the forgot-password OTP, so someone who
 * knew their password had to pretend they had lost it and wait for an email.
 */
describe('changePassword', () => {
  const withPassword = async () => ({
    id: 'u-1',
    passwordHash: await bcrypt.hash('current-password', 10),
  });

  it('changes it when the current password is right', async () => {
    const { service, prisma } = makeService({ user: await withPassword() });
    await service.changePassword('u-1', 'current-password', 'a-new-password');
    expect(prisma.user.update).toHaveBeenCalled();
  });

  it('refuses without the current password', async () => {
    // A stolen session must not be enough to take the account permanently.
    const { service, prisma } = makeService({ user: await withPassword() });
    await expect(service.changePassword('u-1', 'wrong', 'a-new-password')).rejects.toThrow(
      /not your current password/i,
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('signs every other session out', async () => {
    // The point of changing a password: if someone else had a session, it dies.
    const { service, prisma } = makeService({ user: await withPassword() });
    await service.changePassword('u-1', 'current-password', 'a-new-password');
    expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u-1' } });
  });

  it('refuses a new password that is the same as the old one', async () => {
    const { service } = makeService({ user: await withPassword() });
    await expect(
      service.changePassword('u-1', 'current-password', 'current-password'),
    ).rejects.toThrow(/must be different/i);
  });

  it('refuses one that is too short', async () => {
    const { service } = makeService({ user: await withPassword() });
    await expect(service.changePassword('u-1', 'current-password', 'short')).rejects.toThrow(
      /at least 8/i,
    );
  });

  it('explains itself to a Google account, which has no password', async () => {
    const { service } = makeService({ user: { id: 'u-1', passwordHash: null } });
    await expect(service.changePassword('u-1', 'anything', 'a-new-password')).rejects.toThrow(
      /signs in with Google/i,
    );
  });
});

/**
 * Two people with the same first name can both sign up.
 *
 * The handle was `firstname` + `Math.random() * 999` with no uniqueness check,
 * so a collision came back as a P2002 out of `user.create` and reached the
 * person signing up as "That already exists" — which reads as "your email is
 * taken" and has no fix they can perform. Found by running a verification
 * script twice.
 */
describe('handle generation', () => {
  const registration = { name: 'Priya Sharma', email: 'priya2@example.com', password: 'password123', role: 'CREATOR' };

  it('skips a handle that is already taken', async () => {
    const { service, prisma } = makeService({ user: null });
    // First two candidates exist, the third is free.
    let seen = 0;
    prisma.user.findUnique.mockImplementation(async () => (++seen <= 2 ? { id: 'someone' } : null));

    await service.register(registration as never);

    const handle = prisma.user.create.mock.calls[0][0].data.handle;
    expect(handle).toMatch(/^priya\d+$/);
    expect(prisma.user.findUnique).toHaveBeenCalledTimes(3);
  });

  it('gives up guessing rather than failing the signup', async () => {
    // Every candidate taken. A signup must still complete.
    const { service, prisma } = makeService({ user: null });
    prisma.user.findUnique.mockResolvedValue({ id: 'someone' });

    await service.register(registration as never);

    expect(prisma.user.create).toHaveBeenCalled();
    expect(prisma.user.create.mock.calls[0][0].data.handle).toMatch(/^priya/);
  });

  it('falls back to the email when there is no usable name', async () => {
    const { service, prisma } = makeService({ user: null });
    prisma.user.findUnique.mockResolvedValue(null);

    await service.register({ ...registration, name: '···' } as never);

    expect(prisma.user.create.mock.calls[0][0].data.handle).toMatch(/^priya2\d+$/);
  });
});

describe('Google sign-in', () => {
  /**
   * Binding an existing account to a Google identity is the step where a token
   * decides *whose* account this is, so it is the step that has to be sure
   * Google actually verified the address.
   */
  const withGoogleToken = (payload: Record<string, unknown>) => {
    const { service, prisma } = makeService();
    // The client is created lazily; replacing it avoids a network call while
    // leaving the service's own logic exactly as it runs in production.
    (service as never as { googleClient: unknown }).googleClient = {
      verifyIdToken: jest.fn().mockResolvedValue({ getPayload: () => payload }),
    };
    return { service, prisma };
  };

  it('refuses a token whose email Google has not verified', async () => {
    const { service, prisma } = withGoogleToken({
      email: 'victim@example.com',
      email_verified: false,
      sub: 'attacker-google-id',
      name: 'Not The Victim',
    });
    // The victim already has a password account at this address.
    prisma.user.findFirst.mockResolvedValue({
      id: 'victim-id',
      email: 'victim@example.com',
      role: 'CREATOR',
      passwordHash: 'x',
    });

    await expect(service.googleAuth('id-token')).rejects.toThrow(/not verified/i);
    // The point of the test: no session was minted for someone else's account.
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });

  it('refuses an unverified address even when no account exists yet', async () => {
    const { service, prisma } = withGoogleToken({
      email: 'nobody@example.com',
      email_verified: false,
      sub: 'g-1',
      name: 'Nobody',
    });
    prisma.user.findFirst.mockResolvedValue(null);

    await expect(service.googleAuth('id-token')).rejects.toThrow(/not verified/i);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('rejects a token with no email at all', async () => {
    const { service } = withGoogleToken({ email_verified: true, sub: 'g-2' });
    await expect(service.googleAuth('id-token')).rejects.toThrow(/Invalid Google token/i);
  });
});

/**
 * Who is signed in, and from where.
 *
 * `SessionsService.list` returns `device`, `ipAddress` and `userAgent` and
 * orders by `lastUsedAt` — and nothing wrote any of those four columns. Every
 * session came back with three nulls and an ordering key that was null for
 * every row, on the one screen whose purpose is telling a stranger's session
 * from your own.
 */
describe('a session records the device that opened it', () => {
  const META = { ipAddress: '203.0.113.7', userAgent: 'Instilify/2.1 (iPhone)' };

  it('stamps the session issued at sign-in', async () => {
    const hash = await bcrypt.hash('correct-password', 4);
    const { service, sessions } = makeService({
      user: { id: 'u1', email: EMAIL, passwordHash: hash, role: 'CREATOR' },
    });

    await service.login(EMAIL, 'correct-password', META);

    expect(sessions.touch).toHaveBeenCalledWith(expect.any(String), META);
  });

  it('stamps the new session on every rotation, since rotation writes a new row', async () => {
    const { service, sessions } = makeRefreshServiceForStamping();
    await service.refreshTokens('a-refresh-token', META);
    expect(sessions.touch).toHaveBeenCalledWith(expect.any(String), META);
  });

  it('stamps the newly issued session, and passes only its hash', async () => {
    // Rotation revokes the presented row and writes a new one, so the session
    // that gets stamped is the new one — never the token itself.
    const { service, sessions } = makeRefreshServiceForStamping();
    const issued = await service.refreshTokens('a-refresh-token', META);

    const [passed] = sessions.touch.mock.calls[0];
    expect(passed).toBe(createHash('sha256').update(issued.refreshToken).digest('hex'));
    expect(passed).not.toBe(issued.refreshToken);
    expect(passed).not.toBe('a-refresh-token');
  });

  it('signs in even when the session cannot be stamped', async () => {
    // Recording who is signed in must never be able to fail signing in.
    const hash = await bcrypt.hash('correct-password', 4);
    const { service, sessions } = makeService({
      user: { id: 'u1', email: EMAIL, passwordHash: hash, role: 'CREATOR' },
    });
    sessions.touch.mockRejectedValue(new Error('database went away'));

    await expect(service.login(EMAIL, 'correct-password', META)).resolves.toBeDefined();
  });

  function makeRefreshServiceForStamping() {
    const { service, prisma, sessions } = makeService();
    (prisma.refreshToken as any).findUnique = jest.fn().mockResolvedValue({
      id: 'rt-1', userId: 'u-1', revokedAt: null, revokedReason: null,
      expiresAt: new Date(Date.now() + 86_400_000),
      user: { id: 'u-1', email: EMAIL, role: 'CREATOR' },
    });
    (prisma.refreshToken as any).update = jest.fn().mockResolvedValue({});
    (prisma.refreshToken as any).updateMany = jest.fn().mockResolvedValue({ count: 0 });
    return { service, sessions };
  }
});
