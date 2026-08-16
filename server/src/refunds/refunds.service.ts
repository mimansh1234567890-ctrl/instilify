import { BadRequestException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { RefundStatus } from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../common/prisma.service';
import {
  PAYMENT_PROVIDER,
  ProviderUnknownError,
  type PaymentProvider,
} from '../payments/payment-provider.interface';

/**
 * Asking the provider to send a brand's money back.
 *
 * ── Why this is one service and not two code paths ─────────────────────
 *
 * Two places refund a brand: a cancellation agreed by both parties, and a
 * dispute staff resolve in the brand's favour. They had nothing in common but
 * the provider call, and the difference cost real money — cancellation was
 * given a durable `Refund` row and the dispute path was not, so after the
 * settlement webhook was hardened to require one, every dispute refunded to a
 * brand requested real money from Cashfree and then failed its own webhook
 * forever. The money left the provider and was never debited from ESCROW_HELD.
 *
 * There is one refund state machine now, and it lives here:
 *
 *     REQUESTED ──► PROCESSING ──► SUCCEEDED      (the webhook, and only it)
 *         │             │
 *         │             └──► UNKNOWN              (ambiguous; operator's call)
 *         └──► FAILED                             (definitive refusal; retryable)
 *
 * Two rules the callers do not get to bend:
 *
 *   1. The row is written **before** the provider is called. A refund that may
 *      have left must never be invisible.
 *   2. Nothing here ever writes SUCCEEDED. Acceptance is a queue
 *      acknowledgement; settlement arrives as a signed provider event, and the
 *      ledger moves there.
 */
@Injectable()
export class RefundsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    @Inject(PAYMENT_PROVIDER) private payments: PaymentProvider,
  ) {}

  /**
   * Records the intent, then asks.
   *
   * `idempotencyKey` is the caller's — `deal-cancel:{escrowId}` or
   * `dispute-refund:{disputeId}` — and it is what makes a retry the same
   * refund rather than a second one, in our database and at the provider
   * alike. The row is upserted on it, so a caller may retry freely.
   *
   * Throws on failure, deliberately. The caller has usually claimed some state
   * before getting here and needs to know whether it may put that state back;
   * `outcome` on the thrown error says which, and it is the only thing that
   * distinguishes "nothing moved" from "we cannot tell".
   */
  async request(params: {
    escrowId: string;
    /** The provider's charge reference — `escrow.paymentIntentId`. */
    providerRef: string | null;
    amount: bigint;
    currency: string;
    idempotencyKey: string;
    reason: string;
    /** Who is answerable for this, for the audit row. */
    actorId: string;
  }): Promise<{ id: string; status: RefundStatus }> {
    if (params.amount <= 0n) {
      throw new BadRequestException('A refund must be for a positive amount');
    }
    if (!params.providerRef) {
      throw new BadRequestException(
        'This escrow has no recorded payment to refund against, so the balance cannot be returned',
      );
    }

    /**
     * Durable first. This is the whole point of the service.
     *
     * Upserted rather than created, so a caller retrying after a definitive
     * failure reuses the same financial object — one refund per key, forever.
     */
    const refund = await this.prisma.refund.upsert({
      where: { idempotencyKey: params.idempotencyKey },
      create: {
        escrowId: params.escrowId,
        amount: params.amount,
        currency: params.currency,
        idempotencyKey: params.idempotencyKey,
        reason: params.reason,
      },
      update: {},
      select: { id: true, status: true, amount: true },
    });

    /**
     * Already settled, or already in flight.
     *
     * A caller retrying after an ambiguous answer must not fire a second
     * provider call — the provider deduplicates on the key, but we would still
     * overwrite a status that an operator may be working on.
     */
    if (refund.status === RefundStatus.SUCCEEDED || refund.status === RefundStatus.PROCESSING) {
      return { id: refund.id, status: refund.status };
    }
    if (refund.status === RefundStatus.UNKNOWN) {
      throw new ServiceUnavailableException(
        'A refund for this deal is already being followed up with the payment provider.',
      );
    }

    /**
     * The amount must not have changed under a retry.
     *
     * The key identifies the refund; if the caller now wants a different figure
     * it is a different refund and the key is wrong. Refusing is the only safe
     * answer — silently keeping the old amount would refund the wrong sum.
     */
    if (refund.amount !== params.amount) {
      throw new BadRequestException(
        `A refund for this deal was already recorded for a different amount (${refund.amount}); it cannot be changed`,
      );
    }

    try {
      const result = await this.payments.refund({
        providerRef: params.providerRef,
        money: { amount: params.amount, currency: params.currency },
        idempotencyKey: params.idempotencyKey,
      });

      /**
       * PROCESSING, never SUCCEEDED.
       *
       * The provider has taken the request. Whether the money reaches the
       * brand's card is a separate fact that arrives as a webhook, and that is
       * the only thing allowed to move the ledger.
       */
      await this.prisma.refund.update({
        where: { id: refund.id },
        data: { status: RefundStatus.PROCESSING, providerRef: result.providerRef },
      });
      return { id: refund.id, status: RefundStatus.PROCESSING };
    } catch (err) {
      if (err instanceof ProviderUnknownError) {
        /**
         * We do not know, so nothing is put back.
         *
         * A timeout does not say the provider did nothing. Marking this FAILED
         * would tell the caller it is safe to restore state, and the caller
         * would present money that may already be travelling to the brand as
         * available again.
         */
        await this.prisma.refund.update({
          where: { id: refund.id },
          data: { status: RefundStatus.UNKNOWN, failureReason: err.message },
        });
        await this.audit.record({
          userId: params.actorId,
          action: 'refund.unknown',
          resourceType: 'refund',
          resourceId: refund.id,
          metadata: {
            escrowId: params.escrowId,
            amount: params.amount.toString(),
            cause: err.message,
          },
        });
        throw new RefundUnknownError(refund.id, err.message);
      }

      // A definitive refusal: the provider's own verdict, nothing moved.
      const message = err instanceof Error ? err.message : String(err);
      await this.prisma.refund.update({
        where: { id: refund.id },
        data: { status: RefundStatus.FAILED, failureReason: message },
      });
      await this.audit.record({
        userId: params.actorId,
        action: 'refund.failed',
        resourceType: 'refund',
        resourceId: refund.id,
        metadata: { escrowId: params.escrowId, amount: params.amount.toString(), cause: message },
      });
      throw err;
    }
  }

  /**
   * Whether a caller may safely undo whatever it claimed.
   *
   * Exactly two states mean nothing can have left: the row was never taken past
   * REQUESTED, or the provider definitively refused. Anything else — PROCESSING,
   * UNKNOWN, SUCCEEDED — means money may be in motion and local state must stay
   * where it is.
   */
  async safeToUndo(refundId: string | null): Promise<boolean> {
    if (!refundId) return true;
    const count = await this.prisma.refund.count({
      where: { id: refundId, status: { in: [RefundStatus.REQUESTED, RefundStatus.FAILED] } },
    });
    return count > 0;
  }
}

/**
 * The provider did not answer, and the refund is now an operator's problem.
 *
 * A distinct type so a caller can turn it into a 503 with an honest message
 * rather than a 500 that reads as "it failed" — the one thing we do not know.
 */
export class RefundUnknownError extends ServiceUnavailableException {
  constructor(
    readonly refundId: string,
    readonly cause: string,
  ) {
    super(
      'The refund could not be confirmed with the payment provider. The deal is closed and the refund is being followed up — it has not been lost.',
    );
  }
}
