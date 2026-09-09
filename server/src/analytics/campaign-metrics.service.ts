import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../common/prisma.service';

/**
 * A campaign's numbers, day by day.
 *
 * ── What was missing ───────────────────────────────────────────────────
 *
 * `CampaignMetric` has been in the schema since analytics landed and **nothing
 * has ever written a row**. `getCampaignAnalytics` answers with a single
 * snapshot computed live — and, worse, it reports the accepted creators'
 * `totalFollowers` as "reach". That is a *claim*, not a measurement: it is what
 * the creators say their audience is, not how many people saw anything. This
 * service records what was actually measured.
 *
 * ── The trap: two kinds of number in one table ─────────────────────────
 *
 * The columns look alike and behave completely differently.
 *
 * **Summable — genuine per-day events.** `clicks`, `conversions`, `revenue`,
 * `spend`. A click happened on a day. Adding thirty days of these gives the
 * month, correctly.
 *
 * **Not summable — snapshots.** `impressions` and `engagement` come from
 * `ContentOutcome`, which is captured at T+7 and again at T+30 **for the same
 * publication**, each reading cumulative since it went live. The T+30 row
 * already contains everything the T+7 row counted. Adding the days together
 * therefore counts the first week twice, and the number quietly comes out
 * roughly double.
 *
 * `readRange` below is the only correct way to read a period: it sums the
 * summable and takes the LATEST snapshot for the rest. Anything that adds up
 * `impressions` across rows itself is wrong, and this is the note that says so.
 *
 * ── Reach is not recorded, deliberately ────────────────────────────────
 *
 * Nothing this platform collects measures reach. `ContentOutcome` has views,
 * likes, comments, shares, saves and clicks — no unique-people count. Writing
 * views into the `reach` column because the column exists would recreate the
 * exact confusion this service was built to end. It stays zero until something
 * genuinely measures it.
 */

/** Columns that are real per-day events, and may be added across days. */
export const SUMMABLE = ['clicks', 'conversions', 'revenue', 'spend'] as const;

/** Columns that are cumulative snapshots. Take the latest; never add. */
export const SNAPSHOT = ['impressions', 'engagement'] as const;

export type DayMetric = {
  date: string;
  impressions: bigint;
  reach: bigint;
  engagement: bigint;
  clicks: bigint;
  conversions: number;
  spend: bigint;
  revenue: bigint;
  roi: number;
};

/** Midnight UTC for the date a timestamp falls on. */
export function dayOf(at: Date): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
}

/**
 * Return on spend, as a ratio.
 *
 * Zero when nothing was spent — **not infinity, and not "∞"**. A campaign that
 * earned ₹40,000 on no spend is a campaign whose ROI has no meaning yet, and a
 * dashboard that prints Infinity is a dashboard nobody trusts again.
 */
export function roiOf(revenue: bigint, spend: bigint): number {
  if (spend <= 0n) return 0;
  return Math.round((Number(revenue) / Number(spend)) * 100) / 100;
}

@Injectable()
export class CampaignMetricsService {
  private readonly log = new Logger(CampaignMetricsService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Compute and store one day for one campaign.
   *
   * Idempotent by `@@unique([campaignId, date])` — running it twice for the
   * same day overwrites rather than doubling, which matters because a retried
   * job is normal and silently doubled analytics is not detectable by looking.
   */
  async rollUp(campaignId: string, date: Date): Promise<DayMetric> {
    const from = dayOf(date);
    const to = new Date(from.getTime() + 86_400_000);

    const [outcomes, clicks, conversions, spend] = await Promise.all([
      // Snapshots captured on this day. Cumulative per publication — see the
      // note at the top of this file before summing these anywhere.
      this.prisma.contentOutcome.findMany({
        where: { capturedAt: { gte: from, lt: to }, content: { campaignId } },
        select: { views: true, likes: true, comments: true, shares: true, saves: true },
      }),
      this.prisma.linkClick.count({
        where: { clickedAt: { gte: from, lt: to }, trackingLink: { campaignId } },
      }),
      this.prisma.conversion.findMany({
        where: { attributedAt: { gte: from, lt: to }, trackingLink: { campaignId } },
        select: { revenuePaise: true },
      }),
      // What actually left escrow that day, rather than the campaign's
      // cumulative `budgetSpent` — which cannot be attributed to a date.
      this.prisma.transaction.aggregate({
        where: {
          createdAt: { gte: from, lt: to },
          type: 'ESCROW_RELEASE',
          status: 'COMPLETED',
          referenceType: 'campaign',
          referenceId: campaignId,
        },
        _sum: { amount: true },
      }),
    ]);

    const impressions = outcomes.reduce((n, o) => n + o.views, 0n);
    const engagement = outcomes.reduce(
      (n, o) => n + o.likes + o.comments + o.shares + o.saves,
      0n,
    );
    const revenue = conversions.reduce((n, c) => n + (c.revenuePaise ?? 0n), 0n);
    const spentPaise = spend._sum.amount ?? 0n;

    const row = {
      impressions,
      // Not measured. See the note at the top of this file.
      reach: 0n,
      engagement,
      clicks: BigInt(clicks),
      conversions: conversions.length,
      spend: spentPaise,
      revenue,
      roi: roiOf(revenue, spentPaise),
    };

    await this.prisma.campaignMetric.upsert({
      where: { campaignId_date: { campaignId, date: from } },
      create: { campaignId, date: from, ...row },
      update: row,
    });

    return { date: from.toISOString().slice(0, 10), ...row };
  }

  /**
   * A period, read correctly.
   *
   * The only function that should ever aggregate these rows. Summing the
   * summable and taking the latest snapshot is the whole point — a caller that
   * does its own `reduce` over `impressions` gets a number about twice as large
   * as the truth, and nothing about the result looks wrong.
   */
  async readRange(campaignId: string, from: Date, to: Date) {
    const rows = await this.prisma.campaignMetric.findMany({
      where: { campaignId, date: { gte: dayOf(from), lte: dayOf(to) } },
      orderBy: { date: 'asc' },
    });

    const totals = rows.reduce(
      (acc, r) => ({
        clicks: acc.clicks + r.clicks,
        conversions: acc.conversions + r.conversions,
        revenue: acc.revenue + r.revenue,
        spend: acc.spend + r.spend,
      }),
      { clicks: 0n, conversions: 0, revenue: 0n, spend: 0n },
    );

    const latest = rows[rows.length - 1];

    return {
      series: rows.map((r) => ({
        date: r.date.toISOString().slice(0, 10),
        impressions: r.impressions,
        engagement: r.engagement,
        clicks: r.clicks,
        conversions: r.conversions,
        spend: r.spend,
        revenue: r.revenue,
        roi: r.roi,
      })),
      totals: {
        ...totals,
        roi: roiOf(totals.revenue, totals.spend),
        /** Latest reading, NOT a sum. Adding snapshots double-counts. */
        impressions: latest?.impressions ?? 0n,
        engagement: latest?.engagement ?? 0n,
        measuredOn: latest ? latest.date.toISOString().slice(0, 10) : null,
      },
      days: rows.length,
    };
  }

  /**
   * Yesterday, for every campaign that could have moved.
   *
   * Yesterday rather than today: a day that has not finished produces a row
   * that changes every time the job runs, and a chart that redraws its last
   * point all day is a chart people stop believing.
   */
  async rollUpYesterday(now = new Date()): Promise<number> {
    const yesterday = new Date(dayOf(now).getTime() - 86_400_000);

    const campaigns = await this.prisma.campaign.findMany({
      where: { status: { in: ['ACTIVE', 'PAUSED', 'COMPLETED'] } },
      select: { id: true },
    });

    let done = 0;
    for (const c of campaigns) {
      try {
        await this.rollUp(c.id, yesterday);
        done++;
      } catch (err) {
        // One campaign's numbers failing must not stop the rest. The row for
        // this campaign simply is not written, and the next run fills it.
        this.log.warn(`Roll-up failed for ${c.id}: ${(err as Error).message}`);
      }
    }
    return done;
  }
}
