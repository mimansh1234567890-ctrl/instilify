import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EscrowStatus, UserRole } from '@prisma/client';

import { SavedCreatorsService } from '../saved-creators.service';

const BRAND = 'brand-1';
const CREATOR = 'creator-1';

function makeService(
  opts: {
    creator?: { id: string; role: UserRole } | null;
    saved?: unknown[];
    removed?: number;
    releasedEscrows?: unknown[];
  } = {},
) {
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue(
        opts.creator === undefined
          ? { id: CREATOR, name: 'A Creator', email: 'c@x.com', avatarUrl: null, role: UserRole.CREATOR }
          : opts.creator,
      ),
    },
    crmContact: {
      findMany: jest.fn().mockResolvedValue(opts.saved ?? []),
      upsert: jest.fn().mockImplementation(({ create }) => Promise.resolve({ id: 'ct-1', ...create })),
      updateMany: jest.fn().mockResolvedValue({ count: opts.removed ?? 1 }),
    },
    escrow: {
      findMany: jest.fn().mockResolvedValue(opts.releasedEscrows ?? []),
      groupBy: jest.fn().mockResolvedValue([]),
    },
    campaign: { findUnique: jest.fn().mockResolvedValue({ id: 'camp-1', title: 'Past campaign' }) },
    campaignApplication: { findFirst: jest.fn().mockResolvedValue({ agreedAmount: 300_000n }) },
    milestone: { findMany: jest.fn().mockResolvedValue([]) },
    review: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const audit = { record: jest.fn(), recordIn: jest.fn() };
  return { service: new SavedCreatorsService(prisma as never, audit as never), prisma, audit };
}

describe('saving a creator', () => {
  it('is idempotent — saving twice updates rather than duplicating', async () => {
    const { service, prisma } = makeService();
    await service.save(BRAND, CREATOR, { note: 'Great on reels' });
    // The unique key is what enforces this at the database; upsert is what
    // makes the second tap a no-op rather than an error.
    expect(prisma.crmContact.upsert.mock.calls[0][0].where).toEqual({
      ownerId_linkedUserId: { ownerId: BRAND, linkedUserId: CREATOR },
    });
  });

  it('refuses to save yourself', async () => {
    const { service } = makeService();
    await expect(service.save(BRAND, BRAND)).rejects.toThrow('cannot save yourself');
  });

  it('refuses an account that is not a creator', async () => {
    const { service } = makeService({ creator: { id: 'b2', role: UserRole.BRAND } });
    await expect(service.save(BRAND, 'b2')).rejects.toThrow('not a creator');
  });

  it('404s someone who does not exist', async () => {
    const { service } = makeService({ creator: null });
    await expect(service.save(BRAND, 'ghost')).rejects.toThrow(NotFoundException);
  });

  it('normalises tags and drops duplicates', async () => {
    const { service, prisma } = makeService();
    await service.save(BRAND, CREATOR, { tags: [' Reels ', 'reels', 'FASHION', ''] });
    expect(prisma.crmContact.upsert.mock.calls[0][0].create.tags).toEqual(['reels', 'fashion']);
  });

  it('refuses an unreasonable number of tags', async () => {
    const { service } = makeService();
    const tags = Array.from({ length: 25 }, (_, i) => `tag${i}`);
    await expect(service.save(BRAND, CREATOR, { tags })).rejects.toThrow('too many tags');
  });

  it('un-deletes a creator who was previously removed', async () => {
    const { service, prisma } = makeService();
    await service.save(BRAND, CREATOR);
    expect(prisma.crmContact.upsert.mock.calls[0][0].update.deletedAt).toBeNull();
  });
});

describe('removing', () => {
  it('soft-deletes, so the note survives being saved again', async () => {
    const { service, prisma } = makeService();
    await service.remove(BRAND, CREATOR);
    expect(prisma.crmContact.updateMany.mock.calls[0][0].data.deletedAt).toBeInstanceOf(Date);
  });

  it('404s a creator who was not saved', async () => {
    const { service } = makeService({ removed: 0 });
    await expect(service.remove(BRAND, CREATOR)).rejects.toThrow(NotFoundException);
  });
});

describe('rebooking shows previous terms without reusing them', () => {
  const past = [
    { campaignId: 'camp-1', amount: 300_000n, creatorAmount: 285_000n, releasedAt: new Date() },
  ];

  it('refuses when the two have never completed anything together', async () => {
    const { service } = makeService({ releasedEscrows: [] });
    await expect(service.rebookContext(BRAND, CREATOR)).rejects.toThrow(
      'not completed a campaign with this creator',
    );
  });

  it('only counts deals that actually paid out', async () => {
    const { service, prisma } = makeService({ releasedEscrows: past });
    await service.rebookContext(BRAND, CREATOR);
    expect(prisma.escrow.findMany.mock.calls[0][0].where.status).toBe(EscrowStatus.RELEASED);
  });

  it('returns the previous price as reference, labelled as such', async () => {
    const { service } = makeService({ releasedEscrows: past });
    const result = await service.rebookContext(BRAND, CREATOR);
    expect(result.previousTerms.agreedAmount).toBe(300_000n);
    expect(result.note).toMatch(/fresh negotiation/);
  });

  it('creates nothing — rebooking is a read', async () => {
    // The old price is shown, never reapplied: a rate agreed months ago is a
    // starting point for a conversation, not a decision the platform makes.
    const { service, prisma } = makeService({ releasedEscrows: past });
    await service.rebookContext(BRAND, CREATOR);
    expect(prisma.crmContact.upsert).not.toHaveBeenCalled();
    expect(prisma.campaignApplication.findFirst).toHaveBeenCalled();
  });

  it('reports how many times they have worked together', async () => {
    const { service } = makeService({ releasedEscrows: [...past, ...past] });
    const result = await service.rebookContext(BRAND, CREATOR);
    expect(result.completedTogether).toBe(2);
  });
});

describe('listing', () => {
  it('excludes removed contacts and manual ones with no linked user', async () => {
    const { service, prisma } = makeService();
    await service.list(BRAND);
    expect(prisma.crmContact.findMany.mock.calls[0][0].where).toMatchObject({
      ownerId: BRAND,
      deletedAt: null,
      linkedUserId: { not: null },
    });
  });

  it('filters by tag when asked', async () => {
    const { service, prisma } = makeService();
    await service.list(BRAND, 'reels');
    expect(prisma.crmContact.findMany.mock.calls[0][0].where.tags).toEqual({ has: 'reels' });
  });
});
