import { NotFoundException } from '@nestjs/common';
import { EscrowStatus } from '@prisma/client';

import { TrustService } from '../trust.service';

/**
 * The brand's record, as a creator sees it before agreeing to work.
 *
 * These mostly assert restraint again. The whole value of the profile is that a
 * creator can believe it, and every one of these tests is a way it could stop
 * being believable.
 */

const BRAND = 'brand-1';
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);

function makeService(
  opts: {
    brand?: unknown;
    escrows?: { status: EscrowStatus; creatorId: string }[];
    milestones?: { approvedAt: Date; paidAt: Date }[];
    disputes?: number;
    reviews?: { rating: number }[];
    campaigns?: number;
  } = {},
) {
  const prisma = {
    user: {
      findFirst: jest.fn().mockResolvedValue(
        opts.brand === undefined
          ? {
              id: BRAND,
              name: 'Acme',
              handle: 'acme',
              avatarUrl: null,
              verified: true,
              createdAt: hoursAgo(10_000),
              brandProfile: { companyName: 'Acme Ltd', industry: 'D2C', website: '' },
            }
          : opts.brand,
      ),
    },
    campaign: { count: jest.fn().mockResolvedValue(opts.campaigns ?? 0) },
    escrow: {
      findMany: jest.fn().mockResolvedValue(
        (opts.escrows ?? []).map((e, i) => ({ id: `e-${i}`, ...e })),
      ),
    },
    dispute: { count: jest.fn().mockResolvedValue(opts.disputes ?? 0) },
    review: { findMany: jest.fn().mockResolvedValue(opts.reviews ?? []) },
    milestone: { findMany: jest.fn().mockResolvedValue(opts.milestones ?? []) },
  };
  return { service: new TrustService(prisma as never), prisma };
}

const settled = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ status: EscrowStatus.RELEASED, creatorId: `c-${i}` }));
const payments = (n: number, gapHours = 4) =>
  Array.from({ length: n }, () => ({ approvedAt: hoursAgo(gapHours + 1), paidAt: hoursAgo(1) }));

describe('a brand with no history', () => {
  it('is called new, not called safe', async () => {
    // The failure that makes a trust system worthless: an empty profile
    // rendering as a clean record.
    const { service } = makeService();
    const profile = await service.brandProfile(BRAND);
    expect(profile.standing).toBe('new');
    expect(profile.note).toMatch(/new to instilify/i);
  });

  it('reports no payment behaviour at all', async () => {
    const { service } = makeService();
    const profile = await service.brandProfile(BRAND);
    expect(profile.payment.known).toBe(false);
  });

  it('shows no cancellation or dispute rate', async () => {
    // Zero disputes across zero deals is not a dispute-free brand.
    const { service } = makeService();
    const profile = await service.brandProfile(BRAND);
    expect(profile.cancellationRate).toEqual({ known: false });
    expect(profile.disputeRate).toEqual({ known: false });
  });
});

describe('a brand with a record', () => {
  const established = {
    escrows: settled(20),
    milestones: payments(8),
    campaigns: 6,
    disputes: 1,
    reviews: Array.from({ length: 7 }, () => ({ rating: 4 })),
  };

  it('reports how quickly they pay after approving', async () => {
    const { service } = makeService(established);
    const profile = await service.brandProfile(BRAND);
    expect(profile.payment.known).toBe(true);
    if (profile.payment.known) expect(profile.payment.summary).toMatch(/within a day/i);
  });

  it('measures approval to payment, not funding to payment', async () => {
    // The interval a brand actually controls. Funding-to-release would contain
    // the creator's own working time and punish brands for slow creators.
    const { service, prisma } = makeService(established);
    await service.brandProfile(BRAND);
    const where = prisma.milestone.findMany.mock.calls[0][0].where;
    expect(where.approvedAt).toEqual({ not: null });
    expect(where.paidAt).toEqual({ not: null });
  });

  it('shows rates once the denominator can carry them', async () => {
    const { service } = makeService(established);
    const profile = await service.brandProfile(BRAND);
    expect(profile.disputeRate).toEqual({ known: true, percent: 5, of: 20 });
  });

  it('counts distinct creators, not deals', async () => {
    const { service } = makeService({
      escrows: [
        { status: EscrowStatus.RELEASED, creatorId: 'c-1' },
        { status: EscrowStatus.RELEASED, creatorId: 'c-1' },
        { status: EscrowStatus.RELEASED, creatorId: 'c-2' },
      ],
    });
    const profile = await service.brandProfile(BRAND);
    expect(profile.history.creatorsWorkedWith).toBe(2);
  });

  it('averages ratings only past the review threshold', async () => {
    const { service } = makeService({ ...established, reviews: [{ rating: 5 }] });
    const profile = await service.brandProfile(BRAND);
    expect(profile.reviews.known).toBe(false);
  });
});

describe('what must never happen', () => {
  it('does not count an abandoned checkout as a deal', async () => {
    // PENDING_PAYMENT is a checkout that was opened, not a deal anyone entered.
    const { service, prisma } = makeService();
    await service.brandProfile(BRAND);
    expect(prisma.escrow.findMany.mock.calls[0][0].where.status).toEqual({
      not: EscrowStatus.PENDING_PAYMENT,
    });
  });

  it('does not count a cancellation as a dispute', async () => {
    // Ending a deal by agreement is the honest exit. Counting it as a dispute
    // would punish brands for using it rather than ghosting.
    const { service } = makeService({
      escrows: [...settled(15), ...Array.from({ length: 5 }, (_, i) => ({
        status: EscrowStatus.CANCELLED, creatorId: `x-${i}`,
      }))],
      disputes: 0,
    });
    const profile = await service.brandProfile(BRAND);
    expect(profile.disputeRate).toEqual({ known: true, percent: 0, of: 20 });
    expect(profile.cancellationRate).toEqual({ known: true, percent: 25, of: 20 });
  });

  it('never exposes deal values or briefs', async () => {
    const { service } = makeService({ escrows: settled(20), milestones: payments(8) });
    const profile = await service.brandProfile(BRAND);

    // Checked against the data, not the whole payload: `basis.withheld` names
    // "campaign briefs" on purpose, and a grep over the serialised object would
    // fail on the disclosure itself. Matching prose instead of data is the
    // mistake that let an unreachable feature pass its own test earlier.
    const { basis, ...data } = profile;
    const serialised = JSON.stringify(data);
    expect(serialised).not.toMatch(/amount|budget|brief|email|paise/i);
    expect(basis.withheld).toContain('deal values');
  });

  it('publishes the thresholds it used', async () => {
    // A number without its basis is an assertion.
    const { service } = makeService({ escrows: settled(20), milestones: payments(8) });
    const profile = await service.brandProfile(BRAND);
    expect(profile.basis.payment).toMatch(/approval to money released/i);
    expect(profile.basis.rates).toMatch(/10 deals/);
  });

  it('refuses to profile someone who is not a brand', async () => {
    const { service } = makeService({ brand: null });
    await expect(service.brandProfile('creator-1')).rejects.toThrow(NotFoundException);
  });
});
