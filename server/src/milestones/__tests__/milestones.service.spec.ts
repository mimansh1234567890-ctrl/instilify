import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { MilestoneStatus } from '@prisma/client';

import { MilestonesService } from '../milestones.service';
import { canTransition } from '../milestone-state';

/**
 * The middle of the deal loop.
 *
 * Two parties act on the same resource in different ways — the creator
 * submits, the brand approves — so most of what matters here is that neither
 * can take the other's step, and that an approval cannot be reached without
 * the work being submitted first.
 */

const BRAND = 'brand-1';
const CREATOR = 'creator-1';
const OTHER = 'someone-else';

const base = {
  id: 'ms-1',
  campaignId: 'camp-1',
  creatorId: CREATOR,
  amount: 500_000n,
  status: MilestoneStatus.PENDING as MilestoneStatus,
  campaign: { id: 'camp-1', brandId: BRAND },
};

function makeService(over: Partial<typeof base> = {}, opts: { accepted?: boolean; claimed?: number } = {}) {
  const row = { ...base, ...over };
  const audit = {
    record: jest.fn().mockResolvedValue(undefined),
    recordIn: jest.fn().mockResolvedValue(undefined),
  };
  const tx = {
    milestone: {
      findUnique: jest.fn().mockResolvedValue({ status: row.status }),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...row, ...data })),
    },
  };
  const prisma = {
    milestone: {
      findUnique: jest.fn().mockResolvedValue(row),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...row, ...data })),
      updateMany: jest.fn().mockResolvedValue({ count: opts.claimed ?? 1 }),
    },
    campaign: { findUnique: jest.fn().mockResolvedValue({ id: 'camp-1', brandId: BRAND }) },
    campaignApplication: {
      findFirst: jest.fn().mockResolvedValue(opts.accepted === false ? null : { id: 'app-1' }),
    },
    $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(tx)),
  };
  return { service: new MilestonesService(prisma as never, audit as never), prisma, tx, audit };
}

describe('the state machine', () => {
  it('will not let a revision be approved without being resubmitted', () => {
    // Approving work that was sent back, without seeing it again, is how a
    // creator gets paid for something nobody re-checked.
    expect(canTransition(MilestoneStatus.REVISION_REQUESTED, MilestoneStatus.APPROVED)).toBe(false);
    expect(canTransition(MilestoneStatus.REVISION_REQUESTED, MilestoneStatus.SUBMITTED)).toBe(true);
  });

  it('allows the revision loop to go round more than once', () => {
    expect(canTransition(MilestoneStatus.SUBMITTED, MilestoneStatus.REVISION_REQUESTED)).toBe(true);
    expect(canTransition(MilestoneStatus.REVISION_REQUESTED, MilestoneStatus.SUBMITTED)).toBe(true);
  });

  it('treats PAID as terminal', () => {
    expect(canTransition(MilestoneStatus.PAID, MilestoneStatus.APPROVED)).toBe(false);
    expect(canTransition(MilestoneStatus.PAID, MilestoneStatus.SUBMITTED)).toBe(false);
  });

  it('does not let work skip straight from pending to approved', () => {
    expect(canTransition(MilestoneStatus.PENDING, MilestoneStatus.APPROVED)).toBe(false);
  });
});

describe('who may do what', () => {
  it('refuses a brand trying to submit the creator’s work', async () => {
    const { service } = makeService({ status: MilestoneStatus.IN_PROGRESS });
    await expect(service.submit('ms-1', BRAND, undefined)).rejects.toThrow(ForbiddenException);
  });

  it('refuses a creator trying to approve their own work', async () => {
    const { service } = makeService({ status: MilestoneStatus.SUBMITTED });
    await expect(service.approve('ms-1', CREATOR)).rejects.toThrow(ForbiddenException);
  });

  it('refuses a creator the milestone is not assigned to', async () => {
    const { service } = makeService({ status: MilestoneStatus.IN_PROGRESS });
    await expect(service.submit('ms-1', OTHER, undefined)).rejects.toThrow(ForbiddenException);
  });

  it('refuses an outsider approving', async () => {
    const { service } = makeService({ status: MilestoneStatus.SUBMITTED });
    await expect(service.approve('ms-1', OTHER)).rejects.toThrow(ForbiddenException);
  });

  it('404s on a milestone that does not exist', async () => {
    const { service, prisma } = makeService();
    prisma.milestone.findUnique.mockResolvedValue(null);
    await expect(service.approve('nope', BRAND)).rejects.toThrow(NotFoundException);
  });
});

describe('submitting and approving', () => {
  it('records when the work was submitted, and the deliverable', async () => {
    const { service, tx } = makeService({ status: MilestoneStatus.IN_PROGRESS });
    await service.submit('ms-1', CREATOR, 'https://example.com/reel');
    const data = tx.milestone.update.mock.calls[0][0].data;
    expect(data.status).toBe(MilestoneStatus.SUBMITTED);
    expect(data.submittedAt).toBeInstanceOf(Date);
    expect(data.deliverableUrl).toBe('https://example.com/reel');
  });

  it('lets a creator resubmit after a revision request', async () => {
    const { service, tx } = makeService({ status: MilestoneStatus.REVISION_REQUESTED });
    await service.submit('ms-1', CREATOR, undefined);
    expect(tx.milestone.update.mock.calls[0][0].data.status).toBe(MilestoneStatus.SUBMITTED);
  });

  it('refuses to submit work that is already approved', async () => {
    const { service } = makeService({ status: MilestoneStatus.APPROVED });
    await expect(service.submit('ms-1', CREATOR, undefined)).rejects.toThrow('cannot become');
  });

  it('stamps the approval time', async () => {
    const { service, tx } = makeService({ status: MilestoneStatus.SUBMITTED });
    await service.approve('ms-1', BRAND);
    const data = tx.milestone.update.mock.calls[0][0].data;
    expect(data.status).toBe(MilestoneStatus.APPROVED);
    expect(data.approvedAt).toBeInstanceOf(Date);
  });

  it('writes an audit row for every move', async () => {
    const { service, audit } = makeService({ status: MilestoneStatus.SUBMITTED });
    await service.approve('ms-1', BRAND);
    expect(audit.recordIn).toHaveBeenCalled();
    expect(audit.recordIn.mock.calls[0][1].action).toBe('milestone.approved');
  });
});

describe('revisions', () => {
  it('insists on notes — a revision without them is not actionable', async () => {
    const { service } = makeService({ status: MilestoneStatus.SUBMITTED });
    await expect(service.requestRevision('ms-1', BRAND, '   ')).rejects.toThrow('needs changing');
  });

  it('counts the revisions and keeps the notes', async () => {
    const { service, tx } = makeService({ status: MilestoneStatus.SUBMITTED });
    await service.requestRevision('ms-1', BRAND, 'The logo is cut off in the last frame.');
    const data = tx.milestone.update.mock.calls[0][0].data;
    expect(data.revisionNotes).toBe('The logo is cut off in the last frame.');
    expect(data.revisionCount).toEqual({ increment: 1 });
  });
});

describe('markPaid', () => {
  it('only moves an approved milestone, so it cannot be paid twice', async () => {
    const { service, prisma } = makeService({ status: MilestoneStatus.APPROVED });
    await service.markPaid('ms-1', BRAND);
    expect(prisma.milestone.updateMany.mock.calls[0][0].where).toEqual({
      id: 'ms-1',
      status: MilestoneStatus.APPROVED,
    });
  });

  it('refuses when the milestone was not approved', async () => {
    const { service } = makeService({ status: MilestoneStatus.SUBMITTED }, { claimed: 0 });
    await expect(service.markPaid('ms-1', BRAND)).rejects.toThrow('Only an approved milestone');
  });
});

describe('assigning', () => {
  it('refuses a creator who is not accepted onto the campaign', async () => {
    const { service } = makeService({ status: MilestoneStatus.PENDING }, { accepted: false });
    await expect(service.assign('ms-1', BRAND, OTHER)).rejects.toThrow('not on this campaign');
  });

  it('refuses to reassign work already under way', async () => {
    const { service } = makeService({ status: MilestoneStatus.SUBMITTED });
    await expect(service.assign('ms-1', BRAND, CREATOR)).rejects.toThrow('pending milestone');
  });
});

describe('listing', () => {
  it('hides another creator’s milestones on a shared campaign', async () => {
    const { service, prisma } = makeService();
    await service.findForCampaign('camp-1', CREATOR);
    const where = prisma.milestone.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([{ creatorId: CREATOR }, { creatorId: null }]);
  });

  it('shows the brand everything on its own campaign', async () => {
    const { service, prisma } = makeService();
    await service.findForCampaign('camp-1', BRAND);
    expect(prisma.milestone.findMany.mock.calls[0][0].where.OR).toBeUndefined();
  });

  it('tells a stranger the campaign does not exist', async () => {
    const { service } = makeService({}, { accepted: false });
    await expect(service.findForCampaign('camp-1', OTHER)).rejects.toThrow(NotFoundException);
  });

  it('bounds the query', async () => {
    const { service, prisma } = makeService();
    await service.findForCampaign('camp-1', BRAND);
    expect(prisma.milestone.findMany.mock.calls[0][0].take).toBe(50);
  });
});
