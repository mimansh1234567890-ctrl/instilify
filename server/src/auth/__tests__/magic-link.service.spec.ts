import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'crypto';

import { MagicLinkService } from '../magic-link.service';

/**
 * A credential path, so the tests are about what must NOT happen: no
 * enumeration, no second use, no two live links, and above all no way past a
 * second factor somebody deliberately turned on.
 */

const EMAIL = 'ananya@example.com';
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

function svc(over: Record<string, any> = {}) {
  const email = { sendMagicLink: jest.fn().mockResolvedValue(undefined) };
  const twoFactor = { isEnabled: jest.fn().mockResolvedValue(false) };
  const pending = { create: jest.fn().mockResolvedValue({ pendingToken: 'pt', expiresIn: 300 }) };
  const prisma: any = {
    magicLink: {
      count: jest.fn().mockResolvedValue(0),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      ...over.magicLink,
    },
    user: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'u1', email: EMAIL, name: 'Ananya', role: 'CREATOR',
        suspendedAt: null, deletedAt: null,
      }),
      ...over.user,
    },
  };
  return {
    s: new MagicLinkService(prisma, email as any, twoFactor as any, pending as any),
    prisma, email, twoFactor, pending,
  };
}

describe('asking for a link', () => {
  it('says nothing different for an address with no account', async () => {
    const { s, email } = svc({ user: { findFirst: jest.fn().mockResolvedValue(null) } });
    // Resolves exactly as it would for a real account. Saying "no account"
    // turns this into a way to test which emails are registered.
    await expect(s.request(EMAIL, 'https://app.test')).resolves.toBeUndefined();
    expect(email.sendMagicLink).not.toHaveBeenCalled();
  });

  it('says nothing different for a suspended account', async () => {
    const { s, email } = svc({
      user: { findFirst: jest.fn().mockResolvedValue({ id: 'u1', suspendedAt: new Date() }) },
    });
    await expect(s.request(EMAIL, 'https://app.test')).resolves.toBeUndefined();
    expect(email.sendMagicLink).not.toHaveBeenCalled();
  });

  it('rate limits before writing anything', async () => {
    const { s, prisma } = svc({ magicLink: { count: jest.fn().mockResolvedValue(3) } });
    await expect(s.request(EMAIL, 'https://app.test')).rejects.toBeInstanceOf(BadRequestException);
    // Limiting after storing would rotate the stored value and invalidate a
    // link somebody had already been sent.
    expect(prisma.magicLink.create).not.toHaveBeenCalled();
    expect(prisma.magicLink.updateMany).not.toHaveBeenCalled();
  });

  it('burns older unused links as it issues a new one', async () => {
    const { s, prisma } = svc();
    await s.request(EMAIL, 'https://app.test');
    // Two live links means two chances for a stale one to still work.
    expect(prisma.magicLink.updateMany).toHaveBeenCalledWith({
      where: { email: EMAIL, used: false },
      data: { used: true },
    });
  });

  it('stores only a hash, never the token it emailed', async () => {
    const { s, prisma, email } = svc();
    await s.request(EMAIL, 'https://app.test');
    const stored = prisma.magicLink.create.mock.calls[0][0].data.tokenHash;
    const sentUrl: string = email.sendMagicLink.mock.calls[0][1];
    const token = new URL(sentUrl).searchParams.get('token')!;
    expect(stored).toBe(hash(token));
    expect(stored).not.toBe(token);
  });

  it('lowercases the address so a capital still finds the account', async () => {
    const { s, prisma } = svc();
    await s.request('  Ananya@Example.com ', 'https://app.test');
    expect(prisma.magicLink.create.mock.calls[0][0].data.email).toBe(EMAIL);
  });
});

describe('redeeming one', () => {
  const live = {
    id: 'ml-1', email: EMAIL, used: false,
    expiresAt: new Date(Date.now() + 60_000),
  };

  it('refuses an unknown, an expired and a used link with the same message', async () => {
    const cases = [
      null,
      { ...live, expiresAt: new Date(Date.now() - 1) },
      { ...live, used: true },
    ];
    for (const row of cases) {
      const { s } = svc({ magicLink: { findFirst: jest.fn().mockResolvedValue(row) } });
      await expect(s.consume('tok')).rejects.toBeInstanceOf(UnauthorizedException);
    }
  });

  it('burns the link conditionally, so two simultaneous uses cannot both win', async () => {
    const { s, prisma } = svc({
      magicLink: {
        findFirst: jest.fn().mockResolvedValue(live),
        // The row was already burned by a request that arrived first.
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    });
    await expect(s.consume('tok')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.magicLink.updateMany).toHaveBeenCalledWith({
      where: { id: 'ml-1', used: false },
      data: { used: true },
    });
  });

  it('refuses an account suspended between sending and opening', async () => {
    const { s } = svc({
      magicLink: { findFirst: jest.fn().mockResolvedValue(live) },
      user: { findFirst: jest.fn().mockResolvedValue({ id: 'u1', suspendedAt: new Date() }) },
    });
    await expect(s.consume('tok')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('hands back the user when there is no second factor', async () => {
    const { s } = svc({ magicLink: { findFirst: jest.fn().mockResolvedValue(live) } });
    await expect(s.consume('tok')).resolves.toEqual({
      userId: 'u1', email: EMAIL, role: 'CREATOR',
    });
  });

  it('DOES NOT bypass two-factor', async () => {
    const { s, twoFactor, pending } = svc({ magicLink: { findFirst: jest.fn().mockResolvedValue(live) } });
    twoFactor.isEnabled.mockResolvedValue(true);
    const out = await s.consume('tok');
    // Otherwise anyone with an inbox holds a bypass for exactly the accounts
    // that took security most seriously.
    expect(out).toEqual({ twoFactorRequired: true, pendingToken: 'pt', expiresIn: 300 });
    expect(pending.create).toHaveBeenCalledWith('u1');
  });

  it('never mints a session itself', async () => {
    const { s } = svc({ magicLink: { findFirst: jest.fn().mockResolvedValue(live) } });
    const out: any = await s.consume('tok');
    // auth.service owns session minting, so there is one place a session can
    // come into existence.
    expect(out.accessToken).toBeUndefined();
    expect(out.refreshToken).toBeUndefined();
  });
});

describe('housekeeping', () => {
  it('removes unopened expired links and keeps used ones', async () => {
    const { s, prisma } = svc({ magicLink: { deleteMany: jest.fn().mockResolvedValue({ count: 4 }) } });
    await expect(s.purgeExpired(new Date('2026-09-09'))).resolves.toBe(4);
    // Used rows are the record that a sign-in happened this way.
    expect(prisma.magicLink.deleteMany).toHaveBeenCalledWith({
      where: { used: false, expiresAt: { lt: new Date('2026-09-09') } },
    });
  });
});
