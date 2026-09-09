import { CampaignMetricsService, dayOf, roiOf } from '../campaign-metrics.service';

/**
 * The trap this service exists to avoid is that two kinds of number share one
 * table and behave differently. Everything here is about not adding up the
 * ones that must not be added up.
 */

const CAMPAIGN = 'camp-1';

function svc(over: Record<string, any> = {}) {
  const prisma: any = {
    contentOutcome: { findMany: jest.fn().mockResolvedValue([]) },
    linkClick: { count: jest.fn().mockResolvedValue(0) },
    conversion: { findMany: jest.fn().mockResolvedValue([]) },
    transaction: { aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }) },
    campaign: { findMany: jest.fn().mockResolvedValue([]) },
    campaignMetric: {
      upsert: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([]),
    },
    ...over,
  };
  return { s: new CampaignMetricsService(prisma), prisma };
}

describe('ROI', () => {
  it('is zero when nothing was spent, not infinity', () => {
    // A dashboard that prints Infinity is a dashboard nobody trusts again.
    expect(roiOf(4_000_000n, 0n)).toBe(0);
  });

  it('is a ratio of revenue to spend', () => {
    expect(roiOf(3_000_000n, 1_000_000n)).toBe(3);
    expect(roiOf(1_500_000n, 1_000_000n)).toBe(1.5);
  });
});

describe('the day boundary', () => {
  it('is midnight UTC', () => {
    expect(dayOf(new Date('2026-09-09T18:42:11Z')).toISOString()).toBe('2026-09-09T00:00:00.000Z');
  });
});

describe('rolling one day up', () => {
  it('adds engagement from every reaction, and views as impressions', async () => {
    const { s } = svc({
      contentOutcome: {
        findMany: jest.fn().mockResolvedValue([
          { views: 1000n, likes: 50n, comments: 5n, shares: 3n, saves: 2n },
          { views: 400n, likes: 20n, comments: 1n, shares: 0n, saves: 1n },
        ]),
      },
    });
    const out = await s.rollUp(CAMPAIGN, new Date('2026-09-08T10:00:00Z'));
    expect(out.impressions).toBe(1400n);
    expect(out.engagement).toBe(82n);
  });

  it('never writes a reach it did not measure', async () => {
    const { s } = svc({
      contentOutcome: {
        findMany: jest.fn().mockResolvedValue([{ views: 9999n, likes: 0n, comments: 0n, shares: 0n, saves: 0n }]),
      },
    });
    const out = await s.rollUp(CAMPAIGN, new Date('2026-09-08'));
    // Nothing collected measures unique people. Writing views here would
    // recreate the claim-as-measurement confusion this service ends.
    expect(out.reach).toBe(0n);
  });

  it('counts revenue in paise and tolerates a conversion with none', async () => {
    const { s } = svc({
      conversion: {
        findMany: jest.fn().mockResolvedValue([
          { revenuePaise: 250_000n }, { revenuePaise: null }, { revenuePaise: 100_000n },
        ]),
      },
    });
    const out = await s.rollUp(CAMPAIGN, new Date('2026-09-08'));
    expect(out.revenue).toBe(350_000n);
    expect(out.conversions).toBe(3);
  });

  it('takes spend from what actually left escrow, not the campaign total', async () => {
    const { s, prisma } = svc({
      transaction: { aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 5_640_000n } }) },
    });
    const out = await s.rollUp(CAMPAIGN, new Date('2026-09-08'));
    expect(out.spend).toBe(5_640_000n);
    // `budgetSpent` is cumulative and cannot be attributed to a date.
    expect(prisma.transaction.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ type: 'ESCROW_RELEASE' }) }),
    );
  });

  it('overwrites rather than doubling when the same day is run twice', async () => {
    const { s, prisma } = svc();
    await s.rollUp(CAMPAIGN, new Date('2026-09-08'));
    // A retried job is normal; silently doubled analytics is not detectable.
    expect(prisma.campaignMetric.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { campaignId_date: { campaignId: CAMPAIGN, date: dayOf(new Date('2026-09-08')) } },
      }),
    );
  });
});

describe('reading a period', () => {
  const rows = [
    { date: new Date('2026-09-06'), impressions: 1000n, engagement: 80n, clicks: 10n, conversions: 1, spend: 100n, revenue: 500n, roi: 5 },
    { date: new Date('2026-09-07'), impressions: 2500n, engagement: 190n, clicks: 14n, conversions: 2, spend: 200n, revenue: 900n, roi: 4.5 },
  ];

  it('sums the events', async () => {
    const { s } = svc({ campaignMetric: { findMany: jest.fn().mockResolvedValue(rows) } });
    const out = await s.readRange(CAMPAIGN, new Date('2026-09-01'), new Date('2026-09-09'));
    expect(out.totals.clicks).toBe(24n);
    expect(out.totals.conversions).toBe(3);
    expect(out.totals.revenue).toBe(1400n);
  });

  it('takes the LATEST snapshot rather than adding snapshots', async () => {
    const { s } = svc({ campaignMetric: { findMany: jest.fn().mockResolvedValue(rows) } });
    const out = await s.readRange(CAMPAIGN, new Date('2026-09-01'), new Date('2026-09-09'));
    // 1000 + 2500 would be 3500 and would count the first week twice, because
    // the T+30 reading already contains everything the T+7 reading counted.
    expect(out.totals.impressions).toBe(2500n);
    expect(out.totals.engagement).toBe(190n);
    expect(out.totals.measuredOn).toBe('2026-09-07');
  });

  it('recomputes ROI over the period rather than averaging the daily ones', async () => {
    const { s } = svc({ campaignMetric: { findMany: jest.fn().mockResolvedValue(rows) } });
    const out = await s.readRange(CAMPAIGN, new Date('2026-09-01'), new Date('2026-09-09'));
    // 1400 / 300, not (5 + 4.5) / 2.
    expect(out.totals.roi).toBe(4.67);
  });

  it('answers safely for a campaign with no rows', async () => {
    const { s } = svc();
    const out = await s.readRange(CAMPAIGN, new Date('2026-09-01'), new Date('2026-09-09'));
    expect(out.days).toBe(0);
    expect(out.totals.impressions).toBe(0n);
    expect(out.totals.measuredOn).toBeNull();
  });
});

describe('the nightly run', () => {
  it('does yesterday, not today', async () => {
    const { s, prisma } = svc({
      campaign: { findMany: jest.fn().mockResolvedValue([{ id: 'c1' }]) },
    });
    await s.rollUpYesterday(new Date('2026-09-09T03:00:00Z'));
    // A day that has not finished redraws its last point all day.
    expect(prisma.campaignMetric.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { campaignId_date: { campaignId: 'c1', date: new Date('2026-09-08T00:00:00Z') } },
      }),
    );
  });

  it('keeps going when one campaign fails', async () => {
    const { s } = svc({
      campaign: { findMany: jest.fn().mockResolvedValue([{ id: 'c1' }, { id: 'c2' }]) },
      campaignMetric: {
        upsert: jest.fn()
          .mockRejectedValueOnce(new Error('deadlock'))
          .mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([]),
      },
    });
    await expect(s.rollUpYesterday()).resolves.toBe(1);
  });
});
