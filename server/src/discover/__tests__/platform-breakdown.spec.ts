import { SocialAccountStatus } from '@prisma/client';

import { DiscoverService } from '../discover.service';

/**
 * How many creators are on each platform.
 *
 * This read every row of CreatorSocialAccount into memory and counted them in
 * JavaScript — its own comment said "in a real scenario we'd use groupBy". At a
 * hundred thousand creators across several platforms that is hundreds of
 * thousands of rows crossing the wire to produce half a dozen numbers.
 *
 * It also counted every account regardless of state, so a disconnected or
 * token-expired one still showed up as a creator on that platform.
 */
function makeService(rows: Array<{ platform: string; _count: { _all: number } }>) {
  const groupBy = jest.fn().mockResolvedValue(rows);
  const findMany = jest.fn().mockResolvedValue([]);
  const prisma = { creatorSocialAccount: { groupBy, findMany } };
  /* The constructor builds an OpenAI client from config, which this path never
     touches; the stub only has to answer `get`. */
  const service = new DiscoverService(
    prisma as never,
    { getCache: jest.fn(), setCache: jest.fn() } as never,
    { get: () => '' } as never,
  );
  return { service, groupBy, findMany };
}

describe('platform breakdown', () => {
  it('counts in the database, not in memory', async () => {
    const { service, groupBy, findMany } = makeService([
      { platform: 'INSTAGRAM', _count: { _all: 3 } },
    ]);

    await service.getPlatformBreakdown();

    expect(groupBy).toHaveBeenCalled();
    // The whole-table read is what this replaced.
    expect(findMany).not.toHaveBeenCalled();
  });

  it('counts only connected accounts', async () => {
    const { service, groupBy } = makeService([]);

    await service.getPlatformBreakdown();

    const args = groupBy.mock.calls[0][0] as any;
    expect(args.where).toEqual({ status: SocialAccountStatus.CONNECTED });
    expect(args.by).toEqual(['platform']);
  });

  it('returns the busiest platform first', async () => {
    const { service } = makeService([
      { platform: 'TIKTOK', _count: { _all: 2 } },
      { platform: 'INSTAGRAM', _count: { _all: 9 } },
      { platform: 'YOUTUBE', _count: { _all: 5 } },
    ]);

    const out = await service.getPlatformBreakdown();

    expect(out.map((r) => r.platform)).toEqual(['INSTAGRAM', 'YOUTUBE', 'TIKTOK']);
    expect(out[0].activeCreators).toBe(9);
  });

  it('says nothing rather than inventing a platform when none is connected', async () => {
    const { service } = makeService([]);

    expect(await service.getPlatformBreakdown()).toEqual([]);
  });
});
