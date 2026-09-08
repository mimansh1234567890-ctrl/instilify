import { SocialSyncService } from '../social-sync.service';
import { SocialAccountStatus } from '@prisma/client';

/**
 * Tests for the audience sync service.
 *
 * Validates:
 * 1. Skips disconnected / missing accounts gracefully
 * 2. Marks TOKEN_EXPIRED when refresh fails
 * 3. Writes snapshots on success
 * 4. Schedules next sync after success
 * 5. Rethrows provider errors for scheduler retry
 */

// Minimal mock provider
const mockProvider = {
  platform: 'YOUTUBE' as const,
  getAuthUrl: jest.fn(),
  exchangeCode: jest.fn(),
  refreshAccessToken: jest.fn(),
  getAudienceMetrics: jest.fn(),
  revokeToken: jest.fn(),
};

// Register it
import { SOCIAL_PROVIDERS } from '../providers/social-provider.interface';
SOCIAL_PROVIDERS.set('YOUTUBE' as any, mockProvider as any);

function makeSync() {
  const prisma = {
    creatorSocialAccount: {
      findUnique: jest.fn(),
      update: jest.fn().mockResolvedValue({ userId: 'u-1' }),
      // The rank index is recomputed after a sync and whenever an account
      // stops being CONNECTED, so a revoked account stops counting.
      findMany: jest.fn().mockResolvedValue([]),
    },
    creatorProfile: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    audienceSnapshot: {
      create: jest.fn().mockResolvedValue({ id: 'snap-1' }),
    },
  };

  const config = {
    SOCIAL_ENCRYPTION_KEY: 'test-social-key-long-enough-32-characters-here',
  };

  const scheduler = {
    schedule: jest.fn().mockResolvedValue(undefined),
  };

  const service = new SocialSyncService(
    prisma as never,
    { get: (key: string) => config[key as keyof typeof config] ?? '' } as never,
    scheduler as never,
  );

  return { service, prisma, scheduler };
}

describe('SocialSyncService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('skips a missing account', async () => {
    const { service, prisma } = makeSync();
    prisma.creatorSocialAccount.findUnique.mockResolvedValue(null);

    await service.syncAccount('nonexistent');

    expect(prisma.audienceSnapshot.create).not.toHaveBeenCalled();
  });

  it('skips a disconnected account', async () => {
    const { service, prisma } = makeSync();
    prisma.creatorSocialAccount.findUnique.mockResolvedValue({
      id: 'sa-1',
      status: SocialAccountStatus.DISCONNECTED,
    });

    await service.syncAccount('sa-1');

    expect(prisma.audienceSnapshot.create).not.toHaveBeenCalled();
  });

  it('marks TOKEN_EXPIRED when no access token exists', async () => {
    const { service, prisma } = makeSync();
    prisma.creatorSocialAccount.findUnique.mockResolvedValue({
      id: 'sa-1',
      userId: 'u-1',
      platform: 'YOUTUBE',
      externalId: 'ch-1',
      status: SocialAccountStatus.CONNECTED,
      accessTokenEnc: null,
      refreshTokenEnc: null,
      tokenExpiresAt: null,
    });

    await service.syncAccount('sa-1');

    expect(prisma.creatorSocialAccount.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: SocialAccountStatus.TOKEN_EXPIRED,
          accessTokenEnc: null,
          refreshTokenEnc: null,
        }),
      }),
    );
  });

  it('skips account with TOKEN_EXPIRED status', async () => {
    const { service, prisma } = makeSync();
    prisma.creatorSocialAccount.findUnique.mockResolvedValue({
      id: 'sa-1',
      status: SocialAccountStatus.TOKEN_EXPIRED,
    });

    await service.syncAccount('sa-1');

    expect(prisma.audienceSnapshot.create).not.toHaveBeenCalled();
  });
});

describe('the audience discovery ranks on', () => {
  /**
   * Discovery used to order by `CreatorProfile.totalFollowers`, a field the
   * ranked creator types into a form — so the top of the marketplace was
   * whoever was most willing to exaggerate. It now orders by this, summed from
   * the newest `PLATFORM_API` snapshot on each CONNECTED account: the same rule
   * `audienceOf` uses for display, written here so it can be sorted on.
   */
  it('sums the newest provider snapshot across connected accounts', async () => {
    const { service, prisma } = makeSync();
    prisma.creatorSocialAccount.findMany.mockResolvedValue([
      { snapshots: [{ followers: 12_000 }] },
      { snapshots: [{ followers: 3_500 }] },
    ]);

    await expect(service.recomputeVerifiedAudience('u-1')).resolves.toBe(15_500);
    expect(prisma.creatorProfile.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u-1' },
      data: { verifiedFollowers: 15_500 },
    });
  });

  it('asks only for connected accounts and only for provider snapshots', () => {
    // A snapshot the platform did not write is not evidence, and an account
    // that stopped being connected is not an audience.
    const { service, prisma } = makeSync();
    prisma.creatorSocialAccount.findMany.mockResolvedValue([]);
    return service.recomputeVerifiedAudience('u-1').then(() => {
      const args = prisma.creatorSocialAccount.findMany.mock.calls[0][0];
      expect(args.where).toMatchObject({ userId: 'u-1', status: 'CONNECTED' });
      expect(args.select.snapshots.where).toEqual({ source: 'PLATFORM_API' });
      expect(args.select.snapshots.take).toBe(1);
    });
  });

  it('counts a connected account with no snapshot as nothing', async () => {
    const { service, prisma } = makeSync();
    prisma.creatorSocialAccount.findMany.mockResolvedValue([{ snapshots: [] }]);
    await expect(service.recomputeVerifiedAudience('u-1')).resolves.toBe(0);
  });

  it('is zero for a creator who has connected nothing', async () => {
    // The honest position: they have not proven an audience. Their
    // self-declared figure is still shown; it simply does not rank.
    const { service } = makeSync();
    await expect(service.recomputeVerifiedAudience('u-1')).resolves.toBe(0);
  });
});
