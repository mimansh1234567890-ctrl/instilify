import { BadRequestException, NotFoundException } from '@nestjs/common';

import { PLANS, SubscriptionsService, priceLabel } from '../subscriptions.service';

/**
 * Billing on a product whose prices are deliberately undecided. The tests are
 * mostly about that: saying "not announced" honestly, never saying ₹0, and
 * enforcing everything that IS decided — seats, trials, and what happens when
 * somebody leaves.
 */

const ORG = 'org-1';
const ACTOR = 'staff-1';

function svc(over: Record<string, any> = {}) {
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const prisma: any = {
    orgMember: { count: jest.fn().mockResolvedValue(1) },
    organization: {
      findUnique: jest.fn().mockResolvedValue({ id: ORG, tier: 'FREE' }),
      update: jest.fn().mockResolvedValue({}),
    },
    ...over,
    subscription: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn(async ({ data }: any) => ({ id: 's1', ...data })),
      update: jest.fn(async ({ data }: any) => data),
      ...over.subscription,
    },
  };
  return { s: new SubscriptionsService(prisma, audit as any), prisma, audit };
}

describe('an undecided price', () => {
  it('is never rendered as free', () => {
    // ₹0 reads as free, which is the one thing an unpriced tier must not say.
    expect(priceLabel(PLANS.PRO)).toBe('Pricing not announced yet');
    expect(priceLabel(PLANS.PRO)).not.toMatch(/₹0|free/i);
  });

  it('says Free only for the plan that actually is', () => {
    expect(priceLabel(PLANS.FREE)).toBe('Free');
  });

  it('marks unpriced tiers as not yet available to subscribe to', () => {
    const { s } = svc();
    const cat = s.catalogue();
    expect(cat.find((p) => p.tier === 'FREE')!.available).toBe(true);
    expect(cat.find((p) => p.tier === 'ENTERPRISE')!.available).toBe(false);
  });

  it('still states every seat limit, because those are decided', () => {
    const { s } = svc();
    for (const p of s.catalogue()) expect(p.seats).toBeGreaterThan(0);
  });
});

describe('what an organisation is on', () => {
  it('reads as FREE when it never subscribed', async () => {
    const { s } = svc();
    const out = await s.current(ORG);
    // Absence is not "broken"; it is an organisation that never upgraded.
    expect(out.tier).toBe('FREE');
    expect(out.seatsLimit).toBe(1);
  });

  it('reads as FREE again once cancelled', async () => {
    const { s } = svc({
      subscription: { findFirst: jest.fn().mockResolvedValue({ tier: 'PRO', status: 'cancelled' }) },
    });
    await expect(s.current(ORG)).resolves.toMatchObject({ tier: 'FREE' });
  });

  it('does not leave an expired trial looking active', async () => {
    const { s } = svc({
      subscription: {
        findFirst: jest.fn().mockResolvedValue({
          tier: 'PRO', status: 'trialing', seatsLimit: 10,
          trialEnd: new Date(Date.now() - 86_400_000),
          currentPeriodEnd: null,
        }),
      },
    });
    // Reading the stored column alone would leave it "trialing" until something
    // happened to touch the row, which on a quiet account could be never.
    await expect(s.current(ORG)).resolves.toMatchObject({ status: 'past_due' });
  });
});

describe('granting a plan', () => {
  it('refuses a tier that does not exist', async () => {
    const { s } = svc();
    await expect(s.grant(ORG, 'PLATINUM', ACTOR)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses to downgrade below the people already in the organisation', async () => {
    const { s } = svc({ orgMember: { count: jest.fn().mockResolvedValue(6) } });
    // Removing people to fit a plan is a decision for whoever runs it.
    await expect(s.grant(ORG, 'STARTER', ACTOR)).rejects.toThrow(/Remove some first/);
  });

  it('REFUSES a trial of a plan that has none, rather than granting it forever', async () => {
    const { s } = svc();
    /*
      This asserted the opposite — that trialling ENTERPRISE quietly produced an
      ACTIVE, never-expiring row. Combined with the trial route taking its tier
      from the request body, any signed-in user could grant themselves 500 seats
      permanently, with the audit log naming them as the approver.
    */
    await expect(s.grant(ORG, 'ENTERPRISE', ACTOR, { trial: true })).rejects.toThrow(
      /not available on trial/,
    );
  });

  it('refuses a second trial of the same plan', async () => {
    const { s } = svc({
      subscription: {
        findFirst: jest.fn().mockResolvedValue({ id: 's0', tier: 'PRO', trialEnd: new Date() }),
      },
    });
    // Otherwise a fourteen-day trial renews forever by re-posting.
    await expect(s.grant(ORG, 'PRO', ACTOR, { trial: true })).rejects.toThrow(/already trialled/);
  });

  it('keeps the organisation column in step with the subscription', async () => {
    const { s, prisma } = svc();
    await s.grant(ORG, 'PRO', ACTOR);
    expect(prisma.organization.update).toHaveBeenCalledWith({
      where: { id: ORG }, data: { tier: 'PRO' },
    });
  });

  it('records who decided it', async () => {
    const { s, audit } = svc();
    await s.grant(ORG, 'PRO', ACTOR);
    // With no billing, every paid tier exists because a person decided so.
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ userId: ACTOR, changes: { before: 'FREE', after: 'PRO' } }),
    );
  });

  it('refuses for an organisation that does not exist', async () => {
    const { s } = svc({ organization: { findUnique: jest.fn().mockResolvedValue(null), update: jest.fn() } });
    await expect(s.grant(ORG, 'PRO', ACTOR)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('leaving a plan', () => {
  it('marks it cancelled outright when the period is already over', async () => {
    const { s, prisma } = svc({
      subscription: {
        findFirst: jest.fn().mockResolvedValue({
          id: 's1', tier: 'PRO', currentPeriodEnd: new Date('2020-01-01'), cancelledAt: null,
        }),
      },
    });
    await s.cancel(ORG, ACTOR);
    // Writing only the dates left an org that cancelled in September still on
    // PRO with ten seats in December.
    expect(prisma.subscription.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'cancelled' }) }),
    );
    expect(prisma.organization.update).toHaveBeenCalledWith({
      where: { id: ORG }, data: { tier: 'FREE' },
    });
  });

  it('runs to the end of the period already paid for', async () => {
    const periodEnd = new Date('2026-10-01');
    const { s, prisma } = svc({
      subscription: {
        findFirst: jest.fn().mockResolvedValue({ id: 's1', tier: 'PRO', currentPeriodEnd: periodEnd }),
      },
    });
    await s.cancel(ORG, ACTOR);
    // Cutting somebody off the day they cancel takes away something they are
    // still inside.
    expect(prisma.subscription.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ cancelAt: periodEnd }) }),
    );
  });

  it('says so when there is nothing to cancel', async () => {
    const { s } = svc();
    await expect(s.cancel(ORG, ACTOR)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('seats', () => {
  it('allows another person while there is room', async () => {
    const { s } = svc({ orgMember: { count: jest.fn().mockResolvedValue(0) } });
    await expect(s.canAddMember(ORG)).resolves.toEqual({ allowed: true });
  });

  it('explains the refusal with the numbers that make it actionable', async () => {
    const { s } = svc({ orgMember: { count: jest.fn().mockResolvedValue(1) } });
    const out = await s.canAddMember(ORG);
    expect(out.allowed).toBe(false);
    expect(out.reason).toMatch(/Free plan includes 1 seat and all of them are taken/);
  });
});
