import { Injectable, NotFoundException } from '@nestjs/common';
import { CampaignStatus, DisputeStatus, EscrowStatus, UserRole } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';
import { paymentTimeliness, rate, type PaymentObservation } from './payment-timeliness';

/**
 * What a creator can find out about a brand before agreeing to work.
 *
 * Trust on Instilify was one-directional. A brand could read a creator's
 * settled-deal reputation, on-time record and dispute count; a creator deciding
 * whether to lock up two weeks of their life had a campaign title. The party
 * being asked to work first and be paid later was the party with less
 * information.
 *
 * Every figure here is derived from records the system wrote itself while money
 * moved. Nothing is self-reported, nothing is entered by staff, and nothing is
 * inferred by a model. The test for including a signal is one question: what
 * exact rows produced this, and can a person be shown them?
 */

/** Below this many settled deals, a ratio is one bad month wearing a statistic. */
const MIN_DEALS_FOR_RATE = 10;

/** Below this, an average rating is somebody's opinion, not a reputation. */
const MIN_REVIEWS = 5;

@Injectable()
export class TrustService {
  constructor(private prisma: PrismaService) {}

  /**
   * The public brand profile.
   *
   * Deliberately not a score. A single number would be more compelling and
   * completely unexplainable, and the moment it is wrong once it is worth
   * nothing — so this is a small set of facts, each with the count behind it.
   */
  async brandProfile(brandId: string) {
    const brand = await this.prisma.user.findFirst({
      where: { id: brandId, role: UserRole.BRAND, deletedAt: null },
      select: {
        id: true,
        name: true,
        handle: true,
        avatarUrl: true,
        verified: true,
        createdAt: true,
        brandProfile: { select: { companyName: true, industry: true, website: true } },
      },
    });
    if (!brand) throw new NotFoundException('Brand not found');

    const [campaignsCompleted, escrows, disputes, reviews] = await Promise.all([
      this.prisma.campaign.count({
        where: { brandId, status: CampaignStatus.COMPLETED, deletedAt: null },
      }),
      /**
       * Every escrow this brand ever funded, which is the denominator for
       * everything below. `PENDING_PAYMENT` is excluded — a checkout that was
       * opened and abandoned is not a deal anyone entered into.
       */
      this.prisma.escrow.findMany({
        where: { brandId, status: { not: EscrowStatus.PENDING_PAYMENT } },
        select: { id: true, status: true, creatorId: true },
      }),
      this.prisma.dispute.count({ where: { escrow: { brandId } } }),
      this.prisma.review.findMany({
        // Reviews *of* this brand, written by creators who worked with them.
        where: { revieweeId: brandId, visible: true },
        select: { rating: true },
      }),
    ]);

    const settled = escrows.filter(
      (e) => e.status === EscrowStatus.RELEASED || e.status === EscrowStatus.PARTIAL_RELEASE,
    ).length;
    const cancelled = escrows.filter((e) => e.status === EscrowStatus.CANCELLED).length;

    const timeliness = paymentTimeliness(await this.paymentObservations(brandId));

    /**
     * A brand with no history is told to be new, not told to be safe.
     *
     * The failure this guards is the one that makes trust systems worthless:
     * an empty profile rendering as a clean record. Nobody has earned anything
     * here yet, and saying so is more useful to a creator than silence.
     */
    const isNew = escrows.length === 0;

    return {
      id: brand.id,
      name: brand.brandProfile?.companyName || brand.name,
      handle: brand.handle,
      avatarUrl: brand.avatarUrl,
      industry: brand.brandProfile?.industry ?? null,
      website: brand.brandProfile?.website ?? null,
      /** Identity checked by Instilify. Not a quality judgement. */
      verified: brand.verified,
      memberSince: brand.createdAt,

      standing: isNew ? 'new' : 'established',
      /** Shown instead of a metric when there is nothing to measure. */
      note: isNew ? 'New to Instilify — no completed deals yet' : null,

      history: {
        campaignsCompleted,
        dealsFunded: escrows.length,
        dealsSettled: settled,
        creatorsWorkedWith: new Set(escrows.map((e) => e.creatorId)).size,
      },

      /**
       * How fast they pay once they have accepted the work — the only interval
       * a brand actually controls. See `payment-timeliness.ts` for why this is
       * a median and not a percentage.
       */
      payment: timeliness,

      /**
       * A cancellation is not a dispute and is not counted as one.
       *
       * Ending a deal by mutual agreement is a reasonable thing to do, and
       * conflating it with a dispute would punish brands for using the honest
       * exit rather than ghosting.
       */
      cancellationRate: rate(cancelled, escrows.length, MIN_DEALS_FOR_RATE),
      disputeRate: rate(disputes, escrows.length, MIN_DEALS_FOR_RATE),

      reviews:
        reviews.length >= MIN_REVIEWS
          ? {
              known: true as const,
              count: reviews.length,
              average: Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10,
            }
          : { known: false as const, count: reviews.length },

      /**
       * Named so a reader can check the claim rather than trust it, and so the
       * next person to change a threshold has to change it here too.
       */
      basis: {
        payment: 'Milestone approval to money released, on this brand’s own deals',
        rates: `Ratios shown once ${MIN_DEALS_FOR_RATE} deals have been funded`,
        reviews: `Average shown once ${MIN_REVIEWS} creators have reviewed`,
        withheld: ['deal values', 'campaign briefs', 'creator earnings', 'contact details'],
      },
    };
  }

  /**
   * Approval-to-payment intervals for every milestone this brand has paid.
   *
   * The eligibility rule, stated once:
   *
   *   • the milestone was approved   (`approvedAt` set by the approval step)
   *   • and it was paid              (`paidAt` written *inside* the release
   *                                   transaction, conditional on APPROVED)
   *   • on a campaign this brand owns
   *
   * A milestone cannot carry `paidAt` without money having moved from
   * ESCROW_HELD to the creator's available balance, so no unsettled outcome can
   * become a payment observation: an abandoned checkout never approves, a
   * dispute award does not run through the release path, and a cancellation
   * leaves already-paid milestones alone — those payments genuinely happened
   * and count.
   */
  private async paymentObservations(brandId: string): Promise<PaymentObservation[]> {
    const rows = await this.prisma.milestone.findMany({
      where: {
        campaign: { brandId },
        approvedAt: { not: null },
        paidAt: { not: null },
      },
      select: { approvedAt: true, paidAt: true },
      // A brand's behaviour a year ago is not evidence about them now, but
      // trimming the window needs data to justify a cut-off. Taking the most
      // recent hundred bounds the query without inventing a policy.
      orderBy: { paidAt: 'desc' },
      take: 100,
    });
    return rows
      .filter((r): r is { approvedAt: Date; paidAt: Date } => !!r.approvedAt && !!r.paidAt)
      .map((r) => ({ approvedAt: r.approvedAt, paidAt: r.paidAt }));
  }

  /** Whether this brand has any open dispute, for the ops console. */
  async openDisputeCount(brandId: string) {
    return this.prisma.dispute.count({
      where: {
        escrow: { brandId },
        status: { in: [DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW, DisputeStatus.ESCALATED] },
      },
    });
  }
}
