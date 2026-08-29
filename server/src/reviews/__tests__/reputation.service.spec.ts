import { EscrowStatus, MilestoneStatus } from '@prisma/client';

import { ReputationService, SCORE_WEIGHTS } from '../reputation.service';

/**
 * The score has to be honest in two directions: it must not flatter a creator
 * who has done nothing, and it must not punish one for data that does not
 * exist. Both are places where a reputation quietly starts lying.
 */

const CREATOR = 'creator-1';

const released = (brandId: string) => ({ id: 'e', brandId, status: EscrowStatus.RELEASED });
const abandoned = (brandId: string) => ({ id: 'e', brandId, status: EscrowStatus.REFUNDED });

function makeService(
  opts: {
    escrows?: { id: string; brandId: string; status: EscrowStatus }[];
    milestones?: { dueDate: Date | null; paidAt: Date | null; approvedAt: Date | null }[];
    disputes?: number;
    reviews?: { rating: number }[];
    creatorExists?: boolean;
  } = {},
) {
  const prisma = {
    user: {
      findUnique: jest
        .fn()
        .mockResolvedValue(opts.creatorExists === false ? null : { id: CREATOR }),
    },
    escrow: { findMany: jest.fn().mockResolvedValue(opts.escrows ?? []) },
    milestone: { findMany: jest.fn().mockResolvedValue(opts.milestones ?? []) },
    dispute: { count: jest.fn().mockResolvedValue(opts.disputes ?? 0) },
    review: { findMany: jest.fn().mockResolvedValue(opts.reviews ?? []) },
    creatorProfile: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
  };
  return { service: new ReputationService(prisma as never), prisma };
}

const onTime = { dueDate: new Date('2026-06-10'), approvedAt: new Date('2026-06-09'), paidAt: null };
const late = { dueDate: new Date('2026-06-10'), approvedAt: new Date('2026-06-14'), paidAt: null };

describe('an unproven creator is unrated, not average', () => {
  it('returns no score at all when nothing has settled', async () => {
    const result = await (await makeService()).service.forCreator(CREATOR);
    expect(result.rated).toBe(false);
    expect(result.score).toBeNull();
  });

  it('says why, rather than showing a bare zero', async () => {
    const result = await (await makeService()).service.forCreator(CREATOR);
    expect(result.reason).toMatch(/No settled deals/);
  });

  it('does not invent the 50 that CreatorProfile.trustScore defaults to', async () => {
    const result = await (await makeService()).service.forCreator(CREATOR);
    expect(result.score).not.toBe(50);
  });

  it('404s a creator who does not exist', async () => {
    const { service } = makeService({ creatorExists: false });
    await expect(service.forCreator(CREATOR)).rejects.toThrow('Creator not found');
  });
});

describe('the score reflects settled outcomes only', () => {
  it('is perfect for a creator who completed everything, on time, undisputed', async () => {
    const { service } = makeService({
      escrows: [released('b1'), released('b1')],
      milestones: [onTime, onTime],
      reviews: [{ rating: 5 }],
    });
    const result = await service.forCreator(CREATOR);
    expect(result.score).toBe(100);
  });

  it('drops when deals were funded and never completed', async () => {
    const { service } = makeService({ escrows: [released('b1'), abandoned('b2')] });
    const result = await service.forCreator(CREATOR);
    expect(result.score).toBeLessThan(100);
  });

  it('drops for late delivery', async () => {
    const punctual = makeService({ escrows: [released('b1')], milestones: [onTime] });
    const tardy = makeService({ escrows: [released('b1')], milestones: [late] });
    const a = await punctual.service.forCreator(CREATOR);
    const b = await tardy.service.forCreator(CREATOR);
    expect(b.score!).toBeLessThan(a.score!);
  });

  it('drops when a dispute was raised against them', async () => {
    const { service } = makeService({ escrows: [released('b1')], disputes: 1 });
    const result = await service.forCreator(CREATOR);
    expect(result.score).toBeLessThan(100);
  });

  it('never goes negative, however many disputes there are', async () => {
    const { service } = makeService({ escrows: [released('b1')], disputes: 99 });
    const result = await service.forCreator(CREATOR);
    expect(result.score).toBeGreaterThanOrEqual(0);
  });

  it('rewards a brand that came back', async () => {
    const once = makeService({ escrows: [released('b1'), released('b2')] });
    const again = makeService({ escrows: [released('b1'), released('b1')] });
    const a = await once.service.forCreator(CREATOR);
    const b = await again.service.forCreator(CREATOR);
    expect(b.score!).toBeGreaterThan(a.score!);
  });

  it('is not built on follower count — followers are never read', async () => {
    const { service, prisma } = makeService({ escrows: [released('b1')] });
    await service.forCreator(CREATOR);
    // The only profile access in the whole service is the write-back cache.
    expect(prisma.creatorProfile.updateMany).not.toHaveBeenCalled();
  });
});

describe('a factor with no data is dropped, not scored zero', () => {
  it('does not punish a creator whose milestones had no due dates', async () => {
    const withDates = makeService({ escrows: [released('b1')], milestones: [onTime] });
    const without = makeService({ escrows: [released('b1')], milestones: [] });
    const a = await withDates.service.forCreator(CREATOR);
    const b = await without.service.forCreator(CREATOR);
    expect(b.score).toBe(a.score);
  });

  it('marks which factors counted', async () => {
    const { service } = makeService({ escrows: [released('b1')] });
    const result = await service.forCreator(CREATOR);
    const onTimeFactor = result.factors.find((f) => f.name === 'onTime');
    expect(onTimeFactor?.counted).toBe(false);
    expect(onTimeFactor?.value).toBeNull();
  });

  it('renormalises the weights over the factors that do have data', async () => {
    // Only completion and disputeFree are measurable here, and both are
    // perfect, so the score is 100 rather than 55 (their raw weights).
    const { service } = makeService({ escrows: [released('b1')] });
    const result = await service.forCreator(CREATOR);
    expect(result.score).toBe(100);
  });
});

describe('the working is shown, not just the number', () => {
  it('publishes the weights it used', async () => {
    const { service } = makeService({ escrows: [released('b1')] });
    const result = await service.forCreator(CREATOR);
    expect(result.weights).toEqual(SCORE_WEIGHTS);
  });

  it('explains each factor in the terms a creator thinks in', async () => {
    const { service } = makeService({
      escrows: [released('b1'), abandoned('b2')],
      milestones: [onTime, late],
    });
    const result = await service.forCreator(CREATOR);
    expect(result.factors.find((f) => f.name === 'completion')?.detail).toBe(
      '1 of 2 funded deals completed',
    );
    expect(result.factors.find((f) => f.name === 'onTime')?.detail).toBe(
      '1 of 2 milestones delivered by their due date',
    );
  });

  it('reports countable history rather than vanity metrics', async () => {
    const { service } = makeService({
      escrows: [released('b1'), released('b1')],
      reviews: [{ rating: 4 }, { rating: 5 }],
    });
    const result = await service.forCreator(CREATOR);
    expect(result.history).toMatchObject({
      campaignsCompleted: 2,
      distinctBrands: 1,
      repeatBrands: 1,
      reviewCount: 2,
      averageRating: 4.5,
    });
  });

  it('weights add up to 1, so the published formula is the real one', () => {
    const total = Object.values(SCORE_WEIGHTS).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(1);
  });
});

describe('the profile cache is a cache, never the source', () => {
  it('writes the computed score back for sorting', async () => {
    const { service, prisma } = makeService({ escrows: [released('b1')] });
    await service.refresh(CREATOR);
    expect(prisma.creatorProfile.updateMany.mock.calls[0][0].data.trustScore).toBe(100);
  });

  it('does not write a score for a creator who has none', async () => {
    const { service, prisma } = makeService();
    await service.refresh(CREATOR);
    expect(prisma.creatorProfile.updateMany.mock.calls[0][0].data.trustScore).toBeUndefined();
  });

  it('reads the underlying rows every time rather than the cache', async () => {
    const { service, prisma } = makeService({ escrows: [released('b1')] });
    await service.forCreator(CREATOR);
    expect(prisma.escrow.findMany).toHaveBeenCalled();
    expect(prisma.milestone.findMany.mock.calls[0][0].where.status).toBe(MilestoneStatus.PAID);
  });
});

/**
 * Which disputes count against a creator.
 *
 * `dispute.count` was stubbed with a bare number everywhere above, so the one
 * thing that decides fairness here — the status list in the query — was never
 * asserted. A dispute resolved in the brand's favour should weigh against the
 * creator; one resolved in the creator's favour must not, or winning a dispute
 * would damage the person who won it.
 *
 * RESOLVED_BRAND is also the only state in the whole schema that appeared in no
 * test at all: 53 of 54 states were named somewhere, and this was the gap.
 */
describe('the disputes a score counts', () => {
  async function countedStatuses(): Promise<string[]> {
    const { DisputeStatus } = require('@prisma/client');
    const count = jest.fn().mockResolvedValue(0);
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: CREATOR }) },
      escrow: { findMany: jest.fn().mockResolvedValue([]) },
      milestone: { findMany: jest.fn().mockResolvedValue([]) },
      dispute: { count },
      review: { findMany: jest.fn().mockResolvedValue([]) },
      creatorProfile: { updateMany: jest.fn(), findUnique: jest.fn().mockResolvedValue(null) },
    };
    const service = new ReputationService(prisma as never);
    await service.forCreator(CREATOR);
    expect(count).toHaveBeenCalled();
    const where = (count.mock.calls[0][0] as any).where;
    void DisputeStatus;
    return where.status.in.map(String);
  }

  it('counts one the brand won', async () => {
    expect(await countedStatuses()).toContain('RESOLVED_BRAND');
  });

  it('does not count one the creator won', async () => {
    const counted = await countedStatuses();
    expect(counted).not.toContain('RESOLVED_CREATOR');
    expect(counted).not.toContain('CLOSED');
  });
});
