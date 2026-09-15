import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CancellationStatus,
  EscrowStatus,
  LedgerAccountType,
  LedgerDirection,
  NotificationType,
  Prisma,
} from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../common/prisma.service';
import { fromMinor, rupees } from '../common/money';
import { LedgerService } from '../ledger/ledger.service';
import { DealNotifier } from '../notifications/deal-notifier.service';
import { RefundUnknownError, RefundsService } from '../refunds/refunds.service';
import { reconciles, splitOnCancellation } from './cancellation-math';
import { deductionPeriodOf } from '../tax/withholding';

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
    private refunds: RefundsService,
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
      body: `${reason.slice(0, 140)} — ${rupees(split.refundToBrand)} would return to the brand and ${rupees(split.creatorKeeps)} stays with the creator. It needs your agreement.`,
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
      /*
       * `releasedAmount` as well as the status, because the split above was
       * computed from it.
       *
       * The check against `proposedRefund` catches a release that landed before
       * `loadEscrow`. It cannot catch one that lands after: this claim pinned
       * only the status, `PARTIAL_RELEASE` is cancellable, so a release
       * committing in that window matched anyway — and the refund that followed
       * was for the whole escrow while the creator kept what had just been
       * released. Both claims succeeded because each pinned the column the
       * other did not write.
       */
      where: {
        id: escrow.id,
        status: { in: [...CANCELLABLE] },
        releasedAmount: escrow.releasedAmount,
      },
      data: { status: EscrowStatus.CANCELLED },
    });
    if (claimed.count === 0) {
      throw new BadRequestException('This deal changed while the cancellation was being processed');
    }

    /**
     * The refund goes through the shared service, which records it durably
     * before the provider is called and never writes SUCCEEDED itself.
     *
     * This used to be inline here, and the dispute path had its own version
     * with no durable row at all — the split that let a dispute refund leave
     * Cashfree with nothing on record to settle it against. One state machine
     * now, in `RefundsService`.
     */
    let refundId: string | null = null;
    if (split.refundToBrand > 0n) {
      try {
        const refund = await this.refunds.request({
          escrowId: escrow.id,
          providerRef: escrow.paymentIntentId,
          amount: split.refundToBrand,
          currency: escrow.currency,
          idempotencyKey: `deal-cancel:${escrow.id}`,
          reason: proposal.reason ?? 'Deal cancelled by agreement',
          actorId: userId,
        });
        refundId = refund.id;
      } catch (err) {
        /**
         * Ambiguity leaves the escrow cancelled.
         *
         * The money may already be travelling to the brand. Putting the escrow
         * back to FUNDED would present it as spendable and let the platform
         * release to a creator out of money it no longer holds.
         */
        if (err instanceof RefundUnknownError) throw err;
        // A definitive refusal, or a bad request: nothing left, so give the
        // deal back and let the two parties try again.
        await this.releaseClaim(escrow.id, escrow.status);
        throw err;
      }
    }

    try {
      /**
       * The three withholdings commit together, or not at all.
       *
       * They are one settlement, not three: the fee is Instilify's, the GST on
       * it and the s.194-O deduction are the government's, and a cancellation
       * that posted the fee and then failed on the tax would leave the escrow
       * rolled back to FUNDED with money already out of ESCROW_HELD and a
       * live deal on top of it. Each posting is idempotent on its own key, so
       * a retry converges either way -- but a transaction means there is
       * nothing to converge from.
       *
       * A deal cancelled with nothing released earns nothing, owes nothing and
       * posts nothing: all three legs are zero and this whole block is skipped.
       */
      if (split.feeEarned > 0n || split.gstEarned > 0n || split.tdsWithheld > 0n) {
        /**
         * The creator's PAN, read before the transaction opens.
         *
         * It is a read against an unrelated table and holding a transaction
         * open across it buys nothing. A PAN changed between here and the
         * commit would be a changed PAN on a deduction already decided, which
         * is the case `TdsRecord.panLast4` exists to freeze anyway.
         */
        const profile =
          split.tdsWithheld > 0n
            ? await this.prisma.taxProfile.findUnique({
                where: { userId: escrow.creatorId },
                select: { panLast4: true },
              })
            : null;

        await this.prisma.$transaction(async (tx) => {
          const escrowAcct = await this.ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD }, tx);

          /**
           * The platform's share of the work that did happen.
           *
           * Internal money, so it posts here rather than waiting on anyone.
           * Keyed to the escrow, so a retry after a timeout cannot charge it
           * twice.
           */
          if (split.feeEarned > 0n) {
            const feeAcct = await this.ledger.accountFor({ type: LedgerAccountType.PLATFORM_FEE }, tx);
            await this.ledger.post(
              {
                idempotencyKey: `deal-cancel:${escrow.id}`,
                description: 'Platform fee earned on a cancelled deal',
                refType: 'escrow',
                refId: escrow.id,
                legs: [
                  { accountId: escrowAcct, direction: LedgerDirection.DEBIT, amount: split.feeEarned },
                  { accountId: feeAcct, direction: LedgerDirection.CREDIT, amount: split.feeEarned },
                ],
              },
              tx,
            );
          }

          /**
           * GST on the commission that was actually earned.
           *
           * Owed whether or not the deal completed: the platform supplied a
           * taxable service for the part of the work it took a fee on. Without
           * this posting the amount stayed inside `refundToBrand` and went back
           * to the brand, leaving the company liable for GST it had refunded
           * away.
           *
           * Its own idempotency key, so the fee posting above keeps the key it
           * has always had and a cancellation that settled before this change
           * is not re-charged.
           */
          if (split.gstEarned > 0n) {
            const gstAcct = await this.ledger.accountFor({ type: LedgerAccountType.GST_PAYABLE }, tx);
            await this.ledger.post(
              {
                idempotencyKey: `deal-cancel-gst:${escrow.id}`,
                description: 'GST on commission earned on a cancelled deal',
                refType: 'escrow',
                refId: escrow.id,
                legs: [
                  { accountId: escrowAcct, direction: LedgerDirection.DEBIT, amount: split.gstEarned },
                  { accountId: gstAcct, direction: LedgerDirection.CREDIT, amount: split.gstEarned },
                ],
              },
              tx,
            );
          }

          /**
           * TDS on the gross that was actually credited to the creator.
           *
           * The creator was paid `releasedAmount`, which is already net of this
           * deduction, so the money has been taken from them either way.
           * Refunding it to the brand — which is what happened before — meant a
           * deduction made against a creator's PAN was handed to their
           * counterparty and never deposited: the creator cannot claim it, the
           * department is not paid, and the shortfall is the platform's with
           * interest.
           *
           * The liability and the return's copy of it commit in the same
           * transaction. A liability with no `TdsRecord` behind it is a number
           * nobody can file, and a record with no liability is a deduction the
           * books do not show.
           */
          if (split.tdsWithheld > 0n) {
            const tdsAcct = await this.ledger.accountFor({ type: LedgerAccountType.TDS_PAYABLE }, tx);
            await this.ledger.post(
              {
                idempotencyKey: `deal-cancel-tds:${escrow.id}`,
                description: 'TDS withheld under s.194-O on a cancelled deal',
                refType: 'escrow',
                refId: escrow.id,
                legs: [
                  { accountId: escrowAcct, direction: LedgerDirection.DEBIT, amount: split.tdsWithheld },
                  { accountId: tdsAcct, direction: LedgerDirection.CREDIT, amount: split.tdsWithheld },
                ],
              },
              tx,
            );

            /**
             * The gross this deduction was taken on.
             *
             * `escrow.amount` is the gross of the whole deal and only part of
             * it was credited, so the record carries the same proportion the
             * split used — otherwise the rate on it would not explain its own
             * amount.
             */
            const grossCredited =
              escrow.creatorAmount > 0n
                ? (escrow.amount * escrow.releasedAmount) / escrow.creatorAmount
                : 0n;

            // Anchored to when the escrow withheld, not to when it was
            // cancelled: the rate was chosen against a year-to-date measured on
            // `fundedAt`, so the deduction has to be filed on the same return.
            const period = deductionPeriodOf(escrow.fundedAt, new Date());

            // `TdsRecord.escrowId` is unique, and a cancelled escrow can never
            // also have been released, so there is exactly one row per escrow
            // either way. `skipDuplicates` makes a retry a no-op rather than a
            // constraint error, matching the release path.
            await tx.tdsRecord.createMany({
              data: [
                {
                  deducteeId: escrow.creatorId,
                  escrowId: escrow.id,
                  panLast4: profile?.panLast4 ?? null,
                  grossAmount: grossCredited,
                  rateBps: escrow.tdsBps,
                  tdsAmount: split.tdsWithheld,
                  currency: escrow.currency,
                  financialYear: period.financialYear,
                  quarter: period.quarter,
                },
              ],
              skipDuplicates: true,
            });
          }
        });
      }
    } catch (err) {
      /**
       * The escrow goes back **only** when nothing can possibly have left.
       *
       * This used to roll back unconditionally, with a comment asserting
       * "nothing moved" — an assumption, not a fact. `safeToUndo` answers it
       * from the refund's own recorded state instead of from hope.
       */
      if (await this.refunds.safeToUndo(refundId)) {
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
          gstEarned: split.gstEarned.toString(),
          tdsWithheld: split.tdsWithheld.toString(),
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

    /**
     * The other three outcomes announce themselves; this one did not.
     *
     * A proposal to end the deal sits with the other party as something to
     * answer. Taking it back in silence leaves them deciding on an offer that
     * is no longer there.
     */
    const escrow = await this.prisma.escrow.findUnique({
      where: { id: proposal.escrowId },
      select: { brandId: true, creatorId: true },
    });
    if (escrow) {
      await this.notifier.notify({
        userId: this.counterparty(escrow, userId),
        key: `cancellation.withdrawn:${cancellationId}`,
        type: NotificationType.ESCROW,
        title: 'They took back the request to end the deal',
        body: 'Nothing has changed — the deal is still on and the escrow is untouched.',
        data: { escrowId: proposal.escrowId, cancellationId },
      });
    }

    return { id: cancellationId, status: CancellationStatus.WITHDRAWN };
  }

  /** What either party can see about ending this deal. */
  async forEscrow(escrowId: string, userId: string) {
    await this.loadEscrow(escrowId, userId);

    const [cancellations, refunds] = await Promise.all([
      this.prisma.dealCancellation.findMany({
        where: { escrowId },
        orderBy: { createdAt: 'desc' },
      }),
      /**
       * A projection, not the row.
       *
       * `Refund` was readable by four services and none of them was
       * party-facing, so a brand waiting for their money could see only
       * `escrow.refundedAt` — settled, or not settled. Not settled covers a
       * refund progressing normally, one the provider definitively refused, and
       * one that timed out into UNKNOWN, and those are three different problems
       * with three different answers.
       *
       * The `select` is the security boundary and is deliberately narrow.
       * `providerRef` and `idempotencyKey` are Cashfree's plumbing and ours;
       * `failureReason` carries the provider's own error text, which is written
       * for an operator and can quote request detail. None of it helps a party
       * understand their own refund, and all of it is internal.
       */
      this.prisma.refund.findMany({
        where: { escrowId },
        orderBy: { requestedAt: 'desc' },
        select: {
          id: true,
          status: true,
          amount: true,
          currency: true,
          requestedAt: true,
          attemptedAt: true,
          settledAt: true,
        },
      }),
    ]);

    return { cancellations, refunds };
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
        // The two tax withholdings are part of `amount` and must be part of
        // the split. Selected here rather than defaulted in the maths so the
        // compiler refuses a caller that forgets them -- forgetting them is
        // precisely how both were being refunded to the brand.
        gstOnFee: true,
        tdsAmount: true,
        tdsBps: true,
        // When the withholding happened, which is the return it belongs on.
        fundedAt: true,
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
