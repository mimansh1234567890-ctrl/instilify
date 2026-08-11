import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ApplicationStatus, OfferStatus } from '@prisma/client';

import { AuditService } from '../audit/audit.service';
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
};

export type ActorContext = { ipAddress?: string | null; userAgent?: string | null };

@Injectable()
export class OffersService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  /** The negotiation history, newest first. Parties only. */
  async findForApplication(applicationId: string, userId: string, cursor?: string, take?: number) {
    await this.loadApplication(applicationId, userId);
    return this.prisma.offer.findMany({
      where: { applicationId },
      orderBy: { createdAt: 'desc' },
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

    return this.prisma.$transaction(async (tx) => {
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
          status: OfferStatus.PENDING,
        },
        include: { proposedBy: { select: { id: true, name: true, handle: true, avatarUrl: true } } },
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

    if (offer.status !== OfferStatus.PENDING) {
      throw new BadRequestException('Only the current offer can be accepted');
    }
    if (offer.proposedById === userId) {
      throw new BadRequestException('You cannot accept your own offer — the other party has to');
    }

    return this.prisma.$transaction(async (tx) => {
      // Conditional on still being PENDING: if it was countered or withdrawn
      // between the read and here, this claims nothing.
      const claimed = await tx.offer.updateMany({
        where: { id: offerId, status: OfferStatus.PENDING },
        data: { status: OfferStatus.ACCEPTED, respondedAt: new Date() },
      });
      if (claimed.count === 0) {
        throw new BadRequestException('That offer is no longer open');
      }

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
    return this.move(offerId, userId, OfferStatus.REJECTED, 'offer.rejected', ctx);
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
    return this.move(offerId, userId, OfferStatus.WITHDRAWN, 'offer.withdrawn', ctx);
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
    const offer = await this.prisma.offer.findUnique({ where: { id: offerId } });
    if (!offer) throw new NotFoundException('Offer not found');
    await this.loadApplication(offer.applicationId, userId);
    return offer;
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
