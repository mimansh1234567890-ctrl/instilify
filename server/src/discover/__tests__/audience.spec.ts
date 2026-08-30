import { audienceOf } from '../audience';

/**
 * A self-reported follower count must never be readable as a verified one.
 *
 * Discovery ranks and filters on `CreatorProfile.totalFollowers`, which a
 * creator types into a form, and printed it under FOLLOWERS beside a tick that
 * only means an email address was confirmed at sign-up. The snapshot carrying
 * real provenance was fetched two lines above the ordering that ignored it.
 *
 * The database currently holds 92 creator profiles, 8 with a self-entered
 * number, 0 connected accounts and 0 snapshots — so every one of these takes
 * the `self-reported` branch today, and saying so is the point.
 */
describe('what is known about an audience', () => {
  it('never lets a self-reported figure become a verified one', () => {
    const a = audienceOf({ totalFollowers: 3_100_000, accounts: [] });

    expect(a.verifiedFollowers).toBeNull();
    expect(a.selfReportedFollowers).toBe(3_100_000);
    expect(a.basis).toBe('self-reported');
  });

  it('counts a provider snapshot, and only a provider snapshot', () => {
    const a = audienceOf({
      totalFollowers: 3_100_000,
      accounts: [{ platform: 'INSTAGRAM', snapshots: [{ followers: 12_000, source: 'PLATFORM_API' }] }],
    });

    expect(a.verifiedFollowers).toBe(12_000);
    expect(a.basis).toBe('platform');
    // The creator's own number survives alongside it rather than being overwritten.
    expect(a.selfReportedFollowers).toBe(3_100_000);
  });

  it('ignores a snapshot the creator reported', () => {
    const a = audienceOf({
      totalFollowers: 500,
      accounts: [{ platform: 'INSTAGRAM', snapshots: [{ followers: 900_000, source: 'CREATOR_REPORTED' }] }],
    });

    expect(a.verifiedFollowers).toBeNull();
    expect(a.basis).toBe('self-reported');
  });

  it('adds up across connected accounts', () => {
    const a = audienceOf({
      totalFollowers: 0,
      accounts: [
        { platform: 'INSTAGRAM', snapshots: [{ followers: 10_000, source: 'PLATFORM_API' }] },
        { platform: 'YOUTUBE', snapshots: [{ followers: 4_000, source: 'PLATFORM_API' }] },
      ],
    });

    expect(a.verifiedFollowers).toBe(14_000);
    expect(a.connectedAccounts).toBe(2);
  });

  it('takes the freshest sync so staleness can be judged', () => {
    const older = new Date('2026-08-01T10:00:00Z');
    const newer = new Date('2026-08-20T10:00:00Z');
    const a = audienceOf({
      totalFollowers: 0,
      accounts: [
        { platform: 'INSTAGRAM', lastSyncedAt: older, snapshots: [{ followers: 1, source: 'PLATFORM_API' }] },
        { platform: 'YOUTUBE', lastSyncedAt: newer, snapshots: [{ followers: 1, source: 'PLATFORM_API' }] },
      ],
    });

    expect(a.lastSyncedAt).toEqual(newer);
  });

  it('says nothing is known rather than guessing', () => {
    const a = audienceOf({ totalFollowers: 0, accounts: [] });

    expect(a.verifiedFollowers).toBeNull();
    expect(a.basis).toBe('none');
  });

  it('refuses a negative or nonsense figure', () => {
    const a = audienceOf({
      totalFollowers: -5,
      accounts: [{ platform: 'X', snapshots: [{ followers: -1, source: 'PLATFORM_API' }] }],
    });

    expect(a.selfReportedFollowers).toBe(0);
    expect(a.verifiedFollowers).toBeNull();
  });
});
