import { AnalyticsService } from '../analytics.service';
import { TransactionStatus, CampaignStatus } from '@prisma/client';

/**
 * AnalyticsService tests.
 *
 * Validates dashboard aggregation, monthly revenue bucketing, and campaign
 * analytics with the authorization guard (brands can only see their own).
 */

function mockPrisma() {
  return {
    transaction: {
      aggregate: jest.fn(),
      findMany: jest.fn(),
    },
    campaign: {
      count: jest.fn(),
      findUnique: jest.fn(),
    },
    campaignApplication: {
      count: jest.fn(),
    },
    creatorProfile: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    contentPublication: {
      groupBy: jest.fn().mockResolvedValue([]),
    },
    content: {
      findMany: jest.fn().mockResolvedValue([]),
    },
  } as any;
}

function build(prisma?: any) {
  const db = prisma ?? mockPrisma();
  const service = new AnalyticsService(db);
  return { service, db };
}

describe('AnalyticsService', () => {
  describe('getDashboard', () => {
    it('returns aggregated dashboard data', async () => {
      const db = mockPrisma();
      db.transaction.aggregate
        .mockResolvedValueOnce({ _sum: { amount: -500000n } }) // spend
        .mockResolvedValueOnce({ _sum: { amount: 1200000n } }); // earned
      db.campaign.count
        .mockResolvedValueOnce(3) // active
        .mockResolvedValueOnce(7); // total
      db.campaignApplication.count.mockResolvedValue(12);
      db.transaction.findMany.mockResolvedValue([]);

      const { service } = build(db);
      const result = await service.getDashboard('user-1');

      expect(result.spend).toBe(500000n);
      expect(result.earned).toBe(1200000n);
      expect(result.roi).toBe(240); // 1200000/500000 * 100
      expect(result.activeCampaigns).toBe(3);
      expect(result.totalCampaigns).toBe(7);
      expect(result.totalCreators).toBe(12);
    });

    it('handles zero spend gracefully (no division by zero)', async () => {
      const db = mockPrisma();
      db.transaction.aggregate
        .mockResolvedValueOnce({ _sum: { amount: 0n } })
        .mockResolvedValueOnce({ _sum: { amount: 50000n } });
      db.campaign.count.mockResolvedValue(0);
      db.campaignApplication.count.mockResolvedValue(0);
      db.transaction.findMany.mockResolvedValue([]);

      const { service } = build(db);
      const result = await service.getDashboard('user-1');

      // ratio(50000n, 0n) should not throw
      expect(typeof result.roi).toBe('number');
      expect(Number.isFinite(result.roi)).toBe(true);
    });

    it('handles null sums (new user, no transactions)', async () => {
      const db = mockPrisma();
      db.transaction.aggregate
        .mockResolvedValueOnce({ _sum: { amount: null } })
        .mockResolvedValueOnce({ _sum: { amount: null } });
      db.campaign.count.mockResolvedValue(0);
      db.campaignApplication.count.mockResolvedValue(0);
      db.transaction.findMany.mockResolvedValue([]);

      const { service } = build(db);
      const result = await service.getDashboard('user-1');

      expect(result.spend).toBe(0n);
      expect(result.earned).toBe(0n);
      expect(result.roi).toBe(0);
    });
  });

  describe('getMonthlyRevenue', () => {
    it('buckets transactions into months', async () => {
      const now = new Date();
      const lastMonth = new Date();
      lastMonth.setMonth(lastMonth.getMonth() - 1);

      const db = mockPrisma();
      db.transaction.findMany.mockResolvedValue([
        { amount: 10000n, createdAt: now },
        { amount: -5000n, createdAt: now },
        { amount: 30000n, createdAt: lastMonth },
      ]);

      const { service } = build(db);
      const result = await service.getMonthlyRevenue('user-1', 3);

      expect(result).toHaveLength(3);
      // Each entry has month and amount keys
      for (const entry of result) {
        expect(entry).toHaveProperty('month');
        expect(entry).toHaveProperty('amount');
      }
    });

    /**
     * This bug was found by the suite failing on 31 August and nowhere else.
     *
     * `setMonth(getMonth() - i)` on the 31st walks into months that have no
     * 31st — 31 June rolls forward to 1 July — so two iterations produced the
     * same key and the Map came back short. A brand asking for twelve months
     * of revenue got eight, with whole months missing and nothing reported.
     *
     * Pinning the clock means it is caught on every day of the month, not on
     * the three when it happens to show.
     */
    it.each([
      ['the 31st, walking back through months that have no 31st', '2026-08-31T12:00:00Z'],
      ['the 30th, walking back through February', '2026-03-30T12:00:00Z'],
      ['the 29th of a leap February', '2028-02-29T12:00:00Z'],
      ['the 1st, where nothing can overflow', '2026-08-01T12:00:00Z'],
    ])('returns one bucket per month asked for, on %s', async (_when, iso) => {
      jest.useFakeTimers().setSystemTime(new Date(iso));
      try {
        const db = mockPrisma();
        db.transaction.findMany.mockResolvedValue([]);
        const { service } = build(db);

        for (const months of [3, 6, 12]) {
          const result = await service.getMonthlyRevenue('user-1', months);
          expect(result).toHaveLength(months);
          // Distinct, and consecutive — a gap is the same defect wearing
          // a different shape.
          const keys = result.map((r: { month: string }) => r.month);
          expect(new Set(keys).size).toBe(months);
          expect([...keys].sort()).toEqual(keys);
        }
      } finally {
        jest.useRealTimers();
      }
    });

    it('returns empty buckets when there are no transactions', async () => {
      const db = mockPrisma();
      db.transaction.findMany.mockResolvedValue([]);

      const { service } = build(db);
      const result = await service.getMonthlyRevenue('user-1', 6);

      expect(result).toHaveLength(6);
      for (const entry of result) {
        expect(entry.amount).toBe(0n);
      }
    });
  });

  describe('getCampaignAnalytics', () => {
    it('returns analytics for the owning brand', async () => {
      const db = mockPrisma();
      db.campaign.findUnique.mockResolvedValue({
        id: 'camp-1',
        title: 'Summer Launch',
        status: CampaignStatus.ACTIVE,
        brandId: 'brand-1',
        budgetSpent: 50000n,
        budgetTotal: 200000n,
        applications: [
          { status: 'ACCEPTED', creator: { creatorProfile: { totalFollowers: 100000, avgEngagement: 4.5 } } },
          { status: 'ACCEPTED', creator: { creatorProfile: { totalFollowers: 50000, avgEngagement: 6.0 } } },
          { status: 'PENDING', creator: { creatorProfile: { totalFollowers: 20000, avgEngagement: 3.0 } } },
        ],
        milestones: [
          { status: 'APPROVED' },
          { status: 'APPROVED' },
          { status: 'PENDING' },
        ],
        escrows: [],
      });

      const { service } = build(db);
      const result = await service.getCampaignAnalytics('camp-1', 'brand-1');

      expect(result).not.toBeNull();
      expect(result!.totalReach).toBe(150000);
      expect(result!.avgEngagement).toBe(5.3); // (4.5 + 6.0) / 2 rounded to 1 decimal
      expect(result!.creatorsAccepted).toBe(2);
      expect(result!.creatorsApplied).toBe(3);
      expect(result!.milestonesCompleted).toBe(2);
      expect(result!.milestonesTotal).toBe(3);
    });

    it('returns null when campaign does not exist', async () => {
      const db = mockPrisma();
      db.campaign.findUnique.mockResolvedValue(null);

      const { service } = build(db);
      const result = await service.getCampaignAnalytics('nonexistent', 'brand-1');

      expect(result).toBeNull();
    });

    it('returns null when user is not the campaign owner (authz guard)', async () => {
      const db = mockPrisma();
      db.campaign.findUnique.mockResolvedValue({
        id: 'camp-1',
        title: 'Secret Campaign',
        status: CampaignStatus.ACTIVE,
        brandId: 'brand-1',
        applications: [],
        milestones: [],
        escrows: [],
      });

      const { service } = build(db);
      const result = await service.getCampaignAnalytics('camp-1', 'attacker-99');

      expect(result).toBeNull();
    });

    it('handles campaign with zero accepted creators', async () => {
      const db = mockPrisma();
      db.campaign.findUnique.mockResolvedValue({
        id: 'camp-2',
        title: 'Fresh Campaign',
        status: CampaignStatus.DRAFT,
        brandId: 'brand-2',
        budgetSpent: 0n,
        budgetTotal: 100000n,
        applications: [],
        milestones: [],
        escrows: [],
      });

      const { service } = build(db);
      const result = await service.getCampaignAnalytics('camp-2', 'brand-2');

      expect(result).not.toBeNull();
      expect(result!.totalReach).toBe(0);
      expect(result!.avgEngagement).toBe(0);
      expect(result!.creatorsAccepted).toBe(0);
    });
  });

  describe('getCompetitorAnalysis', () => {
    it('returns null if profile not found', async () => {
      const db = mockPrisma();
      db.creatorProfile.findUnique.mockResolvedValue(null);
      const { service } = build(db);
      const result = await service.getCompetitorAnalysis('u1');
      expect(result).toBeNull();
    });

    it('returns competitor analysis', async () => {
      const db = mockPrisma();
      db.creatorProfile.findUnique.mockResolvedValue({
        userId: 'u1', niche: 'Fashion', totalFollowers: 1000, avgEngagement: 5.5,
        user: { name: 'Alice', handle: 'alice' }
      });
      db.creatorProfile.findMany.mockResolvedValue([
        { userId: 'u2', niche: 'Fashion', totalFollowers: 2000, avgEngagement: 6.0, user: { name: 'Bob', handle: 'bob' } }
      ]);
      const { service } = build(db);
      const result = await service.getCompetitorAnalysis('u1');
      expect(result).toBeDefined();
      expect(result?.you.name).toBe('Alice');
      expect(result?.competitors).toHaveLength(1);
      expect(result?.competitors[0].name).toBe('Bob');
    });
  });
});

