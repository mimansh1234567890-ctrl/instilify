import { BadRequestException, UnauthorizedException } from '@nestjs/common';

import { PasskeyService } from '../passkey.service';

/**
 * The cryptography belongs to @simplewebauthn/server. These tests are about the
 * POLICY around it: the clone check, single-use challenges, whether a second
 * factor is still owed, and not leaking which addresses are enrolled.
 */

jest.mock('@simplewebauthn/server', () => ({
  generateRegistrationOptions: jest.fn(async () => ({ challenge: 'chal-reg' })),
  generateAuthenticationOptions: jest.fn(async () => ({ challenge: 'chal-auth' })),
  verifyRegistrationResponse: jest.fn(),
  verifyAuthenticationResponse: jest.fn(),
}));

const wa = jest.requireMock('@simplewebauthn/server');

const USER = 'u1';
const EMAIL = 'ananya@example.com';

function svc(over: Record<string, any> = {}) {
  const redis = {
    // GETDEL: the read and the delete must be one operation, or two concurrent
    // replays both see the challenge.
    getdel: jest.fn().mockResolvedValue('chal-auth'),
    set: jest.fn().mockResolvedValue('OK'),
    ...over.redis,
  };
  const config = { get: jest.fn((_k: string, d: string) => over.publicUrl ?? 'https://instilify.com') };
  const twoFactor = { isEnabled: jest.fn().mockResolvedValue(false), ...over.twoFactor };
  const pending = { create: jest.fn().mockResolvedValue({ pendingToken: 'pt', expiresIn: 300 }) };
  const prisma: any = {
    user: { findFirst: jest.fn().mockResolvedValue({ id: USER }) },
    ...over,
    notification: { create: jest.fn().mockResolvedValue({}) },
    passkey: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      delete: jest.fn().mockResolvedValue({}),
      create: jest.fn(async ({ data }: any) => ({ id: 'pk1', ...data })),
      update: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      ...over.passkey,
    },
  };
  return {
    s: new PasskeyService(prisma, redis as any, config as any, twoFactor as any, pending as any),
    prisma, redis, twoFactor, pending,
  };
}

const enrolled = {
  id: 'pk1',
  credentialId: 'cred-1',
  publicKey: Buffer.from('key').toString('base64url'),
  counter: 5n,
  user: { id: USER, email: EMAIL, role: 'CREATOR', suspendedAt: null, deletedAt: null },
};

beforeEach(() => jest.clearAllMocks());

describe('the domain a key is bound to', () => {
  it('refuses to issue against a PUBLIC_URL that is not a URL', async () => {
    // A passkey bound to the wrong rpID cannot be migrated — the binding is
    // inside the credential.
    const { s } = svc({ publicUrl: 'not a url' });
    await expect(s.startRegistration(USER, EMAIL)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('enrolling', () => {
  it('caps how many an account may hold', async () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ credentialId: `c${i}` }));
    const { s } = svc({ passkey: { findMany: jest.fn().mockResolvedValue(many) } });
    await expect(s.startRegistration(USER, EMAIL)).rejects.toThrow(/may hold 10/);
  });

  it('excludes keys already enrolled, so one device cannot appear twice', async () => {
    const { s } = svc({ passkey: { findMany: jest.fn().mockResolvedValue([{ credentialId: 'c1' }]) } });
    await s.startRegistration(USER, EMAIL);
    expect(wa.generateRegistrationOptions).toHaveBeenCalledWith(
      expect.objectContaining({ excludeCredentials: [{ id: 'c1' }] }),
    );
  });

  it('refuses an enrolment whose challenge has expired', async () => {
    const { s } = svc({ redis: { getdel: jest.fn().mockResolvedValue(null) } });
    await expect(s.finishRegistration(USER, {})).rejects.toThrow(/expired/);
  });

  it('reads and burns the challenge in ONE operation', async () => {
    wa.verifyRegistrationResponse.mockResolvedValue({
      verified: true,
      registrationInfo: { credential: { id: 'cred-1', publicKey: new Uint8Array([1]), counter: 0 } },
    });
    const { s, redis } = svc({ redis: { getdel: jest.fn().mockResolvedValue('chal-reg') } });
    await s.finishRegistration(USER, {});
    // GET then DEL leaves a window where two requests both proceed.
    expect(redis.getdel).toHaveBeenCalledWith('passkey:reg:u1');
  });

  it('refuses when the library says the response is not valid', async () => {
    wa.verifyRegistrationResponse.mockResolvedValue({ verified: false });
    const { s } = svc({ redis: { getdel: jest.fn().mockResolvedValue('chal-reg') } });
    await expect(s.finishRegistration(USER, {})).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('starting a sign-in', () => {
  it('answers the same shape for an address with no account', async () => {
    const { s } = svc({ user: { findFirst: jest.fn().mockResolvedValue(null) } });
    await expect(s.startAuthentication('nobody@example.com')).resolves.toMatchObject({
      challenge: 'chal-auth',
    });
  });

  it('never returns allowCredentials, which used to say who was enrolled', async () => {
    const { s } = svc({ passkey: { findMany: jest.fn().mockResolvedValue([{ credentialId: 'c1' }]) } });
    await s.startAuthentication(EMAIL);
    const opts = wa.generateAuthenticationOptions.mock.calls[0][0];
    // A populated array for a real account and an empty one otherwise answered
    // "is this address registered", and handed out stable device identifiers.
    expect(opts.allowCredentials).toBeUndefined();
  });
});

describe('the clone check', () => {
  const okVerification = (counter: number, userVerified = true) => ({
    verified: true,
    authenticationInfo: { newCounter: counter, userVerified },
  });

  it('refuses a counter that did not move, and tells the account holder', async () => {
    wa.verifyAuthenticationResponse.mockResolvedValue(okVerification(5));
    const { s, prisma } = svc({ passkey: { findUnique: jest.fn().mockResolvedValue(enrolled) } });
    // The original keeps counting; a copy repeats a number it has already used.
    await expect(s.finishAuthentication(EMAIL, { id: 'cred-1' })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    /*
      This threw a 401 and nothing else — WebAuthn's only anti-theft signal
      firing into a message the attacker sees and the owner never does. The
      credential is removed, which stops the clone AND the original: one of them
      is in somebody else's hands and there is no way to tell which.
    */
    expect(prisma.passkey.delete).toHaveBeenCalledWith({ where: { id: 'pk1' } });
    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: USER, title: expect.stringMatching(/removed for your safety/) }),
      }),
    );
  });

  it('accepts a counter that advanced, and stores the new value', async () => {
    wa.verifyAuthenticationResponse.mockResolvedValue(okVerification(6));
    const { s, prisma } = svc({ passkey: { findUnique: jest.fn().mockResolvedValue(enrolled) } });
    await s.finishAuthentication(EMAIL, { id: 'cred-1' });
    // Storing it is what makes the check mean anything next time.
    expect(prisma.passkey.update).toHaveBeenCalledWith({
      where: { id: 'pk1' }, data: { counter: 6n },
    });
  });

  it('exempts authenticators that keep no counter at all', async () => {
    wa.verifyAuthenticationResponse.mockResolvedValue(okVerification(0));
    const { s } = svc({
      passkey: { findUnique: jest.fn().mockResolvedValue({ ...enrolled, counter: 0n }) },
    });
    // Several common authenticators, Apple's included, always report 0.
    // Refusing those would refuse most iPhones.
    await expect(s.finishAuthentication(EMAIL, { id: 'cred-1' })).resolves.toMatchObject({
      userId: USER,
    });
  });
});

describe('whether a second factor is still owed', () => {
  it('is enough on its own when the device verified the person', async () => {
    wa.verifyAuthenticationResponse.mockResolvedValue({
      verified: true, authenticationInfo: { newCounter: 6, userVerified: true },
    });
    const { s, twoFactor } = svc({ passkey: { findUnique: jest.fn().mockResolvedValue(enrolled) } });
    twoFactor.isEnabled.mockResolvedValue(true);
    // Something-you-have plus something-you-are. Asking for a TOTP after that
    // is asking for a third factor.
    await expect(s.finishAuthentication(EMAIL, { id: 'cred-1' })).resolves.toMatchObject({
      userId: USER,
    });
  });

  it('falls through to two-factor when the device did NOT verify the person', async () => {
    wa.verifyAuthenticationResponse.mockResolvedValue({
      verified: true, authenticationInfo: { newCounter: 6, userVerified: false },
    });
    const { s, twoFactor } = svc({ passkey: { findUnique: jest.fn().mockResolvedValue(enrolled) } });
    twoFactor.isEnabled.mockResolvedValue(true);
    await expect(s.finishAuthentication(EMAIL, { id: 'cred-1' })).resolves.toMatchObject({
      twoFactorRequired: true,
    });
  });
});

describe('binding', () => {
  it('refuses a credential belonging to a different account than the challenge', async () => {
    wa.verifyAuthenticationResponse.mockResolvedValue({
      verified: true, authenticationInfo: { newCounter: 6, userVerified: true },
    });
    const { s } = svc({ passkey: { findUnique: jest.fn().mockResolvedValue(enrolled) } });
    await expect(
      s.finishAuthentication('someone.else@example.com', { id: 'cred-1' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe('accounts that may not sign in', () => {
  it('refuses a suspended one without saying why', async () => {
    const { s } = svc({
      passkey: {
        findUnique: jest.fn().mockResolvedValue({
          ...enrolled, user: { ...enrolled.user, suspendedAt: new Date() },
        }),
      },
    });
    await expect(s.finishAuthentication(EMAIL, { id: 'cred-1' })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('refuses a credential it has never seen', async () => {
    const { s } = svc({ passkey: { findUnique: jest.fn().mockResolvedValue(null) } });
    await expect(s.finishAuthentication(EMAIL, { id: 'unknown' })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});

describe('removing one', () => {
  it('only ever removes a key belonging to the caller', async () => {
    const { s, prisma } = svc();
    await s.remove(USER, 'pk1');
    expect(prisma.passkey.deleteMany).toHaveBeenCalledWith({ where: { id: 'pk1', userId: USER } });
  });

  it('allows removing the last one', async () => {
    const { s } = svc();
    // The person still has a password; refusing would strand somebody whose
    // only enrolled device was lost.
    await expect(s.remove(USER, 'pk1')).resolves.toEqual({ deleted: true });
  });
});
