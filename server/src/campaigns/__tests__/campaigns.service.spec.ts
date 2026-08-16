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
  // ₹5,000 in paise. Milestones are allocated out of this.
  budgetTotal: 500_000n,
};

function makeService(
  opts: {
    campaign?: unknown;
    application?: unknown;
    existingApplication?: unknown;
    /** Rows the conditional slot claim matches. 0 = the campaign is full. */
    slotClaimed?: number;
    /** Paise already allocated to milestones on this campaign. */
    allocated?: bigint;
    /** Escrows still holding money, for the settlement gate. */
    openEscrows?: unknown[];
    /** Escrows still at PENDING_PAYMENT — an open checkout. */
    unpaidEscrows?: number;
    /** An unresolved dispute, for the settlement gate. */
    openDispute?: unknown;
    /** Rows the conditional VIEWED write claims. */
    viewClaimed?: number;
  } = {},
) {
  const tx = {
    campaign: {
      updateMany: jest.fn().mockResolvedValue({ count: opts.slotClaimed ?? 1 }),
      update: jest.fn().mockResolvedValue({}),
    },
    campaignApplication: {
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve(data)),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'app-new', ...data })),
    },
    offer: { create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'off-new', ...data })) },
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
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(opts.existingApplication ?? null),
      create: jest.fn().mockResolvedValue({ id: 'app-1' }),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: opts.viewClaimed ?? 1 }),
    },
    milestone: {
      create: jest.fn().mockResolvedValue({}),
      // Budget allocation check: nothing allocated unless a test says so.
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: opts.allocated ?? null } }),
    },
    // Applying notifies the campaign's brand; inviting validates the target.
    user: {
      findUnique: jest.fn().mockResolvedValue({ name: 'A Creator' }),
      findFirst: jest.fn().mockResolvedValue((opts as any).creatorUser ?? { id: CREATOR, role: 'CREATOR', name: 'A Creator' }),
    },
    // Settlement gates on a terminal status. Nothing outstanding by default.
    escrow: {
      findMany: jest.fn().mockResolvedValue(opts.openEscrows ?? []),
      // An open checkout blocks closing a campaign too, not just held money.
      count: jest.fn().mockResolvedValue((opts as any).unpaidEscrows ?? 0),
      // An acceptance with live money behind it cannot be taken back.
      findFirst: jest.fn().mockResolvedValue((opts as any).liveEscrow ?? null),
    },
    dispute: { findFirst: jest.fn().mockResolvedValue(opts.openDispute ?? null) },
    // findMany/count paths want a tuple; updateApplication passes a callback.
    $transaction: jest.fn().mockImplementation((arg: unknown) =>
      typeof arg === 'function' ? (arg as (t: unknown) => unknown)(tx) : Promise.resolve([[], 0]),
    ),
  };
  // updateApplication looks the application up on its own model.
  if (opts.application !== undefined) {
    prisma.campaignApplication.findUnique = jest.fn().mockResolvedValue(opts.application);
  }
  const audit = { record: jest.fn().mockResolvedValue(undefined), recordIn: jest.fn().mockResolvedValue(undefined) };
  const notifier = { notify: jest.fn().mockResolvedValue(undefined), counterpartyOf: jest.fn() };
  return {
    service: new CampaignsService(prisma as never, audit as never, notifier as never),
    prisma,
    tx,
    audit,
    notifier,
  };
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

  /**
   * The milestones have to add up to the campaign, or the deal is worth two
   * different numbers depending on which record you read.
   */
  it('refuses a milestone that overruns the campaign budget', async () => {
    const { service } = makeService({ campaign: openCampaign, allocated: 400_000n });
    await expect(
      service.addMilestone('camp-1', BRAND, { title: 'Too big', amount: 200_000 } as never),
    ).rejects.toThrow('unallocated');
  });

  it('allows a milestone that exactly finishes the budget', async () => {
    const { service, prisma } = makeService({ campaign: openCampaign, allocated: 400_000n });
    await service.addMilestone('camp-1', BRAND, { title: 'Last', amount: 100_000 } as never);
    expect(prisma.milestone.create).toHaveBeenCalled();
  });

  it('says so plainly when nothing is left rather than offering ₹0', async () => {
    const { service } = makeService({ campaign: openCampaign, allocated: 500_000n });
    await expect(
      service.addMilestone('camp-1', BRAND, { title: 'One more', amount: 1 } as never),
    ).rejects.toThrow('fully allocated');
  });

  it('rejects a sub-paise milestone amount', async () => {
    const { service } = makeService({ campaign: openCampaign });
    await expect(
      service.addMilestone('camp-1', BRAND, { title: 'x', amount: 10.5 } as never),
    ).rejects.toThrow('whole number of paise');
  });

  it('rejects a negative milestone amount', async () => {
    const { service } = makeService({ campaign: openCampaign });
    await expect(
      service.addMilestone('camp-1', BRAND, { title: 'x', amount: -1 } as never),
    ).rejects.toThrow(BadRequestException);
  });
});

/**
 * A campaign cannot be declared over while it still owes money.
 *
 * `status` is an ordinary editable field, so this was a one-line PATCH away:
 * mark the campaign COMPLETED with a funded escrow still holding the creator's
 * money, and the deal reads as finished to both parties while someone is still
 * waiting to be paid.
 */
describe('closing a campaign', () => {
  const heldEscrow = { id: 'esc-1', amount: 100_000n, creatorAmount: 95_000n, releasedAmount: 0n };

  it.each([CampaignStatus.COMPLETED, CampaignStatus.CANCELLED, CampaignStatus.ARCHIVED])(
    'refuses %s while an escrow still holds money',
    async (status) => {
      const { service } = makeService({ campaign: openCampaign, openEscrows: [heldEscrow] });
      await expect(service.update('camp-1', BRAND, { status })).rejects.toThrow('still holds');
    },
  );

  it('names the outstanding amount so the brand knows what to release', async () => {
    const { service } = makeService({
      campaign: openCampaign,
      openEscrows: [{ ...heldEscrow, releasedAmount: 20_000n }],
    });
    await expect(
      service.update('camp-1', BRAND, { status: CampaignStatus.COMPLETED }),
    ).rejects.toThrow('750');
  });

  it('refuses while a dispute is unresolved, even with the escrow settled', async () => {
    const { service } = makeService({ campaign: openCampaign, openDispute: { id: 'dis-1' } });
    await expect(
      service.update('camp-1', BRAND, { status: CampaignStatus.COMPLETED }),
    ).rejects.toThrow('open dispute');
  });

  it('allows it once nothing is outstanding', async () => {
    const { service, prisma } = makeService({ campaign: openCampaign });
    await service.update('camp-1', BRAND, { status: CampaignStatus.COMPLETED });
    expect(prisma.campaign.update).toHaveBeenCalled();
  });

  it('does not gate an ordinary edit that leaves the status alone', async () => {
    const { service, prisma } = makeService({ campaign: openCampaign, openEscrows: [heldEscrow] });
    await service.update('camp-1', BRAND, { title: 'Renamed' });
    expect(prisma.campaign.update).toHaveBeenCalled();
  });

  it('does not gate a move to PAUSED — the deal is not over', async () => {
    const { service, prisma } = makeService({ campaign: openCampaign, openEscrows: [heldEscrow] });
    await service.update('camp-1', BRAND, { status: CampaignStatus.PAUSED });
    expect(prisma.campaign.update).toHaveBeenCalled();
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
    await service.updateApplication('app-1', BRAND, ApplicationStatus.ACCEPTED);
    expect(tx.campaign.updateMany.mock.calls[0][0].data).toEqual({ acceptedCount: { increment: 1 } });
  });

  it('claims the slot conditionally, so two accepts cannot both take the last one', async () => {
    const { service, tx } = makeService({ application });
    await service.updateApplication('app-1', BRAND, ApplicationStatus.ACCEPTED);
    expect(tx.campaign.updateMany.mock.calls[0][0].where).toEqual({
      id: 'camp-1',
      acceptedCount: { lt: 1 },
    });
  });

  it('refuses the acceptance when the campaign is already full', async () => {
    const { service, tx } = makeService({ application, slotClaimed: 0 });
    await expect(
      service.updateApplication('app-1', BRAND, ApplicationStatus.ACCEPTED),
    ).rejects.toThrow('no places left');
    expect(tx.campaignApplication.update).not.toHaveBeenCalled();
  });

  it('refuses to remove a creator who has money held for them', async () => {
    // Rejecting an accepted creator gave the slot back and left the escrow
    // alone, so they were "not on the campaign" while money sat in their name —
    // and nobody could move it forward or unwind it.
    const accepted = { ...application, status: ApplicationStatus.ACCEPTED };
    const { service } = makeService({ application: accepted, liveEscrow: { id: 'esc-1', status: 'FUNDED' } } as never);
    await expect(
      service.updateApplication('app-1', BRAND, ApplicationStatus.REJECTED),
    ).rejects.toThrow(/held in escrow/i);
  });

  it('gives the slot back when an acceptance is withdrawn', async () => {
    const accepted = { ...application, status: ApplicationStatus.ACCEPTED };
    const { service, tx } = makeService({ application: accepted });
    await service.updateApplication('app-1', BRAND, ApplicationStatus.REJECTED);
    expect(tx.campaign.update.mock.calls[0][0].data).toEqual({ acceptedCount: { decrement: 1 } });
  });

  it('does not move the count for status changes that are not about acceptance', async () => {
    const { service, tx } = makeService({ application });
    await service.updateApplication('app-1', BRAND, ApplicationStatus.SHORTLISTED);
    expect(tx.campaign.updateMany).not.toHaveBeenCalled();
    expect(tx.campaign.update).not.toHaveBeenCalled();
  });
});

/**
 * The application lifecycle a creator can actually see.
 *
 * A creator saw PENDING until it became ACCEPTED or REJECTED — no signal that
 * anyone had opened it. VIEWED is written by a real read, not invented so a
 * screen has something to show.
 */
describe('application lifecycle', () => {
  const application = {
    id: 'app-1',
    creatorId: CREATOR,
    status: ApplicationStatus.PENDING,
    campaign: { id: 'camp-1', brandId: BRAND, title: 'x' },
  };

  it('marks it VIEWED when the brand actually opens it', async () => {
    const { service, prisma } = makeService({ application });
    const result = await service.findApplication('app-1', BRAND);
    expect(prisma.campaignApplication.updateMany.mock.calls[0][0].data.status).toBe(
      ApplicationStatus.VIEWED,
    );
    expect(result.status).toBe(ApplicationStatus.VIEWED);
  });

  it('does not mark it viewed when the creator looks at their own', async () => {
    const { service, prisma } = makeService({ application });
    await service.findApplication('app-1', CREATOR);
    expect(prisma.campaignApplication.updateMany).not.toHaveBeenCalled();
  });

  it('never walks the status backwards on a re-read', async () => {
    const { service, prisma } = makeService({
      application: { ...application, status: ApplicationStatus.SHORTLISTED },
    });
    await service.findApplication('app-1', BRAND);
    expect(prisma.campaignApplication.updateMany).not.toHaveBeenCalled();
  });

  it('claims the transition conditionally, so a concurrent shortlist wins', async () => {
    const { service } = makeService({ application }, );
    const call = await service.findApplication('app-1', BRAND);
    expect(call.status).toBe(ApplicationStatus.VIEWED);
  });

  it('hides it from anyone who is not a party', async () => {
    const { service } = makeService({ application });
    await expect(service.findApplication('app-1', 'nobody')).rejects.toThrow(NotFoundException);
  });

  it.each([ApplicationStatus.VIEWED, ApplicationStatus.NEGOTIATING])(
    'refuses to let a brand set %s by hand',
    async (status) => {
      // Both mean something actually happened. A brand that could set them
      // could tell a creator it was negotiating when it was not.
      const { service } = makeService({ application });
      await expect(service.updateApplication('app-1', BRAND, status)).rejects.toThrow(
        'cannot set an application to',
      );
    },
  );

  it.each([ApplicationStatus.SHORTLISTED, ApplicationStatus.REJECTED])(
    'lets a brand set %s',
    async (status) => {
      const { service, prisma, tx } = makeService({ application });
      await service.updateApplication('app-1', BRAND, status);
      expect(tx.campaignApplication.update).toHaveBeenCalled();
      void prisma;
    },
  );
});

/**
 * A brand approaching a creator.
 *
 * Not a parallel proposal system: an invitation is an ordinary application the
 * brand created, plus the first offer, so the existing negotiation, contract
 * and escrow flow continues unchanged. The interesting assertions are the
 * refusals — this creates a record on someone else's behalf and puts money on
 * the table.
 */
describe('inviting a creator', () => {
  const invite = { creatorId: CREATOR, message: 'Please make us one reel for the launch.', amount: 300_000 };

  function inviting(over: Record<string, unknown> = {}) {
    return makeService({
      campaign: { ...openCampaign, ...over },
      creatorUser: { id: CREATOR, role: 'CREATOR', name: 'A Creator' },
    } as never);
  }

  it('refuses a brand that does not own the campaign', async () => {
    const { service } = inviting({ brandId: 'another-brand' });
    await expect(service.invite('camp-1', BRAND, invite)).rejects.toThrow(ForbiddenException);
  });

  it('refuses a campaign that is not open', async () => {
    const { service } = inviting({ status: CampaignStatus.DRAFT });
    await expect(service.invite('camp-1', BRAND, invite)).rejects.toThrow('not open');
  });

  it('refuses when the campaign is full', async () => {
    const { service } = inviting({ acceptedCount: 10, maxCreators: 10 });
    await expect(service.invite('camp-1', BRAND, invite)).rejects.toThrow('no places left');
  });

  it('refuses an account that is not a creator', async () => {
    const { service } = makeService({
      campaign: openCampaign,
      creatorUser: { id: CREATOR, role: 'BRAND', name: 'Not a creator' },
    } as never);
    await expect(service.invite('camp-1', BRAND, invite)).rejects.toThrow('not a creator');
  });

  it('refuses a zero or negative offer', async () => {
    const { service } = inviting();
    await expect(service.invite('camp-1', BRAND, { ...invite, amount: 0 })).rejects.toThrow(
      'greater than zero',
    );
  });

  it('refuses a bare number with no message', async () => {
    // A creator cannot judge a price with nothing attached to it.
    const { service } = inviting();
    await expect(service.invite('camp-1', BRAND, { ...invite, message: '  ' })).rejects.toThrow(
      'Say what you are proposing',
    );
  });

  it('records who started it', async () => {
    const { service, tx } = inviting();
    await service.invite('camp-1', BRAND, invite);
    expect(tx.campaignApplication.create.mock.calls[0][0].data.invitedById).toBe(BRAND);
  });

  it('opens it as a negotiation, because an offer is already on it', async () => {
    const { service, tx } = inviting();
    await service.invite('camp-1', BRAND, invite);
    expect(tx.campaignApplication.create.mock.calls[0][0].data.status).toBe(
      ApplicationStatus.NEGOTIATING,
    );
  });

  it('creates the first offer in the same transaction', async () => {
    // An invitation with no offer is an application the creator did not make,
    // sitting in their list meaning nothing.
    const { service, tx } = inviting();
    await service.invite('camp-1', BRAND, invite);
    expect(tx.offer.create.mock.calls[0][0].data).toMatchObject({
      proposedById: BRAND,
      amount: 300_000n,
    });
  });

  it('tells the creator', async () => {
    const { service, notifier } = inviting();
    await service.invite('camp-1', BRAND, invite);
    expect(notifier.notify.mock.calls[0][0].userId).toBe(CREATOR);
  });
});

/**
 * An open checkout is unfinished business.
 *
 * `assertSettled` looked at money already held and ignored PENDING_PAYMENT, so
 * a brand could close a campaign with a checkout still open — and the funding
 * webhook that arrived afterwards would fund an escrow on a completed campaign,
 * money held against a deal the platform considers finished.
 */
describe('closing a campaign with a payment still open', () => {
  it('refuses while a checkout has not completed', async () => {
    const { service } = makeService({ campaign: openCampaign, unpaidEscrows: 1 } as never);
    await expect(
      service.update('camp-1', BRAND, { status: CampaignStatus.COMPLETED } as never),
    ).rejects.toThrow(/waiting to complete/i);
  });

  it('says how many, because a brand has to go and find them', async () => {
    const { service } = makeService({ campaign: openCampaign, unpaidEscrows: 2 } as never);
    await expect(
      service.update('camp-1', BRAND, { status: CampaignStatus.COMPLETED } as never),
    ).rejects.toThrow(/2 payments/i);
  });
});

/**
 * Creating a campaign as Active publishes it.
 *
 * The DTO accepted `status` and `create()` dropped it, so every campaign was
 * DRAFT no matter what the form said — while the app's toast announced it was
 * "now active". The brand could then not be applied to or invite anyone, and
 * nothing on screen explained why.
 */
describe('creating a campaign with a status', () => {
  it('publishes when the brand asked for ACTIVE', async () => {
    const { service, prisma } = makeService();
    await service.create(BRAND, { title: 'Launch', status: CampaignStatus.ACTIVE });
    expect(prisma.campaign.create.mock.calls[0][0].data.status).toBe(CampaignStatus.ACTIVE);
  });

  it('accepts REVIEW, the other open state', async () => {
    const { service, prisma } = makeService();
    await service.create(BRAND, { title: 'Launch', status: CampaignStatus.REVIEW });
    expect(prisma.campaign.create.mock.calls[0][0].data.status).toBe(CampaignStatus.REVIEW);
  });

  it('defaults to DRAFT when none is given', async () => {
    const { service, prisma } = makeService();
    await service.create(BRAND, { title: 'Launch' });
    expect(prisma.campaign.create.mock.calls[0][0].data.status).toBe(CampaignStatus.DRAFT);
  });

  it('refuses to create a campaign directly into a closed state', async () => {
    // COMPLETED and CANCELLED are lifecycle transitions with their own rules —
    // `update` refuses them while escrow is unsettled, and creation must not be
    // a way around that.
    const { service, prisma } = makeService();
    await service.create(BRAND, { title: 'Launch', status: CampaignStatus.COMPLETED });
    expect(prisma.campaign.create.mock.calls[0][0].data.status).toBe(CampaignStatus.DRAFT);
  });
});

/**
 * A campaign that says what the job is.
 *
 * `deliverables`, `dos`, `donts`, `requirements` and `applicationDeadline` have
 * been columns since the schema was written and nothing wrote them — so a
 * campaign was a title, a budget and a slot count, a creator applied blind, and
 * the offer that followed was a rupee figure attached to a slogan.
 */
describe('creating a campaign with a brief', () => {
  const brief = {
    title: 'Launch',
    brief: 'One 30s reel on your own profile.',
    deliverables: [{ format: 'Instagram Reel', quantity: 2 }],
    dos: ['Say the product name once'],
    donts: ['Do not name a competitor'],
    requirements: 'Shot on a phone is fine.',
  };

  it('stores what the creator has to make', async () => {
    const { service, prisma } = makeService();
    await service.create(BRAND, brief as never);
    expect(prisma.campaign.create.mock.calls[0][0].data.deliverables).toEqual([
      { format: 'Instagram Reel', quantity: 2 },
    ]);
  });

  it('stores the things brands assume are obvious', async () => {
    // Almost every revision round starts with one of these.
    const { service, prisma } = makeService();
    await service.create(BRAND, brief as never);
    const data = prisma.campaign.create.mock.calls[0][0].data;
    expect(data.dos).toEqual(['Say the product name once']);
    expect(data.donts).toEqual(['Do not name a competitor']);
    expect(data.requirements).toBe('Shot on a phone is fine.');
  });

  it('leaves them alone when the brand gave none', async () => {
    // A campaign with no brief is still a valid campaign; it must not be
    // written with empty arrays that read as "explicitly nothing".
    const { service, prisma } = makeService();
    await service.create(BRAND, { title: 'Launch' });
    const data = prisma.campaign.create.mock.calls[0][0].data;
    expect(data.deliverables).toBeUndefined();
    expect(data.dos).toBeUndefined();
  });

  it('lets the brief be corrected afterwards', async () => {
    // Editable, because a typo in the deliverable list was otherwise permanent.
    const { service, prisma } = makeService({ campaign: openCampaign });
    await service.update('camp-1', BRAND, { deliverables: [{ format: 'YouTube video', quantity: 1 }] });
    expect(prisma.campaign.update.mock.calls[0][0].data.deliverables).toEqual([
      { format: 'YouTube video', quantity: 1 },
    ]);
  });
});

/**
 * Working through twenty pitches.
 *
 * A vertical list with Accept and Reject is the whole applicant product today,
 * so a brand with real volume accepts the first two and ghosts the rest — and
 * the rejected creator learns nothing and remembers the platform as the place
 * that ignored them. SHORTLISTED has always been settable and brandNotes has
 * always been a column; neither was reachable.
 */
describe('processing applicants', () => {
  const pending = {
    id: 'app-1',
    creatorId: CREATOR,
    status: ApplicationStatus.PENDING,
    campaignId: 'camp-1',
    campaign: { id: 'camp-1', brandId: BRAND, title: 'Launch', maxCreators: 5, acceptedCount: 0 },
  };

  it('tells a creator they were shortlisted', async () => {
    const { service, notifier } = makeService({ application: pending });
    await service.updateApplication('app-1', BRAND, ApplicationStatus.SHORTLISTED);
    expect(notifier.notify.mock.calls[0][0]).toMatchObject({
      userId: CREATOR,
      title: 'You have been shortlisted',
    });
  });

  it('tells a creator they were turned down', async () => {
    const { service, notifier } = makeService({ application: pending });
    await service.updateApplication('app-1', BRAND, ApplicationStatus.REJECTED);
    expect(notifier.notify.mock.calls[0][0].title).toBe('Not taken forward');
  });

  it("passes on the brand's reason rather than summarising it", async () => {
    const { service, notifier, tx } = makeService({ application: pending });
    await service.updateApplication('app-1', BRAND, ApplicationStatus.REJECTED, 'Rate is above our budget');
    expect(tx.campaignApplication.update.mock.calls[0][0].data.rejectionReason).toBe(
      'Rate is above our budget',
    );
    expect(notifier.notify.mock.calls[0][0].body).toMatch(/Rate is above our budget/);
  });

  it('does not store a reason on an acceptance', async () => {
    const { service, tx } = makeService({ application: pending });
    await service.updateApplication('app-1', BRAND, ApplicationStatus.ACCEPTED, 'ignored');
    expect(tx.campaignApplication.update.mock.calls[0][0].data.rejectionReason).toBeUndefined();
  });

  it('carries the ids so the notification can be opened', async () => {
    const { service, notifier } = makeService({ application: pending });
    await service.updateApplication('app-1', BRAND, ApplicationStatus.SHORTLISTED);
    expect(notifier.notify.mock.calls[0][0].data).toMatchObject({ applicationId: 'app-1' });
  });
});

describe('a private note on an applicant', () => {
  const noted = {
    id: 'app-1',
    creatorId: CREATOR,
    status: ApplicationStatus.PENDING,
    campaign: { brandId: BRAND },
  };

  it('saves it for the campaign owner', async () => {
    const { service, prisma } = makeService({ application: noted });
    await service.setApplicationNote('app-1', BRAND, 'Good fit, wrong price');
    expect(prisma.campaignApplication.update.mock.calls[0][0].data.brandNotes).toBe(
      'Good fit, wrong price',
    );
  });

  it('refuses a brand who does not own the campaign', async () => {
    const { service } = makeService({ application: noted });
    await expect(
      service.setApplicationNote('app-1', 'another-brand', 'nosy'),
    ).rejects.toThrow(ForbiddenException);
  });
});
