import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { CampaignStatus, EscrowStatus, NotificationType, Prisma } from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { DealNotifier } from '../notifications/deal-notifier.service';
import { GamificationService } from '../gamification/gamification.service';
import { ReputationService } from './reputation.service';
import { PrismaService } from '../common/prisma.service';
import { clampTake } from '../common/pagination';

/**
 * Mutual review, and the only thing that writes reputation.
 *
 * `Review` has existed in the schema since the beginning and nothing ever
 * wrote a row — the marketplace therefore had no memory, and a creator who had
 * delivered ten campaigns was indistinguishable from one who had never worked.
 *
 * The rule that matters is what makes a review *possible*. Reputation is only
 * worth anything if it cannot be manufactured, so a review requires proof that
 * a deal actually happened between these two people: the campaign is
 * COMPLETED, and an escrow between them either was RELEASED or was CANCELLED
 * after part of it had already been paid. Money reached the creator, or there
 * is nothing to review. That is deliberately stricter than "the campaign is
 * over" — a brand that never funded anything has nothing to say about a
 * creator, and no way to say it.
 *
 * `REVIEWABLE_ESCROW` below is the definition, and the comment on it explains
 * why the second branch carries a `releasedAmount` condition and the first
 * deliberately does not.
 */

export type ReviewInput = {
  rating: number;
  title?: string;
  comment?: string;
  communication?: number;
  quality?: number;
  timeliness?: number;
  professionalism?: number;
};

export type ActorContext = { ipAddress?: string | null; userAgent?: string | null };

/** The structured factors, all optional, all 1–5 when given. */
const FACTORS = ['communication', 'quality', 'timeliness', 'professionalism'] as const;

/**
 * Deals that produced something worth reviewing.
 *
 * This asked for RELEASED alone, which quietly excluded the ending Phase 2 had
 * introduced: a deal paid in part and then closed by mutual agreement. Real
 * money, approved work, a real working relationship — and neither side could
 * say a word about it, because the leftover had been cancelled. That is the
 * ordinary shape of a campaign cut short, and it was losing exactly the
 * reputation data the platform exists to accumulate.
 *
 * `releasedAmount` is the test for a cancelled deal, and it is the right one:
 * it is written only inside the release transaction, under a conditional claim
 * on its own previous value, so it counts money that reached the creator on
 * *this* escrow and nothing else — not the refund, not what is still held, not
 * a pending payout, not their wallet balance from other work.
 *
 * RELEASED deliberately carries no `releasedAmount` condition. A dispute
 * resolved in the creator's favour sets the escrow RELEASED and writes
 * `releasedAt`, but never touches `releasedAmount` — the award posts to the
 * ledger through its own path. Requiring `releasedAmount > 0` here would
 * therefore have silently stripped reviewability from every dispute-resolved
 * deal on the platform, trading one lost-reputation bug for another.
 */
const REVIEWABLE_ESCROW: Prisma.EscrowWhereInput[] = [
  { status: EscrowStatus.RELEASED },
  { status: EscrowStatus.CANCELLED, releasedAmount: { gt: 0 } },
];

@Injectable()
export class ReviewsService {
  private readonly log = new Logger(ReviewsService.name);

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private notifier: DealNotifier,
    private reputation: ReputationService,
    private gamification: GamificationService,
  ) {}

  /**
   * Whether the caller may review the other party on this campaign, and why not
   * if they may not.
   *
   * Exposed as its own endpoint so the app can show the prompt only when it
   * would actually work, rather than offering a button that 400s.
   */
  async eligibility(campaignId: string, reviewerId: string) {
    const counterpartyId = await this.findCounterparty(campaignId, reviewerId).catch(() => null);
    if (!counterpartyId) {
      return { canReview: false, reason: 'You were not part of a completed deal on this campaign' };
    }
    const existing = await this.prisma.review.findFirst({
      where: { campaignId, reviewerId, revieweeId: counterpartyId },
      select: { id: true },
    });
    if (existing) {
      return { canReview: false, reason: 'You have already reviewed this deal', revieweeId: counterpartyId };
    }
    return { canReview: true, revieweeId: counterpartyId };
  }

  /**
   * Writes the review.
   *
   * The reviewee is derived, never taken from the caller — otherwise a brand
   * could review a creator it had never worked with by naming them.
   */
  async create(campaignId: string, reviewerId: string, input: ReviewInput, ctx: ActorContext = {}) {
    this.assertScores(input);

    const revieweeId = await this.findCounterparty(campaignId, reviewerId);
    if (revieweeId === reviewerId) {
      // Belt and braces: `findCounterparty` cannot return the caller, because
      // the escrow's two sides are different users. If that ever stops being
      // true, self-review must still be impossible.
      throw new BadRequestException('You cannot review yourself');
    }

    const review = await this.prisma.review
      .create({
        data: {
          campaignId,
          reviewerId,
          revieweeId,
          rating: input.rating,
          title: input.title?.trim() ?? '',
          comment: input.comment?.trim() ?? '',
          communication: input.communication ?? null,
          quality: input.quality ?? null,
          timeliness: input.timeliness ?? null,
          professionalism: input.professionalism ?? null,
        },
      })
      .catch((e: unknown) => {
        // The schema's unique key is what actually stops a second review; this
        // turns the raw P2002 into the answer the caller needs.
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          throw new BadRequestException('You have already reviewed this deal');
        }
        throw e;
      });

    await this.audit.record({
      userId: reviewerId,
      action: 'review.created',
      resourceType: 'review',
      resourceId: review.id,
      metadata: { campaignId, revieweeId, rating: input.rating },
      ...ctx,
    });

    /**
     * Tell the person who was reviewed.
     *
     * Reputation on this platform is what a brand reads before hiring, and it
     * was changing without the person it belongs to hearing anything — the
     * whole reviews module recorded to the audit log and sent nothing. A
     * creator found out they had been rated by opening their own profile.
     *
     * The rating is in the message rather than behind a tap. Withholding it
     * makes a notification that a person has to open to learn whether it is
     * good news, which is worse for a bad review, not better.
     */
    /**
     * Tell the person who was reviewed.
     *
     * Reputation on this platform is what a brand reads before hiring, and it
     * was changing without the person it belongs to hearing anything — the
     * whole reviews module recorded to the audit log and sent nothing. A
     * creator found out they had been rated by opening their own profile.
     *
     * The rating is in the message rather than behind a tap. Withholding it
     * makes a notification a person has to open to learn whether it is good
     * news, which is worse for a bad review, not kinder.
     */
    await this.notifier.notify({
      userId: revieweeId,
      key: `review.created:${review.id}`,
      type: NotificationType.REVIEW,
      title: 'You have a new review',
      body: `${input.rating} out of 5 on this deal. Open it to read what they wrote, and to reply.`,
      data: { reviewId: review.id, campaignId },
    });

    /**
     * Write the new score onto the profile that listings actually read.
     *
     * `CreatorProfile.trustScore` is a cache of `ReputationService.forCreator`,
     * and **nothing had ever refreshed it**. Discover sorts creators by that
     * column (`orderBy: { trustScore: 'desc' }`), so every creator sat at the
     * default 50 for ever and the ranking ordered nothing; the "Trusted
     * Creator" badge, which asks for 80, could not be earned at all.
     *
     * Best-effort and after the review is safely written: the score is derived,
     * so a failure here costs a stale ordering until the next review, never the
     * review itself. `forCreator` reads the underlying rows either way, so a
     * stale cache can misorder a list but can never misreport a creator.
     */
    try {
      await this.reputation.refresh(revieweeId);
    } catch (err) {
      this.log.warn(
        `Could not refresh the cached score for ${revieweeId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    /**
     * And the badges a review may have just earned.
     *
     * `checkAndAward` carried a comment saying it was "called after milestone
     * completion, review submission, etc." — describing wiring that never
     * existed. Its only callers were a referral converting and the user tapping
     * a button, so a creator whose fifth five-star review had just landed saw
     * 100% on the achievements screen and no badge, because `getBadgeProgress`
     * measures live and only this writes.
     *
     * It was not wired because `GamificationModule` imported `ReviewsModule` to
     * reach `ReputationService`, and calling it from here closed that loop.
     * Reputation is its own module now, so there is no loop and no `forwardRef`.
     *
     * Best-effort, after the review is safely written, and for the same reason
     * as the refresh above: a badge is a consequence of the review, never a
     * condition of it.
     */
    try {
      await this.gamification.checkAndAward(revieweeId);
    } catch (err) {
      this.log.warn(
        `Could not check badges for ${revieweeId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    return review;
  }

  /** Public reviews of a user, newest first. */
  async findForUser(userId: string, cursor?: string, take?: number) {
    return this.prisma.review.findMany({
      where: { revieweeId: userId, visible: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: clampTake(take),
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      include: {
        reviewer: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        campaign: { select: { id: true, title: true } },
      },
    });
  }

  /**
   * The reviewee's one reply.
   *
   * A review is one-sided by nature; letting the subject answer once is what
   * keeps it fair without turning it into a thread.
   */
  async respond(reviewId: string, userId: string, response: string, ctx: ActorContext = {}) {
    if (!response?.trim()) throw new BadRequestException('Say something, or do not reply');

    const review = await this.prisma.review.findUnique({ where: { id: reviewId } });
    if (!review) throw new NotFoundException('Review not found');
    if (review.revieweeId !== userId) {
      throw new ForbiddenException('Only the person reviewed can reply to it');
    }
    if (review.response) throw new BadRequestException('You have already replied to this review');

    const updated = await this.prisma.review.update({
      where: { id: reviewId },
      data: { response: response.trim(), respondedAt: new Date() },
    });
    await this.audit.record({
      userId,
      action: 'review.responded',
      resourceType: 'review',
      resourceId: reviewId,
      ...ctx,
    });

    /**
     * The reviewer wrote something in public and is entitled to know it was
     * answered.
     *
     * `review.created` tells the person reviewed; the one reply they are
     * allowed said nothing back. A review is one-sided by design and the reply
     * is what keeps that fair — which it cannot do if the other side never
     * learns it exists.
     */
    await this.notifier.notify({
      userId: review.reviewerId,
      key: `review.responded:${reviewId}`,
      type: NotificationType.REVIEW,
      title: 'They replied to your review',
      body: 'The person you reviewed has answered. Open the deal to read it.',
      data: { reviewId, campaignId: review.campaignId },
    });

    return updated;
  }

  // ── internals ───────────────────────────────────────────────────────────

  /**
   * The other side of a genuinely completed deal, or nothing.
   *
   * This single query is the whole anti-manipulation story: it proves the
   * campaign is finished, that the caller was a party to it, and that money
   * actually moved between the two of them.
   */
  private async findCounterparty(campaignId: string, userId: string): Promise<string> {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { status: true },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');
    if (campaign.status !== CampaignStatus.COMPLETED) {
      throw new BadRequestException('This campaign is not complete yet');
    }

    const settled = await this.prisma.escrow.findFirst({
      where: {
        campaignId,
        // A party to the deal, and a deal that actually paid someone.
        OR: [{ brandId: userId }, { creatorId: userId }],
        AND: [{ OR: REVIEWABLE_ESCROW }],
      },
      select: { brandId: true, creatorId: true },
    });
    if (!settled) {
      throw new BadRequestException(
        'Only the two sides of a paid deal can review it',
      );
    }
    return settled.brandId === userId ? settled.creatorId : settled.brandId;
  }

  private assertScores(input: ReviewInput) {
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
      throw new BadRequestException('Rating must be a whole number from 1 to 5');
    }
    for (const factor of FACTORS) {
      const value = input[factor];
      if (value === undefined || value === null) continue;
      if (!Number.isInteger(value) || value < 1 || value > 5) {
        throw new BadRequestException(`${factor} must be a whole number from 1 to 5`);
      }
    }
  }
}
