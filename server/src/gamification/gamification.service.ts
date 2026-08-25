import { Injectable } from '@nestjs/common';

import { BadgeStatKey } from './badge-catalogue';
import { PrismaService } from '../common/prisma.service';

/**
 * Gamification: achievements, badges, creator score, wrapped stats, growth tracking.
 *
 * All metrics are derived from real data — campaigns completed, reviews earned,
 * escrows released. Nothing is self-reported or inflatable.
 */
@Injectable()
export class GamificationService {
  constructor(private prisma: PrismaService) {}

  // ── Badges & Achievements ─────────────────────────────────────────────

  async listBadges() {
    return this.prisma.badge.findMany({
      orderBy: { category: 'asc' },
    });
  }

  async getUserBadges(userId: string) {
    return this.prisma.userBadge.findMany({
      where: { userId },
      include: { badge: true },
      orderBy: { awardedAt: 'desc' },
    });
  }

  /**
   * Checks and awards badges the user has earned but not yet received.
   * Called after milestone completion, review submission, etc.
   */
  /**
   * The measurements every badge criterion is checked against.
   *
   * Extracted so awarding and progress read the same numbers: a badge that
   * says 40% on the achievements screen and then does not award would be a
   * bug the user could see, and two copies of this block is how that starts.
   */
  private async collectBadgeStats(userId: string): Promise<Record<BadgeStatKey, number>> {
    const [campaignCount, reviewCount, escrowCount, profile] = await Promise.all([
      this.prisma.campaignApplication.count({ where: { creatorId: userId, status: 'COMPLETED' } }),
      this.prisma.review.count({ where: { revieweeId: userId } }),
      this.prisma.escrow.count({ where: { creatorId: userId, status: 'RELEASED' } }),
      this.prisma.creatorProfile.findUnique({ where: { userId }, select: { totalFollowers: true, trustScore: true } }),
    ]);

    return {
      completedCampaigns: campaignCount,
      reviews: reviewCount,
      earnings: escrowCount,
      followers: profile?.totalFollowers ?? 0,
      trustScore: profile?.trustScore ?? 50,
    };
  }

  /**
   * Every badge, marked earned or not, with how far along the unearned ones
   * are. The achievements screen rendered a hardcoded list because nothing
   * served this; the badges, their thresholds and the user's real counts all
   * existed already, they were simply never joined up.
   */
  async getBadgeProgress(userId: string) {
    const [badges, mine, stats] = await Promise.all([
      this.prisma.badge.findMany({ orderBy: { category: 'asc' } }),
      this.prisma.userBadge.findMany({ where: { userId }, select: { badgeId: true, awardedAt: true } }),
      this.collectBadgeStats(userId),
    ]);
    const awardedAt = new Map(mine.map((m) => [m.badgeId, m.awardedAt]));

    return {
      stats,
      badges: badges.map((b) => {
        const criteria = (b.criteria ?? {}) as Record<string, number>;
        const keys = Object.entries(criteria).filter(([, t]) => typeof t === 'number' && t > 0);

        // A badge's progress is its least-satisfied criterion: three of four
        // thresholds met is not three quarters of the way to earning it.
        const ratios = keys.map(([k, threshold]) => {
          const val = (stats as any)[k];
          return typeof val === 'number' ? Math.min(val / threshold, 1) : 0;
        });

        return {
          id: b.id,
          name: b.name,
          description: b.description,
          iconUrl: b.iconUrl,
          category: b.category,
          earned: awardedAt.has(b.id),
          awardedAt: awardedAt.get(b.id) ?? null,
          progress: ratios.length ? Math.round(Math.min(...ratios) * 100) : null,
        };
      }),
    };
  }

  async checkAndAward(userId: string) {
    const badges = await this.prisma.badge.findMany();
    const existing = await this.prisma.userBadge.findMany({
      where: { userId },
      select: { badgeId: true },
    });
    const earned = new Set(existing.map((e) => e.badgeId));

    const stats = await this.collectBadgeStats(userId);

    const awarded: string[] = [];
    for (const badge of badges) {
      if (earned.has(badge.id)) continue;
      const criteria = badge.criteria as Record<string, number>;
      if (!criteria || typeof criteria !== 'object') continue;

      let qualifies = true;
      for (const [key, threshold] of Object.entries(criteria)) {
        const val = (stats as any)[key];
        if (val === undefined || val < threshold) { qualifies = false; break; }
      }

      if (qualifies) {
        await this.prisma.userBadge.create({ data: { userId, badgeId: badge.id } });
        awarded.push(badge.id);
      }
    }

    return { checked: badges.length, awarded };
  }

  // ── Creator Score ─────────────────────────────────────────────────────

  async getCreatorScore(userId: string) {
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { userId },
      select: {
        trustScore: true,
        completionRate: true,
        avgEngagement: true,
        avgResponseTime: true,
        totalCampaigns: true,
        totalEarnings: true,
        totalFollowers: true,
      },
    });

    const reviewAgg = await this.prisma.review.aggregate({
      where: { revieweeId: userId },
      _avg: { rating: true, communication: true, quality: true, timeliness: true, professionalism: true },
      _count: { _all: true },
    });

    const badgeCount = await this.prisma.userBadge.count({ where: { userId } });

    // Composite score (0-100)
    const trust = profile?.trustScore ?? 50;
    const completion = profile?.completionRate ?? 100;
    const avgRating = (reviewAgg._avg.rating ?? 3) * 20; // 1-5 → 20-100
    const responsiveness = Math.max(0, 100 - (profile?.avgResponseTime ?? 0) / 10);

    const compositeScore = Math.round(
      trust * 0.3 + completion * 0.25 + avgRating * 0.25 + responsiveness * 0.1 + Math.min(badgeCount * 5, 10) * 0.1,
    );

    return {
      compositeScore: Math.min(100, compositeScore),
      breakdown: {
        trust,
        completionRate: completion,
        avgRating: reviewAgg._avg.rating ?? 0,
        avgCommunication: reviewAgg._avg.communication ?? 0,
        avgQuality: reviewAgg._avg.quality ?? 0,
        avgTimeliness: reviewAgg._avg.timeliness ?? 0,
        avgProfessionalism: reviewAgg._avg.professionalism ?? 0,
        responsiveness: Math.round(responsiveness),
        totalReviews: reviewAgg._count._all,
        badgeCount,
      },
      profile: profile ?? null,
    };
  }

  // ── Creator Wrapped (Annual Summary) ──────────────────────────────────

  async getCreatorWrapped(userId: string, year: number) {
    const startOfYear = new Date(year, 0, 1);
    const endOfYear = new Date(year, 11, 31, 23, 59, 59);

    const [campaigns, escrows, reviews, content, milestones] = await Promise.all([
      this.prisma.campaignApplication.count({
        where: { creatorId: userId, appliedAt: { gte: startOfYear, lte: endOfYear } },
      }),
      this.prisma.escrow.findMany({
        where: { creatorId: userId, status: 'RELEASED', releasedAt: { gte: startOfYear, lte: endOfYear } },
        select: { creatorAmount: true, campaign: { select: { niche: true, platforms: true } } },
      }),
      this.prisma.review.findMany({
        where: { revieweeId: userId, createdAt: { gte: startOfYear, lte: endOfYear } },
        select: { rating: true },
      }),
      this.prisma.content.count({
        where: { creatorId: userId, createdAt: { gte: startOfYear, lte: endOfYear } },
      }),
      this.prisma.milestone.count({
        where: { creatorId: userId, status: 'APPROVED', approvedAt: { gte: startOfYear, lte: endOfYear } },
      }),
    ]);

    const totalEarnings = escrows.reduce((sum, e) => sum + Number(e.creatorAmount), 0);
    const avgRating = reviews.length > 0
      ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length
      : 0;

    // Top niches
    const nicheCounts = new Map<string, number>();
    for (const e of escrows) {
      const niche = e.campaign?.niche ?? 'other';
      nicheCounts.set(niche, (nicheCounts.get(niche) ?? 0) + 1);
    }
    const topNiches = [...nicheCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([niche, count]) => ({ niche, count }));

    // Top platforms
    const platCounts = new Map<string, number>();
    for (const e of escrows) {
      for (const p of e.campaign?.platforms ?? []) {
        platCounts.set(p, (platCounts.get(p) ?? 0) + 1);
      }
    }
    const topPlatforms = [...platCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([platform, count]) => ({ platform, count }));

    return {
      year,
      applicationsSubmitted: campaigns,
      dealsCompleted: escrows.length,
      totalEarnings,
      contentCreated: content,
      milestonesDelivered: milestones,
      avgRating: Math.round(avgRating * 10) / 10,
      totalReviews: reviews.length,
      topNiches,
      topPlatforms,
    };
  }

  // ── Growth Tracker ────────────────────────────────────────────────────

  async getGrowthData(userId: string, months = 6) {
    const now = new Date();
    const periods: { month: string; campaigns: number; earnings: bigint; reviews: number }[] = [];

    for (let i = months - 1; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 0, 23, 59, 59);
      const label = start.toISOString().slice(0, 7); // YYYY-MM

      const [campaignCount, escrowSum, reviewCount] = await Promise.all([
        this.prisma.campaignApplication.count({
          where: { creatorId: userId, status: 'COMPLETED', updatedAt: { gte: start, lte: end } },
        }),
        this.prisma.escrow.aggregate({
          where: { creatorId: userId, status: 'RELEASED', releasedAt: { gte: start, lte: end } },
          _sum: { creatorAmount: true },
        }),
        this.prisma.review.count({
          where: { revieweeId: userId, createdAt: { gte: start, lte: end } },
        }),
      ]);

      periods.push({
        month: label,
        campaigns: campaignCount,
        earnings: escrowSum._sum.creatorAmount ?? BigInt(0),
        reviews: reviewCount,
      });
    }

    // Follower history from social accounts
    const socialAccounts = await this.prisma.creatorSocialAccount.findMany({
      where: { userId },
      select: { platform: true, username: true, lastSyncedAt: true },
    });

    return { periods, socialAccounts };
  }

  // ── Performance Metrics ───────────────────────────────────────────────

  async getPerformanceMetrics(userId: string) {
    const [profile, escrows, reviews, milestones, content] = await Promise.all([
      this.prisma.creatorProfile.findUnique({
        where: { userId },
        select: { totalCampaigns: true, totalEarnings: true, completionRate: true, trustScore: true, avgResponseTime: true },
      }),
      this.prisma.escrow.aggregate({
        where: { creatorId: userId, status: 'RELEASED' },
        _sum: { creatorAmount: true },
        _count: { _all: true },
      }),
      this.prisma.review.aggregate({
        where: { revieweeId: userId },
        _avg: { rating: true },
        _count: { _all: true },
      }),
      this.prisma.milestone.groupBy({
        by: ['status'],
        where: { creatorId: userId },
        _count: { _all: true },
      }),
      this.prisma.content.count({ where: { creatorId: userId } }),
    ]);

    const milestoneBreakdown: Record<string, number> = {};
    for (const m of milestones) {
      milestoneBreakdown[m.status] = m._count._all;
    }

    return {
      totalCampaigns: profile?.totalCampaigns ?? 0,
      totalEarnings: escrows._sum.creatorAmount ?? BigInt(0),
      dealsCompleted: escrows._count._all,
      avgRating: reviews._avg.rating ?? 0,
      totalReviews: reviews._count._all,
      completionRate: profile?.completionRate ?? 100,
      trustScore: profile?.trustScore ?? 50,
      avgResponseTime: profile?.avgResponseTime ?? 0,
      contentPieces: content,
      milestoneBreakdown,
    };
  }
}
