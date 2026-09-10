import { NotFoundException } from '@nestjs/common';

import { AffiliateService } from '../affiliate.service';

/**
 * A promo code is not a credential.
 *
 * Codes are handed to creators and printed in captions — knowing one is
 * evidence of nothing. `@Roles(UserRole.BRAND)` proves the caller is *a* brand,
 * never *this* brand, so both of these read the campaign's owner or they are
 * open to every brand on the platform.
 *
 * `redeem` was the one write in this module that did neither, and it mints
 * commission against the campaign owner's committed pool. Neither method had a
 * test of any kind.
 */

const OWNER = 'brand-owner';
const STRANGER = 'brand-stranger';
const CREATOR = 'creator-1';

function makeService(opts: { promo?: unknown; terms?: unknown; holdsCode?: unknown } = {}) {
  const prisma = {
    promoCode: {
      findUnique: jest.fn().mockResolvedValue(opts.promo ?? null),
      findFirst: jest.fn().mockResolvedValue(opts.holdsCode ?? null),
    },
    conversion: { findFirst: jest.fn().mockResolvedValue(null) },
    affiliateTerms: { findUnique: jest.fn().mockResolvedValue(opts.terms ?? null) },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  return { service: new AffiliateService(prisma as never, audit as never), prisma };
}

const promoOwnedBy = (brandId: string) => ({
  id: 'promo-1',
  code: 'MONSOON10',
  creatorId: CREATOR,
  status: 'ACTIVE',
  expiresAt: null,
  maxRedemptions: null,
  redemptionCount: 0,
  createdAt: new Date('2026-08-01'),
  campaign: { id: 'camp-1', brandId, affiliateTerms: null },
});

const sale = { externalId: 'order-99', revenueMinor: 100_000n };

describe('reporting a sale against a code', () => {
  it('refuses a brand that does not own the campaign', async () => {
    const { service } = makeService({ promo: promoOwnedBy(OWNER) });
    await expect(service.redeem('MONSOON10', STRANGER, sale)).rejects.toThrow(NotFoundException);
  });

  it('gives a stranger the same answer for a real code as for one that does not exist', async () => {
    // Otherwise the error message confirms which codes are live.
    const { service: withCode } = makeService({ promo: promoOwnedBy(OWNER) });
    const real = await withCode.redeem('MONSOON10', STRANGER, sale).catch((e) => e);

    const { service: noCode } = makeService({ promo: null });
    const fake = await noCode.redeem('NOPE', STRANGER, sale).catch((e) => e);

    expect(real.message).toBe(fake.message);
  });

  it('CHECKS THE OWNER BEFORE LOOKING UP THE SALE', async () => {
    // The idempotency lookup returns whatever was already reported. Running it
    // first would let a stranger probe externalIds on somebody else's code and
    // read back the answer.
    const { service, prisma } = makeService({ promo: promoOwnedBy(OWNER) });

    await service.redeem('MONSOON10', STRANGER, sale).catch(() => {});

    expect(prisma.conversion.findFirst).not.toHaveBeenCalled();
  });

  it('lets the owning brand through the gate', async () => {
    // Past ownership it fails on this campaign having no terms, which is a
    // different refusal and proves the gate itself opened.
    const { service } = makeService({ promo: promoOwnedBy(OWNER) });
    await expect(service.redeem('MONSOON10', OWNER, sale)).rejects.toThrow(
      /no affiliate terms/i,
    );
  });
});

describe('reading the commission terms', () => {
  const terms = {
    campaignId: 'camp-1',
    commissionBps: 800,
    holdDays: 14,
    campaign: { brandId: OWNER },
    overrides: [
      { creatorId: CREATOR, commissionBps: 1200, reason: 'Repeat performer' },
      { creatorId: 'creator-2', commissionBps: 1500, reason: 'Exclusive for Q3' },
    ],
  };

  it('shows the owning brand every override', async () => {
    const { service } = makeService({ terms });
    const out: any = await service.getTerms('camp-1', OWNER);
    expect(out.overrides).toHaveLength(2);
    expect(out.campaign).toBeUndefined();
  });

  it('shows a creator their own rate and nobody else’s', async () => {
    // Another creator's rate — and the brand's stated reason for it — is the
    // one part of this no creator should see about another.
    const { service } = makeService({ terms, holdsCode: { id: 'promo-1' } });
    const out: any = await service.getTerms('camp-1', CREATOR);

    expect(out.overrides).toEqual([
      { creatorId: CREATOR, commissionBps: 1200, reason: 'Repeat performer' },
    ]);
  });

  it('tells a stranger nothing, in the same words as a campaign with no terms', async () => {
    const { service } = makeService({ terms, holdsCode: null });
    const present = await service.getTerms('camp-1', STRANGER).catch((e) => e);

    const { service: bare } = makeService({ terms: null });
    const absent = await bare.getTerms('camp-1', STRANGER).catch((e) => e);

    expect(present).toBeInstanceOf(NotFoundException);
    expect(present.message).toBe(absent.message);
  });
});
