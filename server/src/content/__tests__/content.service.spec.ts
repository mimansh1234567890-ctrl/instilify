import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { LicenceScope, OutcomeWindow, Prisma } from '@prisma/client';

import { ContentService } from '../content.service';

/**
 * The verified work record.
 *
 * The claims this model has to be able to survive are legal and financial ones
 * — what was made, under what rights, for how long. So the tests are mostly
 * about refusals and about provenance: a reported number and a verified number
 * must never become the same thing, and a term already agreed must never be
 * quietly rewritten.
 */

const CREATOR = 'creator-1';
const BRAND = 'brand-1';
const CONTENT = { id: 'content-1', creatorId: CREATOR, brandId: BRAND };

const duplicate = () =>
  new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' });

function makeService(
  opts: {
    content?: unknown;
    licence?: unknown;
    firstPublication?: { id: string; publishedAt: Date } | null;
    waitingLicences?: { id: string; durationDays: number | null }[];
    createThrows?: unknown;
  } = {},
) {
  const prisma = {
    content: {
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'content-new', ...data })),
      findUnique: jest.fn().mockResolvedValue(opts.content === undefined ? CONTENT : opts.content),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'content-1', ...data })),
    },
    contentPublication: {
      create: opts.createThrows
        ? jest.fn().mockRejectedValue(opts.createThrows)
        : jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'pub-1', ...data })),
      /**
       * Two callers ask this two different questions, so the mock answers by
       * the query rather than returning one value to both: `addLicence` wants
       * the earliest publication on the content, `recordOutcome` wants to know
       * whether a named publication belongs to it.
       */
      findFirst: jest.fn().mockImplementation(({ where }: any) =>
        Promise.resolve(
          where?.id !== undefined
            ? ((opts as any).publication === undefined ? { id: where.id } : (opts as any).publication)
            : (opts.firstPublication ?? null),
        ),
      ),
    },
    contentLicence: {
      create: opts.createThrows
        ? jest.fn().mockRejectedValue(opts.createThrows)
        : jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'lic-new', ...data })),
      findUnique: jest.fn().mockResolvedValue(opts.licence ?? null),
      findMany: jest.fn().mockResolvedValue(opts.waitingLicences ?? []),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'lic-1', ...data })),
    },
    contentOutcome: {
      create: opts.createThrows
        ? jest.fn().mockRejectedValue(opts.createThrows)
        : jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'out-1', ...data })),
    },
    campaign: { findUnique: jest.fn().mockResolvedValue({ brandId: BRAND }) },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  // Deadlines are booked at the domain boundary; the worker is separate.
  const tasks = { schedule: jest.fn().mockResolvedValue(null) };
  return { service: new ContentService(prisma as never, audit as never, tasks as never), prisma, audit, tasks };
}

describe('createOnApproval', () => {
  const params = {
    deliverableId: 'del-1',
    milestoneId: 'ms-1',
    campaignId: 'camp-1',
    creatorId: CREATOR,
    brandId: BRAND,
  };

  it('records who made it and who commissioned it', async () => {
    const { service, prisma } = makeService();
    await service.createOnApproval(params);
    expect(prisma.content.create.mock.calls[0][0].data).toMatchObject({
      creatorId: CREATOR,
      brandId: BRAND,
      approvedDeliverableId: 'del-1',
    });
  });

  it('returns the existing row when the approval is replayed', async () => {
    // The unique constraint on approvedDeliverableId is the idempotency
    // guarantee, not a convention — two racing approvals cannot mint two.
    const { service, prisma } = makeService({ createThrows: duplicate() });
    prisma.content.create.mockRejectedValue(duplicate());
    prisma.content.findUnique.mockResolvedValue({ id: 'content-existing' });

    const again = await service.createOnApproval(params);
    expect(again).toMatchObject({ id: 'content-existing' });
  });

  it('writes an audit row', async () => {
    const { service, audit } = makeService();
    await service.createOnApproval(params);
    expect(audit.record.mock.calls[0][0]).toMatchObject({ action: 'content.created' });
  });
});

describe('publications', () => {
  it('records a creator link as reported, never as verified', async () => {
    const { service, prisma } = makeService();
    await service.addPublication('content-1', CREATOR, {
      platform: 'INSTAGRAM' as never,
      url: 'https://instagram.com/p/abc',
    });
    const data = prisma.contentPublication.create.mock.calls[0][0].data;
    expect(data.verificationMethod).toBe('CREATOR_REPORTED');
    expect(data.verifiedAt).toBeUndefined();
  });

  it('attributes a brand link to the brand', async () => {
    const { service, prisma } = makeService();
    await service.addPublication('content-1', BRAND, {
      platform: 'INSTAGRAM' as never,
      url: 'https://instagram.com/p/abc',
    });
    expect(prisma.contentPublication.create.mock.calls[0][0].data.verificationMethod).toBe(
      'BRAND_REPORTED',
    );
  });

  it('never lets a caller claim API verification', async () => {
    // The source is derived from who is asking. Nothing in the request body
    // can set it, because nothing has called an API.
    const { service, prisma } = makeService();
    await service.addPublication('content-1', CREATOR, {
      platform: 'INSTAGRAM' as never,
      url: 'https://instagram.com/p/abc',
      verificationMethod: 'PLATFORM_API',
    } as never);
    expect(prisma.contentPublication.create.mock.calls[0][0].data.verificationMethod).toBe(
      'CREATOR_REPORTED',
    );
  });

  it('refuses a duplicate link on the same content', async () => {
    const { service } = makeService({ createThrows: duplicate() });
    await expect(
      service.addPublication('content-1', CREATOR, {
        platform: 'INSTAGRAM' as never,
        url: 'https://instagram.com/p/abc',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('refuses a publication date in the future', async () => {
    // A licence clock that starts in the future would expire late.
    const { service } = makeService();
    await expect(
      service.addPublication('content-1', CREATOR, {
        platform: 'INSTAGRAM' as never,
        url: 'https://instagram.com/p/abc',
        publishedAt: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    ).rejects.toThrow(/future/i);
  });

  it('refuses something that is not a link', async () => {
    const { service } = makeService();
    await expect(
      service.addPublication('content-1', CREATOR, { platform: 'INSTAGRAM' as never, url: 'my reel' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('hides content from someone who is not party to it', async () => {
    const { service } = makeService();
    await expect(
      service.addPublication('content-1', 'stranger', {
        platform: 'INSTAGRAM' as never,
        url: 'https://instagram.com/p/abc',
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('starts the clock on any licence that was waiting for one', async () => {
    // Terms are agreed before the post exists, so the licence is written first
    // and cannot know its own dates until publication.
    const { service, prisma } = makeService({
      waitingLicences: [{ id: 'lic-1', durationDays: 30 }],
    });
    await service.addPublication('content-1', CREATOR, {
      platform: 'INSTAGRAM' as never,
      url: 'https://instagram.com/p/abc',
      publishedAt: '2026-08-01T00:00:00.000Z',
    });
    const patch = prisma.contentLicence.update.mock.calls[0][0].data;
    expect(patch.startsAt.toISOString()).toBe('2026-08-01T00:00:00.000Z');
    expect(patch.expiresAt.toISOString()).toBe('2026-08-31T00:00:00.000Z');
  });
});

describe('licences', () => {
  const terms = { scope: LicenceScope.BOOST, durationDays: 30 };

  it('is the brand who acquires rights, not the creator', async () => {
    const { service } = makeService();
    await expect(service.addLicence('content-1', CREATOR, terms)).rejects.toThrow(ForbiddenException);
  });

  it('stores structured scope rather than a sentence', async () => {
    const { service, prisma } = makeService();
    await service.addLicence('content-1', BRAND, terms);
    expect(prisma.contentLicence.create.mock.calls[0][0].data.scope).toBe(LicenceScope.BOOST);
  });

  it('has no dates until the content is published', async () => {
    const { service, prisma } = makeService({ firstPublication: null });
    await service.addLicence('content-1', BRAND, terms);
    const data = prisma.contentLicence.create.mock.calls[0][0].data;
    expect(data.startsAt).toBeUndefined();
    expect(data.expiresAt).toBeUndefined();
  });

  it('starts from publication, not from agreement', async () => {
    // The whole reason Content had to exist before rights could be modelled.
    const published = new Date('2026-08-01T00:00:00.000Z');
    const { service, prisma } = makeService({ firstPublication: { id: 'pub-1', publishedAt: published } });
    await service.addLicence('content-1', BRAND, terms);
    const data = prisma.contentLicence.create.mock.calls[0][0].data;
    expect(data.startsAt).toBe(published);
    expect(data.expiresAt.toISOString()).toBe('2026-08-31T00:00:00.000Z');
  });

  it('treats no duration as perpetual, which a buyout can legitimately be', async () => {
    const { service, prisma } = makeService({
      firstPublication: { id: 'pub-1', publishedAt: new Date('2026-08-01T00:00:00.000Z') },
    });
    await service.addLicence('content-1', BRAND, { scope: LicenceScope.BUYOUT });
    expect(prisma.contentLicence.create.mock.calls[0][0].data.expiresAt).toBeNull();
  });

  it('refuses a term of zero days', async () => {
    const { service } = makeService();
    await expect(
      service.addLicence('content-1', BRAND, { scope: LicenceScope.ORGANIC, durationDays: 0 }),
    ).rejects.toThrow(BadRequestException);
  });
});

describe('renewal', () => {
  const previous = {
    id: 'lic-1',
    contentId: 'content-1',
    publicationId: 'pub-1',
    scope: LicenceScope.BOOST,
    territory: 'IN',
    renewable: true,
    exclusivityDays: null,
    exclusivityScope: '',
    expiresAt: new Date('2026-08-31T00:00:00.000Z'),
    content: { brandId: BRAND },
  };

  it('creates a new licence and leaves the old one untouched', async () => {
    // Mutating the old term would destroy the record of what was actually
    // agreed at the time, which is the only reason to store any of this.
    const { service, prisma } = makeService({ licence: previous });
    await service.renewLicence('lic-1', BRAND, 30);
    expect(prisma.contentLicence.update).not.toHaveBeenCalled();
    expect(prisma.contentLicence.create.mock.calls[0][0].data.renewedFromId).toBe('lic-1');
  });

  it('starts where the previous term ended, so the two do not overlap', async () => {
    const { service, prisma } = makeService({ licence: previous });
    await service.renewLicence('lic-1', BRAND, 30);
    const data = prisma.contentLicence.create.mock.calls[0][0].data;
    expect(data.startsAt.toISOString()).toBe('2026-08-31T00:00:00.000Z');
    expect(data.expiresAt.toISOString()).toBe('2026-09-30T00:00:00.000Z');
  });

  it('refuses a licence that was not agreed as renewable', async () => {
    const { service } = makeService({ licence: { ...previous, renewable: false } });
    await expect(service.renewLicence('lic-1', BRAND, 30)).rejects.toThrow(/not agreed as renewable/i);
  });

  it('refuses a second renewal of the same term', async () => {
    // renewedFromId is unique: one chain, no forks.
    const { service } = makeService({ licence: previous, createThrows: duplicate() });
    await expect(service.renewLicence('lic-1', BRAND, 30)).rejects.toThrow(/already been renewed/i);
  });

  it("is the brand's to renew", async () => {
    const { service } = makeService({ licence: previous });
    await expect(service.renewLicence('lic-1', CREATOR, 30)).rejects.toThrow(ForbiddenException);
  });
});

describe('outcomes', () => {
  it('records where the number came from', async () => {
    const { service, prisma } = makeService();
    await service.recordOutcome('content-1', CREATOR, { publicationId: 'pub-1', metrics: { views: 42_000 } });
    const data = prisma.contentOutcome.create.mock.calls[0][0].data;
    expect(data.source).toBe('CREATOR_REPORTED');
    expect(data.views).toBe(42_000n);
  });

  it('never lets a caller mark their own figure API-verified', async () => {
    // A creator-reported 42,000 views and an API-verified 42,000 views are
    // different claims, and this is the line that keeps them apart.
    const { service, prisma } = makeService();
    await service.recordOutcome('content-1', CREATOR, { publicationId: 'pub-1', source: 'PLATFORM_API',
      metrics: { views: 42_000 },
    } as never);
    expect(prisma.contentOutcome.create.mock.calls[0][0].data.source).toBe('CREATOR_REPORTED');
  });

  it('attributes a brand-entered figure to the brand', async () => {
    const { service, prisma } = makeService();
    await service.recordOutcome('content-1', BRAND, { publicationId: 'pub-1', metrics: { views: 10 } });
    expect(prisma.contentOutcome.create.mock.calls[0][0].data.source).toBe('BRAND_REPORTED');
  });

  it('refuses to overwrite a window that already has a snapshot', async () => {
    // Snapshots are the point: what it looked like at day 7 against day 30. A
    // correction is another row, never an edit.
    const { service } = makeService({ createThrows: duplicate() });
    await expect(
      service.recordOutcome('content-1', CREATOR, { publicationId: 'pub-1', window: OutcomeWindow.DAY_7,
        metrics: { views: 1 },
      }),
    ).rejects.toThrow(/not overwritten/i);
  });

  it('refuses a negative or fractional metric', async () => {
    const { service } = makeService();
    await expect(
      service.recordOutcome('content-1', CREATOR, { publicationId: 'pub-1', metrics: { views: -5 } }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.recordOutcome('content-1', CREATOR, { publicationId: 'pub-1', metrics: { likes: 1.5 } }),
    ).rejects.toThrow(BadRequestException);
  });

  it('hides content from a stranger', async () => {
    const { service } = makeService();
    await expect(
      service.recordOutcome('content-1', 'stranger', { publicationId: 'pub-1', metrics: { views: 1 } }),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('featuring', () => {
  it("is the creator's decision alone", async () => {
    const { service } = makeService();
    await expect(service.setFeatured('content-1', BRAND, true)).rejects.toThrow(ForbiddenException);
  });

  it('lets the creator show their own work', async () => {
    const { service, prisma } = makeService();
    await service.setFeatured('content-1', CREATOR, true);
    expect(prisma.content.update.mock.calls[0][0].data).toEqual({ featuredOnProfile: true });
  });
});

/**
 * Asking about a post later.
 *
 * The clock is the publication's and nothing else's — not the deal, not
 * funding, not approval. A post published today is measured seven and thirty
 * days from today whatever the deal around it did.
 */
describe('outcome scheduling', () => {
  const publish = (service: ContentService) =>
    service.addPublication('content-1', CREATOR, {
      platform: 'INSTAGRAM' as never,
      url: 'https://instagram.com/p/abc',
      publishedAt: '2026-08-01T09:00:00.000Z',
    });

  it('schedules both windows from publication', async () => {
    const { service, tasks } = makeService();
    await publish(service);
    const kinds = tasks.schedule.mock.calls.map((c: any[]) => c[0].kind);
    expect(kinds).toEqual(['content-outcome-t7', 'content-outcome-t30']);
  });

  it('anchors them to publishedAt, not to today', async () => {
    const { service, tasks } = makeService();
    await publish(service);
    const t7 = tasks.schedule.mock.calls[0][0].runAt as Date;
    const t30 = tasks.schedule.mock.calls[1][0].runAt as Date;
    expect(t7.toISOString().slice(0, 10)).toBe('2026-08-08');
    expect(t30.toISOString().slice(0, 10)).toBe('2026-08-31');
  });

  it('keys on the publication, so replaying it schedules nothing new', async () => {
    // Two posts of the same content each need their own pair of reminders, and
    // a replayed publication event must not produce a second.
    const { service, tasks } = makeService();
    await publish(service);
    expect(tasks.schedule.mock.calls[0][0].idempotencyKey).toBe('content-outcome:t7:pub-1');
    expect(tasks.schedule.mock.calls[1][0].idempotencyKey).toBe('content-outcome:t30:pub-1');
  });

  it('carries the publication, not the content, as the payload', async () => {
    const { service, tasks } = makeService();
    await publish(service);
    expect(tasks.schedule.mock.calls[0][0].payload).toEqual({ id: 'pub-1' });
  });

  it('schedules nothing when there is no publication', async () => {
    // Content that was never posted has no clock to start.
    const { service, tasks } = makeService();
    await service.addLicence('content-1', BRAND, { scope: LicenceScope.ORGANIC, durationDays: 30 });
    expect(tasks.schedule).not.toHaveBeenCalled();
  });
});

describe('an outcome measures a post', () => {
  it('records which publication it came from', async () => {
    const { service, prisma } = makeService();
    await service.recordOutcome('content-1', CREATOR, {
      publicationId: 'pub-1',
      metrics: { views: 42_000 },
    });
    expect(prisma.contentOutcome.create.mock.calls[0][0].data.publicationId).toBe('pub-1');
  });

  it('refuses a publication belonging to someone else', async () => {
    // The lookup is scoped to this content, so an id from another post cannot
    // be borrowed to attach a figure where it does not belong.
    const { service } = makeService({ publication: null } as never);
    await expect(
      service.recordOutcome('content-1', CREATOR, { publicationId: 'pub-other', metrics: { views: 1 } }),
    ).rejects.toThrow(/does not belong to this content/i);
  });

  it('accepts a genuine zero without treating it as missing', async () => {
    // A post that got no views is a real observation. Only *absence* is
    // absence, and absence never becomes a row.
    const { service, prisma } = makeService();
    await service.recordOutcome('content-1', CREATOR, { publicationId: 'pub-1', metrics: { views: 0 } });
    expect(prisma.contentOutcome.create.mock.calls[0][0].data.views).toBe(0n);
  });
});
