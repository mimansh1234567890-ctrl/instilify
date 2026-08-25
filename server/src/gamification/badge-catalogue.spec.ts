import { GamificationService } from './gamification.service';
import { BADGE_CATALOGUE, BADGE_STAT_KEYS } from './badge-catalogue';
import type { PrismaService } from '../common/prisma.service';

/**
 * A badge whose criteria key is not a stat key can never be awarded:
 * `checkAndAward` reads `stats[key]`, gets `undefined`, and disqualifies it —
 * silently, forever. These tests are the reason the catalogue's comment can
 * say the keys are checked.
 */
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

  it('measures exactly the keys the catalogue is allowed to use', async () => {
    const prisma = {
      campaignApplication: { count: async () => 3 },
      review: { count: async () => 4 },
      escrow: { count: async () => 5 },
      creatorProfile: { findUnique: async () => ({ totalFollowers: 6, trustScore: 7 }) },
    } as unknown as PrismaService;

    const stats = await (new GamificationService(prisma) as any).collectBadgeStats('u1');
    expect(Object.keys(stats).sort()).toEqual([...BADGE_STAT_KEYS].sort());
  });

  it('falls back to zero followers and a neutral trust score with no profile', async () => {
    const prisma = {
      campaignApplication: { count: async () => 0 },
      review: { count: async () => 0 },
      escrow: { count: async () => 0 },
      creatorProfile: { findUnique: async () => null },
    } as unknown as PrismaService;

    const stats = await (new GamificationService(prisma) as any).collectBadgeStats('u1');
    expect(stats.followers).toBe(0);
    expect(stats.trustScore).toBe(50);
  });
});
