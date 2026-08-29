import { GamificationService } from '../gamification.service';
import type { PrismaService } from '../../common/prisma.service';
import type { ReputationService } from '../../reviews/reputation.service';

/**
 * A badge with no criteria is a badge nobody can fail.
 *
 * `Badge.criteria` is `Json @default("{}")`, so any row written without one
 * carries an empty object rather than null. `checkAndAward` guarded against
 * null and then looped over the criteria entries — of which an empty object has
 * none — leaving `qualifies` at its initial `true`. The badge was granted to
 * every account whose check ran, whatever that account had done.
 *
 * Two such badges existed: "Top 1% Creator — achieved top 1% engagement on the
 * platform" and "Verified Talent — passed identity and portfolio verification".
 * Both were seeded outside `BADGE_CATALOGUE`, so nothing typed their criteria
 * and nothing noticed they had none.
 */
describe('checkAndAward', () => {
  /** An account that has done nothing at all. */
  function makeService(badges: Array<{ id: string; criteria: unknown }>) {
    const created: string[] = [];
    const prisma = {
      badge: { findMany: jest.fn().mockResolvedValue(badges) },
      userBadge: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(({ data }: any) => {
          created.push(data.badgeId);
          return Promise.resolve(data);
        }),
      },
      campaignApplication: { count: jest.fn().mockResolvedValue(0) },
      review: { count: jest.fn().mockResolvedValue(0) },
      escrow: { count: jest.fn().mockResolvedValue(0) },
      creatorProfile: { findUnique: jest.fn().mockResolvedValue(null) },
      creatorSocialAccount: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;
    const service = new GamificationService(prisma, {} as ReputationService);
    return { service, created };
  }

  it('does not award a badge whose criteria are empty', async () => {
    const { service, created } = makeService([{ id: 'top-1pc', criteria: {} }]);

    const result = await service.checkAndAward('u1');

    expect(created).toEqual([]);
    expect(result.awarded).toEqual([]);
  });

  it('does not award a badge whose criteria are missing entirely', async () => {
    const { service, created } = makeService([{ id: 'verified-talent', criteria: null }]);

    await service.checkAndAward('u1');

    expect(created).toEqual([]);
  });

  it('still awards a badge whose thresholds are actually met', async () => {
    // trustScore falls back to 50 when no profile row exists, and that is a
    // real stat with a real threshold, so this one is earned.
    const { service, created } = makeService([{ id: 'trusted', criteria: { trustScore: 50 } }]);

    await service.checkAndAward('u1');

    expect(created).toEqual(['trusted']);
  });

  it('withholds a badge whose thresholds are not met', async () => {
    const { service, created } = makeService([
      { id: 'ten-campaigns', criteria: { completedCampaigns: 10 } },
    ]);

    await service.checkAndAward('u1');

    expect(created).toEqual([]);
  });
});
