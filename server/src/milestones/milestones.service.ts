import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DeliverableStatus, MilestoneStatus, NotificationType } from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { DealNotifier } from '../notifications/deal-notifier.service';
import { ContentService } from '../content/content.service';
import { GamificationService } from '../gamification/gamification.service';
import { ScheduledTaskService } from '../scheduler/scheduled-task.service';
import { key, THRESHOLDS } from '../scheduler/task-registry';
import { withinISTBusinessHours } from '../scheduler/scheduled-task.service';
import { PrismaService } from '../common/prisma.service';
import { clampTake } from '../common/pagination';
import { fromMinor } from '../common/money';
import { orderForCreator } from './deliverable-comments';
import { canTransition } from './milestone-state';

/**
 * The deliverable half of a deal.
 *
 * A campaign's money is held in escrow; a milestone is the unit of work that
 * money is released against. The schema has carried the whole lifecycle since
 * the beginning — PENDING through PAID — and only `create` was ever
 * implemented, so a creator could be given a milestone and had no way to
 * submit it, and a brand had no way to approve one. The deal loop's middle was
 * missing.
 *
 * Who may do what is decided here rather than at the route, because the two
 * parties act on the *same* resource in different ways: the creator submits,
 * the brand approves, and neither may do the other's step.
 *
 * Amounts are paise.
 */

export type ActorContext = { ipAddress?: string | null; userAgent?: string | null };

@Injectable()
export class MilestonesService {
  private readonly log = new Logger(MilestonesService.name);

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private notifier: DealNotifier,
    private content: ContentService,
    private tasks: ScheduledTaskService,
    private gamification: GamificationService,
  ) {}

  /** Milestones on a campaign the caller is party to. */
  async findForCampaign(campaignId: string, userId: string, cursor?: string, take?: number) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true, brandId: true },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');

    const isBrand = campaign.brandId === userId;
    if (!isBrand) {
      // A creator sees the campaign's milestones only if they are on it —
      // either assigned one, or accepted onto the campaign.
      const accepted = await this.prisma.campaignApplication.findFirst({
        where: { campaignId, creatorId: userId, status: 'ACCEPTED' },
        select: { id: true },
      });
      if (!accepted) throw new NotFoundException('Campaign not found');
    }

    return this.prisma.milestone.findMany({
      where: {
        campaignId,
        // A creator sees their own milestones and unassigned ones, never
        // another creator's work on the same campaign.
        ...(isBrand ? {} : { OR: [{ creatorId: userId }, { creatorId: null }] }),
      },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      take: clampTake(take),
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      include: { creator: { select: { id: true, name: true, handle: true, avatarUrl: true } } },
    });
  }

  /** Assigns a milestone to the creator who will deliver it. */
  async assign(id: string, brandId: string, creatorId: string, ctx: ActorContext = {}) {
    const milestone = await this.load(id);
    this.assertBrand(milestone, brandId);
    if (milestone.status !== MilestoneStatus.PENDING) {
      throw new BadRequestException('Only a pending milestone can be reassigned');
    }

    const accepted = await this.prisma.campaignApplication.findFirst({
      where: { campaignId: milestone.campaignId, creatorId, status: 'ACCEPTED' },
      select: { id: true, agreedAmount: true },
    });
    if (!accepted) throw new BadRequestException('That creator is not on this campaign');

    /**
     * A creator's milestones have to add up to what they were promised.
     *
     * The campaign-level check only kept the total under the campaign budget,
     * which says nothing about any individual deal: a creator agreed at
     * ₹3,000 could be handed ₹8,000 of milestones on a ₹50,000 campaign, and
     * every object involved would still look internally consistent. This is
     * the invariant the audit actually asked for — the sum of the work equals
     * the price of the work.
     *
     * Checked as an upper bound at assignment because milestones are assigned
     * one at a time; the deal is only *complete* when they sum to exactly the
     * agreed amount, which is what `assertFullyAllocated` below is for.
     */
    if (accepted.agreedAmount != null) {
      const assigned = await this.prisma.milestone.aggregate({
        where: { campaignId: milestone.campaignId, creatorId, id: { not: id } },
        _sum: { amount: true },
      });
      const total = (assigned._sum.amount ?? 0n) + milestone.amount;
      if (total > accepted.agreedAmount) {
        const left = accepted.agreedAmount - (assigned._sum.amount ?? 0n);
        throw new BadRequestException(
          left > 0n
            ? `This creator agreed at ${fromMinor(accepted.agreedAmount)}; only ${fromMinor(left)} of that is unassigned`
            : `This creator's milestones already account for the whole ${fromMinor(accepted.agreedAmount)} agreed`,
        );
      }
    }

    const updated = await this.prisma.milestone.update({ where: { id }, data: { creatorId } });
    await this.audit.record({
      userId: brandId,
      action: 'milestone.assigned',
      resourceType: 'milestone',
      resourceId: id,
      metadata: { creatorId },
      ...ctx,
    });

    /**
     * Being given work is worth being told about.
     *
     * This wrote an audit row and nothing else, so a brand assigned a milestone
     * and the creator found out by opening the campaign and noticing — if they
     * thought to look. Every other deal transition notifies; this one, which is
     * the moment a creator is actually asked to do something, did not.
     *
     * The ids go on the notification so a tap opens the work rather than a
     * restatement of the sentence.
     */
    /**
     * The deadline starts mattering once somebody owns it.
     *
     * Scheduled on assignment rather than creation: an unassigned milestone has
     * nobody to remind. Keyed to the milestone, so reassigning does not stack
     * up duplicate reminders.
     */
    if (updated.dueDate) {
      const dueSoon = new Date(updated.dueDate.getTime() - THRESHOLDS.dueSoonHours * 3_600_000);
      if (dueSoon.getTime() > Date.now()) {
        await this.tasks.schedule({
          kind: 'milestone-due-soon',
          idempotencyKey: key.milestoneDueSoon(id),
          runAt: withinISTBusinessHours(dueSoon),
          payload: { id },
        });
      }
      await this.tasks.schedule({
        kind: 'milestone-overdue',
        idempotencyKey: key.milestoneOverdue(id),
        runAt: withinISTBusinessHours(new Date(updated.dueDate.getTime() + 3_600_000)),
        payload: { id },
      });
    }

    await this.notifier.notify({
      userId: creatorId,
      key: `milestone.assigned:${id}`,
      type: NotificationType.MILESTONE,
      title: 'You have been given work',
      body: `${updated.title} is yours on this campaign${
        updated.dueDate ? `, due ${new Date(updated.dueDate).toLocaleDateString('en-IN')}` : ''
      }.`,
      data: { milestoneId: id, campaignId: updated.campaignId },
    });

    return updated;
  }

  /**
   * Everything this creator has actually been asked to do.
   *
   * There was no such view. A creator's work lived on `campaign-detail`, one
   * campaign at a time, and only if they found the campaign — so "what is due
   * next" could not be answered anywhere in the product, and the honest answer
   * for most creators was that they went back to WhatsApp.
   *
   * The escrow travels with each row because it is the question that actually
   * matters before starting: a milestone on an unfunded deal is a request, not
   * a job. That state was on a different screen entirely.
   *
   * Ordered by what is due soonest, with undated work last — a list sorted by
   * creation date is a list nobody can act on.
   */
  async myWork(creatorId: string) {
    const milestones = await this.prisma.milestone.findMany({
      where: {
        creatorId,
        // Paid work is history; it belongs in the financial centre.
        status: { not: MilestoneStatus.PAID },
      },
      include: {
        campaign: {
          select: { id: true, title: true, brand: { select: { id: true, name: true } } },
        },
      },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
      take: 100,
    });

    const campaignIds = [...new Set(milestones.map((m) => m.campaignId))];
    const escrows = campaignIds.length
      ? await this.prisma.escrow.findMany({
          where: { campaignId: { in: campaignIds }, creatorId },
          select: { campaignId: true, status: true, amount: true, creatorAmount: true, releasedAmount: true },
        })
      : [];
    const byCampaign = new Map(escrows.map((e) => [e.campaignId, e]));

    return milestones.map((m) => {
      const escrow = byCampaign.get(m.campaignId) ?? null;
      return {
        ...m,
        /**
         * Whether the money behind this work is actually held.
         *
         * `null` means no escrow exists yet — the brand has not started paying.
         * Named rather than inferred on the client, so one screen cannot decide
         * that PENDING_PAYMENT means funded.
         */
        escrow: escrow
          ? {
              status: escrow.status,
              funded: escrow.status !== 'PENDING_PAYMENT',
              yours: escrow.creatorAmount,
              released: escrow.releasedAmount,
            }
          : null,
      };
    });
  }

  /** The creator picks the work up. */
  async start(id: string, userId: string, ctx: ActorContext = {}) {
    const milestone = await this.load(id);
    this.assertCreator(milestone, userId);
    this.assertTransition(milestone.status, MilestoneStatus.IN_PROGRESS);
    return this.move(id, userId, MilestoneStatus.IN_PROGRESS, 'milestone.started', {}, ctx);
  }

  /**
   * The creator submits the work.
   *
   * Resubmitting after a revision request is the same call — the state machine
   * allows REVISION_REQUESTED → SUBMITTED, which is what makes a revision loop
   * possible rather than a dead end.
   */
  async submit(id: string, userId: string, deliverableUrl: string | undefined, ctx: ActorContext = {}) {
    const milestone = await this.load(id);
    this.assertCreator(milestone, userId);
    this.assertTransition(milestone.status, MilestoneStatus.SUBMITTED);

    const submitted = await this.prisma.$transaction(async (tx) => {
      /**
       * Each submission is kept as its own version.
       *
       * `deliverableUrl` was a single column, so resubmitting after a revision
       * overwrote what came before — the revision counter survived and the
       * evidence did not, which is precisely what a dispute needs to look at.
       * The column is still written so existing readers keep working, but it is
       * now a pointer to the latest version rather than the only record.
       */
      if (deliverableUrl) {
        const previous = await tx.milestoneDeliverable.findFirst({
          where: { milestoneId: id },
          orderBy: { version: 'desc' },
          select: { version: true },
        });
        await tx.milestoneDeliverable.create({
          data: {
            milestoneId: id,
            version: (previous?.version ?? 0) + 1,
            url: deliverableUrl,
            submittedById: userId,
          },
        });
      }

      const updated = await tx.milestone.update({
        where: { id },
        data: {
          status: MilestoneStatus.SUBMITTED,
          submittedAt: new Date(),
          ...(deliverableUrl && { deliverableUrl }),
        },
      });

      await this.audit.recordIn(tx, {
        userId,
        action: 'milestone.submitted',
        resourceType: 'milestone',
        resourceId: id,
        changes: { before: { status: milestone.status }, after: { status: MilestoneStatus.SUBMITTED } },
        ...ctx,
      });

      return updated;
    });

    await this.notifier.notify({
      userId: milestone.campaign.brandId,
      key: `milestone.submitted:${id}:${milestone.revisionCount}`,
      type: NotificationType.MILESTONE,
      title: 'Work submitted for review',
      body: `"${milestone.title}" is ready for you to look at.`,
      data: { milestoneId: id, campaignId: milestone.campaignId },
      // The brand's rules, on the brand's event.
      automation: {
        trigger: 'milestone.submitted',
        ownerId: milestone.campaign.brandId,
        counterpartyId: milestone.creatorId ?? undefined,
      },
    });

    /**
     * A brand who forgets to look is the commonest way a deal stalls.
     *
     * The creator has done their part and the money is held; nothing is
     * released until somebody reviews it. Keyed by the day so a resubmission
     * after a revision books a fresh nudge rather than colliding with the old
     * one, and the handler stops if the work is no longer SUBMITTED.
     */
    await this.tasks.schedule({
      kind: 'review-nudge',
      idempotencyKey: key.reviewNudge(id, String(milestone.revisionCount)),
      runAt: withinISTBusinessHours(new Date(Date.now() + THRESHOLDS.reviewNudgeHours * 3_600_000)),
      payload: { id },
    });

    return submitted;
  }

  /**
   * The creator chooses whether a version appears on their public card.
   *
   * Off by default and only theirs to set: the file is work a brand paid for,
   * so nobody else gets to publish it — and the card additionally requires the
   * campaign to be finished and the work approved before it will show it.
   */
  async setFeatured(deliverableId: string, userId: string, featured: boolean) {
    const row = await this.prisma.milestoneDeliverable.findUnique({
      where: { id: deliverableId },
      select: { id: true, submittedById: true },
    });
    if (!row) throw new NotFoundException('Submission not found');
    if (row.submittedById !== userId) {
      throw new ForbiddenException('Only the creator who submitted this can feature it');
    }
    return this.prisma.milestoneDeliverable.update({
      where: { id: deliverableId },
      data: { featuredOnProfile: featured },
      select: { id: true, featuredOnProfile: true },
    });
  }

  /** Every submission of this milestone, newest first. Parties only. */
  async deliverables(id: string, userId: string) {
    const milestone = await this.load(id);
    if (milestone.creatorId !== userId && milestone.campaign.brandId !== userId) {
      throw new NotFoundException('Milestone not found');
    }
    return this.prisma.milestoneDeliverable.findMany({
      where: { milestoneId: id },
      orderBy: { version: 'desc' },
      include: { submittedBy: { select: { id: true, name: true, handle: true } } },
    });
  }

  // ── Notes against a moment in a draft ───────────────────────────────

  /**
   * Both parties, and nobody else.
   *
   * Same shape as `deliverables` above, and the same refusal: a stranger is
   * told the deliverable does not exist rather than that they may not see it,
   * because whether a deliverable id is real is not their business either.
   */
  private async deliverableForParty(deliverableId: string, userId: string) {
    const deliverable = await this.prisma.milestoneDeliverable.findUnique({
      where: { id: deliverableId },
      select: {
        id: true,
        milestone: { select: { creatorId: true, campaign: { select: { brandId: true } } } },
      },
    });
    if (!deliverable) throw new NotFoundException('Deliverable not found');
    const { creatorId } = deliverable.milestone;
    const brandId = deliverable.milestone.campaign.brandId;
    if (userId !== creatorId && userId !== brandId) {
      throw new NotFoundException('Deliverable not found');
    }
    return { deliverable, creatorId, brandId };
  }

  /**
   * A note, optionally against a second of the piece.
   *
   * Either side may leave one. A brand asking for a change and a creator
   * answering "done, but the music is licensed for 30 days" are the same
   * conversation, and splitting them into two features would put half of it
   * somewhere the other person does not look.
   */
  async addComment(
    deliverableId: string,
    userId: string,
    input: { atSeconds: number | null; body: string },
  ) {
    await this.deliverableForParty(deliverableId, userId);
    const body = input.body.trim();
    if (!body) throw new BadRequestException('A note needs something in it.');

    const comment = await this.prisma.deliverableComment.create({
      data: { deliverableId, authorId: userId, atSeconds: input.atSeconds, body },
      include: { author: { select: { id: true, name: true, handle: true } } },
    });

    await this.audit.record({
      userId,
      action: 'deliverable.commented',
      resourceType: 'deliverable',
      resourceId: deliverableId,
      // The timestamp, not the note. Feedback is between the two parties.
      metadata: { commentId: comment.id, atSeconds: input.atSeconds },
    });

    return comment;
  }

  async comments(deliverableId: string, userId: string) {
    await this.deliverableForParty(deliverableId, userId);
    const rows = await this.prisma.deliverableComment.findMany({
      where: { deliverableId },
      include: {
        author: { select: { id: true, name: true, handle: true } },
        resolvedBy: { select: { id: true, name: true } },
      },
    });
    // Ordered for whoever has to act on them, not by when they were written.
    return orderForCreator(rows);
  }

  /**
   * Marking a note done, which either party may do.
   *
   * Not restricted to the author: a creator who has made the change is the
   * person who knows it is done, and making them wait for the brand to tick
   * it turns a checklist into a second round of messages.
   *
   * Never deleted. A resolved note still explains why v3 differs from v2, and
   * that record is the reason any of this is stored.
   */
  async resolveComment(commentId: string, userId: string, resolved: boolean) {
    const comment = await this.prisma.deliverableComment.findUnique({
      where: { id: commentId },
      select: { id: true, deliverableId: true, resolvedAt: true },
    });
    if (!comment) throw new NotFoundException('Note not found');
    await this.deliverableForParty(comment.deliverableId, userId);

    // Already in the state asked for: return it rather than moving the
    // timestamp, so two taps do not rewrite when it was done.
    if (resolved === (comment.resolvedAt !== null)) {
      return this.prisma.deliverableComment.findUnique({ where: { id: commentId } });
    }

    return this.prisma.deliverableComment.update({
      where: { id: commentId },
      data: resolved
        ? { resolvedAt: new Date(), resolvedById: userId }
        : { resolvedAt: null, resolvedById: null },
    });
  }

  /**
   * The brand approves, which is what makes the amount releasable.
   *
   * Deliberately separate from the release itself: approving says the work is
   * accepted, releasing moves the money. Keeping them apart means a brand can
   * approve without the escrow being funded yet, and the release still checks
   * the money independently.
   */
  async approve(id: string, brandId: string, ctx: ActorContext = {}) {
    const milestone = await this.load(id);
    this.assertBrand(milestone, brandId);
    this.assertTransition(milestone.status, MilestoneStatus.APPROVED);
    const updated = await this.move(
      id,
      brandId,
      MilestoneStatus.APPROVED,
      'milestone.approved',
      { approvedAt: new Date() },
      ctx,
    );
    const approvedVersionId = await this.recordVerdict(id, brandId, DeliverableStatus.APPROVED, '');

    /**
     * Approval is where work becomes content.
     *
     * Not submission — that is a proposal. Not a revision request — that
     * produced nothing. Only a yes creates something that exists in the world,
     * and everything downstream (publication, rights, outcome, portfolio,
     * renewal) hangs off this one row.
     *
     * A milestone approved with no file uploaded creates nothing, which is
     * correct: there is no content. And it never throws — the approval has
     * already happened and the creator has already been told; a failure here
     * must not undo that.
     */
    if (approvedVersionId && milestone.creatorId) {
      await this.content
        .createOnApproval({
          deliverableId: approvedVersionId,
          milestoneId: id,
          campaignId: milestone.campaignId,
          creatorId: milestone.creatorId,
          brandId,
          platform: milestone.campaign?.platforms?.[0] ?? null,
        })
        .catch((err) => {
          // Swallowed on purpose. The approval is committed and the creator has
          // been told; the content can be backfilled from the approved
          // deliverable, which is still there. Undoing an approval over a
          // bookkeeping failure would be the worse outcome by far.
          this.log.error(`Milestone ${id} approved, but recording its content failed: ${String(err)}`);
        });
    }

    if (milestone.creatorId) {
      await this.notifier.notify({
        userId: milestone.creatorId,
        key: `milestone.approved:${id}`,
        type: NotificationType.MILESTONE,
        title: 'Your work was approved',
        body: `"${milestone.title}" has been accepted. Payment is released against approved work.`,
        data: { milestoneId: id, campaignId: milestone.campaignId },
        automation: {
          trigger: 'milestone.approved',
          ownerId: milestone.creatorId,
          counterpartyId: milestone.campaign.brandId,
        },
      });

      /**
       * And the badges this approval may have earned.
       *
       * `checkAndAward` said it was "called after milestone completion, review
       * submission, etc." and was called from neither — only a referral
       * converting and the user tapping a button. Approved work is the thing
       * most of the catalogue counts, so a creator could finish ten campaigns
       * and be told 100% on a badge nobody had granted.
       *
       * Best-effort and after the approval is written: the work is approved
       * either way, and a badge is a consequence of that, never a condition.
       */
      try {
        await this.gamification.checkAndAward(milestone.creatorId);
      } catch (err) {
        this.log.warn(
          `Could not check badges for ${milestone.creatorId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    return updated;
  }

  /** The brand sends the work back, with a reason. */
  async requestRevision(id: string, brandId: string, notes: string, ctx: ActorContext = {}) {
    if (!notes?.trim()) {
      throw new BadRequestException('Say what needs changing — a revision without notes is not actionable');
    }
    const milestone = await this.load(id);
    this.assertBrand(milestone, brandId);
    this.assertTransition(milestone.status, MilestoneStatus.REVISION_REQUESTED);

    const updated = await this.move(
      id,
      brandId,
      MilestoneStatus.REVISION_REQUESTED,
      'milestone.revision_requested',
      { revisionNotes: notes.trim(), revisionCount: { increment: 1 } },
      ctx,
      { notes: notes.trim() },
    );
    await this.recordVerdict(id, brandId, DeliverableStatus.REVISION_REQUESTED, notes.trim());
    if (milestone.creatorId) {
      await this.notifier.notify({
        userId: milestone.creatorId,
        key: `milestone.revision:${id}:${milestone.revisionCount}`,
        type: NotificationType.MILESTONE,
        title: 'Changes requested',
        body: notes.trim().slice(0, 200),
        data: { milestoneId: id, campaignId: milestone.campaignId },
      });
    }
    return updated;
  }

  /*
   * `markPaid` was here.
   *
   * It set an APPROVED milestone to PAID and wrote the `milestone.paid` audit
   * row, and no route ever called it — the release does both, inside the
   * transaction that moves the money, which is the only place either belongs.
   * Left standing it was a second way to mark work paid that posts nothing to
   * the ledger: a milestone could read PAID with no money behind it, and the
   * method's own comment ("called after a release has actually moved the
   * money") was a rule nothing enforced.
   */

  // ── internals ───────────────────────────────────────────────────────────

  /**
   * Records the brand's verdict against the version it was actually about.
   *
   * `revisionNotes` lived on the milestone, so the third revision's notes
   * overwrote the second's and the history said only what the brand thought
   * last. A dispute has to be able to ask "what was said about version 2",
   * which needs the answer stored beside version 2.
   *
   * Scoped to the newest SUBMITTED version: a verdict lands on the work that
   * was under review, and re-approving cannot rewrite a version already judged.
   */
  private async recordVerdict(
    milestoneId: string,
    reviewerId: string,
    status: DeliverableStatus,
    comments: string,
  ) {
    const latest = await this.prisma.milestoneDeliverable.findFirst({
      where: { milestoneId, status: DeliverableStatus.SUBMITTED },
      orderBy: { version: 'desc' },
      select: { id: true },
    });
    // A milestone can be approved without any file having been uploaded —
    // nothing to stamp, and that is not an error.
    if (!latest) return null;
    await this.prisma.milestoneDeliverable.update({
      where: { id: latest.id },
      data: { status, reviewComments: comments, reviewedById: reviewerId, reviewedAt: new Date() },
    });
    // Returned so `approve` knows which version became the content.
    return latest.id;
  }

  private async load(id: string) {
    const milestone = await this.prisma.milestone.findUnique({
      where: { id },
      include: { campaign: { select: { id: true, brandId: true, platforms: true } } },
    });
    if (!milestone) throw new NotFoundException('Milestone not found');
    return milestone;
  }

  private assertBrand(milestone: { campaign: { brandId: string } }, userId: string) {
    if (milestone.campaign.brandId !== userId) {
      // Not a party at all → this does not exist, matching contracts and
      // disputes. A creator on the campaign gets the clearer 403 below.
      throw new ForbiddenException('Only the brand running this campaign can do that');
    }
  }

  private assertCreator(milestone: { creatorId: string | null }, userId: string) {
    if (milestone.creatorId !== userId) {
      throw new ForbiddenException('Only the creator this milestone is assigned to can do that');
    }
  }

  private assertTransition(from: MilestoneStatus, to: MilestoneStatus) {
    if (!canTransition(from, to)) {
      throw new BadRequestException(`A ${from} milestone cannot become ${to}`);
    }
  }

  private async move(
    id: string,
    userId: string,
    to: MilestoneStatus,
    action: string,
    extra: Record<string, unknown>,
    ctx: ActorContext,
    metadata?: Record<string, unknown>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.milestone.findUnique({ where: { id }, select: { status: true } });
      const updated = await tx.milestone.update({ where: { id }, data: { status: to, ...extra } });
      await this.audit.recordIn(tx, {
        userId,
        action,
        resourceType: 'milestone',
        resourceId: id,
        changes: { before: { status: before?.status }, after: { status: to } },
        ...(metadata && { metadata: metadata as never }),
        ...ctx,
      });
      return updated;
    });
  }
}
