import { GamificationService } from '../gamification.service';

/**
 * `GET /gamification/score/:userId` takes its subject from the path, so any
 * authenticated user can ask for any creator's score. What came back was the
 * stored `CreatorProfile` row, spread in whole under `profile`.
 *
 * That row carries `totalEarnings` — a figure no public path returns at all,
 * not even with every visibility flag on — beside `totalFollowers` and
 * `avgEngagement`, the two that `showAudienceSize` governs.
 * `UsersService.findPublicProfile` was honouring that flag while this endpoint
 * handed the same numbers over next to it, so a creator who had turned their
 * audience size off was still showing it here, plus what they had ever earned.
 *
 * Own score, everything. Someone else's, what they agreed to show.
 */

const CREATOR = 'creator-1';
const STRANGER = 'brand-9';

const STORED = {
  trustScore: 72,
  completionRate: 95,
  avgEngagement: 4.2,
  avgResponseTime: 0,
  totalCampaigns: 11,
  totalEarnings: 4_500_000n,
  totalFollowers: 120_000,
};

function makeService(opts: { showAudienceSize?: boolean | null } = {}) {
  const prisma = {
    creatorProfile: { findUnique: jest.fn().mockResolvedValue({ ...STORED }) },
    review: {
      aggregate: jest.fn().mockResolvedValue({
        _avg: { rating: 4.5, communication: 4, quality: 5, timeliness: 4, professionalism: 5 },
        _count: { _all: 8 },
      }),
    },
    userBadge: { count: jest.fn().mockResolvedValue(3) },
    privacyPreference: {
      findUnique: jest.fn().mockResolvedValue(
        opts.showAudienceSize === undefined || opts.showAudienceSize === null
          ? null // No row: nobody has changed anything yet.
          : { showAudienceSize: opts.showAudienceSize },
      ),
    },
  };
  const reputation = {
    forCreator: jest.fn().mockResolvedValue({
      score: 78,
      rated: true,
      reason: null,
      weights: {},
      factors: {},
    }),
  };
  return { service: new GamificationService(prisma as never, reputation as never), prisma };
}

describe('a creator reading their own score', () => {
  it('sees the stored row, earnings included', async () => {
    const { service, prisma } = makeService({ showAudienceSize: false });
    const result: any = await service.getCreatorScore(CREATOR, CREATOR);

    expect(result.profile).toEqual(STORED);
    // Their own setting is about strangers; it is not consulted for them.
    expect(prisma.privacyPreference.findUnique).not.toHaveBeenCalled();
  });
});

describe('someone else reading a creator’s score', () => {
  it('NEVER SEES LIFETIME EARNINGS, whatever the visibility settings say', async () => {
    const { service } = makeService({ showAudienceSize: true });
    const result: any = await service.getCreatorScore(CREATOR, STRANGER);

    expect(result.profile).not.toHaveProperty('totalEarnings');
  });

  it('sees audience figures when the creator shows them', async () => {
    const { service } = makeService({ showAudienceSize: true });
    const result: any = await service.getCreatorScore(CREATOR, STRANGER);

    expect(result.profile.totalFollowers).toBe(STORED.totalFollowers);
    expect(result.profile.avgEngagement).toBe(STORED.avgEngagement);
  });

  it('DOES NOT when the creator has turned them off — omitted, not zeroed', async () => {
    const { service } = makeService({ showAudienceSize: false });
    const result: any = await service.getCreatorScore(CREATOR, STRANGER);

    expect(result.profile).not.toHaveProperty('totalFollowers');
    expect(result.profile).not.toHaveProperty('avgEngagement');
    // A zero would be a claim about the account rather than a refusal to answer.
    expect(result.profile.totalFollowers).toBeUndefined();
  });

  it('shows them when no preference row exists — absent means default, and the default is to show', async () => {
    const { service } = makeService({ showAudienceSize: null });
    const result: any = await service.getCreatorScore(CREATOR, STRANGER);

    expect(result.profile.totalFollowers).toBe(STORED.totalFollowers);
  });

  it('still returns the reputational figures, which are what the score is for', async () => {
    const { service } = makeService({ showAudienceSize: false });
    const result: any = await service.getCreatorScore(CREATOR, STRANGER);

    expect(result.compositeScore).toBe(78);
    expect(result.profile.trustScore).toBe(STORED.trustScore);
    expect(result.profile.completionRate).toBe(STORED.completionRate);
    expect(result.profile.totalCampaigns).toBe(STORED.totalCampaigns);
    expect(result.breakdown.totalReviews).toBe(8);
  });
});

describe('a creator with no profile row', () => {
  it('is null rather than an empty object', async () => {
    const { service, prisma } = makeService();
    prisma.creatorProfile.findUnique.mockResolvedValue(null);

    const result: any = await service.getCreatorScore(CREATOR, STRANGER);
    expect(result.profile).toBeNull();
  });
});
