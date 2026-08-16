import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  CancellationStatus,
  EscrowStatus,
  LedgerAccountType,
  LedgerDirection,
  NotificationType,
  Prisma,
  RefundStatus,
} from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../common/prisma.service';
import { fromMinor } from '../common/money';
import { LedgerService } from '../ledger/ledger.service';
import { DealNotifier } from '../notifications/deal-notifier.service';
import {
  PAYMENT_PROVIDER,
  ProviderUnknownError,
  type PaymentProvider,
} from '../payments/payment-provider.interface';
import { reconciles, splitOnCancellation } from './cancellation-math';

/**
 * Ending a funded deal by agreement.
 *
 * A funded deal had two endings: completion, or a dispute resolved by staff.
 * But most deals that fail are not disputes — they are fizzles. A creator who
 * cannot continue, a brand whose campaign direction changed, half the work done
 * and both sides content to settle there. Every one of those became either a
 * staff ticket or an escrow stuck forever, and neither is a product.
 *
 * The distinction this file exists to hold: **mutual cancellation needs both
 * parties to agree.** One party wanting an outcome the other has not accepted
 * is a dispute, and that path already exists. Nothing here can be done alone,
 * and nothing here can be done by a scheduler.
 */

type ActorContext = { ipAddress?: string | null; userAgent?: string | null };

/** The states an escrow can be cancelled out of: money held, deal still open. */
const CANCELLABLE = [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE] as const;

@Injectable()
export class CancellationsService {
  constructor(
    private prisma: PrismaService,
    private ledger: LedgerService,
    private audit: AuditService,
    private notifier: DealNotifier,
    @Inject(PAYMENT_PROVIDER) private payments: PaymentProvider,
  ) {}

  /**
   * One side proposes terms; nothing moves.
   *
   * A proposal is a sentence, not a transaction. The numbers are stated here so
   * the other party accepts something specific rather than "let us call it
   * off", and they are frozen from that moment — see `accept`.
   */
  async propose(
    escrowId: string,
    userId: string,
    input: { reason: string; proposedRelease?: number; proposedRefund?: number },
    ctx: ActorContext = {},
  ) {
    const escrow = await this.loadEscrow(escrowId, userId);

    if (!CANCELLABLE.includes(escrow.status as (typeof CANCELLABLE)[number])) {
      throw new BadRequestException(
        escrow.status === EscrowStatus.DISPUTED
          ? 'This deal is in dispute. Staff decide the outcome from here.'
          : escrow.status === EscrowStatus.PENDING_PAYMENT
            ? 'Nothing has been paid yet, so there is nothing to unwind'
            : 'This deal is already settled',
      );
    }

    /**
     * The split is computed, not accepted from the client.
     *
     * A proposal names a reason; the money follows from what has already been
     * released, which is a fact neither party gets to assert. The optional
     * inputs are checked *against* the computed figures rather than used — a
     * client sending a different number is a client that has drifted, and
     * silently normalising it would hide that.
     */
    const split = splitOnCancellation(escrow);
    if (!reconciles(escrow, split)) {
      throw new BadRequestException('This escrow does not reconcile; it cannot be cancelled safely');
    }
    if (input.proposedRelease !== undefined && BigInt(input.proposedRelease) !== split.creatorKeeps) {
      throw new BadRequestException(
        `The creator has already been paid ${fromMinor(split.creatorKeeps)} on this deal — that cannot be changed by a cancellation`,
      );
    }
    if (input.proposedRefund !== undefined && BigInt(input.proposedRefund) !== split.refundToBrand) {
      throw new BadRequestException(
        `The refundable balance is ${fromMinor(split.refundToBrand)}, not ${fromMinor(BigInt(input.proposedRefund))}`,
      );
    }

    const reason = input.reason?.trim();
    if (!reason) throw new BadRequestException('Say why — a cancellation with no reason is not a proposal');

    const proposal = await this.prisma.dealCancellation
      .create({
        data: {
          escrowId,
          initiatedById: userId,
          reason: reason.slice(0, 1000),
          type: 'mutual',
          proposedRelease: split.creatorKeeps,
          proposedRefund: split.refundToBrand,
        },
      })
      .catch((err) => {
        if (this.isDuplicate(err)) {
          throw new BadRequestException('There is already an open cancellation proposal on this deal');
        }
        throw err;
      });

    await this.audit.record({
      userId,
      action: 'cancellation.proposed',
      resourceType: 'escrow',
      resourceId: escrowId,
      metadata: {
        cancellationId: proposal.id,
        reason,
        release: split.creatorKeeps.toString(),
        refund: split.refundToBrand.toString(),
      },
      ...ctx,
    });

    const other = this.counterparty(escrow, userId);
    await this.notifier.notify({
      userId: other,
      key: `cancellation.proposed:${proposal.id}`,
      type: NotificationType.ESCROW,
      title: 'They want to end this deal',
      body: `${reason.slice(0, 140)} — ${fromMinor(split.refundToBrand)} would return to the brand and ${fromMinor(split.creatorKeeps)} stays with the creator. It needs your agreement.`,
      data: { escrowId, cancellationId: proposal.id },
    });

    return proposal;
  }

  /**
   * The other party agrees, and the money moves.
   *
   * Acceptance and execution are one step on purpose. A separate execute call
   * would be a window in which the terms could change between what was agreed
   * and what was paid, and the whole point of the proposal carrying figures is
   * that the person accepting knows exactly what they are accepting.
   */
  async accept(cancellationId: string, userId: string, ctx: ActorContext = {}) {
    const proposal = await this.loadProposal(cancellationId);

    if (proposal.initiatedById === userId) {
      throw new ForbiddenException('The other party has to agree to this, not you');
    }
    const escrow = await this.loadEscrow(proposal.escrowId, userId);
    if (!CANCELLABLE.includes(escrow.status as (typeof CANCELLABLE)[number])) {
      throw new BadRequestException('This deal is no longer in a state that can be cancelled');
    }

    /**
     * The terms are re-derived and checked against what was proposed.
     *
     * A release can land between proposal and acceptance, which changes the
     * arithmetic — and a person must never be held to figures that have since
     * moved. Refusing sends them back to a fresh proposal showing the truth.
     */
    const split = splitOnCancellation(escrow);
    if (!reconciles(escrow, split)) {
      throw new BadRequestException('This escrow does not reconcile; it cannot be cancelled safely');
    }
    if (split.creatorKeeps !== proposal.proposedRelease || split.refundToBrand !== proposal.proposedRefund) {
      throw new BadRequestException(
        'The deal changed since this was proposed — the amounts no longer match. Propose it again.',
      );
    }

    /**
     * Claim the escrow before anything leaves this process.
     *
     * The same conditional-update pattern releases already use: two acceptances
     * arriving together, only one changes a row, and the loser refuses. This is
     * what makes a double refund impossible rather than unlikely.
     */
    const claimed = await this.prisma.escrow.updateMany({
      where: { id: escrow.id, status: { in: [...CANCELLABLE] } },
      data: { status: EscrowStatus.CANCELLED },
    });
    if (claimed.count === 0) {
      throw new BadRequestException('This deal changed while the cancellation was being processed');
    }

    /**
     * The refund is recorded before it is requested.
     *
     * This is the whole of the P0-1 fix. The provider call is the only step
     * that leaves this process, and until this row existed there was nothing
     * anywhere saying it had been attempted — so when a *later* local step
     * failed, the catch below rolled the escrow back to FUNDED on the
     * assumption that "nothing moved", while a real refund was in flight. The
     * brand got their money, the escrow read as funded, and the platform would
     * happily release to a creator out of money it no longer held.
     *
     * REQUESTED means nothing has left yet. It is the only state from which a
     * rollback is safe, and after the provider call it is never REQUESTED
     * again.
     */
    let refund: { id: string } | null = null;
    if (split.refundToBrand > 0n) {
      if (!escrow.paymentIntentId) {
        await this.releaseClaim(escrow.id, escrow.status);
        throw new BadRequestException(
          'This escrow has no recorded payment to refund against, so the balance cannot be returned',
        );
      }
      refund = await this.prisma.refund.upsert({
        where: { idempotencyKey: `deal-cancel:${escrow.id}` },
        create: {
          escrowId: escrow.id,
          amount: split.refundToBrand,
          currency: escrow.currency,
          idempotencyKey: `deal-cancel:${escrow.id}`,
          reason: proposal.reason ?? 'Deal cancelled by agreement',
        },
        update: {},
        select: { id: true },
      });
    }

    try {
      /**
       * The provider first, because it is the only step that leaves.
       *
       * The brand's refund is **not** posted to the ledger here. `refund.succeeded`
       * does that when the provider confirms — the same separation of financial
       * intent from external settlement the payout path enforces. Posting it now
       * would double-count the moment a real webhook arrived.
       */
      if (refund && escrow.paymentIntentId) {
        try {
          const result = await this.payments.refund({
            providerRef: escrow.paymentIntentId,
            money: { amount: split.refundToBrand, currency: escrow.currency },
            idempotencyKey: `deal-cancel:${escrow.id}`,
          });
          /**
           * Accepted, not settled.
           *
           * PROCESSING is as far as an acknowledgement can take it. Only the
           * `refund.succeeded` webhook moves the ledger and only it writes
           * SUCCEEDED — the same discipline the payout path already follows,
           * where `TRANSFER_ACKNOWLEDGED` is deliberately not settlement.
           */
          await this.prisma.refund.update({
            where: { id: refund.id },
            data: { status: RefundStatus.PROCESSING, providerRef: result.providerRef },
          });
        } catch (err) {
          if (err instanceof ProviderUnknownError) {
            /**
             * We do not know, so we do not guess.
             *
             * The escrow stays CANCELLED. Rolling it back would put money that
             * may already be on its way to the brand back on the books as
             * spendable, which is the exact failure this whole change exists to
             * prevent. It becomes an operator's problem — visible on
             * `/ops/refunds/stuck` with the provider's own words attached —
             * rather than a silent inconsistency.
             */
            await this.prisma.refund.update({
              where: { id: refund.id },
              data: { status: RefundStatus.UNKNOWN, failureReason: err.message },
            });
            await this.audit.record({
              userId,
              action: 'refund.unknown',
              resourceType: 'refund',
              resourceId: refund.id,
              metadata: { escrowId: escrow.id, amount: split.refundToBrand.toString(), cause: err.message },
            });
            throw new ServiceUnavailableException(
              'The refund could not be confirmed with the payment provider. The deal is cancelled and the refund is being followed up — it has not been lost.',
            );
          }
          // A definitive refusal. Nothing moved, so this is safely retryable.
          await this.prisma.refund.update({
            where: { id: refund.id },
            data: {
              status: RefundStatus.FAILED,
              failureReason: err instanceof Error ? err.message : String(err),
            },
          });
          throw err;
        }
      }

      /**
       * The platform's share of the work that did happen.
       *
       * Internal money, so it posts here rather than waiting on anyone. Keyed to
       * the escrow, so a retry after a timeout cannot charge it twice. A deal
       * cancelled with nothing released earns nothing and posts nothing.
       */
      if (split.feeEarned > 0n) {
        const escrowAcct = await this.ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD });
        const feeAcct = await this.ledger.accountFor({ type: LedgerAccountType.PLATFORM_FEE });
        await this.ledger.post({
          idempotencyKey: `deal-cancel:${escrow.id}`,
          description: 'Platform fee earned on a cancelled deal',
          refType: 'escrow',
          refId: escrow.id,
          legs: [
            { accountId: escrowAcct, direction: LedgerDirection.DEBIT, amount: split.feeEarned },
            { accountId: feeAcct, direction: LedgerDirection.CREDIT, amount: split.feeEarned },
          ],
        });
      }
    } catch (err) {
      /**
       * The escrow goes back **only** when nothing can possibly have left.
       *
       * This used to roll back unconditionally, with a comment asserting
       * "nothing moved" — an assumption, not a fact. Once the provider has been
       * called, the only honest states are PROCESSING (accepted), FAILED
       * (definitively refused) or UNKNOWN, and the refund row records which. A
       * rollback is safe from exactly one of them: REQUESTED, meaning we never
       * got as far as asking.
       *
       * FAILED is also safe — a definitive 4xx means the provider rejected the
       * request outright — and putting the escrow back is what lets the two
       * parties fix whatever was wrong and cancel again.
       */
      const safeToRollBack =
        refund === null ||
        (await this.prisma.refund.count({
          where: { id: refund.id, status: { in: [RefundStatus.REQUESTED, RefundStatus.FAILED] } },
        })) > 0;

      if (safeToRollBack) {
        await this.releaseClaim(escrow.id, escrow.status);
      }
      throw err;
    }

    const settled = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.dealCancellation.update({
        where: { id: cancellationId },
        data: {
          status: CancellationStatus.ACCEPTED,
          acceptedById: userId,
          acceptedAt: new Date(),
        },
      });
      await tx.escrow.update({
        where: { id: escrow.id },
        data: { refundedAt: split.refundToBrand > 0n ? new Date() : undefined },
      });
      await this.audit.recordIn(tx, {
        userId,
        action: 'cancellation.executed',
        resourceType: 'escrow',
        resourceId: escrow.id,
        changes: { before: { status: escrow.status }, after: { status: EscrowStatus.CANCELLED } },
        metadata: {
          cancellationId,
          creatorKept: split.creatorKeeps.toString(),
          feeEarned: split.feeEarned.toString(),
          refundToBrand: split.refundToBrand.toString(),
        },
        ...ctx,
      });
      return updated;
    });

    for (const party of [escrow.brandId, escrow.creatorId]) {
      await this.notifier.notify({
        userId: party,
        key: `cancellation.executed:${cancellationId}:${party}`,
        type: NotificationType.ESCROW,
        title: 'This deal has been ended',
        body:
          split.refundToBrand > 0n
            ? `${fromMinor(split.refundToBrand)} is being returned to the brand. ${fromMinor(split.creatorKeeps)} stays with the creator for the work already approved.`
            : 'Everything that was held has already been paid out, so there is nothing to return.',
        data: { escrowId: escrow.id, campaignId: escrow.campaignId },
      });
    }

    return settled;
  }

  /** Refusing costs nothing and moves nothing. The deal carries on. */
  async reject(cancellationId: string, userId: string, ctx: ActorContext = {}) {
    const proposal = await this.loadProposal(cancellationId);
    if (proposal.initiatedById === userId) {
      throw new ForbiddenException('You proposed this — withdraw it rather than rejecting it');
    }
    await this.loadEscrow(proposal.escrowId, userId);

    const updated = await this.prisma.dealCancellation.updateMany({
      where: { id: cancellationId, status: CancellationStatus.PROPOSED },
      data: { status: CancellationStatus.DECLINED },
    });
    if (updated.count === 0) throw new BadRequestException('This proposal has already been answered');

    await this.audit.record({
      userId,
      action: 'cancellation.declined',
      resourceType: 'escrow',
      resourceId: proposal.escrowId,
      metadata: { cancellationId },
      ...ctx,
    });
    await this.notifier.notify({
      userId: proposal.initiatedById,
      key: `cancellation.declined:${cancellationId}`,
      type: NotificationType.ESCROW,
      title: 'They did not agree to end the deal',
      body: 'The deal is still on. If you cannot reach an agreement, you can raise a dispute.',
      data: { escrowId: proposal.escrowId, cancellationId },
    });
    return { id: cancellationId, status: CancellationStatus.DECLINED };
  }

  /** The proposer changes their mind before it is answered. */
  async withdraw(cancellationId: string, userId: string, ctx: ActorContext = {}) {
    const proposal = await this.loadProposal(cancellationId);
    if (proposal.initiatedById !== userId) {
      throw new ForbiddenException('Only the party who proposed this can withdraw it');
    }
    const updated = await this.prisma.dealCancellation.updateMany({
      where: { id: cancellationId, status: CancellationStatus.PROPOSED },
      data: { status: CancellationStatus.WITHDRAWN },
    });
    if (updated.count === 0) throw new BadRequestException('This proposal has already been answered');

    await this.audit.record({
      userId,
      action: 'cancellation.withdrawn',
      resourceType: 'escrow',
      resourceId: proposal.escrowId,
      metadata: { cancellationId },
      ...ctx,
    });
    return { id: cancellationId, status: CancellationStatus.WITHDRAWN };
  }

  /** What either party can see about ending this deal. */
  async forEscrow(escrowId: string, userId: string) {
    await this.loadEscrow(escrowId, userId);
    return this.prisma.dealCancellation.findMany({
      where: { escrowId },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ── internals ──────────────────────────────────────────────────────

  /**
   * Gives the escrow back, and only ever to the state it was claimed from.
   *
   * Scoped to CANCELLED so it can never overwrite a state something else has
   * since moved it to.
   */
  private async releaseClaim(escrowId: string, previous: EscrowStatus) {
    await this.prisma.escrow.updateMany({
      where: { id: escrowId, status: EscrowStatus.CANCELLED },
      data: { status: previous },
    });
  }

  private async loadEscrow(escrowId: string, userId: string) {
    const escrow = await this.prisma.escrow.findUnique({
      where: { id: escrowId },
      select: {
        id: true,
        status: true,
        amount: true,
        creatorAmount: true,
        platformFee: true,
        releasedAmount: true,
        currency: true,
        brandId: true,
        creatorId: true,
        campaignId: true,
        paymentIntentId: true,
      },
    });
    if (!escrow) throw new NotFoundException('Deal not found');
    // Same convention as contracts and disputes: a non-party is told it does
    // not exist rather than that they may not touch it.
    if (escrow.brandId !== userId && escrow.creatorId !== userId) {
      throw new NotFoundException('Deal not found');
    }
    return escrow;
  }

  private async loadProposal(id: string) {
    const proposal = await this.prisma.dealCancellation.findUnique({ where: { id } });
    if (!proposal) throw new NotFoundException('Cancellation not found');
    if (proposal.status !== CancellationStatus.PROPOSED) {
      throw new BadRequestException('This proposal has already been answered');
    }
    return proposal;
  }

  private counterparty(escrow: { brandId: string; creatorId: string }, userId: string) {
    return escrow.brandId === userId ? escrow.creatorId : escrow.brandId;
  }

  private isDuplicate(err: unknown): boolean {
    return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
  }
}
