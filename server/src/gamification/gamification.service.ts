import { BadRequestException, Injectable } from '@nestjs/common';

import { VERIFIED_PRO, type BadgeStatKey } from './badge-catalogue';
import { calendarYearRangeUtc } from '../tax/withholding';
import { PrismaService } from '../common/prisma.service';
import { SocialAccountStatus } from '@prisma/client';

import { ReputationService } from '../reviews/reputation.service';
import { clampWindow } from '../common/pagination';

/** Five years of growth is already more than any card plots. */
const MAX_GROWTH_MONTHS = 60;

/**
 * Gamification: achievements, badges, creator score, wrapped stats, growth tracking.
 *
 * Badges and stats are derived from real data — campaigns completed, reviews
 * earned, escrows released. Nothing is self-reported or inflatable.
 *
 * The score is not computed here. `ReputationService` owns it, publishes its
 * weights, and refuses to rate a creator with no settled deals; this class had
 * a second formula that filled every gap with an assumption instead.
 */
@Injectable()
export class GamificationService {
  constructor(
    private prisma: PrismaService,
    private reputation: ReputationService,
  ) {}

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
   *
   * Called when work is approved (`MilestonesService.approve`), when a review
   * lands (`ReviewsService.create`), when a referral converts, and when the
   * user taps the button.
   *
   * The first two are new. This comment used to claim them while nothing did
   * either, and the reason was the import graph: `GamificationModule` pulled in
   * the whole of `ReviewsModule` to reach `ReputationService`, so calling this
   * from reviews closed a cycle. `ReputationModule` was split out — it depends
   * on nothing but Prisma — and the cycle went with it, no `forwardRef`
   * required.
   *
   * Both new callers are best-effort and run after their own work is committed.
   * A badge is a consequence of approved work or of a review, never a condition
   * of it, and `getBadgeProgress` measures live either way — so the worst a
   * failure here costs is a badge granted on the next event instead of this
   * one.
   */
  /**
   * The measurements every badge criterion is checked against.
   *
   * Extracted so awarding and progress read the same numbers: a badge that
   * says 40% on the achievements screen and then does not award would be a
   * bug the user could see, and two copies of this block is how that starts.
   */
  private async collectBadgeStats(userId: string): Promise<Record<BadgeStatKey, number>> {
    const [campaignCount, reviewCount, escrowCount, profile, connected, referralConversions] = await Promise.all([
      this.prisma.campaignApplication.count({ where: { creatorId: userId, status: 'COMPLETED' } }),
      this.prisma.review.count({ where: { revieweeId: userId } }),
      this.prisma.escrow.count({ where: { creatorId: userId, status: 'RELEASED' } }),
      this.prisma.creatorProfile.findUnique({ where: { userId }, select: { trustScore: true } }),
      /*
       * The connected accounts, and the last figure each platform returned.
       *
       * Both follower badges say "across connected accounts" in their own
       * description, and this counted `CreatorProfile.totalFollowers` — a field
       * in `EDITABLE_CREATOR_FIELDS`, which is to say a number the creator
       * types into a form. Rendered on a seeded account with no connected
       * account at all, "Reach 100,000 followers across connected accounts"
       * showed 100%.
       *
       * Nothing connected now means nothing measured, so the badge is not
       * awarded rather than awarded on a claim. `checkAndAward` only ever
       * inserts, so this changes what is granted from here and what the
       * progress bars say; it takes nothing away from anyone who already has
       * one.
       */
      this.prisma.creatorSocialAccount.findMany({
        where: { userId, status: SocialAccountStatus.CONNECTED },
        select: {
          snapshots: { orderBy: { fetchedAt: 'desc' }, take: 1, select: { followers: true } },
        },
      }),
      /*
       * Converted referrals on either side of the invitation.
       *
       * A referral only converts once the referred party completes a funded
       * deal, so this counts settled outcomes and not sign-ups — the same rule
       * the creator score follows, and for the same reason: an account is cheap
       * and a delivered campaign is not.
       */
      this.prisma.referral.count({
        where: { status: 'converted', OR: [{ referrerId: userId }, { referredId: userId }] },
      }),
    ]);

    return {
      completedCampaigns: campaignCount,
      reviews: reviewCount,
      earnings: escrowCount,
      followers: connected.reduce((sum, a) => sum + (a.snapshots[0]?.followers ?? 0), 0),
      trustScore: profile?.trustScore ?? 50,
      referralConversions,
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
      const criteria = badge.criteria as Record<string, number> | null;
      /*
       * `Badge.criteria` is `Json @default("{}")`, so a badge written without
       * one arrives here as an empty object, not null. The loop below then had
       * nothing to check and left `qualifies` at its initial `true`, awarding
       * the badge to every account whose check ran, whatever it had done.
       *
       * No criteria means no way to have earned it, so it is withheld. The
       * catalogue types every badge's criteria against the stat keys, which is
       * what keeps a real badge from landing in this branch by accident.
       */
      const thresholds =
        criteria && typeof criteria === 'object' ? Object.entries(criteria) : [];
      if (thresholds.length === 0) continue;

      let qualifies = true;
      for (const [key, threshold] of thresholds) {
        const val = (stats as any)[key];
        if (val === undefined || val < threshold) { qualifies = false; break; }
      }

      if (qualifies) {
        /**
         * Verified Pro carries a sort index, and the two move together.
         *
         * `UserBadge` is the source of truth; `CreatorProfile.verifiedPro` is
         * how discovery orders on it, because Prisma cannot order by a filtered
         * relation count. Writing them in one transaction is what stops a badge
         * being shown on a profile while the search it should have lifted goes
         * on ignoring it.
         *
         * `updateMany` rather than `update`: a brand has no `CreatorProfile`
         * and can earn this badge too, and a missing row is not an error here.
         */
        if (badge.name === VERIFIED_PRO) {
          await this.prisma.$transaction([
            this.prisma.userBadge.create({ data: { userId, badgeId: badge.id } }),
            this.prisma.creatorProfile.updateMany({ where: { userId }, data: { verifiedPro: true } }),
          ]);
        } else {
          await this.prisma.userBadge.create({ data: { userId, badgeId: badge.id } });
        }
        awarded.push(badge.id);
      }
    }

    return { checked: badges.length, awarded };
  }

  // ── Creator Score ─────────────────────────────────────────────────────

  /**
   * `viewerId` is who is asking. A creator looking at their own score sees the
   * stored row; anyone else sees what that creator has agreed to show.
   *
   * This route takes the subject from the path, so every authenticated user
   * could read every creator's row — and the row carries `totalEarnings`, which
   * no public path returns at all, not even with every visibility flag on.
   * `totalFollowers` and `avgEngagement` are the two `showAudienceSize`
   * governs, and `UsersService.findPublicProfile` was honouring that flag while
   * this returned the same numbers beside it.
   *
   * Omitted rather than zeroed, for the reason given there: a zero is a
   * statement about the account, and a client cannot tell it from a refusal.
   */
  async getCreatorScore(userId: string, viewerId?: string) {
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

    /**
     * The number comes from `ReputationService`, which is the one place a
     * creator's standing is defined.
     *
     * What stood here was a second formula, and every gap in it was filled with
     * an assumption: `trustScore ?? 50`, `completionRate ?? 100`,
     * `rating ?? 3`, and a responsiveness of 100 whenever no response time had
     * been recorded — which is always, since nothing in the codebase writes
     * `avgResponseTime`. A creator who registered a moment ago and had done
     * nothing scored 65 out of 100 and was labelled "Building". The breakdown
     * shipped alongside it reported zero reviews while the total carried
     * fifteen points of three-star rating that nobody had given.
     *
     * `rated` and `reason` are additive, so the response keeps the shape
     * callers already expect. `compositeScore` is now null rather than
     * invented when there is nothing to go on.
     */
    const reputation = await this.reputation.forCreator(userId);

    return {
      compositeScore: reputation.score,
      rated: reputation.rated,
      reason: reputation.reason ?? null,
      weights: reputation.weights,
      factors: reputation.factors,
      breakdown: {
        /*
         * `CreatorProfile.trustScore` defaults to 50 and `completionRate` to
         * 100 in the schema, so an untouched row reports a perfect completion
         * record for someone who has completed nothing. Those are column
         * defaults, not measurements, and a caller cannot tell the difference
         * — so until there is a settled deal to measure, they are withheld
         * rather than passed on as if they had been earned.
         */
        trust: reputation.rated ? profile?.trustScore ?? null : null,
        completionRate: reputation.rated ? profile?.completionRate ?? null : null,
        avgRating: reviewAgg._avg.rating ?? 0,
        avgCommunication: reviewAgg._avg.communication ?? 0,
        avgQuality: reviewAgg._avg.quality ?? 0,
        avgTimeliness: reviewAgg._avg.timeliness ?? 0,
        avgProfessionalism: reviewAgg._avg.professionalism ?? 0,
        totalReviews: reviewAgg._count._all,
        badgeCount,
      },
      /* The stored row as it is, column defaults included — not an assessment. */
      profile: await this.visibleProfile(userId, viewerId, profile),
    };
  }

  /** The score row as the asker is allowed to see it. */
  private async visibleProfile<T extends { totalEarnings: bigint; totalFollowers: number; avgEngagement: number }>(
    userId: string,
    viewerId: string | undefined,
    profile: T | null,
  ) {
    if (!profile) return null;
    if (viewerId === userId) return profile;

    const privacy = await this.prisma.privacyPreference.findUnique({
      where: { userId },
      select: { showAudienceSize: true },
    });
    // Absent means default, and the default is to show — a row only exists once
    // someone has changed something, so treating it as "hide" would blank every
    // existing creator the moment this shipped.
    const showAudienceSize = privacy?.showAudienceSize ?? true;

    const { totalEarnings: _earnings, totalFollowers, avgEngagement, ...rest } = profile;
    return {
      ...rest,
      ...(showAudienceSize ? { totalFollowers, avgEngagement } : {}),
    };
  }

  // ── Creator Wrapped (Annual Summary) ──────────────────────────────────

  async getCreatorWrapped(userId: string, year: number) {
    /**
     * A year, or a refusal.
     *
     * `@Query('year') year?: number` converts `?year=abc` to NaN, and NaN is
     * not nullish — so it passed the `??` default, reached `new Date(NaN, 0, 1)`
     * and became an Invalid Date that Prisma rejects deep inside the query. A
     * mistyped query string answered 500 where it should have answered 400.
     * `getTaxSummary` had the same shape and the same fix.
     */
    if (!Number.isInteger(year) || year < 2000 || year > 2200) {
      throw new BadRequestException('year must be a calendar year, e.g. 2026');
    }

    /**
     * The year is Indian, and half-open.
     *
     * This was `new Date(year, 0, 1)` to `new Date(year, 11, 31, 23, 59, 59)`,
     * which is two separate problems on an endpoint that reports what somebody
     * earned. It is midnight in **the server's** timezone rather than the
     * user's country — the correction `tax.service.ts` already carries — and it
     * is a closed interval ending one second early, so a deal released in the
     * last second of the year is missing from the year's total.
     */
    const { start: startOfYear, end: endOfYear } = calendarYearRangeUtc(year);

    const [campaigns, escrows, reviews, content, milestones] = await Promise.all([
      this.prisma.campaignApplication.count({
        where: { creatorId: userId, appliedAt: { gte: startOfYear, lt: endOfYear } },
      }),
      this.prisma.escrow.findMany({
        where: { creatorId: userId, status: 'RELEASED', releasedAt: { gte: startOfYear, lt: endOfYear } },
        select: { creatorAmount: true, campaign: { select: { niche: true, platforms: true } } },
      }),
      this.prisma.review.findMany({
        where: { revieweeId: userId, createdAt: { gte: startOfYear, lt: endOfYear } },
        select: { rating: true },
      }),
      this.prisma.content.count({
        where: { creatorId: userId, createdAt: { gte: startOfYear, lt: endOfYear } },
      }),
      this.prisma.milestone.count({
        where: { creatorId: userId, status: 'APPROVED', approvedAt: { gte: startOfYear, lt: endOfYear } },
      }),
    ]);

    // BigInt, like every other sum of money here.
    const totalEarnings = escrows.reduce((sum, e) => sum + e.creatorAmount, 0n);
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
    /*
     * `months` is the bound of a loop that awaits three queries per pass, so it
     * decides how much database work one request may ask for. It arrived from
     * `?months=` unchecked: `?months=100000` was three hundred thousand queries
     * on one held connection.
     */
    const window = clampWindow(months, 6, MAX_GROWTH_MONTHS);
    const now = new Date();
    const periods: { month: string; campaigns: number; earnings: bigint; reviews: number }[] = [];

    for (let i = window - 1; i >= 0; i--) {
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

    /*
     * Same rule as the score above, and for the same reason: `completionRate`
     * and `trustScore` are columns the schema defaults to 100 and 50, so an
     * untouched row reports a perfect completion record for someone who has
     * completed nothing. Nothing currently calls this endpoint — which is
     * exactly why the defaults were still sitting here, two methods below the
     * comment explaining why they are wrong.
     */
    const rated = (await this.reputation.forCreator(userId)).rated;

    return {
      totalCampaigns: profile?.totalCampaigns ?? 0,
      totalEarnings: escrows._sum.creatorAmount ?? BigInt(0),
      dealsCompleted: escrows._count._all,
      avgRating: reviews._avg.rating ?? 0,
      totalReviews: reviews._count._all,
      completionRate: rated ? profile?.completionRate ?? null : null,
      trustScore: rated ? profile?.trustScore ?? null : null,
      /*
       * Null, not zero. Nothing in the codebase writes `avgResponseTime` — the
       * column holds its default everywhere — so a zero here would read as
       * "answers instantly" rather than "never measured".
       */
      avgResponseTime: null,
      contentPieces: content,
      milestoneBreakdown,
    };
  }
}
