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
 * **Not summable, and not "take the latest" either.** `impressions` and
 * `engagement` come from `ContentOutcome`, captured at T+7 and again at T+30
 * **per publication**, each reading cumulative since that publication went
 * live. Two things follow, and the second one was got wrong here first:
 *
 *   1. Adding days together double-counts, because a publication's T+30 row
 *      already contains everything its T+7 row counted.
 *   2. **Taking the latest day does not work either.** `ContentOutcome` is
 *      unique per `(publicationId, window)` and anchored to each publication's
 *      own `publishedAt`, so different publications' snapshots land on
 *      different days, ~23 days apart. A day's stored figure is a partial sum
 *      over whichever publications happened to be captured that day — and
 *      because the nightly job writes a row for every campaign every night,
 *      most days are zero. Reading the last row of a window returned **0
 *      impressions for a campaign with 120,000 measured views**, and named a
 *      day on which nothing was measured.
 *
 * The only correct aggregate is *sum over publications of that publication's
 * own latest snapshot* — which needs the publication id, a column
 * `CampaignMetric` does not have. So `readRange` computes these two live from
 * `ContentOutcome` and reads only the summable columns from the stored rows.
 * The daily figures are still written, because "what was measured that day" is
 * a true and useful series; they are simply not what a period total is made of.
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

/**
 * Midnight **IST**, expressed in UTC.
 *
 * This truncated to midnight UTC, which put every event between 00:00 and 05:29
 * IST on the previous day — so a post that went viral overnight appeared on
 * yesterday's row, every time. A brand comparing Monday against an ad platform
 * that reports in IST saw the traffic on the wrong day.
 *
 * `tax/withholding.ts` already does this correctly for the financial year; this
 * is the same shift, and the reason it is worth being explicit about is that
 * UTC looks right in a test written in UTC.
 */
const IST_OFFSET_MINUTES = 5 * 60 + 30;

export function dayOf(at: Date): Date {
  const ist = new Date(at.getTime() + IST_OFFSET_MINUTES * 60_000);
  const midnightIst = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
  return new Date(midnightIst - IST_OFFSET_MINUTES * 60_000);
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
      /**
       * BOTH attribution channels.
       *
       * `Conversion` sets exactly one of `trackingLinkId` or `promoCodeId`, and
       * `PromoCode` carries its own `campaignId`. Filtering on the link
       * relation alone dropped every promo-code sale — silently, and by exactly
       * the size of that channel.
       */
      this.prisma.conversion.findMany({
        where: {
          attributedAt: { gte: from, lt: to },
          OR: [{ trackingLink: { campaignId } }, { promoCode: { campaignId } }],
        },
        select: { revenuePaise: true },
      }),
      /**
       * What actually left escrow that day.
       *
       * This filtered on `referenceType: 'campaign'`, **which nothing in the
       * codebase ever writes** — every `ESCROW_RELEASE` carries
       * `referenceType: 'escrow'` with the escrow's id — so spend was always
       * zero and therefore ROI was always zero. A campaign showed revenue on no
       * spend, which is the most flattering possible wrong answer.
       *
       * Escrow ids for this campaign are resolved first, so the filter matches
       * what the writers actually write.
       */
      this.prisma.escrow
        .findMany({ where: { campaignId }, select: { id: true } })
        .then((escrows) =>
          this.prisma.transaction.aggregate({
            where: {
              createdAt: { gte: from, lt: to },
              type: 'ESCROW_RELEASE',
              status: 'COMPLETED',
              referenceType: 'escrow',
              referenceId: { in: escrows.map((e) => e.id) },
            },
            _sum: { amount: true },
          }),
        ),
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
    const [rows, outcomes] = await Promise.all([
      this.prisma.campaignMetric.findMany({
        where: { campaignId, date: { gte: dayOf(from), lte: dayOf(to) } },
        orderBy: { date: 'asc' },
      }),
      /**
       * Each publication's own latest snapshot, taken live.
       *
       * Ordered newest-first and de-duplicated by publication below, which is
       * the "latest per publication" the stored rows cannot express. Not bounded
       * by the window: a publication measured at T+30 last month is still the
       * best reading of that publication, and dropping it would make a campaign
       * appear to lose views as its window moved.
       */
      this.prisma.contentOutcome.findMany({
        where: { content: { campaignId } },
        orderBy: { capturedAt: 'desc' },
        select: {
          publicationId: true,
          capturedAt: true,
          views: true,
          likes: true,
          comments: true,
          shares: true,
          saves: true,
        },
      }),
    ]);

    const latestPerPublication = new Map<string, (typeof outcomes)[number]>();
    for (const o of outcomes) {
      if (!latestPerPublication.has(o.publicationId)) latestPerPublication.set(o.publicationId, o);
    }

    let impressions = 0n;
    let engagement = 0n;
    let measuredOn: Date | null = null;
    for (const o of latestPerPublication.values()) {
      impressions += o.views;
      engagement += o.likes + o.comments + o.shares + o.saves;
      if (!measuredOn || o.capturedAt > measuredOn) measuredOn = o.capturedAt;
    }

    const totals = rows.reduce(
      (acc, r) => ({
        clicks: acc.clicks + r.clicks,
        conversions: acc.conversions + r.conversions,
        revenue: acc.revenue + r.revenue,
        spend: acc.spend + r.spend,
      }),
      { clicks: 0n, conversions: 0, revenue: 0n, spend: 0n },
    );

    return {
      series: rows.map((r) => ({
        date: r.date.toISOString().slice(0, 10),
        /** What was measured THAT DAY. Not a running total — see the note above. */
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
        /** Summed over publications, each at its own latest reading. */
        impressions,
        engagement,
        /** When the most recent of those readings was taken. */
        measuredOn: measuredOn ? measuredOn.toISOString().slice(0, 10) : null,
        publicationsMeasured: latestPerPublication.size,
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

    /**
     * Only campaigns that could plausibly have moved.
     *
     * This took every ACTIVE, PAUSED or COMPLETED campaign — for ever. A
     * campaign completed two years ago got a row of zeros written every night
     * in perpetuity: at ten thousand campaigns that is forty thousand
     * sequential queries a night and millions of rows a year, almost all zero.
     *
     * A campaign completed more than sixty days ago has no outcome window left
     * open (T+30 is the longest) and no clicks worth counting, so it is done.
     */
    const settled = new Date(Date.now() - 60 * 86_400_000);
    const campaigns = await this.prisma.campaign.findMany({
      where: {
        OR: [
          { status: { in: ['ACTIVE', 'PAUSED'] } },
          { status: 'COMPLETED', updatedAt: { gte: settled } },
        ],
      },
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
