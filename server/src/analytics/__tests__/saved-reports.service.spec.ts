import { BadRequestException, NotFoundException } from '@nestjs/common';

import { SavedReportsService } from '../saved-reports.service';

/**
 * A saved report is a stored query, and stored queries are exactly where a
 * missing scope check becomes somebody else's data. Most of these are about
 * that, and about a schedule that quietly never sends.
 */

const USER = 'brand-1';
const OTHER = 'brand-2';

function svc(over: Record<string, any> = {}) {
  const metrics = { readRange: jest.fn().mockResolvedValue({ series: [], totals: {}, days: 0 }) };
  // `...over` LAST would replace the merged `savedReport` wholesale — which it
  // did, and cost a confusing "update is not a function". Other keys spread
  // first; savedReport is merged after.
  const prisma: any = {
    campaign: { findFirst: jest.fn().mockResolvedValue({ id: 'c1' }) },
    user: { findUnique: jest.fn().mockResolvedValue({ orgId: 'org-1' }) },
    transaction: { groupBy: jest.fn().mockResolvedValue([]) },
    campaignApplication: { groupBy: jest.fn().mockResolvedValue([]) },
    ...over,
    savedReport: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'r1', userId: USER, name: 'Monthly', type: 'campaign',
        filters: { campaignId: 'c1' }, columns: [], schedule: null,
        recipients: [], lastRunAt: null,
      }),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(async ({ data }: any) => ({ id: 'r-new', ...data })),
      update: jest.fn(async ({ data }: any) => data),
      delete: jest.fn().mockResolvedValue({}),
      ...over.savedReport,
    },
  };
  return { s: new SavedReportsService(prisma, metrics as any), prisma, metrics };
}

describe('whose report it is', () => {
  it('refuses another account’s report as if it did not exist', async () => {
    const { s } = svc({
      savedReport: { findUnique: jest.fn().mockResolvedValue({ id: 'r1', userId: OTHER }) },
    });
    await expect(s.get(USER, 'r1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('checks campaign ownership when running, not from the saved filters', async () => {
    const { s, prisma } = svc({ campaign: { findFirst: jest.fn().mockResolvedValue(null) } });
    // The saved filters are client-editable; the scope must not live in them.
    await expect(s.run(USER, 'r1')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.campaign.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'c1', brandId: USER } }),
    );
  });
});

describe('creating one', () => {
  it('refuses a type it has no query for', async () => {
    const { s } = svc();
    await expect(s.create(USER, { name: 'x', type: 'everything' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('refuses recipients with no schedule', async () => {
    const { s } = svc();
    // Otherwise it reads as configured and behaves as never sending.
    await expect(
      s.create(USER, { name: 'x', type: 'revenue', recipients: ['a@b.com'] }),
    ).rejects.toThrow(/how often/);
  });

  it('caps the recipient list so it is not a mailing list', async () => {
    const { s } = svc();
    const many = Array.from({ length: 11 }, (_, i) => `p${i}@b.com`);
    await expect(
      s.create(USER, { name: 'x', type: 'revenue', schedule: 'weekly', recipients: many }),
    ).rejects.toThrow(/at most 10/);
  });

  it('rejects an address that is not one', async () => {
    const { s } = svc();
    await expect(
      s.create(USER, { name: 'x', type: 'revenue', schedule: 'weekly', recipients: ['not-an-address'] }),
    ).rejects.toThrow(/Not an email/);
  });

  it('stamps the organisation the schema has always had', async () => {
    const { s, prisma } = svc();
    await s.create(USER, { name: 'x', type: 'revenue' });
    // orgId was never written, so the motivation — two colleagues knowing they
    // are looking at the same report — was unaddressed.
    expect(prisma.savedReport.create.mock.calls[0][0].data.orgId).toBe('org-1');
  });

  it('lowercases and de-duplicates recipients', async () => {
    const { s, prisma } = svc();
    await s.create(USER, {
      name: 'x', type: 'revenue', schedule: 'daily',
      recipients: ['A@b.com', 'a@B.com', ' a@b.com '],
    });
    expect(prisma.savedReport.create.mock.calls[0][0].data.recipients).toEqual(['a@b.com']);
  });
});

describe('running one', () => {
  it('stamps lastRunAt so a schedule knows what it has sent', async () => {
    const { s, prisma } = svc();
    await s.run(USER, 'r1');
    expect(prisma.savedReport.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { lastRunAt: expect.any(Date) } }),
    );
  });

  it('answers live rather than returning stored numbers', async () => {
    const { s, metrics } = svc();
    await s.run(USER, 'r1');
    // Stored numbers would silently disagree with the dashboard beside them.
    expect(metrics.readRange).toHaveBeenCalled();
  });

  it('stays openable for a type with no data source, and says so', async () => {
    const { s } = svc({
      savedReport: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'r1', userId: USER, name: 'Audience', type: 'audience',
          filters: {}, columns: [], recipients: [],
        }),
      },
    });
    const out: any = await s.run(USER, 'r1');
    expect(out.data.unavailable).toBe(true);
  });
});

describe('what is due', () => {
  const base = { id: 'r1', schedule: 'weekly', recipients: ['a@b.com'] };
  const now = new Date('2026-09-09T00:00:00Z');

  it('includes one that has never run', async () => {
    const { s } = svc({
      savedReport: { findMany: jest.fn().mockResolvedValue([{ ...base, lastRunAt: null }]) },
    });
    await expect(s.due(now)).resolves.toHaveLength(1);
  });

  it('excludes one sent inside its interval', async () => {
    const { s } = svc({
      savedReport: {
        findMany: jest.fn().mockResolvedValue([{ ...base, lastRunAt: new Date('2026-09-06') }]),
      },
    });
    await expect(s.due(now)).resolves.toHaveLength(0);
  });

  it('sends a late one rather than skipping it', async () => {
    const { s } = svc({
      savedReport: {
        findMany: jest.fn().mockResolvedValue([{ ...base, lastRunAt: new Date('2026-08-20') }]),
      },
    });
    // A worker that was down for a day sends Monday's report late, which is
    // what somebody expecting a Monday report wants.
    await expect(s.due(now)).resolves.toHaveLength(1);
  });
});
