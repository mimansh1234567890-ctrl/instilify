import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ApplicationStatus, CampaignStatus } from '@prisma/client';

import { CampaignsService } from '../campaigns.service';

/**
 * Guards the two-sided rules.
 *
 * apply() had no checks at all — a missing campaign surfaced as a foreign-key
 * violation and a repeat application as a raw P2002, both 500s for cases the
 * creator should simply be told about. The ownership checks on update,
 * updateApplication and addMilestone are what stop one brand editing another's
 * campaign.
 */

const BRAND = 'brand-1';
const OTHER_BRAND = 'brand-2';
const CREATOR = 'creator-1';

const openCampaign = {
  id: 'camp-1',
  brandId: BRAND,
  status: CampaignStatus.ACTIVE,
  maxCreators: 10,
  acceptedCount: 0,
};

function makeService(
  opts: {
    campaign?: unknown;
    application?: unknown;
    existingApplication?: unknown;
    /** Rows the conditional slot claim matches. 0 = the campaign is full. */
    slotClaimed?: number;
  } = {},
) {
  const tx = {
    campaign: {
      updateMany: jest.fn().mockResolvedValue({ count: opts.slotClaimed ?? 1 }),
      update: jest.fn().mockResolvedValue({}),
    },
    campaignApplication: { update: jest.fn().mockImplementation(({ data }) => Promise.resolve(data)) },
  };
  const prisma = {
    campaign: {
      findUnique: jest.fn().mockResolvedValue(opts.campaign ?? null),
      update: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    campaignApplication: {
      findUnique: jest.fn().mockResolvedValue(opts.existingApplication ?? null),
      create: jest.fn().mockResolvedValue({ id: 'app-1' }),
      update: jest.fn().mockResolvedValue({}),
    },
    milestone: { create: jest.fn().mockResolvedValue({}) },
    // findMany/count paths want a tuple; updateApplication passes a callback.
    $transaction: jest.fn().mockImplementation((arg: unknown) =>
      typeof arg === 'function' ? (arg as (t: unknown) => unknown)(tx) : Promise.resolve([[], 0]),
    ),
  };
  // updateApplication looks the application up on its own model.
  if (opts.application !== undefined) {
    prisma.campaignApplication.findUnique = jest.fn().mockResolvedValue(opts.application);
  }
  return { service: new CampaignsService(prisma as never), prisma, tx };
}

describe('apply', () => {
  it('404s on a campaign that does not exist', async () => {
    // This used to reach Postgres and come back as a foreign-key violation.
    const { service } = makeService({ campaign: null });
    await expect(service.apply('nope', CREATOR, 'a real pitch')).rejects.toThrow(NotFoundException);
  });

  it('refuses campaigns that are not taking applications', async () => {
    for (const status of [
      CampaignStatus.DRAFT,
      CampaignStatus.PAUSED,
      CampaignStatus.COMPLETED,
      CampaignStatus.CANCELLED,
      CampaignStatus.ARCHIVED,
    ]) {
      const { service } = makeService({ campaign: { ...openCampaign, status } });
      await expect(service.apply('camp-1', CREATOR, 'a real pitch')).rejects.toThrow(
        /not accepting/i,
      );
    }
  });

  it('accepts ACTIVE and REVIEW campaigns', async () => {
    for (const status of [CampaignStatus.ACTIVE, CampaignStatus.REVIEW]) {
      const { service, prisma } = makeService({ campaign: { ...openCampaign, status } });
      await service.apply('camp-1', CREATOR, 'a real pitch');
      expect(prisma.campaignApplication.create).toHaveBeenCalled();
    }
  });

  it('refuses once every creator slot is taken', async () => {
    const { service } = makeService({
      campaign: { ...openCampaign, maxCreators: 5, acceptedCount: 5 },
    });
    await expect(service.apply('camp-1', CREATOR, 'a real pitch')).rejects.toThrow(/slots/i);
  });

  it('tells a repeat applicant rather than throwing a unique-constraint error', async () => {
    // The (campaignId, creatorId) index already stopped duplicates, but it
    // surfaced as a raw P2002 — a 500.
    const { service } = makeService({
      campaign: openCampaign,
      existingApplication: { id: 'app-1' },
    });
    await expect(service.apply('camp-1', CREATOR, 'a real pitch')).rejects.toThrow(
      /already applied/i,
    );
  });

  it('passes the proposed rate through when one is given', async () => {
    const { service, prisma } = makeService({ campaign: openCampaign });
    await service.apply('camp-1', CREATOR, 'a real pitch', 25000);
    expect(prisma.campaignApplication.create).toHaveBeenCalledWith({
      data: { campaignId: 'camp-1', creatorId: CREATOR, pitch: 'a real pitch', proposedRate: 25000 },
    });
  });
});

describe('update', () => {
  it('refuses a brand editing a campaign it does not own', async () => {
    const { service } = makeService({ campaign: openCampaign });
    await expect(service.update('camp-1', OTHER_BRAND, { title: 'hijacked' })).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('allows the owning brand', async () => {
    const { service, prisma } = makeService({ campaign: openCampaign });
    await service.update('camp-1', BRAND, { title: 'new title' });
    expect(prisma.campaign.update).toHaveBeenCalled();
  });

  it('404s on a missing campaign', async () => {
    const { service } = makeService({ campaign: null });
    await expect(service.update('nope', BRAND, { title: 'x' })).rejects.toThrow(NotFoundException);
  });
});

describe('updateApplication', () => {
  it('refuses a brand deciding on another brand\'s applications', async () => {
    const { service } = makeService({
      application: { id: 'app-1', campaign: { brandId: BRAND } },
    });
    await expect(
      service.updateApplication('app-1', OTHER_BRAND, ApplicationStatus.ACCEPTED),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows the brand that owns the campaign', async () => {
    const { service, tx } = makeService({
      application: {
        id: 'app-1',
        campaignId: 'camp-1',
        status: ApplicationStatus.PENDING,
        campaign: { id: 'camp-1', brandId: BRAND, maxCreators: 3, acceptedCount: 0 },
      },
    });
    await service.updateApplication('app-1', BRAND, ApplicationStatus.ACCEPTED);
    expect(tx.campaignApplication.update).toHaveBeenCalled();
  });
});

describe('addMilestone', () => {
  it('refuses a brand adding milestones to a campaign it does not own', async () => {
    const { service } = makeService({ campaign: openCampaign });
    await expect(
      service.addMilestone('camp-1', OTHER_BRAND, { title: 'x', amount: 1000 } as never),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows the owning brand', async () => {
    const { service, prisma } = makeService({ campaign: openCampaign });
    await service.addMilestone('camp-1', BRAND, { title: 'Draft', amount: 1000 } as never);
    expect(prisma.milestone.create).toHaveBeenCalled();
  });
});


describe('updateApplication keeps the slot count honest', () => {
  const BRAND_ID = 'brand-1';
  const campaign = { id: 'camp-1', brandId: BRAND_ID, maxCreators: 1, acceptedCount: 0 };
  const application = { id: 'app-1', campaignId: 'camp-1', status: ApplicationStatus.PENDING, campaign };

  it('takes a slot when an application is accepted', async () => {
    // Nothing incremented this, so the limit checked in `apply` compared
    // against a column that was always zero — a one-slot campaign could
    // accept every applicant.
    const { service, tx } = makeService({ application });
    await service.updateApplication('app-1', BRAND_ID, ApplicationStatus.ACCEPTED);
    expect(tx.campaign.updateMany.mock.calls[0][0].data).toEqual({ acceptedCount: { increment: 1 } });
  });

  it('claims the slot conditionally, so two accepts cannot both take the last one', async () => {
    const { service, tx } = makeService({ application });
    await service.updateApplication('app-1', BRAND_ID, ApplicationStatus.ACCEPTED);
    expect(tx.campaign.updateMany.mock.calls[0][0].where).toEqual({
      id: 'camp-1',
      acceptedCount: { lt: 1 },
    });
  });

  it('refuses the acceptance when the campaign is already full', async () => {
    const { service, tx } = makeService({ application, slotClaimed: 0 });
    await expect(
      service.updateApplication('app-1', BRAND_ID, ApplicationStatus.ACCEPTED),
    ).rejects.toThrow('no places left');
    expect(tx.campaignApplication.update).not.toHaveBeenCalled();
  });

  it('gives the slot back when an acceptance is withdrawn', async () => {
    const accepted = { ...application, status: ApplicationStatus.ACCEPTED };
    const { service, tx } = makeService({ application: accepted });
    await service.updateApplication('app-1', BRAND_ID, ApplicationStatus.REJECTED);
    expect(tx.campaign.update.mock.calls[0][0].data).toEqual({ acceptedCount: { decrement: 1 } });
  });

  it('does not move the count for status changes that are not about acceptance', async () => {
    const { service, tx } = makeService({ application });
    await service.updateApplication('app-1', BRAND_ID, ApplicationStatus.SHORTLISTED);
    expect(tx.campaign.updateMany).not.toHaveBeenCalled();
    expect(tx.campaign.update).not.toHaveBeenCalled();
  });
});
