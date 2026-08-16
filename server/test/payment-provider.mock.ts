import { createHmac } from 'crypto';

import { paiseToRupeeString, providerRefFor } from '../src/payments/cashfree.provider';
import type {
  IntentResult,
  NormalisedEvent,
  PaymentProvider,
  TransferResult,
} from '../src/payments/payment-provider.interface';

/**
 * A payment provider that behaves like one, for tests.
 *
 * The e2e suite used a stub whose `verifyWebhook` threw, so the funding half of
 * the deal loop was verified by the test calling `ledger.post()` itself. That
 * proves the ledger works. It proves nothing about the path money actually
 * takes — signature verification, event normalisation, the webhook handler, the
 * escrow transition — none of which had ever run end to end.
 *
 * Two rules make this a stand-in rather than a shortcut:
 *
 * **It records what it was asked for.** A webhook is built from the order the
 * application created, not from figures the test makes up. So a test cannot
 * accidentally confirm a payment for an amount nobody requested — that has to
 * be done deliberately, by overriding, which is exactly what the mismatch tests
 * do.
 *
 * **It signs for real.** The payloads are Cashfree-shaped and signed with the
 * documented scheme, and the application verifies them with the real
 * `CashfreeProvider.verifyWebhook`. Nothing about the security boundary is
 * mocked; only the outbound HTTP call is. That is the part credentials are
 * needed for, and the part a sandbox would replace.
 *
 * What this does NOT prove: that Cashfree's real API accepts our request
 * shapes, or that their real webhooks look like these. Only a sandbox with
 * credentials can say that.
 */

/** The secret both sides use. Test-only; `setup-env.ts` sets the same value. */
export const MOCK_WEBHOOK_SECRET = 'e2e-cashfree-secret-not-for-production';

type RecordedOrder = {
  orderId: string;
  amount: bigint;
  currency: string;
  metadata: Record<string, string>;
};

export class MockPaymentProvider implements PaymentProvider {
  readonly name = 'cashfree';

  /** Every order the application asked for, keyed the way Cashfree keys them. */
  readonly orders = new Map<string, RecordedOrder>();
  readonly transfers: { transferId: string; amount: bigint }[] = [];

  isConfigured(): boolean {
    return true;
  }

  /**
   * The adapter's own function, not a copy of it.
   *
   * This used to re-implement the rule as sanitise-then-truncate, and the two
   * had drifted: the adapter *hashes* a key longer than the limit, because a
   * funding key is `escrow-fund:{campaign-uuid}:{creator-uuid}:{amount}` and
   * truncating it at 45 characters throws away everything that distinguishes
   * one attempt from another. The mock therefore merged two distinct orders
   * into one and reported the application's behaviour as broken when it was
   * the mock that was wrong. Calling the real function makes the two agree by
   * construction rather than by someone remembering to update both.
   */
  private orderIdFor(idempotencyKey: string): string {
    return providerRefFor(idempotencyKey, 45);
  }

  async createIntent(params: {
    money: { amount: bigint; currency: string };
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<IntentResult> {
    // Cashfree refuses an order without these, and the real adapter throws
    // before calling out. Keeping that here is the only reason a missing phone
    // is caught by a test rather than by the first live payment.
    if (!params.metadata.userId || !params.metadata.customerPhone) {
      throw new Error('Cashfree requires customer_id and customer_phone on an order');
    }

    const orderId = this.orderIdFor(params.idempotencyKey);
    // A repeated order id is the same order, which is what makes a retry safe.
    if (!this.orders.has(orderId)) {
      this.orders.set(orderId, {
        orderId,
        amount: params.money.amount,
        currency: params.money.currency,
        metadata: params.metadata,
      });
    }

    return {
      providerRef: orderId,
      clientSecret: `session_${orderId}`,
      // Never 'succeeded': an order is not a payment.
      status: 'processing',
    };
  }

  transferRefFor(idempotencyKey: string): string {
    return idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  }

  async createTransfer(params: {
    money: { amount: bigint; currency: string };
    idempotencyKey: string;
  }): Promise<TransferResult> {
    const transferId = this.transferRefFor(params.idempotencyKey);
    this.transfers.push({ transferId, amount: params.money.amount });
    return { providerRef: transferId, status: 'pending' };
  }

  /**
   * Refunds the application actually asked for.
   *
   * Recorded like orders and transfers are, so a test can build the settlement
   * webhook from what was requested rather than from what it hopes was
   * requested. `refund_id` is the deterministic id the real adapter derives
   * from the idempotency key — the same function, for the same reason the
   * order id uses it.
   */
  readonly refunds: RecordedRefund[] = [];

  async refund(params: {
    providerRef: string;
    money?: { amount: bigint; currency: string };
    idempotencyKey: string;
  }): Promise<{ providerRef: string }> {
    if (this.refundThrows) throw this.refundThrows;
    const refundId = providerRefFor(params.idempotencyKey, 40);
    const existing = this.refunds.find((r) => r.refundId === refundId);
    if (!existing) {
      this.refunds.push({
        refundId,
        orderId: params.providerRef,
        amount: params.money?.amount ?? 0n,
        currency: params.money?.currency ?? 'INR',
      });
    }
    return { providerRef: refundId };
  }

  /** Set by a test that needs the provider to fail, or to answer ambiguously. */
  refundThrows: unknown = null;

  /** The refund the application requested for one order. */
  refundForOrder(orderId: string): RecordedRefund | undefined {
    return this.refunds.find((r) => r.orderId === orderId);
  }

  /**
   * Never called in the e2e flow.
   *
   * The webhook controller depends on the concrete `CashfreeProvider`, so the
   * real verification runs against these payloads. That is deliberate: the
   * signature check is the authentication for an unauthenticated,
   * money-moving endpoint, and mocking it would remove the only thing worth
   * testing about it.
   */
  verifyWebhook(): NormalisedEvent {
    throw new Error('The real CashfreeProvider verifies these payloads; use signWebhook()');
  }

  /** The order the application created for this escrow, or undefined. */
  orderForEscrow(escrowId: string): RecordedOrder | undefined {
    return [...this.orders.values()].find((o) => o.metadata.escrowId === escrowId);
  }

  reset(): void {
    this.orders.clear();
    this.transfers.length = 0;
    this.refunds.length = 0;
    this.refundThrows = null;
  }
}

type Overrides = {
  /** Paise. Defaults to what the order was created for. */
  amount?: bigint;
  currency?: string;
  /** Cashfree's payment id, which is the event's idempotency key. */
  paymentId?: string;
  /** Replaces order_tags wholesale, for testing an unknown escrow. */
  metadata?: Record<string, string>;
};

/** A refund the application asked the provider to make. */
export type RecordedRefund = {
  refundId: string;
  orderId: string;
  amount: bigint;
  currency: string;
};

/**
 * A Cashfree refund webhook for a refund the application actually requested.
 *
 * `REFUND_STATUS_WEBHOOK` is the single event type Cashfree uses for every
 * refund outcome, which is why `refund_status` is carried explicitly: booking a
 * pending or failed refund as settled once moved money that never left.
 *
 * `refund_id` is the id the application generated and sent, which is what links
 * the event back to the one `Refund` row that asked for it. `order_id` is the
 * fallback link, through the escrow.
 */
export function refundWebhook(
  refund: RecordedRefund,
  status: 'SUCCESS' | 'PENDING' | 'FAILED' = 'SUCCESS',
  over: { amount?: bigint; currency?: string; eventId?: string; orderId?: string } = {},
): Record<string, unknown> {
  const amount = over.amount ?? refund.amount;
  return {
    type: 'REFUND_STATUS_WEBHOOK',
    event_time: new Date().toISOString(),
    data: {
      order: {
        order_id: over.orderId ?? refund.orderId,
        order_amount: Number(paiseToRupeeString(amount)),
        order_currency: over.currency ?? refund.currency,
      },
      refund: {
        cf_refund_id: over.eventId ?? `cfrfnd_${refund.refundId}_${status}`,
        refund_id: refund.refundId,
        refund_amount: Number(paiseToRupeeString(amount)),
        refund_status: status,
      },
    },
  };
}

/**
 * A Cashfree payment webhook for an order the application actually created.
 *
 * The amount and tags come from the recorded order, so a success webhook says
 * what the application asked to be paid. Overrides exist for the tests that
 * need a payload deliberately at odds with it.
 */
export function paymentWebhook(
  order: RecordedOrder,
  outcome: 'success' | 'failed',
  over: Overrides = {},
): Record<string, unknown> {
  const amount = over.amount ?? order.amount;
  return {
    type: outcome === 'success' ? 'PAYMENT_SUCCESS_WEBHOOK' : 'PAYMENT_FAILED_WEBHOOK',
    event_time: new Date().toISOString(),
    data: {
      order: {
        order_id: order.orderId,
        order_amount: Number(paiseToRupeeString(amount)),
        order_currency: over.currency ?? order.currency,
        order_tags: over.metadata ?? order.metadata,
      },
      payment: {
        /**
         * Per attempt, not per order — because that is how Cashfree issues it.
         *
         * A declined card and a later successful one are two payments on the
         * same order with two `cf_payment_id`s. Deriving it from the order
         * alone gave both the same event id, so the success was discarded as a
         * redelivery of the failure and the escrow stayed unfunded. That is a
         * routine sequence for a real brand, and the mock was hiding it.
         *
         * A genuine redelivery is the same outcome for the same order and
         * still produces the same id, which is what the dedup tests rely on.
         */
        cf_payment_id: over.paymentId ?? `cfpay_${order.orderId}_${outcome}`,
        payment_amount: Number(paiseToRupeeString(amount)),
        payment_status: outcome === 'success' ? 'SUCCESS' : 'FAILED',
      },
    },
  };
}

/**
 * A Cashfree payout webhook for a transfer the application actually requested.
 *
 * **Flat under `data`, as Payouts V2 actually sends it.** This used to nest the
 * fields under `data.transfer`, mirroring what the adapter read — so the mock
 * and the bug agreed with each other and eleven e2e assertions passed against a
 * shape Cashfree never sends. A stand-in built from the code it is testing
 * proves only that the code is self-consistent; this one is now built from the
 * published sample.
 *
 * <https://www.cashfree.com/docs/api-reference/payouts/v2/webhooks/webhooks-v2>
 */
export function transferWebhook(
  transfer: { transferId: string; amount: bigint },
  outcome: 'success' | 'failed' | 'rejected',
  over: { amount?: bigint; eventId?: string; statusCode?: string } = {},
): Record<string, unknown> {
  const amount = over.amount ?? transfer.amount;
  const type =
    outcome === 'success'
      ? 'TRANSFER_SUCCESS'
      : outcome === 'rejected'
        ? 'TRANSFER_REJECTED'
        : 'TRANSFER_FAILED';
  return {
    type,
    event_time: new Date().toISOString(),
    data: {
      transfer_id: transfer.transferId,
      cf_transfer_id: over.eventId ?? `cftr_${transfer.transferId}`,
      transfer_amount: Number(paiseToRupeeString(amount)),
      transfer_currency: 'INR',
      status: outcome === 'success' ? 'SUCCESS' : outcome === 'rejected' ? 'REJECTED' : 'FAILED',
      status_code: over.statusCode ?? (outcome === 'success' ? 'SENT_TO_BENEFICIARY' : 'FAILED'),
    },
  };
}

/**
 * Signs a payload the way Cashfree does: HMAC-SHA256 over `timestamp + rawBody`,
 * base64.
 *
 * Returns the exact bytes to send, because the signature is over those bytes.
 * Re-serialising the object on the way out — which `supertest.send(object)`
 * would do — can reorder keys and invalidate a signature that was correct.
 */
export function signWebhook(
  payload: unknown,
  secret: string = MOCK_WEBHOOK_SECRET,
  timestamp: string = String(Date.now()),
): { body: string; signature: string; timestamp: string } {
  const body = JSON.stringify(payload);
  const signature = createHmac('sha256', secret).update(timestamp + body).digest('base64');
  return { body, signature, timestamp };
}
