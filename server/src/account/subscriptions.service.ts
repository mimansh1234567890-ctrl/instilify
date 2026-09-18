import { BadRequestException, Injectable, NotFoundException, Logger } from '@nestjs/common';
import { SubscriptionTier } from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../common/prisma.service';

/**
 * Who is on which plan, and how many seats that buys.
 *
 * `Subscription` has been in the schema since the account module landed and
 * **nothing has ever written a row**. `Organization.tier` has meanwhile been
 * defaulting to FREE and being read by nothing, so every organisation has been
 * on every plan and none of them at once.
 *
 * ── Prices are deliberately unset, and that is not a gap ───────────────
 *
 * No rate is public. The product's own business-model note says so, and adds
 * the requirement this file implements: **any pricing surface must hold an
 * undecided number without looking unfinished.**
 *
 * So `priceMonthlyPaise` is `null` on every paid tier. A null price does not
 * mean broken — it means *not published yet*, and the service says exactly
 * that. Everything else about a plan is real and enforced today: seat limits,
 * trials, the status lifecycle, and what happens when a plan is left.
 *
 * When a price is decided it is one number in `PLANS`. Inventing one now would
 * mean building the billing around a figure nobody chose, and then rebuilding
 * it — which is the reason this was not simply guessed.
 *
 * ── What this does NOT do ──────────────────────────────────────────────
 *
 * **It does not charge anybody.** There is no provider call here. Cashfree's
 * subscription product is a separate integration from the gateway and payouts
 * this codebase already has, and the adapter for those has itself never been
 * run against real credentials. `providerSubId` is stored when something
 * external eventually creates one; nothing here invents it.
 *
 * A tier is therefore granted — by signing up to FREE, by starting a trial, or
 * by staff — and that is honest about what the system can currently do.
 */

export type Plan = {
  tier: SubscriptionTier;
  name: string;
  /**
   * Paise per month. `null` means the price has not been published.
   *
   * BigInt like every other money field in this codebase. It was `number`,
   * which is dead today because every paid tier is null — but it was the one
   * money value here that did not follow the rule, and 49_950 rendered through
   * `/100` as `₹499.5`, not `₹499.50`.
   */
  priceMonthlyPaise: bigint | null;
  /** People who may be in the organisation. */
  seats: number;
  /** Days of trial when this tier is started on trial. Zero means none. */
  trialDays: number;
  summary: string;
};

export const PLANS: Record<SubscriptionTier, Plan> = {
  FREE: {
    tier: 'FREE',
    name: 'Free',
    priceMonthlyPaise: 0n,
    seats: 1,
    trialDays: 0,
    summary: 'One person. Everything a brand needs to run its first campaign.',
  },
  STARTER: {
    tier: 'STARTER',
    name: 'Starter',
    priceMonthlyPaise: null,
    seats: 3,
    trialDays: 14,
    summary: 'A small team running campaigns regularly.',
  },
  PRO: {
    tier: 'PRO',
    name: 'Pro',
    priceMonthlyPaise: null,
    seats: 10,
    trialDays: 14,
    summary: 'A marketing team with several campaigns in flight.',
  },
  BUSINESS: {
    tier: 'BUSINESS',
    name: 'Business',
    priceMonthlyPaise: null,
    seats: 25,
    trialDays: 14,
    summary: 'Multiple brands or regions under one account.',
  },
  AGENCY: {
    tier: 'AGENCY',
    name: 'Agency',
    priceMonthlyPaise: null,
    seats: 50,
    trialDays: 14,
    summary: 'An agency running campaigns for its own clients.',
  },
  ENTERPRISE: {
    tier: 'ENTERPRISE',
    name: 'Enterprise',
    priceMonthlyPaise: null,
    seats: 500,
    trialDays: 0,
    summary: 'Agreed individually.',
  },
};

/** The four states the schema's own comment names. */
export const STATUSES = ['active', 'trialing', 'past_due', 'cancelled'] as const;
export type Status = (typeof STATUSES)[number];

export function isTier(v: string): v is SubscriptionTier {
  return Object.keys(PLANS).includes(v);
}

/**
 * What a plan costs, said honestly.
 *
 * A tier with no published price is not rendered as ₹0 — which would read as
 * free and is the one thing it must not say — and not as an error either. It is
 * "not published yet", which is the truth.
 */
export function priceLabel(plan: Plan): string {
  if (plan.priceMonthlyPaise === null) return 'Pricing not announced yet';
  if (plan.priceMonthlyPaise === 0n) return 'Free';
  // Integer arithmetic and a padded remainder, so 49_950 is ₹499.50 rather
  // than ₹499.5 — and so a large price cannot lose precision through a double.
  const rupees = plan.priceMonthlyPaise / 100n;
  const paise = String(plan.priceMonthlyPaise % 100n).padStart(2, '0');
  return `₹${rupees.toLocaleString('en-IN')}.${paise}/month`;
}

@Injectable()
export class SubscriptionsService {
  private readonly log = new Logger(SubscriptionsService.name);

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  /** Every plan, with its price stated as it actually stands. */
  catalogue() {
    return Object.values(PLANS).map((p) => ({
      ...p,
      priceLabel: priceLabel(p),
      /** Whether somebody could subscribe to it today, without being told. */
      available: p.priceMonthlyPaise !== null,
    }));
  }

  /**
   * The organisation's subscription, or the free plan it is on by default.
   *
   * Absence means FREE rather than "no subscription": an organisation with no
   * row is not broken, it simply never upgraded, and every seat check has to
   * work for it.
   */
  async current(orgId: string) {
    const row = await this.prisma.subscription.findFirst({
      where: { orgId },
      orderBy: { createdAt: 'desc' },
    });

    const seatsUsed = await this.prisma.orgMember.count({ where: { orgId } });

    if (!row || row.status === 'cancelled') {
      return {
        tier: 'FREE' as SubscriptionTier,
        plan: PLANS.FREE,
        status: 'active' as Status,
        seatsUsed,
        seatsLimit: PLANS.FREE.seats,
        trialEnd: null as Date | null,
        currentPeriodEnd: null as Date | null,
        priceLabel: priceLabel(PLANS.FREE),
      };
    }

    const plan = PLANS[row.tier];
    return {
      tier: row.tier,
      plan,
      status: this.effectiveStatus(row),
      seatsUsed,
      seatsLimit: row.seatsLimit,
      trialEnd: row.trialEnd,
      currentPeriodEnd: row.currentPeriodEnd,
      priceLabel: priceLabel(plan),
    };
  }

  /**
   * A trial that has run out is not still `trialing`.
   *
   * Stored status is what was written; this is what is true now. Reading the
   * column alone would leave an expired trial looking active until something
   * happened to touch the row, which on a quiet account could be never.
   */
  private effectiveStatus(row: { status: string; trialEnd: Date | null }): Status {
    if (row.status === 'trialing' && row.trialEnd && row.trialEnd.getTime() < Date.now()) {
      return 'past_due';
    }
    return (STATUSES.includes(row.status as Status) ? row.status : 'active') as Status;
  }

  /**
   * Put an organisation on a tier.
   *
   * Granting, not charging — see the note at the top. `actorId` is recorded
   * because on a product with no billing, every paid tier exists because a
   * person decided it should, and that decision needs a name on it.
   */
  async grant(
    orgId: string,
    tier: string,
    actorId: string,
    opts: { trial?: boolean; providerSubId?: string } = {},
  ) {
    if (!isTier(tier)) throw new BadRequestException(`Not a plan: ${tier}`);
    const plan = PLANS[tier];

    const org = await this.prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw new NotFoundException('No such organisation');

    if (opts.trial) {
      // Otherwise a fourteen-day trial renews forever by re-posting.
      const already = await this.prisma.subscription.findFirst({
        where: { orgId, tier, trialEnd: { not: null } },
      });
      if (already) {
        throw new BadRequestException(`This organisation has already trialled ${plan.name}.`);
      }
    }

    const seatsUsed = await this.prisma.orgMember.count({ where: { orgId } });
    if (seatsUsed > plan.seats) {
      // Refused rather than silently truncating: removing people to fit a plan
      // is a decision for whoever runs the organisation.
      throw new BadRequestException(
        `That plan allows ${plan.seats} seats and this organisation has ${seatsUsed} people. Remove some first.`,
      );
    }

    /**
     * A trial that cannot be a trial is refused, not quietly made permanent.
     *
     * This read `Boolean(opts.trial) && plan.trialDays > 0`, so asking to trial
     * ENTERPRISE — which has no trial — produced `trialing: false` and wrote an
     * **active, never-expiring** top-tier row. Combined with the trial route
     * taking its tier from the request body, any signed-in user could grant
     * themselves 500 seats permanently, with the audit log naming them as the
     * person who approved it.
     */
    if (opts.trial && plan.trialDays === 0) {
      throw new BadRequestException(`${plan.name} is not available on trial.`);
    }
    const trialing = Boolean(opts.trial);
    const now = new Date();

    const row = await this.prisma.subscription.create({
      data: {
        orgId,
        tier,
        status: trialing ? 'trialing' : 'active',
        providerSubId: opts.providerSubId ?? null,
        currentPeriodStart: now,
        currentPeriodEnd: new Date(now.getTime() + 30 * 86_400_000),
        trialEnd: trialing ? new Date(now.getTime() + plan.trialDays * 86_400_000) : null,
        seatsUsed,
        seatsLimit: plan.seats,
      },
    });

    // The organisation's own column is kept in step, because that is what the
    // rest of the codebase reads today.
    await this.prisma.organization.update({ where: { id: orgId }, data: { tier } });

    await this.audit.record({
      userId: actorId,
      action: trialing ? 'subscription.trial_started' : 'subscription.granted',
      resourceType: 'Organization',
      resourceId: orgId,
      changes: { before: org.tier, after: tier },
    });

    return row;
  }

  /**
   * Leave a plan.
   *
   * The subscription is marked cancelled and the organisation falls back to
   * FREE **at the end of the period it has already got**, not immediately —
   * cutting somebody off the day they cancel takes away something they are
   * still inside.
   */
  async cancel(orgId: string, actorId: string) {
    const row = await this.prisma.subscription.findFirst({
      where: { orgId, status: { in: ['active', 'trialing', 'past_due'] } },
      orderBy: { createdAt: 'desc' },
    });
    if (!row) throw new NotFoundException('There is no subscription to cancel');

    if (row.cancelledAt) {
      // Idempotent: a second call must not push the cancellation date later.
      return row;
    }

    const endsAt = row.currentPeriodEnd ?? new Date();
    const updated = await this.prisma.subscription.update({
      where: { id: row.id },
      data: {
        cancelAt: endsAt,
        cancelledAt: new Date(),
        /**
         * Marked cancelled the moment the period is already over.
         *
         * This wrote only the two dates and never touched `status`, and
         * `current()` branches on `status === 'cancelled'` — so an organisation
         * that cancelled in September was still on PRO with ten seats in
         * December. `expire()` closes the ones still inside their period; this
         * closes the ones that are not.
         */
        ...(endsAt.getTime() <= Date.now() ? { status: 'cancelled' } : {}),
      },
    });

    if (endsAt.getTime() <= Date.now()) {
      await this.prisma.organization.update({ where: { id: orgId }, data: { tier: 'FREE' } });
    }

    await this.audit.record({
      userId: actorId,
      action: 'subscription.cancelled',
      resourceType: 'Organization',
      resourceId: orgId,
      changes: { before: row.tier, after: 'FREE' },
    });

    return updated;
  }

  /**
   * Whether one more person can be added.
   *
   * Returns a reason rather than a boolean, because "you cannot add anyone" is
   * a sentence somebody has to read, and the seat numbers are what makes it
   * actionable.
   */
  async canAddMember(orgId: string): Promise<{ allowed: boolean; reason?: string }> {
    const sub = await this.current(orgId);
    if (sub.seatsUsed < sub.seatsLimit) return { allowed: true };
    return {
      allowed: false,
      reason: `The ${sub.plan.name} plan includes ${sub.seatsLimit} seat${sub.seatsLimit === 1 ? '' : 's'} and all of them are taken.`,
    };
  }

  /**
   * Close out what has run out.
   *
   * `expired()` below found these and **nothing ever called it**, so a
   * cancellation wrote two dates and changed nothing: an organisation that
   * cancelled in September was still on PRO with ten seats in December. This is
   * the other half, and it runs nightly.
   */
  async reconcile(now = new Date()): Promise<number> {
    const rows = await this.expired(now);
    let closed = 0;
    let failed = 0;

    for (const row of rows) {
      try {
        if (row.cancelAt && row.cancelAt <= now) {
          await this.prisma.subscription.update({
            where: { id: row.id },
            data: { status: 'cancelled' },
          });
          if (row.orgId) {
            await this.prisma.organization.update({
              where: { id: row.orgId },
              data: { tier: 'FREE' },
            });
          }
        } else {
          // An expired trial is past_due, not cancelled: the organisation still
          // has a plan, it simply has not paid for one.
          await this.prisma.subscription.update({
            where: { id: row.id },
            data: { status: 'past_due' },
          });
        }
        closed++;
      } catch (err) {
        /*
         * One organisation failing must not stop the rest of the night — but
         * it must not vanish either. This caught and did nothing at all, so a
         * subscription that failed to close every night for a month looked
         * exactly like a night with nothing to do: the count simply came back
         * lower, and nobody could tell it apart from a quiet one.
         */
        failed++;
        this.log.error(
          `Subscription ${row.id} could not be reconciled: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (failed > 0) {
      this.log.error(`${failed} of ${rows.length} subscriptions could not be reconciled tonight`);
    }
    return closed;
  }

  /**
   * Subscriptions whose period has ended, for the scheduler.
   *
   * A cancelled subscription past its `cancelAt` is finished; a trial past its
   * end is `past_due`. Both are read here rather than being decided in a job,
   * so the rule lives with the rest of the plan logic.
   */
  async expired(now = new Date()) {
    return this.prisma.subscription.findMany({
      where: {
        OR: [
          { cancelAt: { lte: now }, status: { not: 'cancelled' } },
          { status: 'trialing', trialEnd: { lte: now } },
        ],
      },
    });
  }
}
