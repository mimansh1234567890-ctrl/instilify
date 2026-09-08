import { Injectable, NotFoundException } from '@nestjs/common';
import { DisputeStatus, EscrowStatus, MilestoneStatus } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';

/**
 * The Instilify Creator Score.
 *
 * Deliberately **not** built on follower count. Followers are the number every
 * other platform already reports, they are trivially bought, and they say
 * nothing about whether a brand will get what it paid for. This score answers
 * one question — *does working with this creator end well?* — and it can only
 * be moved by outcomes that actually settled on Instilify.
 *
 * Every input is a fact with a row behind it:
 *
 * | Factor | Weight | Measured from |
 * |---|---:|---|
 * | Completion  | 40% | RELEASED escrows ÷ escrows that were ever funded |
 * | On time     | 25% | milestones paid on or before `dueDate` |
 * | Disputes    | 15% | deals with no dispute raised against the creator |
 * | Repeat work | 10% | brands that came back for a second completed deal |
 * | Reviews     | 10% | mean rating, rescaled from 1–5 |
 *
 * Two design decisions worth stating, because both are places where a score
 * can quietly start lying:
 *
 * **An unproven creator is unrated, not average.** With no settled deals the
 * response is `rated: false` and no number at all. `CreatorProfile.trustScore`
 * defaults to 50 and `completionRate` to 100, which is a claim about someone
 * who has never worked — this refuses to make it.
 *
 * **A factor with no data is dropped, not scored zero.** A creator whose
 * milestones carried no due dates is not punished for a punctuality record
 * that does not exist; the remaining weights are renormalised over what is
 * actually known. `factors` reports exactly which ones counted.
 */

/**
 * The escrow states that make a creator rateable at all.
 *
 * Exported because discovery has to answer the same question — is this person
 * UNRATED, or do they have a score — and answering it with its own list would
 * be two definitions of "settled" free to disagree. A card that says UNRATED
 * beside a profile that shows a score is the exact confusion the unrated state
 * exists to prevent.
 */
export const SETTLED_ESCROW_STATUSES = [
  EscrowStatus.FUNDED,
  EscrowStatus.PARTIAL_RELEASE,
  EscrowStatus.RELEASED,
  EscrowStatus.DISPUTED,
  EscrowStatus.REFUNDED,
] as const;

/** The published weights. Documented above; exported so the app can show them. */
export const SCORE_WEIGHTS = {
  completion: 0.4,
  onTime: 0.25,
  disputeFree: 0.15,
  repeatBrands: 0.1,
  reviews: 0.1,
} as const;

type FactorName = keyof typeof SCORE_WEIGHTS;

type Factor = {
  name: FactorName;
  /** 0–1, or null when there is nothing to measure. */
  value: number | null;
  weight: number;
  /** What the creator is shown, in the terms they think in. */
  detail: string;
};

/** A factor as it leaves the API: value rescaled to 0–100, or null if unmeasured. */
type ScoredFactor = Omit<Factor, 'value'> & { value: number | null; counted: boolean };

@Injectable()
export class ReputationService {
  constructor(private prisma: PrismaService) {}

  /**
   * The score, with every input that produced it.
   *
   * Returns the working, not just the number, because a reputation a creator
   * cannot interrogate is one they cannot improve — and one they have no
   * reason to trust.
   */
  async forCreator(creatorId: string) {
    const creator = await this.prisma.user.findUnique({
      where: { id: creatorId },
      select: { id: true },
    });
    if (!creator) throw new NotFoundException('Creator not found');

    const [escrows, milestones, disputes, reviews] = await Promise.all([
      // Anything that was funded is a deal that was really struck; RELEASED is
      // one that really finished.
      this.prisma.escrow.findMany({
        where: {
          creatorId,
          status: { in: [...SETTLED_ESCROW_STATUSES] },
        },
        select: { id: true, brandId: true, status: true },
      }),
      this.prisma.milestone.findMany({
        where: { creatorId, status: MilestoneStatus.PAID, dueDate: { not: null } },
        select: { dueDate: true, paidAt: true, approvedAt: true },
      }),
      this.prisma.dispute.count({
        where: {
          against: creatorId,
          status: {
            in: [
              DisputeStatus.OPEN,
              DisputeStatus.UNDER_REVIEW,
              DisputeStatus.ESCALATED,
              DisputeStatus.RESOLVED_BRAND,
            ],
          },
        },
      }),
      this.prisma.review.findMany({
        where: { revieweeId: creatorId, visible: true },
        select: { rating: true },
      }),
    ]);

    const completed = escrows.filter((e) => e.status === EscrowStatus.RELEASED);

    // Nothing has settled, so there is nothing to say. Saying it plainly beats
    // inventing a midpoint.
    if (escrows.length === 0) {
      return {
        creatorId,
        rated: false,
        score: null,
        reason: 'No settled deals yet — the score appears after the first completed campaign',
        weights: SCORE_WEIGHTS,
        factors: [] as ScoredFactor[],
        history: this.history(completed, milestones, disputes, reviews),
      };
    }

    const onTimeCount = milestones.filter(
      (m) => m.dueDate && (m.approvedAt ?? m.paidAt) && (m.approvedAt ?? m.paidAt)! <= m.dueDate,
    ).length;

    const repeatBrands = this.repeatBrands(completed);
    const distinctBrands = new Set(completed.map((e) => e.brandId)).size;

    const factors: Factor[] = [
      {
        name: 'completion',
        value: completed.length / escrows.length,
        weight: SCORE_WEIGHTS.completion,
        detail: `${completed.length} of ${escrows.length} funded deals completed`,
      },
      {
        name: 'onTime',
        value: milestones.length > 0 ? onTimeCount / milestones.length : null,
        weight: SCORE_WEIGHTS.onTime,
        detail:
          milestones.length > 0
            ? `${onTimeCount} of ${milestones.length} milestones delivered by their due date`
            : 'No milestones with a due date yet',
      },
      {
        name: 'disputeFree',
        value: Math.max(0, 1 - disputes / escrows.length),
        weight: SCORE_WEIGHTS.disputeFree,
        detail: disputes === 0 ? 'No disputes raised' : `${disputes} dispute(s) across ${escrows.length} deals`,
      },
      {
        name: 'repeatBrands',
        // Unmeasurable below two completed deals: a creator who has finished
        // exactly one campaign *cannot* have a repeat brand yet, so scoring
        // them zero would penalise them for arithmetic rather than conduct.
        value: completed.length >= 2 ? repeatBrands / distinctBrands : null,
        weight: SCORE_WEIGHTS.repeatBrands,
        detail:
          completed.length >= 2
            ? `${repeatBrands} of ${distinctBrands} brands booked you again`
            : 'Not enough completed deals to tell yet',
      },
      {
        name: 'reviews',
        value: reviews.length > 0 ? (this.mean(reviews.map((r) => r.rating)) - 1) / 4 : null,
        weight: SCORE_WEIGHTS.reviews,
        detail:
          reviews.length > 0
            ? `${this.mean(reviews.map((r) => r.rating)).toFixed(1)} average across ${reviews.length} review(s)`
            : 'No reviews yet',
      },
    ];

    // Renormalise over the factors that actually have data, so a missing one
    // is neutral rather than a penalty.
    const counted = factors.filter((f) => f.value !== null);
    const totalWeight = counted.reduce((sum, f) => sum + f.weight, 0);
    const score =
      totalWeight > 0
        ? Math.round((counted.reduce((sum, f) => sum + f.value! * f.weight, 0) / totalWeight) * 100)
        : null;

    return {
      creatorId,
      rated: score !== null,
      score,
      weights: SCORE_WEIGHTS,
      factors: factors.map((f) => ({
        ...f,
        counted: f.value !== null,
        value: f.value === null ? null : Math.round(f.value * 100),
      })),
      history: this.history(completed, milestones, disputes, reviews),
    };
  }

  /**
   * Recomputes the score onto `CreatorProfile` so listings can sort by it.
   *
   * The profile columns are a cache of this calculation and never the source
   * of it — `forCreator` always reads the underlying rows, so a stale cache
   * can misorder a list but can never misreport a creator.
   */
  async refresh(creatorId: string) {
    const result = await this.forCreator(creatorId);
    const completion = result.factors.find((f) => f.name === 'completion');
    await this.prisma.creatorProfile.updateMany({
      where: { userId: creatorId },
      data: {
        ...(result.score !== null && { trustScore: result.score }),
        ...(completion?.value != null && { completionRate: completion.value }),
        totalCampaigns: result.history.campaignsCompleted,
      },
    });
    return result;
  }

  // ── internals ───────────────────────────────────────────────────────────

  /** The proof shown on a profile. Countable facts only, no vanity metrics. */
  private history(
    completed: { brandId: string }[],
    milestones: { dueDate: Date | null; paidAt: Date | null; approvedAt: Date | null }[],
    disputes: number,
    reviews: { rating: number }[],
  ) {
    const onTime = milestones.filter(
      (m) => m.dueDate && (m.approvedAt ?? m.paidAt) && (m.approvedAt ?? m.paidAt)! <= m.dueDate,
    ).length;
    return {
      campaignsCompleted: completed.length,
      distinctBrands: new Set(completed.map((e) => e.brandId)).size,
      repeatBrands: this.repeatBrands(completed),
      milestonesDelivered: milestones.length,
      milestonesOnTime: onTime,
      disputes,
      reviewCount: reviews.length,
      averageRating: reviews.length > 0 ? Number(this.mean(reviews.map((r) => r.rating)).toFixed(2)) : null,
    };
  }

  private repeatBrands(completed: { brandId: string }[]) {
    const counts = new Map<string, number>();
    for (const e of completed) counts.set(e.brandId, (counts.get(e.brandId) ?? 0) + 1);
    return [...counts.values()].filter((n) => n > 1).length;
  }

  private mean(values: number[]) {
    return values.reduce((a, b) => a + b, 0) / values.length;
  }
}
