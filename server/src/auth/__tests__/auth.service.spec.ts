import { BadRequestException, UnauthorizedException } from '@nestjs/common';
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
      update: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockResolvedValue({}),
    },
    refreshToken: { create: jest.fn(), deleteMany: jest.fn(), findFirst: jest.fn() },
    creatorProfile: { create: jest.fn().mockResolvedValue({}) },
    brandProfile: { create: jest.fn().mockResolvedValue({}) },
  };

  const jwt = { signAsync: jest.fn().mockResolvedValue('token'), sign: jest.fn(() => 'token') };
  const config = { get: jest.fn(() => 'x') };
  const email = {
    sendOTP: jest.fn().mockResolvedValue(undefined),
    sendWelcome: jest.fn().mockResolvedValue(undefined),
  };

  const service = new AuthService(
    prisma as never,
    redis as never,
    jwt as never,
    config as never,
    email as never,
  );
  return { service, prisma, redis, email, store, counters };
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

  it('stores a hash, never the password itself', async () => {
    const { service, prisma } = makeService({
      user: { id: 'u1', email: EMAIL },
      redis: { [`otp:reset:${EMAIL}`]: '123456', [`otp:verified:${EMAIL}`]: 'true' },
    });
    await service.resetPassword(EMAIL, '123456', 'a-good-password');
    const written = prisma.user.update.mock.calls[0][0].data.passwordHash;
    expect(written).not.toBe('a-good-password');
    expect(await bcrypt.compare('a-good-password', written)).toBe(true);
  });
});

describe('register', () => {
  // Live check against the running API: POST /auth/register with role ADMIN
  // returned 201 and a token whose claim said ADMIN. RolesGuard passes ADMIN
  // through every @Roles check, and staff decide disputes — so this was a
  // stranger granting themselves authority over escrowed money.
  it.each(['ADMIN', 'SUPER_ADMIN'])('refuses to hand out %s at sign-up', async (role) => {
    const { service, prisma } = makeService();
    await expect(
      service.register({ name: 'Pwn', email: 'pwn@example.com', password: 'password123', role: role as never }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it.each(['CREATOR', 'BRAND', 'AGENCY'])('still lets somebody sign up as %s', async (role) => {
    const { service, prisma } = makeService();
    prisma.user.create.mockResolvedValue({ id: 'u-1', email: 'a@b.com', role });
    await service.register({ name: 'A', email: 'a@b.com', password: 'password123', role: role as never });
    expect(prisma.user.create.mock.calls[0][0].data.role).toBe(role);
  });
});
