import { SocialService } from '../social.service';
import { ContentPlatform, SocialAccountStatus } from '@prisma/client';

/**
 * The development shortcut that connected an account without OAuth.
 *
 * It wrote an AudienceSnapshot with `Math.random()` followers. That column's
 * `source` defaults to PLATFORM_API, so an invented number was recorded as
 * having come from the platform's own API — and the newest snapshot of a
 * connected account is exactly the figure the product treats as *verified*,
 * because it is the one a creator cannot type in. A random 10,000-60,000
 * always cleared "Ten Thousand Strong".
 *
 * The route carried only JwtAuthGuard, so any signed-in creator could reach it
 * wherever the server ran, production included.
 */
function makeService(env: string) {
  const config: Record<string, string> = {
    NODE_ENV: env,
    JWT_SECRET: 'test-jwt-secret-that-is-long-enough-for-hmac-signing',
    SOCIAL_ENCRYPTION_KEY: 'test-social-key-long-enough-32-characters-here',
  };

  const created: unknown[] = [];
  const prisma = {
    creatorSocialAccount: {
      upsert: jest.fn().mockResolvedValue({ id: 'sa-1' }),
      findUnique: jest.fn().mockResolvedValue({ id: 'sa-1', status: SocialAccountStatus.CONNECTED }),
    },
    audienceSnapshot: {
      create: jest.fn((args: unknown) => { created.push(args); return Promise.resolve({}); }),
    },
  };

  const service = new SocialService(
    prisma as never,
    { get: (k: string, fallback?: string) => config[k] ?? fallback ?? '' } as never,
    { schedule: jest.fn().mockResolvedValue(undefined) } as never,
  );
  return { service, prisma, snapshots: created };
}

describe('simulateConnect', () => {
  it('invents no audience figures', async () => {
    const { service, prisma, snapshots } = makeService('development');

    await service.simulateConnect('u1', ContentPlatform.INSTAGRAM);

    // Nothing was fetched from any platform, so there is nothing to record.
    expect(prisma.audienceSnapshot.create).not.toHaveBeenCalled();
    expect(snapshots).toEqual([]);
  });

  it('still makes the connection it is for', async () => {
    const { service, prisma } = makeService('development');

    await service.simulateConnect('u1', ContentPlatform.INSTAGRAM);

    expect(prisma.creatorSocialAccount.upsert).toHaveBeenCalled();
    const arg = prisma.creatorSocialAccount.upsert.mock.calls[0][0] as any;
    expect(arg.create.status).toBe(SocialAccountStatus.CONNECTED);
  });

  it('does not exist in production', async () => {
    const { service, prisma } = makeService('production');

    await expect(service.simulateConnect('u1', ContentPlatform.INSTAGRAM)).rejects.toThrow();
    expect(prisma.creatorSocialAccount.upsert).not.toHaveBeenCalled();
  });
});
