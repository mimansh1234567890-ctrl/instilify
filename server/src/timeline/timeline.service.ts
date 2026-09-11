import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../common/prisma.service';

/**
 * One deal, as a single story.
 *
 * Every step of a deal already writes an audit row — applications, offers,
 * contracts, escrow, milestones, disputes, reviews. What was missing was
 * anywhere to read them *together*: the history existed but was scattered
 * across six resource types, so nobody could answer "what actually happened on
 * this campaign" without querying each one.
 *
 * This is a read model over `AuditLog` and nothing else. It stores no state and
 * writes nothing, which matters: a timeline with its own table would be a
 * second version of the truth, free to drift from the events it claims to
 * describe. Here it cannot drift, because there is only one copy.
 *
 * Access is decided the same way as everywhere else — the two parties to the
 * campaign see it, anyone else is told it does not exist.
 */

/** Audit actions that belong to a deal's story, in the order they occur. */
const DEAL_ACTIONS = [
  'application.created',
  'application.viewed',
  'application.invited',
  'application.invitation_expired',
  'application.shortlisted',
  'application.accepted',
  'application.rejected',
  'offer.proposed',
  'offer.accepted',
  'offer.rejected',
  'offer.withdrawn',
  'offer.expired',
  'contract.created',
  'contract.sent',
  'contract.updated',
  'contract.accepted',
  'contract.expired',
  /*
   * Back, and now written.
   *
   * It was removed because nothing could produce it: there is no DECLINED
   * status and a label for something that cannot happen is the same defect as a
   * screen calling a route that does not exist. `ContractsService.transition`
   * writes it when a contract ends out of PENDING_SIGNATURE — the status is
   * still TERMINATED, because the document is over either way, but the event
   * says it was never signed.
   */
  'contract.declined',
  'escrow.funding_started',
  'escrow.funded',
  'escrow.payment_failed',
  'milestone.assigned',
  'milestone.started',
  'milestone.submitted',
  'milestone.overdue',
  'milestone.revision_requested',
  'milestone.approved',
  'milestone.paid',
  'escrow.released',
  /*
   * The whole cancellation flow. Every one of these was already written against
   * the escrow's own id, so the rows existed and the timeline filtered them out
   * — a brand could propose cancelling a funded deal, the money could go back,
   * and the one page both parties read to see what happened said nothing at all.
   * A dispute is decided on this page.
   */
  'cancellation.proposed',
  'cancellation.declined',
  'cancellation.withdrawn',
  'cancellation.executed',
  'refund.settled',
  'refund.failed',
  'dispute.filed',
  'dispute.resolved',
  'dispute.withdrawn',
  'review.created',
  'review.responded',
  'campaign.completed',
  'campaign.closed',
] as const;

/** Human phrasing, so the timeline reads as events rather than log lines. */
const LABELS: Record<string, string> = {
  'application.created': 'Creator applied',
  'application.viewed': 'Brand viewed the application',
  'application.shortlisted': 'Creator shortlisted',
  'application.accepted': 'Application accepted',
  'application.rejected': 'Application rejected',
  'application.invited': 'Creator invited',
  'application.invitation_expired': 'Invitation expired',
  'offer.proposed': 'Offer made',
  'offer.accepted': 'Offer accepted',
  'offer.rejected': 'Offer rejected',
  'offer.withdrawn': 'Offer withdrawn',
  'offer.expired': 'Offer expired',
  'contract.created': 'Contract drafted',
  'contract.sent': 'Contract sent',
  'contract.accepted': 'Contract accepted',
  'contract.updated': 'Contract revised',
  'contract.expired': 'Contract expired',
  'contract.declined': 'Contract was not signed',
  'escrow.funding_started': 'Payment started',
  'escrow.funded': 'Escrow funded',
  'escrow.payment_failed': 'Payment failed',
  'milestone.assigned': 'Milestone assigned',
  'milestone.started': 'Work started',
  'milestone.submitted': 'Deliverable submitted',
  'milestone.overdue': 'Milestone date passed',
  'milestone.revision_requested': 'Revision requested',
  'milestone.approved': 'Work approved',
  'milestone.paid': 'Milestone paid',
  'escrow.released': 'Payment released',
  'cancellation.proposed': 'Cancellation proposed',
  'cancellation.declined': 'Cancellation declined',
  'cancellation.withdrawn': 'Cancellation withdrawn',
  'cancellation.executed': 'Deal cancelled',
  'refund.settled': 'Refund settled',
  'refund.failed': 'Refund failed',
  'dispute.filed': 'Dispute raised',
  'dispute.resolved': 'Dispute resolved',
  'dispute.withdrawn': 'Dispute withdrawn',
  'review.created': 'Review left',
  'review.responded': 'Review answered',
  'campaign.completed': 'Campaign completed',
  'campaign.closed': 'Campaign closed',
};

@Injectable()
export class TimelineService {
  constructor(private prisma: PrismaService) {}

  async forCampaign(campaignId: string, userId: string, take = 200) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true, brandId: true, title: true },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');

    const isBrand = campaign.brandId === userId;
    if (!isBrand) {
      const onIt = await this.prisma.campaignApplication.findFirst({
        where: { campaignId, creatorId: userId },
        select: { id: true },
      });
      if (!onIt) throw new NotFoundException('Campaign not found');
    }

    /**
     * The ids that make up this deal.
     *
     * Audit rows are keyed by the resource they happened to, not by campaign,
     * so the campaign's story has to be assembled from the ids belonging to
     * it. A creator sees only their own thread of it; a brand sees the whole
     * campaign.
     */
    const scope = isBrand ? {} : { creatorId: userId };
    const [applications, escrows, milestones, contracts] = await Promise.all([
      this.prisma.campaignApplication.findMany({
        where: { campaignId, ...scope },
        select: { id: true },
      }),
      this.prisma.escrow.findMany({ where: { campaignId, ...scope }, select: { id: true } }),
      this.prisma.milestone.findMany({ where: { campaignId, ...scope }, select: { id: true } }),
      this.prisma.contract.findMany({ where: { campaignId, ...scope }, select: { id: true } }),
    ]);

    // Reviews are keyed by their own id like everything else, and the deal is
    // not over until they exist — so they belong in the story.
    const reviews = await this.prisma.review.findMany({
      where: {
        campaignId,
        ...(isBrand ? {} : { OR: [{ reviewerId: userId }, { revieweeId: userId }] }),
      },
      select: { id: true },
    });

    const offers = applications.length
      ? await this.prisma.offer.findMany({
          where: { applicationId: { in: applications.map((a) => a.id) } },
          select: { id: true },
        })
      : [];

    const disputes = escrows.length
      ? await this.prisma.dispute.findMany({
          where: { escrowId: { in: escrows.map((e) => e.id) } },
          select: { id: true },
        })
      : [];

    /**
     * Refunds hang off the escrow, and their audit rows are keyed on the refund
     * rather than on the escrow — so registering `refund.settled` alone would
     * have changed nothing. Money coming back is part of the deal's story, and
     * `Refund.escrowId` is what puts it in this campaign rather than another.
     */
    const refunds = escrows.length
      ? await this.prisma.refund.findMany({
          where: { escrowId: { in: escrows.map((e) => e.id) } },
          select: { id: true },
        })
      : [];

    const ids = [
      campaignId,
      ...applications.map((a) => a.id),
      ...offers.map((o) => o.id),
      ...contracts.map((c) => c.id),
      ...escrows.map((e) => e.id),
      ...milestones.map((m) => m.id),
      ...disputes.map((d) => d.id),
      ...refunds.map((r) => r.id),
      ...reviews.map((r) => r.id),
    ];

    const rows = await this.prisma.auditLog.findMany({
      where: { resourceId: { in: ids }, action: { in: [...DEAL_ACTIONS] } },
      orderBy: { createdAt: 'asc' },
      take,
      include: { user: { select: { id: true, name: true, handle: true, avatarUrl: true } } },
    });

    return {
      campaignId,
      title: campaign.title,
      // A creator's view is genuinely narrower, not censored after the fact —
      // the ids above were scoped before the audit rows were read.
      scope: isBrand ? 'campaign' : 'your-deal',
      events: rows.map((r) => ({
        at: r.createdAt,
        action: r.action,
        label: LABELS[r.action] ?? r.action,
        actor: r.user,
        resourceType: r.resourceType,
        resourceId: r.resourceId,
        metadata: r.metadata,
      })),
    };
  }
}
