import { readFileSync } from 'fs';
import { join } from 'path';

import { BadRequestException, NotFoundException } from '@nestjs/common';

import { DisputePackService } from '../dispute-pack.service';

/**
 * A dispute on most marketplaces is settled by whoever writes the more
 * convincing email. That is what happens when the platform has no record to
 * settle it *from*. This one does, and the pack is that record assembled for
 * somebody who was not there.
 */

const FILER = 'creator-1';
const TARGET = 'brand-1';
const STRANGER = 'someone-else';

const disputeRow = {
  id: 'dsp-1',
  campaignId: 'camp-1',
  escrowId: 'esc-1',
  filedBy: FILER,
  against: TARGET,
  status: 'OPEN',
  reason: 'The second reel was never paid for.',
  resolution: '',
  resolvedAt: null,
  createdAt: new Date('2026-08-01T10:00:00.000Z'),
  filer: { id: FILER, name: 'Ananya', handle: 'ananya' },
  target: { id: TARGET, name: 'Kaya Beauty', handle: 'kaya' },
  campaign: { id: 'camp-1', title: 'Monsoon Skin' },
  escrow: {
    id: 'esc-1',
    amount: 2_000_000n,
    platformFee: 100_000n,
    gstOnFee: 18_000n,
    tdsAmount: 100_000n,
    creatorAmount: 1_782_000n,
    releasedAmount: 891_000n,
    status: 'DISPUTED',
    fundedAt: new Date('2026-07-01T10:00:00.000Z'),
    createdAt: new Date('2026-07-01T09:00:00.000Z'),
  },
};

function makeService(over: Record<string, any> = {}) {
  const prisma = {
    dispute: {
      // `??` would not let a test pass null, which is the point of one below.
      findUnique: jest.fn().mockResolvedValue('dispute' in over ? over.dispute : disputeRow),
    },
    milestone: { findMany: jest.fn().mockResolvedValue(over.milestones ?? []) },
    ledgerPosting: { findMany: jest.fn().mockResolvedValue(over.postings ?? []) },
    refund: { findMany: jest.fn().mockResolvedValue(over.refunds ?? []) },
    auditLog: { findMany: jest.fn().mockResolvedValue(over.events ?? []) },
  };
  const config = {
    get: jest.fn((key: string) =>
      key === 'PUBLIC_URL' ? 'http://localhost:3001' : 'a-test-secret-of-sufficient-length-here',
    ),
  };
  return { service: new DisputePackService(prisma as never, config as never), prisma };
}

/** Issues a real link and pulls the two query parameters back out of it. */
async function realLink(service: DisputePackService, userId = FILER) {
  const { url } = await service.linkFor('dsp-1', userId);
  const q = new URL(url).searchParams;
  return { expires: q.get('expires')!, signature: q.get('signature')! };
}

describe('who may issue a pack', () => {
  it('lets the party who filed', async () => {
    const { service } = makeService();
    await expect(service.linkFor('dsp-1', FILER)).resolves.toMatchObject({ url: expect.any(String) });
  });

  it('lets the party it was filed against', async () => {
    // A pack only the filer could produce would be a document the other side
    // had no way to put in front of anybody.
    const { service } = makeService();
    await expect(service.linkFor('dsp-1', TARGET)).resolves.toMatchObject({ url: expect.any(String) });
  });

  it('tells a stranger it does not exist, rather than that they may not', async () => {
    const { service } = makeService();
    await expect(service.linkFor('dsp-1', STRANGER)).rejects.toThrow(NotFoundException);
  });

  it('gives the same answer for a dispute that is not there', async () => {
    const { service } = makeService({ dispute: null });
    const absent = await service.linkFor('dsp-1', FILER).catch((e) => e);
    const { service: other } = makeService();
    const refused = await other.linkFor('dsp-1', STRANGER).catch((e) => e);
    expect(absent.message).toBe(refused.message);
  });
});

describe('opening a pack', () => {
  it('refuses a link whose time has run out', async () => {
    const { service } = makeService();
    const stale = Math.floor(Date.now() / 1000) - 60;
    await expect(service.render('dsp-1', String(stale), 'whatever')).rejects.toThrow(BadRequestException);
  });

  it('refuses a signature that was not ours, without saying so', async () => {
    // "Invalid signature" tells a prober they got the shape right.
    const { service } = makeService();
    const { expires } = await realLink(service);
    await expect(service.render('dsp-1', expires, 'f'.repeat(64))).rejects.toThrow(NotFoundException);
  });

  it('opens with the link that was issued', async () => {
    const { service } = makeService();
    const { expires, signature } = await realLink(service);
    await expect(service.render('dsp-1', expires, signature)).resolves.toContain('Dispute record');
  });
});

describe('what the pack contains', () => {
  const milestones = [
    {
      id: 'ms-1',
      title: 'Second reel',
      amount: 1_000_000n,
      status: 'SUBMITTED',
      dueDate: new Date('2026-07-20T00:00:00.000Z'),
      submittedAt: new Date('2026-07-18T00:00:00.000Z'),
      approvedAt: null,
      paidAt: null,
      deliverableFiles: [
        {
          version: 1,
          url: 'https://cdn.example.com/v1.mp4',
          note: 'First cut.',
          status: 'REVISION_REQUESTED',
          reviewComments: 'The product is not visible in the first three seconds.',
          reviewedAt: new Date('2026-07-19T00:00:00.000Z'),
          createdAt: new Date('2026-07-18T00:00:00.000Z'),
        },
        {
          version: 2,
          url: 'https://cdn.example.com/v2.mp4',
          note: 'Recut to brief.',
          status: 'SUBMITTED',
          reviewComments: '',
          reviewedAt: null,
          createdAt: new Date('2026-07-21T00:00:00.000Z'),
        },
      ],
    },
  ];

  it('shows EVERY version, not the one that happens to be latest', async () => {
    /*
     * This is the whole point. `Milestone.deliverableUrl` was a single column,
     * so resubmitting overwrote what had been judged before it — and what was
     * judged before it is exactly what a disagreement turns on.
     */
    const { service } = makeService({ milestones });
    const { expires, signature } = await realLink(service);
    const html = await service.render('dsp-1', expires, signature);

    expect(html).toContain('Version 1');
    expect(html).toContain('Version 2');
    expect(html).toContain('The product is not visible in the first three seconds.');
    expect(html).toContain('Recut to brief.');
  });

  it('asks the ledger for refunds as well as releases', async () => {
    // Money leaves an escrow as a release and comes back as a refund. A pack
    // showing one half describes a deal that did not happen.
    const { service, prisma } = makeService({ refunds: [{ id: 'ref-1' }] });
    const { expires, signature } = await realLink(service);
    await service.render('dsp-1', expires, signature);

    const where = prisma.ledgerPosting.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { refType: 'escrow', refId: 'esc-1' },
      { refType: 'refund', refId: { in: ['ref-1'] } },
    ]);
  });

  it('states what was withheld at funding, so the figures can be checked', async () => {
    const { service } = makeService();
    const { expires, signature } = await realLink(service);
    const html = await service.render('dsp-1', expires, signature);

    expect(html).toContain('Tax deducted at source');
    expect(html).toContain('Platform fee');
    expect(html).toContain('₹17,820'); // creatorAmount, in rupees
  });

  it('does not narrow the audit trail to one side', async () => {
    // Every other view in this codebase scopes to the caller's own thread,
    // which is right for a party and wrong for an arbitrator.
    const { service, prisma } = makeService({ milestones });
    const { expires, signature } = await realLink(service);
    await service.render('dsp-1', expires, signature);

    const where = prisma.auditLog.findMany.mock.calls[0][0].where;
    expect(where.resourceId.in).toEqual(expect.arrayContaining(['camp-1', 'esc-1', 'dsp-1', 'ms-1']));
    expect(where).not.toHaveProperty('userId');
  });
});

/**
 * The document states the record and never a conclusion.
 *
 * A pack that argued a side would be the platform taking one, and the value of
 * the thing is precisely that it does not. This is the same guard the affiliate
 * pool has against the word "funded": a phrasing that creeps back in is a claim
 * somebody will act on.
 */
describe('the words in the template', () => {
  const SOURCE = readFileSync(join(__dirname, '..', 'dispute-pack.service.ts'), 'utf8');

  it('offers no verdict, no likelihood and no recommendation', () => {
    /*
     * The scope block is excluded: it is where the page *disclaims* being an
     * assessment or a recommendation, so the words appear there by design. What
     * this is checking is the part that states facts.
     */
    const template = SOURCE.slice(SOURCE.indexOf('function renderPack')).replace(
      /<div class="scope">[\s\S]*?<\/div>/g,
      '',
    );
    const forbidden = [
      /appears to/i,
      /likely/i,
      /in favour of/i,
      /we (believe|find|conclude)/i,
      /recommend/i,
      /at fault/i,
      /breach/i,
    ];
    const found = forbidden.filter((r) => r.test(template)).map((r) => r.source);
    expect(found).toEqual([]);
  });

  it('says on the page itself that it takes no side', () => {
    expect(SOURCE).toMatch(/takes no side/i);
  });
});
