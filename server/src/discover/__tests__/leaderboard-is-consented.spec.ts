import { DiscoverService } from '../discover.service';

/**
 * The leaderboard is a public ranking of named people.
 *
 * `earnings` asked for every wallet in the table, ordered by lifetime total,
 * and returned the exact rupee figure beside a real name, handle and avatar —
 * `raw: Number(w.totalEarned)`. There was no `where` at all: not
 * discoverability, and not consent, because no setting existed that could have
 * granted it. `PrivacyPreference.showEarnings` is that setting, and it is the
 * one preference that starts off.
 *
 * The other three rank figures a creator already publishes, so discoverability
 * is the right bar — except that `engagement` and `growth` sort by exactly what
 * `showAudienceSize` governs. Hiding your follower count and still appearing at
 * number four on a board sorted by follower count is not hiding it.
 *
 * These read the `where` handed to Prisma, because that is where the filtering
 * has to happen: a board that fetches the top ten and then drops the ones who
 * did not consent returns fewer than ten and leaks the shape of the rest.
 */

function build() {
  const prisma = {
    wallet: { findMany: jest.fn().mockResolvedValue([]) },
    creatorProfile: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const redis = { getCache: jest.fn().mockResolvedValue(null), setCache: jest.fn() };
  const config = { get: jest.fn().mockReturnValue('test-key') };
  return {
    service: new DiscoverService(prisma as never, redis as never, config as never),
    prisma,
  };
}

/** Prisma's shape for "no row saved yet, or saved and set to true". */
const defaultsToShown = (field: string) => ({
  OR: [{ privacy: { is: null } }, { privacy: { [field]: true } }],
});

describe('the earnings board', () => {
  it('ASKS FOR CONSENT IN THE QUERY, not after the rows come back', async () => {
    const { service, prisma } = build();
    await service.getLeaderboard('earnings');

    const { where } = prisma.wallet.findMany.mock.calls[0][0];
    expect(where.user.AND).toContainEqual({ privacy: { showEarnings: true } });
  });

  it('is limited to creators, and to creators who are discoverable', async () => {
    const { service, prisma } = build();
    await service.getLeaderboard('earnings');

    const { where } = prisma.wallet.findMany.mock.calls[0][0];
    expect(where.user.role).toBe('CREATOR');
    expect(where.user.AND).toContainEqual(defaultsToShown('discoverable'));
  });

  it('comes back empty while nobody has opted in, which is the right answer', async () => {
    const { service } = build();
    // No wallet matches, because `showEarnings` defaults to false for everyone
    // — including accounts that already had a preference row when it shipped.
    await expect(service.getLeaderboard('earnings')).resolves.toEqual([]);
  });

  it('does not treat consent as a default', async () => {
    const { service, prisma } = build();
    await service.getLeaderboard('earnings');

    const { where } = prisma.wallet.findMany.mock.calls[0][0];
    // An absent preference row means "no" here, unlike every other flag. So
    // there is no `{ privacy: { is: null } }` branch beside showEarnings.
    expect(where.user.AND).not.toContainEqual(defaultsToShown('showEarnings'));
  });
});

describe('the boards that rank audience figures', () => {
  it.each(['engagement', 'growth'] as const)(
    'excludes creators who hide their audience size — %s',
    async (category) => {
      const { service, prisma } = build();
      await service.getLeaderboard(category);

      const { where } = prisma.creatorProfile.findMany.mock.calls[0][0];
      expect(where.user.AND).toContainEqual(defaultsToShown('showAudienceSize'));
      expect(where.user.AND).toContainEqual(defaultsToShown('discoverable'));
    },
  );

  it('does not exclude everyone who ever saved a preference', async () => {
    const { service, prisma } = build();
    await service.getLeaderboard('growth');

    const { where } = prisma.creatorProfile.findMany.mock.calls[0][0];
    // The easy mistake: `{ privacy: { is: null } }` on its own reads as "only
    // creators who have never opened the settings screen".
    expect(where.user.AND).not.toContainEqual({ privacy: { is: null } });
  });
});

describe('the trust-score board', () => {
  it('asks only that the creator is discoverable — it ranks nothing private', async () => {
    const { service, prisma } = build();
    await service.getLeaderboard('campaigns');

    const { where } = prisma.creatorProfile.findMany.mock.calls[0][0];
    expect(where.user).toEqual(defaultsToShown('discoverable'));
  });
});
