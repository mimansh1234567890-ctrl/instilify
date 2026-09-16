import { Injectable } from '@nestjs/common';
import { absMinor, ratio } from '../common/money';
import { PrismaService } from '../common/prisma.service';
import { TransactionStatus, CampaignStatus, UserRole } from '@prisma/client';
import { reliabilityFrom, type Reliability } from './reliability';
import { productMetrics, type ProductMetrics } from './product-metrics';
import { clampWindow } from '../common/pagination';

/** Five years of revenue is already more than any chart plots. */
const MAX_REVENUE_MONTHS = 60;

@Injectable()
export class AnalyticsService {
  constructor(private prisma: PrismaService) {}

  async getDashboard(userId: string) {
    const [
      totalSpend,
      totalEarned,
      activeCampaigns,
      totalCampaigns,
      totalCreators,
      recentTransactions,
    ] = await Promise.all([
      this.prisma.transaction.aggregate({
        where: { userId, amount: { lt: 0 }, status: TransactionStatus.COMPLETED },
        _sum: { amount: true },
      }),
      this.prisma.transaction.aggregate({
        where: { userId, amount: { gt: 0 }, status: TransactionStatus.COMPLETED },
        _sum: { amount: true },
      }),
      this.prisma.campaign.count({ where: { brandId: userId, status: CampaignStatus.ACTIVE } }),
      this.prisma.campaign.count({ where: { brandId: userId } }),
      this.prisma.campaignApplication.count({
        where: { campaign: { brandId: userId }, status: 'ACCEPTED' },
      }),
      this.prisma.transaction.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    // Sums come back as BigInt now, so Math.abs does not apply.
    const spend = absMinor(totalSpend._sum.amount ?? 0n);
    const earned = totalEarned._sum.amount ?? 0n;

    return {
      spend,
      earned,
      // Through `ratio`, because BigInt division truncates — `7n / 2n` is
      // `3n`, so an ROI computed in BigInt space quietly loses its fraction.
      roi: Math.round(ratio(earned, spend) * 100),
      activeCampaigns,
      totalCampaigns,
      totalCreators,
      recentTransactions,
    };
  }

  /**
   * Revenue by month, and every month asked for.
   *
   * `setMonth(getMonth() - i)` on a Date that is the 31st does not walk back
   * one month at a time: 31 August minus two months is 31 June, which does not
   * exist, so it rolls forward to 1 July. Run on the 29th, 30th or 31st this
   * produced duplicate keys and a Map shorter than `months` — a brand asking
   * for a year of revenue was handed seven or eight buckets with whole months
   * silently missing, and no error anywhere.
   *
   * Anchoring on the first of the month removes the overflow entirely: every
   * month has a first.
   */
  async getMonthlyRevenue(userId: string, months = 12) {
    /*
     * Bounded for the same reason as the growth tracker, and one worse: this
     * loop allocates a map entry per month rather than querying, so an
     * unchecked `?months=1000000000` did not merely hold a connection — it
     * exhausted the heap and took the process down with it.
     */
    const window = clampWindow(months, 12, MAX_REVENUE_MONTHS);

    /** The first of the month, `back` months ago. */
    const monthStart = (back: number) => {
      const now = new Date();
      return new Date(now.getFullYear(), now.getMonth() - back, 1);
    };

    const startDate = monthStart(window);

    const transactions = await this.prisma.transaction.findMany({
      where: { userId, status: TransactionStatus.COMPLETED, createdAt: { gte: startDate } },
      select: { amount: true, createdAt: true },
    });

    // Group by month
    const monthly = new Map<string, bigint>();
    for (let i = 0; i < window; i++) {
      const d = monthStart(i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthly.set(key, 0n);
    }

    for (const tx of transactions) {
      const key = `${tx.createdAt.getFullYear()}-${String(tx.createdAt.getMonth() + 1).padStart(2, '0')}`;
      if (monthly.has(key)) {
        monthly.set(key, (monthly.get(key) ?? 0n) + absMinor(tx.amount));
      }
    }

    return Array.from(monthly.entries())
      .sort()
      .map(([month, amount]) => ({ month, amount }));
  }

  /**
   * Analytics for one campaign — for the brand that owns it.
   *
   * The owner check is the point. This pulls in every application with the
   * applicant's profile, plus milestones and escrows, and it used to take the
   * id from the URL and nothing else: any logged-in account could read who
   * applied to any campaign, at what rates, and how much was in escrow.
   */
  async getCampaignAnalytics(campaignId: string, userId: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      include: {
        applications: { include: { creator: { include: { creatorProfile: true } } } },
        milestones: true,
        escrows: true,
      },
    });

    if (!campaign) return null;
    // Same answer as a missing campaign, so the response cannot be used to
    // test whether an id is real.
    if (campaign.brandId !== userId) return null;

    const accepted = campaign.applications.filter((a: any) => a.status === 'ACCEPTED');
    const totalReach = accepted.reduce((sum: number, a: any) => sum + (a.creator.creatorProfile?.totalFollowers || 0), 0);
    const avgEngagement = accepted.length > 0
      ? accepted.reduce((sum: number, a: any) => sum + (a.creator.creatorProfile?.avgEngagement || 0), 0) / accepted.length
      : 0;
    const completedMilestones = campaign.milestones.filter((m: any) => m.status === 'APPROVED').length;

    return {
      campaign: { id: campaign.id, title: campaign.title, status: campaign.status },
      totalReach,
      avgEngagement: Math.round(avgEngagement * 10) / 10,
      creatorsAccepted: accepted.length,
      creatorsApplied: campaign.applications.length,
      milestonesCompleted: completedMilestones,
      milestonesTotal: campaign.milestones.length,
      budgetSpent: campaign.budgetSpent,
      budgetTotal: campaign.budgetTotal,
    };
  }

  /**
   * Creator-side dashboard analytics.
   *
   * Brands see spend and ROI; creators need to see earnings, deal velocity,
   * and reputation. This is the mirror of `getDashboard` for the other side
   * of the marketplace.
   */
  async getCreatorDashboard(userId: string) {
    const [
      totalEarned,
      totalDeals,
      completedDeals,
      pendingMilestones,
      averageRating,
      recentEarnings,
      socialAccounts,
    ] = await Promise.all([
      // Lifetime earnings
      this.prisma.transaction.aggregate({
        where: { userId, amount: { gt: 0 }, status: TransactionStatus.COMPLETED },
        _sum: { amount: true },
      }),
      // Total deals (accepted applications)
      this.prisma.campaignApplication.count({
        where: { creatorId: userId, status: 'ACCEPTED' },
      }),
      // Completed deals (campaigns where all milestones are approved)
      this.prisma.campaignApplication.count({
        where: { creatorId: userId, status: 'COMPLETED' },
      }),
      // Pending milestones awaiting review
      this.prisma.milestone.count({
        where: {
          campaign: { applications: { some: { creatorId: userId, status: 'ACCEPTED' } } },
          status: 'SUBMITTED',
        },
      }),
      // Average review rating
      this.prisma.review.aggregate({
        where: { revieweeId: userId },
        _avg: { rating: true },
      }),
      // Last 10 earnings transactions
      this.prisma.transaction.findMany({
        where: { userId, amount: { gt: 0 }, status: TransactionStatus.COMPLETED },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { amount: true, createdAt: true, description: true },
      }),
      // Connected social accounts with latest snapshots
      this.prisma.creatorSocialAccount.findMany({
        where: { userId, status: 'CONNECTED' },
        select: {
          platform: true,
          username: true,
          snapshots: {
            orderBy: { fetchedAt: 'desc' },
            take: 1,
            select: { followers: true, mediaCount: true, totalViews: true },
          },
        },
      }),
    ]);

    const earned = totalEarned._sum.amount ?? 0n;

    /**
     * Null with no deals, not zero.
     *
     * A rate over nothing is undefined, and zero is not the neutral reading of
     * it: "0% Completion" on a creator's own performance screen says they fail
     * everything, and the same figure is what a brand weighs before hiring
     * them. A creator who has finished no deals has not failed any.
     *
     * `averageRating` on the next line has always done this. `gamification`
     * learned it too, in as many words — "a claim about someone". This is the
     * one place the lesson had not reached, and it is the one the app reads.
     *
     * Earnings stay 0n by contrast: a sum over no deals genuinely is zero.
     * A rate over no deals is not.
     */
    const completionRate = totalDeals > 0
      ? Math.round((completedDeals / totalDeals) * 100)
      : null;

    // Aggregate verified audience across all platforms
    const totalFollowers = socialAccounts.reduce((sum: number, sa: any) => {
      const latest = sa.snapshots[0];
      return sum + (latest?.followers ?? 0);
    }, 0);

    return {
      earned,
      totalDeals,
      completedDeals,
      completionRate,
      pendingMilestones,
      averageRating: averageRating._avg.rating
        ? Math.round(averageRating._avg.rating * 10) / 10
        : null,
      recentEarnings,
      totalFollowers,
      platformBreakdown: socialAccounts.map((sa: any) => ({
        platform: sa.platform,
        username: sa.username,
        followers: sa.snapshots[0]?.followers ?? 0,
        mediaCount: sa.snapshots[0]?.mediaCount ?? 0,
        totalViews: sa.snapshots[0]?.totalViews ?? 0n,
      })),
    };
  }

  /**
   * Competitor Analysis
   * Finds creators in the same niche and compares their metrics.
   * Posts-per-week is derived from actual ContentPublication records.
   */
  async getCompetitorAnalysis(userId: string) {
    const you = await this.prisma.creatorProfile.findUnique({
      where: { userId },
      include: { user: { select: { name: true, handle: true, avatarUrl: true } } },
    });

    if (!you) return null;

    const competitors = await this.prisma.creatorProfile.findMany({
      where: {
        niche: { contains: you.niche || 'General', mode: 'insensitive' },
        userId: { not: userId },
      },
      orderBy: { avgEngagement: 'desc' },
      take: 3,
      include: { user: { select: { name: true, handle: true, avatarUrl: true } } },
    });

    // Count publications in the last 7 days for each creator
    const oneWeekAgo = new Date();
    oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);

    const allUserIds = [userId, ...competitors.map(c => c.userId)];
    const pubCounts = await this.prisma.contentPublication.groupBy({
      by: ['contentId'],
      where: {
        publishedAt: { gte: oneWeekAgo },
        content: { creatorId: { in: allUserIds } },
      },
    });

    // Map content back to creator to count posts per creator
    const contentToCreator = await this.prisma.content.findMany({
      where: { id: { in: pubCounts.map(p => p.contentId) } },
      select: { id: true, creatorId: true },
    });
    const creatorPostCounts: Record<string, number> = {};
    for (const c of contentToCreator) {
      creatorPostCounts[c.creatorId] = (creatorPostCounts[c.creatorId] || 0) + 1;
    }

    return {
      you: {
        name: you.user.name,
        followers: you.totalFollowers,
        er: you.avgEngagement,
        posts: creatorPostCounts[userId] || 0,
      },
      competitors: competitors.map(c => ({
        name: c.user.name,
        handle: c.user.handle,
        avatar: c.user.avatarUrl ? c.user.avatarUrl[0] : c.user.name[0],
        followers: c.totalFollowers,
        er: c.avgEngagement,
        posts: creatorPostCounts[c.userId] || 0,
      })),
    };
  }

  /**
   * How a creator's audience has actually moved, from recorded snapshots.
   *
   * ── Why this reads snapshots and not the account row ───────────────────
   *
   * The account row holds the latest figure, which can only ever answer "how
   * many now". Growth is a difference over time, and the only place that
   * exists is `AudienceSnapshot` — written by the social sync each time it
   * talks to the platform, with the source recorded on every row.
   *
   * ── What it refuses to do ──────────────────────────────────────────────
   *
   * Invent a trend from one data point. With a single snapshot there is no
   * growth to report, and returning zero would read as "flat" rather than
   * "not known yet" — on a screen whose entire subject is movement, those are
   * opposite claims. It says which one it means.
   */
  async growth(userId: string, days = 30) {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const accounts = await this.prisma.creatorSocialAccount.findMany({
      where: { userId },
      select: {
        id: true,
        platform: true,
        username: true,
        lastSyncedAt: true,
        snapshots: {
          where: { fetchedAt: { gte: since } },
          orderBy: { fetchedAt: 'asc' },
          select: { followers: true, totalViews: true, fetchedAt: true, source: true },
        },
      },
    });

    if (accounts.length === 0) {
      return {
        windowDays: days,
        platforms: [],
        // Named rather than implied, so the screen can say what to do next.
        state: 'no_connected_accounts' as const,
      };
    }

    const platforms = accounts.map((account) => {
      const points = account.snapshots;

      if (points.length < 2) {
        return {
          platform: account.platform,
          username: account.username,
          lastSyncedAt: account.lastSyncedAt,
          // Not zero. Zero would read as "no growth"; this is "not enough
          // history to say", which is a different sentence entirely.
          state: 'insufficient_history' as const,
          snapshots: points.length,
          series: points.map((p) => ({
            at: p.fetchedAt,
            followers: p.followers,
            totalViews: p.totalViews.toString(),
            source: p.source,
          })),
        };
      }

      const first = points[0];
      const last = points[points.length - 1];
      const gained = last.followers - first.followers;

      return {
        platform: account.platform,
        username: account.username,
        lastSyncedAt: account.lastSyncedAt,
        state: 'ok' as const,
        snapshots: points.length,
        followersNow: last.followers,
        followersGained: gained,
        // Percentages are undefined from zero, and a creator starting from
        // nothing is exactly when that happens.
        percentChange: first.followers > 0 ? (gained / first.followers) * 100 : null,
        viewsGained: (last.totalViews - first.totalViews).toString(),
        from: first.fetchedAt,
        to: last.fetchedAt,
        series: points.map((p) => ({
          at: p.fetchedAt,
          followers: p.followers,
          totalViews: p.totalViews.toString(),
          source: p.source,
        })),
      };
    });

    return { windowDays: days, platforms, state: 'ok' as const };
  }

  /**
   * Whether the marketplace is working, from rows rather than a tracking script.
   *
   * The arithmetic and every honesty rule live in `product-metrics.ts`. This is
   * the gathering, and the only judgement in it is which campaigns have had a
   * fair chance to fill.
   */
  async productMetrics(): Promise<ProductMetrics> {
    const now = new Date();

    /**
     * "Published" is read as "not a draft", and the clock starts at creation.
     *
     * `Campaign.publishedAt` exists in the schema and **nothing writes it** —
     * every `publishedAt` elsewhere in the server belongs to
     * `ContentPublication`, a different model. Checked against the development
     * database while building this: 8 campaigns, 4 of them ACTIVE, and zero
     * non-null values. Filtering on it, which the first version of this did,
     * made every figure here structurally empty — and a metric that can never
     * fire looks exactly like a marketplace with no activity, which is the one
     * reading that must never be produced by accident.
     *
     * Measuring from `createdAt` includes however long a brief sat in draft,
     * so the wait reads worse than the truth. That is the safe direction, and
     * `matchClockStartsAtCreation` makes the screen say so rather than leaving
     * it in this comment.
     */
    const PUBLISHED = { status: { not: CampaignStatus.DRAFT } };

    /**
     * Past the point where filling was still possible.
     *
     * A campaign published this morning has an honest fill rate of zero and it
     * means nothing. Counting live ones would make the headline a function of
     * how many launched this week, which is the opposite of a health metric.
     */
    const hadAChance = {
      ...PUBLISHED,
      OR: [
        { applicationDeadline: { lt: now } },
        { status: { in: [CampaignStatus.COMPLETED, CampaignStatus.CANCELLED] } },
      ],
    };

    const [closed, stillOpen, published, brands, creators] = await Promise.all([
      this.prisma.campaign.findMany({
        where: hadAChance,
        select: { maxCreators: true, acceptedCount: true },
      }),
      this.prisma.campaign.count({
        where: { ...PUBLISHED, NOT: hadAChance },
      }),
      /**
       * Every published campaign with its first accepted application.
       *
       * `take: 1` inside the include, ordered by when it was reviewed: the
       * first yes is the one that ends the brand's wait. An application that
       * is still pending is not a match, however old it is.
       */
      this.prisma.campaign.findMany({
        where: PUBLISHED,
        select: {
          createdAt: true,
          applications: {
            where: { status: 'ACCEPTED', reviewedAt: { not: null } },
            select: { reviewedAt: true },
            orderBy: { reviewedAt: 'asc' },
            take: 1,
          },
        },
        take: 5_000,
      }),
      this.prisma.user.count({ where: { role: UserRole.BRAND, deletedAt: null } }),
      this.prisma.user.count({ where: { role: UserRole.CREATOR, deletedAt: null } }),
    ]);

    /**
     * Activated, on the strict reading.
     *
     * A brand that funded, not one that drafted a campaign — funding is the
     * moment money was committed and the moment the product either works or
     * does not. A creator who was accepted, not one who applied: applying is
     * effort with no outcome, and counting it would let the number climb while
     * nobody got paid.
     */
    const [activeBrands, activeCreators] = await Promise.all([
      this.prisma.escrow
        .findMany({
          where: { fundedAt: { not: null } },
          select: { brandId: true },
          distinct: ['brandId'],
        })
        .then((rows) => rows.length),
      this.prisma.campaignApplication
        .findMany({
          where: { status: 'ACCEPTED' },
          select: { creatorId: true },
          distinct: ['creatorId'],
        })
        .then((rows) => rows.length),
    ]);

    const HOUR = 3_600_000;
    const matched = published.filter((c) => c.applications.length > 0);

    return productMetrics({
      filled: closed.map((c) => ({ wanted: c.maxCreators, got: c.acceptedCount })),
      stillOpen,
      matchHours: matched
        .map((c) => (c.applications[0].reviewedAt!.getTime() - c.createdAt.getTime()) / HOUR)
        // A match timestamped before publication is repaired data, not a fast
        // marketplace. Dropping it is safer than letting it pull a median.
        .filter((hours) => hours >= 0),
      unmatched: published.length - matched.length,
      brands: { signedUp: brands, activated: activeBrands },
      creators: { signedUp: creators, activated: activeCreators },
      matchClockStartsAtCreation: true,
    });
  }

  /**
   * How a creator has actually been to work with, from settled records.
   *
   * The arithmetic lives in `reliability.ts` and the honesty rules with it.
   * This is only the gathering: which rows count, and why.
   */
  async getReliability(creatorId: string): Promise<Reliability> {
    const [offers, milestones] = await Promise.all([
      this.prisma.offer.findMany({
        where: {
          // Answered, and answered *by* them: an offer this creator made and
          // the brand replied to measures the brand.
          respondedAt: { not: null },
          proposedById: { not: creatorId },
          application: { creatorId },
        },
        select: { createdAt: true, respondedAt: true },
        /**
         * The recent hundred, not the lifetime.
         *
         * A brand is asking what working with this person is like now.
         * Someone who was slow during their first month two years ago and
         * prompt ever since should not carry that month forever, and a ceiling
         * also keeps the query bounded for a creator with years of history.
         */
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.milestone.findMany({
        where: { creatorId, submittedAt: { not: null } },
        select: { dueDate: true, submittedAt: true, approvedAt: true, revisionCount: true },
        orderBy: { submittedAt: 'desc' },
        take: 100,
      }),
    ]);

    const replyMs = offers
      .map((o) => o.respondedAt!.getTime() - o.createdAt.getTime())
      // A reply that lands before the offer is clock skew or a repaired row,
      // not a fast creator. Dropping it is safer than letting it pull a median.
      .filter((ms) => ms >= 0);

    const withDeadline = milestones.filter((m) => m.dueDate !== null);

    return reliabilityFrom({
      replyMs,
      // Positive is early, negative is late.
      deliveryMs: withDeadline.map((m) => m.dueDate!.getTime() - m.submittedAt!.getTime()),
      // Only milestones the brand actually signed off. A revision count on
      // work still in review is not final and would fall as the deal drags on.
      revisions: milestones.filter((m) => m.approvedAt !== null).map((m) => m.revisionCount),
      milestonesWithoutDeadline: milestones.length - withDeadline.length,
    });
  }

}


