import { GamificationService } from './gamification.service';
import { BADGE_CATALOGUE, BADGE_STAT_KEYS } from './badge-catalogue';
import type { PrismaService } from '../common/prisma.service';
import type { ReputationService } from '../reviews/reputation.service';

/**
 * A badge whose criteria key is not a stat key can never be awarded:
 * `checkAndAward` reads `stats[key]`, gets `undefined`, and disqualifies it —
 * silently, forever. These tests are the reason the catalogue's comment can
 * say the keys are checked.
 */
/**
 * Badge stats are counted from Prisma alone. The service also holds a
 * `ReputationService`, which the score delegates to — these tests must not
 * quietly start depending on it, so the stub refuses to be called.
 */
const noReputation = {
  forCreator: () => {
    throw new Error('collectBadgeStats must not need the reputation service');
  },
} as unknown as ReputationService;

describe('badge catalogue', () => {
  it('only uses criteria keys the service measures', () => {
    for (const badge of BADGE_CATALOGUE) {
      for (const key of Object.keys(badge.criteria)) {
        expect(BADGE_STAT_KEYS).toContain(key as any);
      }
    }
  });

  it('gives every badge at least one criterion', () => {
    for (const badge of BADGE_CATALOGUE) {
      expect(Object.keys(badge.criteria).length).toBeGreaterThan(0);
    }
  });

  it('uses positive finite thresholds', () => {
    for (const badge of BADGE_CATALOGUE) {
      for (const [key, threshold] of Object.entries(badge.criteria)) {
        expect(Number.isFinite(threshold)).toBe(true);
        expect(threshold as number).toBeGreaterThan(0);
      }
    }
  });

  it('keeps names unique — the seed upserts on name', () => {
    const names = BADGE_CATALOGUE.map((b) => b.name);
    expect(new Set(names).size).toBe(names.length);
  });

  /** Only what `collectBadgeStats` reads. */
  const prismaWith = (over: {
    profile?: unknown;
    accounts?: { snapshots: { followers: number }[] }[];
    referralConversions?: number;
  }) =>
    ({
      campaignApplication: { count: async () => 3 },
      review: { count: async () => 4 },
      escrow: { count: async () => 5 },
      // `in`, not `??` — passing null deliberately must not fall back.
      creatorProfile: { findUnique: async () => ('profile' in over ? over.profile : { trustScore: 7 }) },
      creatorSocialAccount: { findMany: async () => over.accounts ?? [] },
      // Converted referrals on either side of the invitation, which is what
      // Verified Pro is judged on.
      referral: { count: async () => over.referralConversions ?? 0 },
    }) as unknown as PrismaService;

  const statsFor = (prisma: PrismaService) =>
    (new GamificationService(prisma, noReputation) as any).collectBadgeStats('u1');

  it('measures exactly the keys the catalogue is allowed to use', async () => {
    expect(Object.keys(await statsFor(prismaWith({}))).sort()).toEqual([...BADGE_STAT_KEYS].sort());
  });

  it('has a neutral trust score with no profile', async () => {
    const stats = await statsFor(prismaWith({ profile: null }));
    expect(stats.trustScore).toBe(50);
  });

  /**
   * Both follower badges say "across connected accounts" in their own
   * description, and this counted `CreatorProfile.totalFollowers` — a field in
   * `EDITABLE_CREATOR_FIELDS`, which is to say a number typed into a form.
   * Rendered on a seeded account with nothing connected, "Reach 100,000
   * followers across connected accounts" showed 100%.
   */
  it('counts nothing when no account is connected, whatever the profile claims', async () => {
    // The typed figure has to be present and large, or this passes for the
    // wrong reason: a stub without it reads as zero under either
    // implementation, and the test would prove nothing.
    const stats = await statsFor(
      prismaWith({ profile: { trustScore: 7, totalFollowers: 10_000_000 }, accounts: [] }),
    );
    expect(stats.followers).toBe(0);
  });

  it('adds up the last figure each connected platform returned', async () => {
    const stats = await statsFor(
      prismaWith({ accounts: [{ snapshots: [{ followers: 12_000 }] }, { snapshots: [{ followers: 3_500 }] }] }),
    );
    expect(stats.followers).toBe(15_500);
  });

  it('counts a connected account that has never synced as nothing, not as missing', async () => {
    // Connecting is not the same as being read. A newly linked account with no
    // snapshot has no figure yet, and treating that as undefined would make the
    // whole sum NaN.
    const stats = await statsFor(
      prismaWith({ accounts: [{ snapshots: [] }, { snapshots: [{ followers: 900 }] }] }),
    );
    expect(stats.followers).toBe(900);
  });
});
