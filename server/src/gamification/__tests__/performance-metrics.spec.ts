import { GamificationService } from '../gamification.service';
import type { PrismaService } from '../../common/prisma.service';
import type { ReputationService } from '../../reviews/reputation.service';

/**
 * `getPerformanceMetrics` and the columns that lie by default.
 *
 * `CreatorProfile.completionRate` defaults to 100 and `trustScore` to 50, so an
 * untouched row describes a flawless record for an account that has done
 * nothing. `avgResponseTime` is worse: nothing in the codebase writes it, so its
 * zero is not a fast reply, it is no measurement at all.
 *
 * The score above it was fixed first; these sat two methods below the comment
 * explaining why they were wrong, and nothing called the endpoint, which is
 * exactly how they survived.
 */
describe('performance metrics', () => {
  const profileRow = {
    totalCampaigns: 0,
    totalEarnings: 0n,
    totalFollowers: 0,
    trustScore: 50,
    completionRate: 100,
    avgResponseTime: 0,
  };

  function makeService(rated: boolean) {
    const prisma = {
      creatorProfile: { findUnique: jest.fn().mockResolvedValue(profileRow) },
      escrow: { aggregate: jest.fn().mockResolvedValue({ _sum: {}, _count: { _all: 0 } }) },
      review: { aggregate: jest.fn().mockResolvedValue({ _avg: {}, _count: { _all: 0 } }) },
      milestone: { groupBy: jest.fn().mockResolvedValue([]) },
      content: { count: jest.fn().mockResolvedValue(0) },
    } as unknown as PrismaService;
    const reputation = {
      forCreator: jest.fn().mockResolvedValue({ rated }),
    } as unknown as ReputationService;
    return new GamificationService(prisma, reputation);
  }

  it('withholds the defaulted columns from an account with nothing to measure', async () => {
    const metrics = await makeService(false).getPerformanceMetrics('u1');

    // The stored row says 100 and 50. Neither was earned.
    expect(metrics.completionRate).toBeNull();
    expect(metrics.trustScore).toBeNull();
  });

  it('reports them once there is a settled deal behind them', async () => {
    const metrics = await makeService(true).getPerformanceMetrics('u1');

    expect(metrics.completionRate).toBe(100);
    expect(metrics.trustScore).toBe(50);
  });

  it('never reports a response time, because nothing records one', async () => {
    // Null rather than zero: zero reads as "answers instantly".
    for (const rated of [true, false]) {
      expect((await makeService(rated).getPerformanceMetrics('u1')).avgResponseTime).toBeNull();
    }
  });

  it('still reports what was actually counted', async () => {
    // The withholding must not turn into a blanket refusal to answer.
    const metrics = await makeService(false).getPerformanceMetrics('u1');

    expect(metrics.totalCampaigns).toBe(0);
    expect(metrics.dealsCompleted).toBe(0);
    expect(metrics.totalReviews).toBe(0);
  });
});
