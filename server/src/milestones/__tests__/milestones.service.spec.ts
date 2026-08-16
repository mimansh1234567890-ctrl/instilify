import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DeliverableStatus, MilestoneStatus } from '@prisma/client';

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

function makeService(
  over: Partial<typeof base> = {},
  opts: {
    accepted?: boolean;
    claimed?: number;
    /** The highest version already stored, if this is a resubmission. */
    latestVersion?: { version: number } | null;
    /** Rows returned by the version history query. */
    deliverables?: unknown[];
    /** The newest version still awaiting a verdict, or null if there is none. */
    pendingVersion?: { id: string } | null;
    /** The price this creator agreed to, for the allocation check on assign. */
    agreedAmount?: bigint;
    /** Escrows behind the creator's work, for `myWork`. */
    escrows?: unknown[];
    /** Rows `myWork` should return. */
    work?: unknown[];
  } = {},
) {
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
    milestoneDeliverable: {
      findFirst: jest.fn().mockResolvedValue(opts.latestVersion ?? null),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'del-1', ...data })),
    },
  };
  const prisma = {
    milestone: {
      findUnique: jest.fn().mockResolvedValue(row),
      findMany: jest.fn().mockResolvedValue((opts as any).work ?? []),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...row, ...data })),
      updateMany: jest.fn().mockResolvedValue({ count: opts.claimed ?? 1 }),
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }),
    },
    campaign: { findUnique: jest.fn().mockResolvedValue({ id: 'camp-1', brandId: BRAND }) },
    // "Your work" joins each milestone to the escrow behind it.
    escrow: { findMany: jest.fn().mockResolvedValue((opts as any).escrows ?? []) },
    milestoneDeliverable: {
      findMany: jest.fn().mockResolvedValue(opts.deliverables ?? []),
      // The verdict lands on the newest version still awaiting one.
      findFirst: jest.fn().mockResolvedValue(opts.pendingVersion ?? { id: 'del-latest' }),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'del-latest', ...data })),
    },
    campaignApplication: {
      findFirst: jest.fn().mockResolvedValue(
        opts.accepted === false ? null : { id: 'app-1', agreedAmount: opts.agreedAmount ?? null },
      ),
    },
    $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(tx)),
  };
  const notifier = { notify: jest.fn().mockResolvedValue(undefined), counterpartyOf: jest.fn() };
  // Approval is what creates content; nothing else in this service touches it.
  const content = { createOnApproval: jest.fn().mockResolvedValue({ id: 'content-1' }) };
  // Deadlines are booked at the domain boundary; the worker is separate.
  const tasks = { schedule: jest.fn().mockResolvedValue(null) };
  return {
    service: new MilestonesService(prisma as never, audit as never, notifier as never, content as never, tasks as never),
    prisma,
    tx,
    audit,
    notifier,
    content,
    tasks,
  };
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

/**
 * Deliverable versions.
 *
 * `deliverableUrl` was a single column, so resubmitting after a revision
 * overwrote what came before. The revision counter survived and the evidence
 * did not — which is exactly what a dispute needs to look at, and exactly what
 * a creator needs to prove they delivered the first time.
 */
describe('every submission is kept', () => {
  const submitting = { status: MilestoneStatus.IN_PROGRESS as MilestoneStatus };

  it('stores the first submission as version 1', async () => {
    const { service, tx } = makeService(submitting);
    await service.submit('ms-1', CREATOR, 'https://cdn.example.com/first.mp4');
    expect(tx.milestoneDeliverable.create.mock.calls[0][0].data).toMatchObject({
      milestoneId: 'ms-1',
      version: 1,
      url: 'https://cdn.example.com/first.mp4',
      submittedById: CREATOR,
    });
  });

  it('adds a version on resubmission instead of replacing the last one', async () => {
    const { service, tx } = makeService(
      { status: MilestoneStatus.REVISION_REQUESTED },
      { latestVersion: { version: 2 } },
    );
    await service.submit('ms-1', CREATOR, 'https://cdn.example.com/third.mp4');
    expect(tx.milestoneDeliverable.create.mock.calls[0][0].data.version).toBe(3);
  });

  it('writes the version and the status in one transaction', async () => {
    // A version row without the status move, or the reverse, would leave the
    // milestone and its evidence disagreeing.
    const { service, prisma, tx } = makeService(submitting);
    await service.submit('ms-1', CREATOR, 'https://cdn.example.com/first.mp4');
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(tx.milestone.update.mock.calls[0][0].data.status).toBe(MilestoneStatus.SUBMITTED);
  });

  it('keeps the column pointing at the latest version, so existing readers still work', async () => {
    const { service, tx } = makeService(submitting);
    await service.submit('ms-1', CREATOR, 'https://cdn.example.com/first.mp4');
    expect(tx.milestone.update.mock.calls[0][0].data.deliverableUrl).toBe(
      'https://cdn.example.com/first.mp4',
    );
  });

  it('records no version when the submission carries no URL', async () => {
    const { service, tx } = makeService(submitting);
    await service.submit('ms-1', CREATOR, undefined);
    expect(tx.milestoneDeliverable.create).not.toHaveBeenCalled();
    expect(tx.milestone.update.mock.calls[0][0].data.status).toBe(MilestoneStatus.SUBMITTED);
  });

  it('still refuses a submission the state machine does not allow, writing nothing', async () => {
    const { service, tx } = makeService({ status: MilestoneStatus.APPROVED });
    await expect(service.submit('ms-1', CREATOR, 'https://x.example.com/a.mp4')).rejects.toThrow();
    expect(tx.milestoneDeliverable.create).not.toHaveBeenCalled();
  });

  it('still refuses a submission from anyone but the assigned creator', async () => {
    const { service, tx } = makeService(submitting);
    await expect(service.submit('ms-1', BRAND, 'https://x.example.com/a.mp4')).rejects.toThrow();
    expect(tx.milestoneDeliverable.create).not.toHaveBeenCalled();
  });
});

describe('reading the version history', () => {
  it.each([
    ['the creator who submitted it', CREATOR],
    ['the brand paying for it', BRAND],
  ])('lets %s read it', async (_who, userId) => {
    const { service } = makeService();
    await expect(service.deliverables('ms-1', userId)).resolves.toEqual([]);
  });

  it('tells an outsider the milestone does not exist', async () => {
    const { service } = makeService();
    await expect(service.deliverables('ms-1', 'nobody')).rejects.toThrow(NotFoundException);
  });

  it('returns the newest version first', async () => {
    const { service, prisma } = makeService();
    await service.deliverables('ms-1', CREATOR);
    expect(prisma.milestoneDeliverable.findMany.mock.calls[0][0].orderBy).toEqual({ version: 'desc' });
  });
});

/**
 * A verdict belongs to the version it was about.
 *
 * `revisionNotes` lived on the milestone, so the third revision's notes
 * overwrote the second's. A dispute has to be able to ask "what was said about
 * version 2", which needs the answer stored beside version 2.
 */
describe('the brand\'s verdict is recorded against a version', () => {
  it('stamps the version that was sent back, with the notes', async () => {
    const { service, prisma } = makeService({ status: MilestoneStatus.SUBMITTED });
    await service.requestRevision('ms-1', BRAND, 'Cut the intro.');
    expect(prisma.milestoneDeliverable.update.mock.calls[0][0].data).toMatchObject({
      status: DeliverableStatus.REVISION_REQUESTED,
      reviewComments: 'Cut the intro.',
      reviewedById: BRAND,
    });
  });

  it('stamps the version that was approved', async () => {
    const { service, prisma } = makeService({ status: MilestoneStatus.SUBMITTED });
    await service.approve('ms-1', BRAND);
    expect(prisma.milestoneDeliverable.update.mock.calls[0][0].data).toMatchObject({
      status: DeliverableStatus.APPROVED,
      reviewedById: BRAND,
    });
  });

  it('lands on the newest version still awaiting a verdict', async () => {
    const { service, prisma } = makeService({ status: MilestoneStatus.SUBMITTED });
    await service.approve('ms-1', BRAND);
    const where = prisma.milestoneDeliverable.findFirst.mock.calls[0][0];
    expect(where.where.status).toBe(DeliverableStatus.SUBMITTED);
    expect(where.orderBy).toEqual({ version: 'desc' });
  });

  it('does not fail a milestone approved with no file uploaded', async () => {
    const { service } = makeService({ status: MilestoneStatus.SUBMITTED }, { pendingVersion: null });
    await expect(service.approve('ms-1', BRAND)).resolves.toBeDefined();
  });
});

/**
 * A creator's milestones have to add up to what they were promised.
 *
 * The campaign-level budget check says nothing about any individual deal: a
 * creator who agreed at ₹3,000 could be handed ₹8,000 of milestones on a
 * ₹50,000 campaign and every object would still look internally consistent.
 */
describe('milestones add up to the agreed price', () => {
  it('refuses to assign work worth more than the creator agreed to', async () => {
    const { service } = makeService({ amount: 400_000n }, { agreedAmount: 300_000n });
    await expect(service.assign('ms-1', BRAND, CREATOR)).rejects.toThrow('unassigned');
  });

  it('counts the work already assigned to that creator', async () => {
    const { service, prisma } = makeService({ amount: 200_000n }, { agreedAmount: 300_000n });
    prisma.milestone.aggregate = jest.fn().mockResolvedValue({ _sum: { amount: 200_000n } });
    await expect(service.assign('ms-1', BRAND, CREATOR)).rejects.toThrow('unassigned');
  });

  it('excludes the milestone being assigned from that sum', async () => {
    // Otherwise reassigning a milestone would count it against itself.
    const { service, prisma } = makeService({ amount: 300_000n }, { agreedAmount: 300_000n });
    await service.assign('ms-1', BRAND, CREATOR);
    expect(prisma.milestone.aggregate.mock.calls[0][0].where.id).toEqual({ not: 'ms-1' });
  });

  it('allows work that exactly uses up the agreed price', async () => {
    const { service, prisma } = makeService({ amount: 300_000n }, { agreedAmount: 300_000n });
    await service.assign('ms-1', BRAND, CREATOR);
    expect(prisma.milestone.update).toHaveBeenCalled();
  });

  it('says so plainly when nothing is left', async () => {
    const { service, prisma } = makeService({ amount: 1n }, { agreedAmount: 300_000n });
    prisma.milestone.aggregate = jest.fn().mockResolvedValue({ _sum: { amount: 300_000n } });
    await expect(service.assign('ms-1', BRAND, CREATOR)).rejects.toThrow('the whole');
  });

  it('does not constrain a creator who never negotiated a price', async () => {
    const { service, prisma } = makeService({ amount: 900_000n });
    await service.assign('ms-1', BRAND, CREATOR);
    expect(prisma.milestone.update).toHaveBeenCalled();
  });
});

/**
 * The work list a creator did not have.
 *
 * Their milestones lived on `campaign-detail`, one campaign at a time, and only
 * if they found the campaign — so "what is due next" could not be answered
 * anywhere, and the escrow state, which is what decides whether a milestone is
 * a job or just a request, was on a different screen again.
 */
describe('myWork', () => {
  const work = [
    { id: 'ms-1', campaignId: 'camp-1', title: 'Draft reel', status: 'PENDING', amount: 100_000n, dueDate: null },
    { id: 'ms-2', campaignId: 'camp-2', title: 'Final cut', status: 'IN_PROGRESS', amount: 50_000n, dueDate: null },
  ];

  it('joins each milestone to the escrow behind it', async () => {
    const { service } = makeService({}, {
      work,
      escrows: [
        { campaignId: 'camp-1', status: 'FUNDED', amount: 100_000n, creatorAmount: 95_000n, releasedAmount: 0n },
      ],
    } as never);

    const rows = await service.myWork(CREATOR);
    expect(rows[0].escrow).toMatchObject({ status: 'FUNDED', funded: true });
  });

  it('says plainly when there is no escrow at all', async () => {
    // Null means the brand has not started paying — which is different from
    // an escrow that exists and has not been paid for, and a creator has to be
    // able to tell those apart before starting.
    const { service } = makeService({}, { work, escrows: [] } as never);
    const rows = await service.myWork(CREATOR);
    expect(rows[0].escrow).toBeNull();
  });

  it('does not call an unpaid escrow funded', async () => {
    const { service } = makeService({}, {
      work,
      escrows: [
        { campaignId: 'camp-1', status: 'PENDING_PAYMENT', amount: 100_000n, creatorAmount: 95_000n, releasedAmount: 0n },
      ],
    } as never);
    const rows = await service.myWork(CREATOR);
    expect(rows[0].escrow).toMatchObject({ funded: false });
  });

  it('asks only for this creator, and leaves paid work out of it', async () => {
    // Paid work is history and belongs in the financial centre.
    const { service, prisma } = makeService({}, { work } as never);
    await service.myWork(CREATOR);
    expect(prisma.milestone.findMany.mock.calls[0][0].where).toMatchObject({
      creatorId: CREATOR,
      status: { not: 'PAID' },
    });
  });

  it('orders by what is due soonest', async () => {
    // A list sorted by creation date is a list nobody can act on.
    const { service, prisma } = makeService({}, { work } as never);
    await service.myWork(CREATOR);
    expect(prisma.milestone.findMany.mock.calls[0][0].orderBy[0]).toEqual({ dueDate: 'asc' });
  });
});

/**
 * Approval is where work becomes content.
 *
 * Submission is a proposal. A revision request produced nothing. Only a yes
 * creates something that exists in the world — and everything downstream
 * (publication, rights, outcome, portfolio, renewal) hangs off that one row.
 */
describe('content is created at the approval boundary', () => {
  it('is not created when work is submitted', async () => {
    const { service, content } = makeService({ status: MilestoneStatus.IN_PROGRESS });
    await service.submit('ms-1', CREATOR, 'https://cdn.example.com/v1.mp4');
    expect(content.createOnApproval).not.toHaveBeenCalled();
  });

  it('is not created when changes are requested', async () => {
    const { service, content } = makeService({ status: MilestoneStatus.SUBMITTED });
    await service.requestRevision('ms-1', BRAND, 'Cut the intro.');
    expect(content.createOnApproval).not.toHaveBeenCalled();
  });

  it('is created exactly once on approval', async () => {
    const { service, content } = makeService({ status: MilestoneStatus.SUBMITTED });
    await service.approve('ms-1', BRAND);
    expect(content.createOnApproval).toHaveBeenCalledTimes(1);
  });

  it('names the creator, the brand and the approved version', async () => {
    const { service, content } = makeService({ status: MilestoneStatus.SUBMITTED });
    await service.approve('ms-1', BRAND);
    expect(content.createOnApproval.mock.calls[0][0]).toMatchObject({
      creatorId: CREATOR,
      brandId: BRAND,
      campaignId: 'camp-1',
      milestoneId: 'ms-1',
    });
  });

  it('creates nothing when the milestone was approved with no file uploaded', async () => {
    // Legitimate — a one-line milestone can be accepted without an upload. There
    // is simply no content, which is different from a failure.
    const { service, prisma, content } = makeService({ status: MilestoneStatus.SUBMITTED });
    prisma.milestoneDeliverable.findFirst.mockResolvedValue(null);
    await service.approve('ms-1', BRAND);
    expect(content.createOnApproval).not.toHaveBeenCalled();
  });

  it('does not fail the approval when content creation throws', async () => {
    // The brand has approved and the creator has been told. A bookkeeping
    // failure downstream must not undo either — the content can be backfilled
    // from the approved deliverable, which is still there.
    const { service, content } = makeService({ status: MilestoneStatus.SUBMITTED });
    content.createOnApproval.mockRejectedValue(new Error('db down'));
    await expect(service.approve('ms-1', BRAND)).resolves.toBeDefined();
  });
});
