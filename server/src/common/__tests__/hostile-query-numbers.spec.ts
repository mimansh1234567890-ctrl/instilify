import { clampPage, clampWindow, MAX_PAGE, MAX_PAGE_SIZE } from '../pagination';
import { GamificationService } from '../../gamification/gamification.service';
import { AnalyticsService } from '../../analytics/analytics.service';
import { CampaignsService } from '../../campaigns/campaigns.service';
import { ChatService } from '../../chat/chat.service';
import { AccountsService } from '../../operations/accounts.service';

/**
 * `@Query('months') months?: number` is not a validated number.
 *
 * The global `ValidationPipe` runs with `enableImplicitConversion`, and for a
 * bare primitive parameter that means exactly one thing: `+value`. There is no
 * check afterwards, so the annotation reads like a contract while the handler
 * receives whatever `+` produced — `NaN` for `?months=abc`, `-1` for `?page=-1`,
 * `1e9` for anything at all. Every case below reached a sink that assumed a
 * sane number: a Prisma `skip`, a `BigInt()`, or — the two that matter — the
 * bound of a loop.
 */

describe('clampPage', () => {
  it('floors a hostile page at the first one', () => {
    // (page - 1) * limit with page = -1 is a negative OFFSET, which Postgres
    // refuses: the list endpoint answered ?page=-1 with a 500.
    expect(clampPage(-1)).toBe(1);
    expect(clampPage(0)).toBe(1);
    expect(clampPage(NaN)).toBe(1);
    expect(clampPage(undefined)).toBe(1);
  });

  it('caps a page large enough to overflow the Int that holds the offset', () => {
    expect(clampPage(1e15)).toBe(MAX_PAGE);
    expect(clampPage(MAX_PAGE) * MAX_PAGE_SIZE).toBeLessThan(2 ** 31 - 1);
  });

  it('passes a real page through, floored', () => {
    expect(clampPage(3)).toBe(3);
    expect(clampPage(3.9)).toBe(3);
  });
});

describe('clampWindow', () => {
  it('falls back rather than maximising when asked for nonsense', () => {
    // Deliberate: junk means "the usual window", not "the largest one".
    expect(clampWindow(NaN, 6, 60)).toBe(6);
    expect(clampWindow(-3, 6, 60)).toBe(6);
    expect(clampWindow(undefined, 6, 60)).toBe(6);
  });

  it('caps an absurd window at the maximum', () => {
    expect(clampWindow(100_000, 6, 60)).toBe(60);
  });
});

describe('a client number is never a loop bound', () => {
  it('growth data runs a bounded number of queries however many months are asked for', async () => {
    let queries = 0;
    const tally = () => {
      queries++;
      return Promise.resolve(0);
    };
    const prisma = {
      campaignApplication: { count: jest.fn(tally) },
      review: { count: jest.fn(tally) },
      escrow: {
        aggregate: jest.fn(() => {
          queries++;
          return Promise.resolve({ _sum: { creatorAmount: null } });
        }),
      },
      creatorSocialAccount: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new GamificationService(prisma as never, {} as never);

    // Before the fix this ran three hundred thousand awaited queries on one
    // held connection — a single authenticated caller starving the pool.
    const result = await svc.getGrowthData('user-1', 100_000);

    expect(queries).toBeLessThanOrEqual(60 * 3);
    expect(result.periods).toHaveLength(60);
  });

  it('growth data keeps its own default when the number is junk', async () => {
    const prisma = {
      campaignApplication: { count: jest.fn().mockResolvedValue(0) },
      review: { count: jest.fn().mockResolvedValue(0) },
      escrow: { aggregate: jest.fn().mockResolvedValue({ _sum: { creatorAmount: null } }) },
      creatorSocialAccount: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new GamificationService(prisma as never, {} as never);
    expect((await svc.getGrowthData('user-1', NaN)).periods).toHaveLength(6);
  });

  it('monthly revenue does not size an in-memory map from a query parameter', async () => {
    const prisma = { transaction: { findMany: jest.fn().mockResolvedValue([]) } };
    const svc = new AnalyticsService(prisma as never);

    // This loop allocates rather than queries, so the unbounded version did not
    // merely hold a connection — it exhausted the heap and took the process
    // down. A billion is the number that made that obvious.
    const months = await svc.getMonthlyRevenue('user-1', 1_000_000_000);
    expect(months).toHaveLength(60);

    // A start date derived from NaN is an invalid Date, which Prisma rejects.
    await svc.getMonthlyRevenue('user-1', NaN);
    const { gte } = prisma.transaction.findMany.mock.calls[1][0].where.createdAt;
    expect(Number.isNaN(gte.getTime())).toBe(false);
  });
});

describe('list endpoints bound what the caller asks for', () => {
  function campaigns() {
    const findMany = jest.fn().mockResolvedValue([]);
    const count = jest.fn().mockResolvedValue(0);
    const svc = new CampaignsService(
      { campaign: { findMany, count } } as never, {} as never, {} as never,
    );
    return { svc, findMany };
  }

  it('campaigns.findAll refuses to build a negative offset or an unbounded page', async () => {
    const { svc, findMany } = campaigns();
    await svc.findAll({ page: -1, limit: 1_000_000 });
    const args = findMany.mock.calls[0][0];
    expect(args.skip).toBe(0);
    expect(args.take).toBe(MAX_PAGE_SIZE);
  });

  it('campaigns.findAll survives a budget filter that is not an integer', async () => {
    // BigInt() throws a RangeError on NaN and on any fraction, so ?minBudget=abc
    // and ?minBudget=1.5 each 500'd the marketplace's own browse endpoint.
    const { svc, findMany } = campaigns();
    await expect(svc.findAll({ minBudget: NaN, maxBudget: NaN })).resolves.toBeDefined();
    expect(findMany.mock.calls[0][0].where.budgetTotal).toBeUndefined();

    await svc.findAll({ minBudget: 1.5 });
    expect(findMany.mock.calls[1][0].where.budgetTotal).toEqual({ gte: BigInt(1) });
  });

  it('chat.getMessages caps a message dump', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = {
      conversationMember: { findFirst: jest.fn().mockResolvedValue({ id: 'm-1' }) },
      message: { findMany },
    };
    const svc = new ChatService(prisma as never, {} as never);

    await svc.getMessages('c-1', 'u-1', undefined, 1_000_000);
    expect(findMany.mock.calls[0][0].take).toBe(MAX_PAGE_SIZE);

    // NaN reached Prisma as a missing `take` and threw.
    await expect(svc.getMessages('c-1', 'u-1', undefined, NaN)).resolves.toBeDefined();
    expect(Number.isFinite(findMany.mock.calls[1][0].take)).toBe(true);
  });

  it('the staff account search floors a take that Math.max could not', async () => {
    // Math.max(NaN, 1) is NaN, so the floor that looked like one never applied.
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = { user: { findMany, count: jest.fn().mockResolvedValue(0) } };
    const svc = new AccountsService(prisma as never, {} as never);

    await svc.search(undefined, undefined, NaN);
    expect(Number.isFinite(findMany.mock.calls[0][0].take)).toBe(true);
  });
});

/**
 * The boundary table, because a clamp is only worth what its edges are worth.
 *
 * Each value is checked for two things: what the window becomes, and that the
 * expensive work is bounded by that window rather than by what was asked for.
 * The second is the one that matters — a validator that runs after the loop is
 * decoration.
 */
describe('the months window, value by value', () => {
  const MAX = 60;
  const FALLBACK = 6;

  it.each([
    ['-1', -1, FALLBACK],
    ['0', 0, FALLBACK],
    ['1', 1, 1],
    ['12', 12, 12],
    ['120', 120, MAX],
    ['1000', 1_000, MAX],
    ['10000', 10_000, MAX],
    ['100000', 100_000, MAX],
    ['1e6', 1e6, MAX],
    ['1e9', 1e9, MAX],
    // Written as a parse rather than a literal: 1e309 overflows to Infinity, and the literal itself is a lint error.
    ['1e309 overflows to Infinity', Number('1e309'), FALLBACK],
    ['NaN', NaN, FALLBACK],
    ['Infinity', Infinity, FALLBACK],
    ['fractional 7.9', 7.9, 7],
  ])('%s becomes %i', (_label, input, expected) => {
    expect(clampWindow(input as number, FALLBACK, MAX)).toBe(expected);
  });

  it('bounds the database work, not just the returned array', async () => {
    let queries = 0;
    const tally = () => {
      queries++;
      return Promise.resolve(0);
    };
    const prisma = {
      campaignApplication: { count: jest.fn(tally) },
      review: { count: jest.fn(tally) },
      escrow: {
        aggregate: jest.fn(() => {
          queries++;
          return Promise.resolve({ _sum: { creatorAmount: null } });
        }),
      },
      creatorSocialAccount: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const svc = new GamificationService(prisma as never, {} as never);

    for (const months of [1e6, 1e9, Number.MAX_SAFE_INTEGER]) {
      queries = 0;
      await svc.getGrowthData('user-1', months);
      // Three queries per month of window, and never more than the cap.
      expect(queries).toBeLessThanOrEqual(MAX * 3);
    }
  });

  it('allocates nothing proportional to what was asked for', async () => {
    const prisma = { transaction: { findMany: jest.fn().mockResolvedValue([]) } };
    const svc = new AnalyticsService(prisma as never);

    for (const months of [1e6, 1e9, Number.MAX_SAFE_INTEGER]) {
      expect((await svc.getMonthlyRevenue('user-1', months)).length).toBeLessThanOrEqual(MAX);
    }
  });
});
