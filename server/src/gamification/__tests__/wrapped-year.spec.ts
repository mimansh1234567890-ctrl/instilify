import { BadRequestException } from '@nestjs/common';

import { calendarYearRangeUtc } from '../../tax/withholding';
import { GamificationService } from '../gamification.service';

/**
 * A year-in-review that reports what somebody earned has to agree with a
 * calendar.
 *
 * `getCreatorWrapped` built its bounds as `new Date(year, 0, 1)` to
 * `new Date(year, 11, 31, 23, 59, 59)`. Two problems, on an endpoint that sums
 * released escrows:
 *
 *   - **The server's timezone, not the user's country.** `tax.service.ts` had
 *     the same shape and carries the correction in its own comment: 1 January
 *     in India is 31 December 18:30 UTC, and building the boundary in local
 *     time puts five and a half hours of deals in the wrong year.
 *   - **A closed interval that ends a second early.** `lte 23:59:59` excludes
 *     23:59:59.001 onwards, so a deal released in the last second of the year
 *     is simply missing from the total, and no error says so.
 *
 * And `@Query('year') year?: number` turns `?year=abc` into NaN, which is not
 * nullish — so it slipped past the `??` default into `new Date(NaN, 0, 1)` and
 * came back as a 500 from inside Prisma.
 */

function makeService() {
  const empty = { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) };
  const prisma = {
    campaignApplication: empty,
    escrow: empty,
    review: empty,
    content: empty,
    milestone: empty,
  };
  return {
    service: new GamificationService(prisma as never, {} as never),
    prisma,
  };
}

describe('the year a wrapped summary covers', () => {
  it('is half-open, so nothing falls in the last second', () => {
    const { start, end } = calendarYearRangeUtc(2026);
    const next = calendarYearRangeUtc(2027);

    // No gap and no overlap: one year ends exactly where the next begins.
    expect(end.getTime()).toBe(next.start.getTime());
  });

  it('starts at midnight in India, not at midnight UTC', () => {
    // 1 Jan 2026 00:00 IST is 31 Dec 2025 18:30 UTC. A boundary built in UTC —
    // or in whatever zone the server happens to run in — moves five and a half
    // hours of somebody's year.
    expect(calendarYearRangeUtc(2026).start.toISOString()).toBe('2025-12-31T18:30:00.000Z');
  });

  it('queries on that range rather than on a local-time one', async () => {
    const { service, prisma } = makeService();
    await service.getCreatorWrapped('u-1', 2026);

    const where = prisma.escrow.findMany.mock.calls[0][0].where;
    const { start, end } = calendarYearRangeUtc(2026);
    expect(where.releasedAt).toEqual({ gte: start, lt: end });
  });

  it.each([NaN, 1.5, 1999, 2201])('refuses %s rather than answering 500', async (year) => {
    // NaN is the one that actually happened: `?year=abc` converts to it, and it
    // is not nullish, so the `??` default never caught it.
    const { service } = makeService();
    await expect(service.getCreatorWrapped('u-1', year as number)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('still answers for an ordinary year', async () => {
    const { service } = makeService();
    await expect(service.getCreatorWrapped('u-1', 2026)).resolves.toBeDefined();
  });
});
