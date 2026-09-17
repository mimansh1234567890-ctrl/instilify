import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ApplicationStatus, NotificationType, OfferStatus } from '@prisma/client';
import { rupees } from '../common/money';

import { AuditService } from '../audit/audit.service';
import { DealNotifier } from '../notifications/deal-notifier.service';
import { ScheduledTaskService } from '../scheduler/scheduled-task.service';
import { key } from '../scheduler/task-registry';
import { PrismaService } from '../common/prisma.service';
import { clampTake } from '../common/pagination';

/**
 * Negotiation, as objects rather than conversation.
 *
 * A creator used to name `proposedRate` and a brand could only accept it or
 * reject it. There was no counter-offer, so every real negotiation happened in
 * chat — where it was unstructured, bound nobody, and never reached the
 * contract or the escrow. The number the two sides agreed on and the number the
 * brand actually funded were unrelated values.
 *
 * An offer is a row with an author, an amount and a status. Either party may
 * open one and either may counter; countering supersedes what came before, so
 * there is always exactly one live offer and "what did we agree" has a single
 * answer. Accepting writes `agreedAmount` on the application, which is what the
 * escrow funds from.
 *
 * Amounts are paise.
 */

export type OfferTerms = {
  /** Paise. */
  amount: number;
  deliverables?: string;
  message?: string;
  deadline?: string;
  revisionLimit?: number;
  usageRights?: string;
  exclusivityDays?: number;
  /** ISO date. After this the offer lapses on its own. */
  expiresAt?: string;
};

export type ActorContext = { ipAddress?: string | null; userAgent?: string | null };

@Injectable()
export class OffersService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private notifier: DealNotifier,
    private tasks: ScheduledTaskService,
  ) {}

  /** The negotiation history, newest first. Parties only. */
  async findForApplication(applicationId: string, userId: string, cursor?: string, take?: number) {
    await this.loadApplication(applicationId, userId);
    return this.prisma.offer.findMany({
      where: { applicationId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: clampTake(take),
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      include: { proposedBy: { select: { id: true, name: true, handle: true, avatarUrl: true } } },
    });
  }

  /**
   * Opens an offer, or counters the live one.
   *
   * Countering is the same call: whatever was PENDING becomes COUNTERED in the
   * same transaction as the new row, so two live offers can never exist and
   * nobody can accept a superseded price.
   */
  async propose(applicationId: string, userId: string, terms: OfferTerms, ctx: ActorContext = {}) {
    if (!Number.isInteger(terms.amount) || terms.amount <= 0) {
      throw new BadRequestException('Offer must be a whole number of paise greater than zero');
    }

    // A deadline in the past is not a deadline; it is an offer that is dead on
    // arrival, and silently accepting one would make `expiresAt` meaningless.
    const expiresAt = terms.expiresAt ? new Date(terms.expiresAt) : null;
    if (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date())) {
      throw new BadRequestException('An offer cannot expire in the past');
    }

    const application = await this.loadApplication(applicationId, userId);
    if (application.agreedAmount !== null) {
      throw new BadRequestException('This application already has an agreed price');
    }
    if (
      application.status === ApplicationStatus.REJECTED ||
      application.status === ApplicationStatus.WITHDRAWN
    ) {
      throw new BadRequestException('This application is closed');
    }

    const created = await this.prisma.$transaction(async (tx) => {
      // Supersede the live offer. Conditional on PENDING so two simultaneous
      // counters cannot both leave an open offer behind.
      await tx.offer.updateMany({
        where: { applicationId, status: OfferStatus.PENDING },
        data: { status: OfferStatus.COUNTERED, respondedAt: new Date() },
      });

      const offer = await tx.offer.create({
        data: {
          applicationId,
          proposedById: userId,
          amount: BigInt(terms.amount),
          deliverables: terms.deliverables?.trim() ?? '',
          message: terms.message?.trim() ?? '',
          deadline: terms.deadline ? new Date(terms.deadline) : null,
          revisionLimit: terms.revisionLimit ?? null,
          usageRights: terms.usageRights?.trim() ?? '',
          exclusivityDays: terms.exclusivityDays ?? null,
          expiresAt: expiresAt,
          status: OfferStatus.PENDING,
        },
        include: { proposedBy: { select: { id: true, name: true, handle: true, avatarUrl: true } } },
      });

      /**
       * The application is now visibly under negotiation.
       *
       * NEGOTIATING is not settable by hand — it means an offer actually
       * exists, so it is written here, where one just did. Conditional on the
       * statuses that precede it so a live negotiation cannot drag an accepted
       * or rejected application backwards.
       */
      await tx.campaignApplication.updateMany({
        where: {
          id: applicationId,
          status: {
            in: [
              ApplicationStatus.PENDING,
              ApplicationStatus.VIEWED,
              ApplicationStatus.SHORTLISTED,
            ],
          },
        },
        data: { status: ApplicationStatus.NEGOTIATING },
      });

      await this.audit.recordIn(tx, {
        userId,
        action: 'offer.proposed',
        resourceType: 'offer',
        resourceId: offer.id,
        metadata: { applicationId, amount: offer.amount.toString() },
        ...ctx,
      });

      return offer;
    });

    // The other party is the one waiting on this.
    const other =
      application.creatorId === userId ? application.campaign.brandId : application.creatorId;
    await this.notifier.notify({
      userId: other,
      key: `offer.proposed:${created.id}`,
      type: NotificationType.APPLICATION,
      title: 'New offer',
      body: `${rupees(created.amount)} — open it to accept or counter.`,
      data: { offerId: created.id, applicationId },
    });

    /**
     * The deadline becomes real here.
     *
     * Scheduled at the boundary rather than swept for: a job that scans every
     * offer in the database on every tick is a job that gets slower as the
     * product succeeds. One offer with a deadline is one task, keyed to the
     * offer, so proposing twice cannot schedule twice.
     *
     * `lapseIfDue` on read still stands — this makes the deadline true even
     * when nobody opens the page, which is the whole point.
     */
    if (created.expiresAt) {
      await this.tasks.schedule({
        kind: 'offer-expiry',
        idempotencyKey: key.offerExpiry(created.id),
        runAt: created.expiresAt,
        payload: { id: created.id },
      });

      // An invitation whose only offer lapses has nothing left on the table.
      if (application.invitedById) {
        await this.tasks.schedule({
          kind: 'invitation-expiry',
          idempotencyKey: key.invitationExpiry(applicationId),
          // A minute later, so the offer has certainly been retired first.
          runAt: new Date(created.expiresAt.getTime() + 60_000),
          payload: { id: applicationId },
        });
      }
    }

    return created;
  }

  /**
   * Accepts the live offer.
   *
   * Only the party who did *not* make it — accepting your own offer would let
   * one side set the price unilaterally, which is the whole thing this replaces.
   * The accepted amount lands on the application as `agreedAmount`, and that is
   * the number the escrow is funded from.
   */
  async accept(offerId: string, userId: string, ctx: ActorContext = {}) {
    const offer = await this.loadOffer(offerId, userId);

    if (offer.status === OfferStatus.EXPIRED) {
      throw new BadRequestException('That offer has expired — ask for a fresh one');
    }
    if (offer.status !== OfferStatus.PENDING) {
      throw new BadRequestException('Only the current offer can be accepted');
    }
    if (offer.proposedById === userId) {
      throw new BadRequestException('You cannot accept your own offer — the other party has to');
    }

    const accepted = await this.prisma.$transaction(async (tx) => {
      // Conditional on still being PENDING: if it was countered or withdrawn
      // between the read and here, this claims nothing.
      const claimed = await tx.offer.updateMany({
        where: { id: offerId, status: OfferStatus.PENDING },
        data: { status: OfferStatus.ACCEPTED, respondedAt: new Date() },
      });
      if (claimed.count === 0) {
        throw new BadRequestException('That offer is no longer open');
      }

      /**
       * Accepting an offer accepts the creator onto the campaign.
       *
       * This wrote only `agreedAmount`, which was survivable until funding
       * started requiring an ACCEPTED application — after that, agreeing a
       * price and then trying to pay it returned a 400, and the brand had to
       * go and tap Accept somewhere else to unstick a deal both sides had
       * already agreed. Two steps for one decision, and the second one
       * invisible.
       *
       * Written conditionally, and the slot claim goes with it: a campaign
       * with one place left must not be able to accept two creators because
       * they each happened to accept an offer.
       */
      /**
       * The place is claimed by whoever moves the application to ACCEPTED,
       * decided here rather than from the row read before the transaction.
       *
       * `offer.application.status` comes from `loadOffer`, which ran outside
       * this transaction. Two offers can be PENDING on one application at the
       * same time — nothing in the database forbids it, and two simultaneous
       * counters produce it, because the `updateMany` that supersedes the live
       * offer cannot see a sibling created by a transaction that has not
       * committed. Accepting both then had each read a not-yet-ACCEPTED
       * application and each take a place, so one creator consumed two of them
       * on a campaign that may only have had one.
       *
       * Moving the status transition into a conditional update makes exactly
       * one acceptance the one that claims: `count` is 1 for the first and 0
       * for any other, whatever the read said.
       *
       * Re-accepting after a renegotiation is still allowed and still must not
       * take a second place — that is the same `count === 0` branch, which is
       * why this does not refuse it.
       */
      const claimedPlace = await tx.campaignApplication.updateMany({
        where: { id: offer.applicationId, status: { not: ApplicationStatus.ACCEPTED } },
        data: { status: ApplicationStatus.ACCEPTED },
      });

      if (claimedPlace.count === 1) {
        const place = await tx.campaign.updateMany({
          where: {
            id: offer.application.campaignId,
            acceptedCount: { lt: offer.application.campaign.maxCreators },
          },
          data: { acceptedCount: { increment: 1 } },
        });
        if (place.count === 0) {
          throw new BadRequestException('This campaign has no places left');
        }
      }

      // The agreed price follows the offer that was accepted, on the first
      // acceptance and on a renegotiated one alike.
      const application = await tx.campaignApplication.update({
        where: { id: offer.applicationId },
        data: { agreedAmount: offer.amount },
      });

      await this.audit.recordIn(tx, {
        userId,
        action: 'offer.accepted',
        resourceType: 'offer',
        resourceId: offerId,
        metadata: { applicationId: offer.applicationId, agreedAmount: offer.amount.toString() },
        ...ctx,
      });

      return { ...application, acceptedOfferId: offerId };
    });

    // The other side proposed it and has been waiting on an answer.
    await this.notifier.notify({
      userId: offer.proposedById,
      key: `offer.accepted:${offerId}`,
      type: NotificationType.APPLICATION,
      title: 'Your offer was accepted',
      body: `${rupees(offer.amount)} is the agreed price. The escrow has to be funded at exactly that before work starts.`,
      data: { offerId, applicationId: offer.applicationId },
      // Whoever proposed the offer is the one whose rules run on it.
      automation: {
        trigger: 'offer.accepted',
        ownerId: offer.proposedById,
        // Whoever accepted is the other side of this deal.
        counterpartyId: userId,
      },
    });

    return accepted;
  }

  /** Declines the live offer without countering it. */
  async reject(offerId: string, userId: string, ctx: ActorContext = {}) {
    const offer = await this.loadOffer(offerId, userId);
    if (offer.status !== OfferStatus.PENDING) {
      throw new BadRequestException('Only the current offer can be rejected');
    }
    if (offer.proposedById === userId) {
      throw new BadRequestException('Withdraw your own offer rather than rejecting it');
    }
    const rejected = await this.move(offerId, userId, OfferStatus.REJECTED, 'offer.rejected', ctx);

    /**
     * The proposer is waiting on an answer, and "no" is an answer.
     *
     * `offer.proposed` and `offer.accepted` both announced themselves; the two
     * ways an offer ends badly announced nothing, so the side that made it sat
     * on a pending offer that had already been decided.
     */
    await this.notifier.notify({
      userId: offer.proposedById,
      key: `offer.rejected:${offerId}`,
      type: NotificationType.APPLICATION,
      title: 'Your offer was turned down',
      body: `${rupees(offer.amount)} was not accepted. You can propose a different price on the same application.`,
      data: { offerId, applicationId: offer.applicationId },
    });

    return rejected;
  }

  /** The author takes their own offer back. */
  async withdraw(offerId: string, userId: string, ctx: ActorContext = {}) {
    const offer = await this.loadOffer(offerId, userId);
    if (offer.status !== OfferStatus.PENDING) {
      throw new BadRequestException('Only the current offer can be withdrawn');
    }
    if (offer.proposedById !== userId) {
      throw new ForbiddenException('Only the party that made this offer can withdraw it');
    }
    const withdrawn = await this.move(offerId, userId, OfferStatus.WITHDRAWN, 'offer.withdrawn', ctx);

    /**
     * The other side may have been about to accept, or already treating the
     * price as settled. Withdrawing in silence leaves them working against a
     * number that no longer stands.
     */
    const other = await this.notifier.counterpartyOf(offer.application.campaignId, userId);
    if (other) {
      await this.notifier.notify({
        userId: other,
        key: `offer.withdrawn:${offerId}`,
        type: NotificationType.APPLICATION,
        title: 'An offer was withdrawn',
        body: `${rupees(offer.amount)} is no longer on the table. Nothing was agreed, so nothing is owed either way.`,
        data: { offerId, applicationId: offer.applicationId },
      });
    }

    return withdrawn;
  }

  // ── internals ───────────────────────────────────────────────────────────

  /** Either party to the application, and nobody else. */
  private async loadApplication(applicationId: string, userId: string) {
    const application = await this.prisma.campaignApplication.findUnique({
      where: { id: applicationId },
      include: { campaign: { select: { brandId: true } } },
    });
    // Same convention as contracts and disputes: a non-party is told it does
    // not exist rather than that they may not touch it.
    if (!application) throw new NotFoundException('Application not found');
    if (application.creatorId !== userId && application.campaign.brandId !== userId) {
      throw new NotFoundException('Application not found');
    }
    return application;
  }

  private async loadOffer(offerId: string, userId: string) {
    const offer = await this.prisma.offer.findUnique({
      where: { id: offerId },
      // The campaign comes along because accepting claims one of its places.
      include: {
        application: {
          select: {
            campaignId: true,
            status: true,
            campaign: { select: { maxCreators: true } },
          },
        },
      },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    await this.loadApplication(offer.applicationId, userId);
    return this.lapseIfDue(offer);
  }

  /**
   * Retires an offer that has run past its deadline.
   *
   * Done on read rather than by a scheduler: there is no job runner in this
   * application, and an offer whose expiry only takes effect when some
   * background process happens to run is an offer that can still be accepted
   * after it lapsed. Checking at the point of use means the deadline is true
   * the moment it passes, and the row is corrected as a side effect.
   *
   * The write is conditional on PENDING, so it cannot overwrite a real
   * decision that landed in the same instant.
   */
  /**
   * The scheduler's entry point to the rule above.
   *
   * Deliberately a thin wrapper rather than a second implementation: expiry is
   * one rule, written once, and `lapseIfDue` is still the only thing that knows
   * it. Reading an offer keeps working exactly as before — the scheduler simply
   * means the deadline is now true even when nobody opens the page.
   */
  async expireIfDue(offerId: string): Promise<'expired' | 'unchanged' | 'missing'> {
    const offer = await this.prisma.offer.findUnique({
      where: { id: offerId },
      select: { id: true, status: true, expiresAt: true },
    });
    if (!offer) return 'missing';
    const before = offer.status;
    const after = await this.lapseIfDue(offer);
    return after.status !== before ? 'expired' : 'unchanged';
  }

  private async lapseIfDue<T extends { id: string; status: OfferStatus; expiresAt: Date | null }>(
    offer: T,
  ): Promise<T> {
    if (offer.status !== OfferStatus.PENDING || !offer.expiresAt || offer.expiresAt > new Date()) {
      return offer;
    }
    await this.prisma.offer.updateMany({
      where: { id: offer.id, status: OfferStatus.PENDING },
      data: { status: OfferStatus.EXPIRED, respondedAt: new Date() },
    });
    return { ...offer, status: OfferStatus.EXPIRED };
  }

  private async move(offerId: string, userId: string, to: OfferStatus, action: string, ctx: ActorContext) {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.offer.update({
        where: { id: offerId },
        data: { status: to, respondedAt: new Date() },
      });
      await this.audit.recordIn(tx, {
        userId,
        action,
        resourceType: 'offer',
        resourceId: offerId,
        ...ctx,
      });
      return updated;
    });
  }
}
