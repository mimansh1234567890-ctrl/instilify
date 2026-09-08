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
  function makeService(badges: Array<{ id: string; criteria: unknown; name?: string }>, referralConversions = 0) {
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
      creatorProfile: {
        findUnique: jest.fn().mockResolvedValue(null),
        // Verified Pro writes the sort index beside the badge, in one
        // transaction. `updateMany` because a brand has no profile row.
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      creatorSocialAccount: { findMany: jest.fn().mockResolvedValue([]) },
      referral: { count: jest.fn().mockResolvedValue(referralConversions) },
      $transaction: jest.fn().mockImplementation((ops: unknown[]) => Promise.all(ops)),
    } as unknown as PrismaService;
    const service = new GamificationService(prisma, {} as ReputationService);
    return { service, created, prisma: prisma as never as { creatorProfile: { updateMany: jest.Mock } } };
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

  /**
   * Verified Pro is the one badge that changes where somebody appears in a search,
   * and the ordering reads a column rather than the badge table — Prisma cannot
   * order by a filtered relation count. So the award has to write both, or the
   * badge shows on the profile while the search goes on ignoring it.
   */
  describe('the badge that ranks', () => {
    it('writes the sort index in the same transaction as the badge', async () => {
      const { service, created, prisma } = makeService(
        [{ id: 'b-pro', name: 'Verified Pro', criteria: { referralConversions: 1 } }],
        1,
      );
      await service.checkAndAward('u-1');

      expect(created).toEqual(['b-pro']);
      expect(prisma.creatorProfile.updateMany).toHaveBeenCalledWith({
        where: { userId: 'u-1' },
        data: { verifiedPro: true },
      });
    });

    it('does not rank somebody whose referral has not converted', async () => {
      const { service, created, prisma } = makeService(
        [{ id: 'b-pro', name: 'Verified Pro', criteria: { referralConversions: 1 } }],
        0,
      );
      await service.checkAndAward('u-1');

      expect(created).toEqual([]);
      expect(prisma.creatorProfile.updateMany).not.toHaveBeenCalled();
    });

    it('leaves the index alone for every other badge', async () => {
      // Only Verified Pro carries a ranking consequence. A badge that quietly
      // lifted a search result would be a claim the card never made.
      const { service, created, prisma } = makeService(
        [{ id: 'b-other', name: 'Trusted Creator', criteria: { referralConversions: 1 } }],
        5,
      );
      await service.checkAndAward('u-1');

      // Awarded, and the ordering is untouched.
      expect(created).toEqual(['b-other']);
      expect(prisma.creatorProfile.updateMany).not.toHaveBeenCalled();
    });
  });
});
