import { DiscoverService } from '../discover.service';

/**
 * DiscoverService tests.
 *
 * Tests creator search filtering, pagination, and the AI matching flow
 * including cache hits, OpenAI integration, and graceful fallback.
 */

function mockPrisma() {
  return {
    creatorProfile: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    wallet: {
      findMany: jest.fn(),
    },
    /**
     * One grouped query per page answers "has this creator settled anything",
     * which is what tells UNRATED apart from badly rated. Empty by default, so
     * every creator in these fixtures is new — which is what they are.
     */
    escrow: {
      groupBy: jest.fn().mockResolvedValue([]),
    },
  } as any;
}

function mockRedis() {
  return {
    getCache: jest.fn().mockResolvedValue(null),
    setCache: jest.fn().mockResolvedValue(undefined),
  } as any;
}

function mockConfig(overrides: Record<string, string> = {}) {
  return {
    get: jest.fn((key: string, fallback?: string) => overrides[key] ?? fallback ?? ''),
  } as any;
}

function build(opts?: { prisma?: any; redis?: any; config?: any }) {
  const prisma = opts?.prisma ?? mockPrisma();
  const redis = opts?.redis ?? mockRedis();
  const config = opts?.config ?? mockConfig();
  const service = new DiscoverService(prisma, redis, config);
  return { service, prisma, redis };
}

describe('DiscoverService', () => {
  describe('searchCreators', () => {
    it('returns paginated results with total count', async () => {
      const creators = [
        { userId: 'u1', totalFollowers: 100000, user: { id: 'u1', name: 'Alice', handle: 'alice' } },
        { userId: 'u2', totalFollowers: 50000, user: { id: 'u2', name: 'Bob', handle: 'bob' } },
      ];
      const prisma = mockPrisma();
      prisma.creatorProfile.findMany.mockResolvedValue(creators);
      prisma.creatorProfile.count.mockResolvedValue(42);

      const { service } = build({ prisma });
      const result = await service.searchCreators({ page: 1, limit: 20 });

      expect(result.creators).toHaveLength(2);
      expect(result.total).toBe(42);
      expect(result.page).toBe(1);
      expect(result.totalPages).toBe(3); // ceil(42/20)
    });

    it('defaults to page 1 and limit 20', async () => {
      const prisma = mockPrisma();
      prisma.creatorProfile.findMany.mockResolvedValue([]);
      prisma.creatorProfile.count.mockResolvedValue(0);

      const { service } = build({ prisma });
      await service.searchCreators({});

      const findManyCall = prisma.creatorProfile.findMany.mock.calls[0][0];
      expect(findManyCall.skip).toBe(0);
      expect(findManyCall.take).toBe(20);
    });

    it('applies text query filter on name and handle', async () => {
      const prisma = mockPrisma();
      prisma.creatorProfile.findMany.mockResolvedValue([]);
      prisma.creatorProfile.count.mockResolvedValue(0);

      const { service } = build({ prisma });
      await service.searchCreators({ query: 'cooking' });

      const findManyCall = prisma.creatorProfile.findMany.mock.calls[0][0];
      expect(findManyCall.where.user.OR).toEqual([
        { name: { contains: 'cooking', mode: 'insensitive' } },
        { handle: { contains: 'cooking', mode: 'insensitive' } },
      ]);
    });

    it('applies niche filter', async () => {
      const prisma = mockPrisma();
      prisma.creatorProfile.findMany.mockResolvedValue([]);
      prisma.creatorProfile.count.mockResolvedValue(0);

      const { service } = build({ prisma });
      await service.searchCreators({ niche: 'fitness' });

      const findManyCall = prisma.creatorProfile.findMany.mock.calls[0][0];
      expect(findManyCall.where.niche).toEqual({ contains: 'fitness', mode: 'insensitive' });
    });

    it('applies minFollowers filter', async () => {
      const prisma = mockPrisma();
      prisma.creatorProfile.findMany.mockResolvedValue([]);
      prisma.creatorProfile.count.mockResolvedValue(0);

      const { service } = build({ prisma });
      await service.searchCreators({ minFollowers: 10000 });

      const findManyCall = prisma.creatorProfile.findMany.mock.calls[0][0];
      expect(findManyCall.where.totalFollowers).toEqual({ gte: 10000 });
    });

    it('applies platform filter', async () => {
      const prisma = mockPrisma();
      prisma.creatorProfile.findMany.mockResolvedValue([]);
      prisma.creatorProfile.count.mockResolvedValue(0);

      const { service } = build({ prisma });
      await service.searchCreators({ platforms: ['INSTAGRAM', 'TIKTOK'] });

      const findManyCall = prisma.creatorProfile.findMany.mock.calls[0][0];
      expect(findManyCall.where.platforms).toEqual({ hasSome: ['INSTAGRAM', 'TIKTOK'] });
    });

    it('returns empty state cleanly', async () => {
      const prisma = mockPrisma();
      prisma.creatorProfile.findMany.mockResolvedValue([]);
      prisma.creatorProfile.count.mockResolvedValue(0);

      const { service } = build({ prisma });
      const result = await service.searchCreators({ query: 'nonexistent' });

      expect(result.creators).toEqual([]);
      expect(result.total).toBe(0);
      expect(result.totalPages).toBe(0);
    });
  });

  describe('aiMatch', () => {
    it('returns cached results when available', async () => {
      const prisma = mockPrisma();
      const redis = mockRedis();
      redis.getCache.mockResolvedValue(['u1', 'u3']);
      prisma.creatorProfile.findMany.mockResolvedValue([
        { userId: 'u1', user: { id: 'u1', name: 'Alice' } },
        { userId: 'u3', user: { id: 'u3', name: 'Charlie' } },
      ]);

      const { service } = build({ prisma, redis });
      const result = await service.aiMatch('Looking for fitness creators');

      expect(result.source).toBe('cache');
      expect(result.creators).toHaveLength(2);
      // Should not call OpenAI when cache hits
    });

    it('returns empty when no creators exist', async () => {
      const prisma = mockPrisma();
      const redis = mockRedis();
      prisma.creatorProfile.findMany.mockResolvedValue([]);

      const { service } = build({ prisma, redis });
      const result = await service.aiMatch('Find me beauty influencers');

      expect(result.source).toBe('empty');
      expect(result.creators).toEqual([]);
    });

    it('falls back to engagement sort when AI fails', async () => {
      const prisma = mockPrisma();
      const redis = mockRedis();
      const creators = [
        { userId: 'u1', avgEngagement: 2, user: { id: 'u1', name: 'Low' } },
        { userId: 'u2', avgEngagement: 8, user: { id: 'u2', name: 'High' } },
        { userId: 'u3', avgEngagement: 5, user: { id: 'u3', name: 'Mid' } },
      ];
      prisma.creatorProfile.findMany.mockResolvedValue(creators);

      const { service } = build({ prisma, redis });

      // The OpenAI client was constructed with an empty key, so calling it
      // will throw. That exercises the fallback path.
      const result = await service.aiMatch('Tech creators for SaaS launch', undefined, 2);

      expect(result.source).toBe('fallback');
      expect(result.creators).toHaveLength(2);
      // Sorted by engagement desc: High(8), Mid(5)
      expect(result.creators[0].userId).toBe('u2');
      expect(result.creators[1].userId).toBe('u3');
    }, 10000);
  });

  describe('getLeaderboard', () => {
    it('returns top earners from wallet', async () => {
      const { service, prisma } = build();
      prisma.wallet.findMany.mockResolvedValueOnce([
        { userId: 'u1', totalEarned: 5000000n, user: { name: 'Alice', handle: 'alice', role: 'CREATOR', avatarUrl: null } },
      ]);
      const res = await service.getLeaderboard('earnings');
      expect(prisma.wallet.findMany).toHaveBeenCalled();
      expect(res).toHaveLength(1);
      expect(res[0].name).toBe('Alice');
      expect(res[0].value).toBe('₹50,000');
    });

    it('returns top profiles by engagement', async () => {
      const { service, prisma } = build();
      prisma.creatorProfile.findMany.mockResolvedValueOnce([
        { userId: 'u2', avgEngagement: 5.4, user: { name: 'Bob', handle: 'bob' } },
      ]);
      const res = await service.getLeaderboard('engagement');
      expect(prisma.creatorProfile.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ orderBy: { avgEngagement: 'desc' } })
      );
      expect(res).toHaveLength(1);
      expect(res[0].value).toBe('5.4%');
    });
  });
});


describe('an unrated creator is new, not average', () => {
  /**
   * `CreatorProfile.trustScore` defaults to 50 and `completionRate` to 100.
   * The search response spread both onto every card, so a creator who had never
   * worked was published to brands as an average one — the exact claim
   * `ReputationService` refuses to make on the profile screen while the card
   * beside it went on making it.
   */
  it('withholds the defaulted score from somebody who has settled nothing', async () => {
    const prisma = mockPrisma();
    prisma.creatorProfile.findMany.mockResolvedValue([
      { userId: 'u-new', totalFollowers: 0, trustScore: 50, completionRate: 100, user: { id: 'u-new' } },
    ]);
    prisma.creatorProfile.count.mockResolvedValue(1);
    const { service } = build({ prisma });

    const { creators } = await service.searchCreators({});
    expect(creators[0].rated).toBe(false);
    expect(creators[0].trustScore).toBeNull();
    expect(creators[0].completionRate).toBeNull();
  });

  it('reports the score of somebody who has', async () => {
    const prisma = mockPrisma();
    prisma.creatorProfile.findMany.mockResolvedValue([
      { userId: 'u-proven', totalFollowers: 0, trustScore: 88, completionRate: 95, user: { id: 'u-proven' } },
    ]);
    prisma.creatorProfile.count.mockResolvedValue(1);
    prisma.escrow.groupBy.mockResolvedValue([{ creatorId: 'u-proven' }]);
    const { service } = build({ prisma });

    const { creators } = await service.searchCreators({});
    expect(creators[0].rated).toBe(true);
    expect(creators[0].trustScore).toBe(88);
  });

  it('asks once for the whole page, not once per creator', async () => {
    // `forCreator` is four queries; eighty of them to answer twenty yes/nos is
    // not a search page.
    const prisma = mockPrisma();
    prisma.creatorProfile.findMany.mockResolvedValue(
      Array.from({ length: 20 }, (_, i) => ({ userId: `u${i}`, totalFollowers: 0, user: { id: `u${i}` } })),
    );
    prisma.creatorProfile.count.mockResolvedValue(20);
    const { service } = build({ prisma });

    await service.searchCreators({});
    expect(prisma.escrow.groupBy).toHaveBeenCalledTimes(1);
  });
});
