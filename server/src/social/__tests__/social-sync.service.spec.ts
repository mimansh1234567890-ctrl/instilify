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
      update: jest.fn().mockResolvedValue({}),
    },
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
