import { DiscoverService } from '../discover.service';
import { visibleCreator } from '../visibility';

/**
 * Discovery spread `{ ...creatorProfile }` into its responses in four places,
 * and a Prisma `include` with no `select` fetches the whole row. So the search
 * results a brand browses carried every rate the creator had set, every
 * per-platform follower count, their demographics, and `totalEarnings` — which
 * no public path anywhere returns, under any setting.
 *
 * `UsersService.findPublicProfile` had been honouring `showAudienceSize` and
 * `showRates` the whole time. Clicking a card led to a profile screen that
 * withheld the same numbers the card had just printed.
 *
 * `visibleCreator` is now the single answer to "what may a stranger see", and
 * these tests pin it — including the parts it would be easy to prune
 * cosmetically: the per-platform counts, the provider snapshots, and the
 * audience total derived from them.
 */

const ROW = {
  userId: 'creator-1',
  niche: 'fitness',
  totalFollowers: 120_000,
  avgEngagement: 4.2,
  verifiedFollowers: 98_000,
  instagramFollowers: 80_000,
  youtubeSubscribers: 18_000,
  followerProofUrl: 'https://example.test/proof.png',
  audienceData: { ageRanges: { '18-24': 0.6 } },
  ratePerPost: 50_000n,
  ratePerStory: 20_000n,
  ratePerReel: 70_000n,
  ratePerVideo: 120_000n,
  minimumBudget: 100_000n,
  trustScore: 72,
  completionRate: 95,
  totalCampaigns: 11,
  totalEarnings: 4_500_000n,
  user: {
    id: 'creator-1',
    name: 'A Creator',
    handle: 'acreator',
    privacy: null as null | { showRates?: boolean; showAudienceSize?: boolean },
    socialAccounts: [
      {
        platform: 'INSTAGRAM',
        username: 'acreator',
        snapshots: [{ followers: 98_000, source: 'PLATFORM_API', fetchedAt: new Date() }],
      },
    ],
  },
};

const rowWith = (privacy: { showRates?: boolean; showAudienceSize?: boolean } | null) => ({
  ...ROW,
  user: { ...ROW.user, privacy },
});

describe('what a stranger sees of a creator row', () => {
  it('NEVER SEES LIFETIME EARNINGS — no setting grants it, so the answer is no', () => {
    // Everything on: still not this one.
    const shown: any = visibleCreator(rowWith({ showRates: true, showAudienceSize: true }));
    expect(shown).not.toHaveProperty('totalEarnings');
  });

  it('sees everything else when nothing has been turned off', () => {
    const shown: any = visibleCreator(rowWith(null));

    expect(shown.ratePerPost).toBe(ROW.ratePerPost);
    expect(shown.totalFollowers).toBe(ROW.totalFollowers);
    expect(shown.trustScore).toBe(ROW.trustScore);
    // Absent preference row means default, and the default is to show — a row
    // exists only once someone has changed something.
    expect(shown.user.socialAccounts[0].snapshots).toHaveLength(1);
  });

  it('DROPS EVERY RATE when the creator has turned rates off', () => {
    const shown: any = visibleCreator(rowWith({ showRates: false }));

    for (const key of ['ratePerPost', 'ratePerStory', 'ratePerReel', 'ratePerVideo', 'minimumBudget']) {
      expect(shown).not.toHaveProperty(key);
    }
    // Omitted, not zeroed: a zero is a claim about the account.
    expect(shown.ratePerPost).toBeUndefined();
    // And nothing else moves.
    expect(shown.totalFollowers).toBe(ROW.totalFollowers);
  });

  it('DROPS AUDIENCE SIZE IN EVERY FORM IT TAKES, not just the headline number', () => {
    const shown: any = visibleCreator(rowWith({ showAudienceSize: false }));

    for (const key of [
      'totalFollowers',
      'avgEngagement',
      'verifiedFollowers',
      'instagramFollowers',
      'youtubeSubscribers',
      'followerProofUrl',
      'audienceData',
    ]) {
      expect(shown).not.toHaveProperty(key);
    }
  });

  it('strips the provider snapshots too — they are the same number with evidence attached', () => {
    const shown: any = visibleCreator(rowWith({ showAudienceSize: false }));

    expect(shown.user.socialAccounts).toHaveLength(1);
    expect(shown.user.socialAccounts[0]).not.toHaveProperty('snapshots');
    // That an account is connected is not itself audience size, so it stays.
    expect(shown.user.socialAccounts[0].platform).toBe('INSTAGRAM');
  });

  it('never hands the privacy row itself back to the caller', () => {
    const shown: any = visibleCreator(rowWith({ showRates: false }));
    expect(shown.user).not.toHaveProperty('privacy');
  });

  it('keeps the reputational fields, which are what discovery is for', () => {
    const shown: any = visibleCreator(rowWith({ showRates: false, showAudienceSize: false }));

    expect(shown.trustScore).toBe(ROW.trustScore);
    expect(shown.completionRate).toBe(ROW.completionRate);
    expect(shown.totalCampaigns).toBe(ROW.totalCampaigns);
    expect(shown.niche).toBe(ROW.niche);
  });
});

// ── The wiring, not just the rule ──────────────────────────────────────────

function build(profiles: any[]) {
  const prisma = {
    creatorProfile: {
      findMany: jest.fn().mockResolvedValue(profiles),
      count: jest.fn().mockResolvedValue(profiles.length),
    },
    escrow: { groupBy: jest.fn().mockResolvedValue([]) },
  };
  const redis = { getCache: jest.fn().mockResolvedValue(null), setCache: jest.fn() };
  const config = { get: jest.fn().mockReturnValue('test-key') };
  return {
    service: new DiscoverService(prisma as never, redis as never, config as never),
    prisma,
  };
}

describe('searchCreators', () => {
  it('applies the rule rather than spreading the row', async () => {
    const { service } = build([rowWith({ showRates: false, showAudienceSize: false })]);

    const { creators } = (await service.searchCreators({})) as any;

    expect(creators[0]).not.toHaveProperty('totalEarnings');
    expect(creators[0]).not.toHaveProperty('ratePerPost');
    expect(creators[0]).not.toHaveProperty('totalFollowers');
  });

  it('WITHHOLDS THE DERIVED AUDIENCE TOTAL TOO — it is assembled from the numbers it would replace', async () => {
    const { service } = build([rowWith({ showAudienceSize: false })]);

    const { creators } = (await service.searchCreators({})) as any;

    // Pruning the columns and then publishing the sum of them says the quiet
    // part anyway.
    expect(creators[0]).not.toHaveProperty('audience');
  });

  it('still reports audience for a creator who shows it', async () => {
    const { service } = build([rowWith({ showAudienceSize: true })]);

    const { creators } = (await service.searchCreators({})) as any;

    expect(creators[0].audience.selfReportedFollowers).toBe(ROW.totalFollowers);
    expect(creators[0].audience.verifiedFollowers).toBe(98_000);
  });

  it('asks the database for the privacy flags in the same query as the row', async () => {
    const { service, prisma } = build([rowWith(null)]);
    await service.searchCreators({});

    const select = prisma.creatorProfile.findMany.mock.calls[0][0].include.user.select;
    // Decided in the same breath as fetching, so no later caller can return the
    // row before a second read has run.
    expect(select.privacy).toEqual({ select: { showRates: true, showAudienceSize: true } });
  });
});
