import { AdPermissionPlatform, AdPermissionStatus } from '@prisma/client';

import { PartnershipsService } from '../partnerships.service';

/**
 * Two identical requests sent at once used to produce two permissions.
 *
 * `request` reads for an existing row and then creates one, and those are two
 * statements — both callers read nothing and both wrote. The `@@unique` on the
 * model could not stop it, because it includes the nullable `contentId` and
 * Postgres treats NULLs as distinct, which is exactly the handle-wide case.
 *
 * A duplicate matters more here than it usually would. `revoke` takes a single
 * id, so a creator withdrawing permission withdraws one row; a second granted
 * row keeps its authorization code and stays live past the revocation the
 * creator believes they made.
 *
 * The migration `one_handle_wide_ad_permission` makes the database refuse it.
 * This pins what the service does when it loses that race.
 */

const CAMPAIGN = 'camp-1';
const BRAND = 'brand-1';
const CREATOR = 'creator-1';

function svc(create: jest.Mock, findFirst: jest.Mock) {
  const prisma: any = {
    campaign: {
      findUnique: jest.fn().mockResolvedValue({ id: CAMPAIGN, brandId: BRAND, title: 'T' }),
    },
    campaignApplication: { count: jest.fn().mockResolvedValue(1) },
    adPermission: {
      create,
      findFirst,
      findUnique: jest.fn().mockResolvedValue({
        id: 'perm-winner',
        brandId: BRAND,
        campaignId: CAMPAIGN,
        creatorId: CREATOR,
        status: AdPermissionStatus.REQUESTED,
        expiresAt: null,
        grantedAt: null,
        revokedAt: null,
        revokedReason: '',
        durationDays: 30,
        message: '',
        platform: AdPermissionPlatform.INSTAGRAM,
        contentId: null,
        authorizationCodeEnc: null,
        requestedAt: new Date(),
        creator: { id: CREATOR, name: 'C', handle: 'c', avatarUrl: null },
      }),
    },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const config = { get: jest.fn().mockReturnValue('0'.repeat(64)) };
  return {
    s: new PartnershipsService(prisma, config as never, audit as never),
    prisma,
    audit,
  };
}

const ask = { creatorId: CREATOR, platform: AdPermissionPlatform.INSTAGRAM, durationDays: 30 };

describe('losing the race to create a handle-wide permission', () => {
  it('returns the request that won rather than failing or writing a second', async () => {
    const create = jest.fn().mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    // Nothing on the first read — this is the racing caller — then the winner.
    const findFirst = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'perm-winner' });

    const { s, audit } = svc(create, findFirst);
    const result = await s.request(CAMPAIGN, BRAND, ask);

    expect(create).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ id: 'perm-winner' });
    // Nothing was created, so nothing is recorded as created.
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('does not swallow a unique violation it cannot explain', async () => {
    // A P2002 with no row behind it is not the race — it is a bug, and hiding
    // it would return a permission that does not exist.
    const create = jest.fn().mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    const findFirst = jest.fn().mockResolvedValue(null);

    const { s } = svc(create, findFirst);
    await expect(s.request(CAMPAIGN, BRAND, ask)).rejects.toThrow('unique');
  });

  it('lets any other database error through untouched', async () => {
    const create = jest.fn().mockRejectedValue(Object.assign(new Error('deadlock'), { code: 'P2034' }));
    const findFirst = jest.fn().mockResolvedValue(null);

    const { s } = svc(create, findFirst);
    await expect(s.request(CAMPAIGN, BRAND, ask)).rejects.toThrow('deadlock');
  });

  it('still records a request that actually won', async () => {
    const create = jest.fn().mockResolvedValue({ id: 'perm-mine' });
    const findFirst = jest.fn().mockResolvedValue(null);

    const { s, audit } = svc(create, findFirst);
    await s.request(CAMPAIGN, BRAND, ask);

    expect(create).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'adPermission.requested', resourceId: 'perm-mine' }),
    );
  });
});
