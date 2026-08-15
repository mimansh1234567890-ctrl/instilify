import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, timingSafeEqual } from 'crypto';

import {
  ProviderNotConfiguredError,
  type IntentResult,
  type NormalisedEvent,
  type NormalisedEventType,
  type PaymentProvider,
  type TransferResult,
} from './payment-provider.interface';

/**
 * Cashfree — the India payment provider.
 *
 * Replaces Stripe, which could never have worked for this product: Stripe does
 * not support marketplace payouts from an Indian platform to Indian creators,
 * so the "money out" half of the loop was unreachable regardless of
 * credentials. Cashfree does both halves — Payment Gateway to collect, Payouts
 * to pay creators — which is why it is the provider the product needs.
 *
 * **Units.** This is the sharpest edge in the file. The ledger works in paise
 * (BigInt) everywhere. Cashfree's API works in *rupees as a decimal*. Stripe
 * took minor units, so the old adapter passed amounts straight through; doing
 * that here would divide or multiply every transaction by a hundred. The
 * conversion happens in this file and nowhere else, and it is done through
 * integer arithmetic and a string — never `Number(paise) / 100` on a value
 * that could lose precision.
 *
 * **Not yet verified against a sandbox.** The request shapes, endpoints and
 * signature scheme below are written to Cashfree's documented API, but no call
 * has been made with real credentials. Nothing here reports success it did not
 * observe; every method surfaces the provider's own response or throws. Treat
 * this as ready-to-test, not as tested — see docs/PAYMENTS.md.
 */

/**
 * Our idempotency key, as an identifier Cashfree will accept.
 *
 * Cashfree caps `order_id` at 45 characters and `transfer_id` at 40, and the
 * adapter used to meet that with `.slice()`. Our funding key is
 * `escrow-fund:<campaignId>:<creatorId>:<amount>` — 92 characters, of which the
 * first 45 are the prefix and part of the campaign id. **The creator and the
 * amount were being cut off entirely**, so two creators funded on the same
 * campaign produced the same `order_id`, and Cashfree deduplicates on it: the
 * second creator's payment would have collided with the first's.
 *
 * Hashing keeps the property that actually matters — the same funding attempt
 * always produces the same identifier, so a retry is the same order rather than
 * a second one — while fitting the limit. It also stops internal ids being
 * legible in the provider's dashboard, which they had no reason to be.
 *
 * Short keys are passed through unchanged so ids stay readable when they fit.
 */
export function providerRefFor(idempotencyKey: string, maxLength: number): string {
  const safe = idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (safe.length <= maxLength) return safe;
  // 32 hex characters of SHA-256. Truncated, but a collision needs 2^64 keys.
  const digest = createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 32);
  return `if_${digest}`;
}

/**
 * Cashfree requires a bare 10-digit Indian mobile number.
 *
 * The profile field does not enforce that, so a brand who typed their number
 * with a country code would have had every order rejected. Only an unambiguous
 * prefix is removed, and only when what is left is exactly ten digits;
 * anything else is sent as-is so Cashfree's own error explains the problem
 * rather than this function silently inventing a number.
 */
export function normalisePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return phone;
}

/** Cashfree's event names, mapped to ours. */
const EVENT_MAP: Record<string, NormalisedEventType> = {
  PAYMENT_SUCCESS_WEBHOOK: 'payment.succeeded',
  PAYMENT_FAILED_WEBHOOK: 'payment.failed',
  PAYMENT_USER_DROPPED_WEBHOOK: 'payment.failed',
  TRANSFER_SUCCESS: 'payout.paid',
  TRANSFER_FAILED: 'payout.failed',
  TRANSFER_REVERSED: 'payout.failed',
  REFUND_STATUS_WEBHOOK: 'refund.succeeded',
};

/**
 * Paise → the decimal rupee string Cashfree expects.
 *
 * Integer arithmetic on BigInt, then a string: 1_900_000n becomes "19000.00".
 * Going through a float would be the one bug this whole codebase has spent its
 * time removing.
 */
export function paiseToRupeeString(paise: bigint): string {
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const whole = abs / 100n;
  const fraction = abs % 100n;
  return `${negative ? '-' : ''}${whole}.${fraction.toString().padStart(2, '0')}`;
}

/** The inverse, for reading amounts back off a webhook. */
export function rupeesToPaise(value: string | number): bigint {
  const text = typeof value === 'number' ? value.toFixed(2) : value.trim();
  const negative = text.startsWith('-');
  const [whole, fraction = ''] = text.replace('-', '').split('.');
  const paise = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2) || '0');
  return negative ? -paise : paise;
}

@Injectable()
export class CashfreeProvider implements PaymentProvider {
  readonly name = 'cashfree';

  constructor(private config: ConfigService) {}

  isConfigured(): boolean {
    return !!this.config.get<string>('CASHFREE_CLIENT_ID') && !!this.config.get<string>('CASHFREE_CLIENT_SECRET');
  }

  private credentials(): { id: string; secret: string } {
    const id = this.config.get<string>('CASHFREE_CLIENT_ID');
    const secret = this.config.get<string>('CASHFREE_CLIENT_SECRET');
    if (!id || !secret) throw new ProviderNotConfiguredError(this.name);
    return { id, secret };
  }

  /** Sandbox unless explicitly told otherwise, so a misconfigured server cannot move real money. */
  private pgBase(): string {
    return this.config.get<string>('CASHFREE_ENV') === 'production'
      ? 'https://api.cashfree.com/pg'
      : 'https://sandbox.cashfree.com/pg';
  }

  /**
   * Payouts V2, which is not on the host V1 used.
   *
   * `payout-gamma.cashfree.com` and `payout-api.cashfree.com` are the **V1**
   * hosts. This adapter sends a V2 body (`beneficiary_details`,
   * `beneficiary_instrument_details`) under a V2 `x-api-version` — to a V1
   * host. Every payout call would have failed on the first real attempt, and
   * the mismatch is invisible without credentials because the host is never
   * reached.
   *
   * V2 lives under the same domain as the gateway:
   * <https://www.cashfree.com/docs/api-reference/payouts/v2/beneficiary-v2/create-beneficiary-v2>
   */
  private payoutBase(): string {
    return this.config.get<string>('CASHFREE_ENV') === 'production'
      ? 'https://api.cashfree.com/payout'
      : 'https://sandbox.cashfree.com/payout';
  }

  private async call<T>(url: string, init: { method: string; body?: unknown; headers?: Record<string, string> }): Promise<T> {
    const { id, secret } = this.credentials();
    const res = await fetch(url, {
      method: init.method,
      headers: {
        'Content-Type': 'application/json',
        'x-client-id': id,
        'x-client-secret': secret,
        'x-api-version': this.config.get<string>('CASHFREE_API_VERSION') ?? '2023-08-01',
        ...init.headers,
      },
      ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
    });

    const text = await res.text();
    if (!res.ok) {
      // Surface the provider's own message. Swallowing it and returning a
      // generic failure is how an integration problem becomes unexplainable.
      throw new Error(`Cashfree ${init.method} ${url} failed (${res.status}): ${text.slice(0, 500)}`);
    }
    return (text ? JSON.parse(text) : {}) as T;
  }

  /**
   * Money in: a brand funding an escrow.
   *
   * `order_id` is the idempotency key, which is what makes a retry safe —
   * Cashfree rejects a duplicate order id rather than charging twice. The
   * returned `payment_session_id` is what the client SDK opens, and takes the
   * place of Stripe's client secret.
   */
  async createIntent(params: {
    money: { amount: bigint; currency: string };
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<IntentResult> {
    // Cashfree requires customer details on the order. They come through
    // metadata because the caller knows who is paying; a missing phone is a
    // real integration error, not something to paper over with a placeholder.
    const customerId = params.metadata.userId;
    const customerPhone = params.metadata.customerPhone;
    if (!customerId || !customerPhone) {
      throw new Error(
        'Cashfree requires customer_id and customer_phone on an order; pass userId and customerPhone in metadata',
      );
    }

    const body = {
      // Deterministic, so a retry is the same order rather than a second one.
      order_id: providerRefFor(params.idempotencyKey, 45),
      order_amount: Number(paiseToRupeeString(params.money.amount)),
      order_currency: params.money.currency.toUpperCase(),
      customer_details: {
        customer_id: customerId,
        customer_phone: normalisePhone(customerPhone),
        ...(params.metadata.customerEmail && { customer_email: params.metadata.customerEmail }),
      },
      order_meta: {
        ...(this.config.get<string>('CASHFREE_RETURN_URL') && {
          return_url: this.config.get<string>('CASHFREE_RETURN_URL'),
        }),
      },
      order_tags: params.metadata,
    };

    const order = await this.call<{
      cf_order_id?: string | number;
      order_id: string;
      payment_session_id?: string;
      order_status?: string;
    }>(`${this.pgBase()}/orders`, { method: 'POST', body });

    return {
      providerRef: String(order.cf_order_id ?? order.order_id),
      // What the mobile SDK needs to open checkout.
      clientSecret: order.payment_session_id,
      status: order.order_status === 'PAID' ? 'succeeded' : 'processing',
    };
  }

  /**
   * Money out: paying a creator.
   *
   * Cashfree Payouts is a separate product from the gateway, with its own base
   * URL. `destinationAccountId` is the beneficiary id registered for that
   * creator — see CashfreePayoutsService for how one is created.
   */
  async createTransfer(params: {
    money: { amount: bigint; currency: string };
    destinationAccountId: string;
    description: string;
    idempotencyKey: string;
  }): Promise<TransferResult> {
    const body = {
      // Cashfree deduplicates on transfer_id, so a retry cannot pay twice.
      transfer_id: providerRefFor(params.idempotencyKey, 40),
      transfer_amount: Number(paiseToRupeeString(params.money.amount)),
      beneficiary_details: { beneficiary_id: params.destinationAccountId },
      transfer_remarks: params.description.slice(0, 70),
    };

    const transfer = await this.call<{ transfer_id?: string; cf_transfer_id?: string | number; status?: string }>(
      `${this.payoutBase()}/transfers`,
      { method: 'POST', body },
    );

    return {
      providerRef: String(transfer.cf_transfer_id ?? transfer.transfer_id ?? body.transfer_id),
      // Cashfree settles asynchronously; the webhook confirms it.
      /**
       * Cashfree has ten transfer statuses, not three.
       *
       * Only SUCCESS was read as paid and only FAILED as failed, so REJECTED,
       * MANUALLY_REJECTED and REVERSED — all terminal — were reported as
       * pending. The webhook is still the authority (TRANSFER_REVERSED already
       * maps to payout.failed), but a synchronous rejection should not be
       * described as in-flight while we wait for an event that settles it.
       */
      status:
        transfer.status === 'SUCCESS'
          ? 'paid'
          : ['FAILED', 'REJECTED', 'MANUALLY_REJECTED', 'REVERSED'].includes(transfer.status ?? '')
            ? 'failed'
            : 'pending',
    };
  }

  async refund(params: {
    providerRef: string;
    money?: { amount: bigint; currency: string };
    idempotencyKey: string;
  }): Promise<{ providerRef: string }> {
    if (!params.money) {
      throw new Error('Cashfree requires an explicit refund amount');
    }
    const refundId = providerRefFor(params.idempotencyKey, 40);
    const refund = await this.call<{ cf_refund_id?: string | number; refund_id?: string }>(
      `${this.pgBase()}/orders/${params.providerRef}/refunds`,
      {
        method: 'POST',
        body: {
          refund_id: refundId,
          refund_amount: Number(paiseToRupeeString(params.money.amount)),
          refund_note: 'Dispute resolution',
        },
      },
    );
    return { providerRef: String(refund.cf_refund_id ?? refund.refund_id ?? refundId) };
  }

  /**
   * Verifies the signature over the raw body.
   *
   * Cashfree signs `timestamp + rawBody` with the client secret, base64. The
   * timestamp is part of the signed payload, so replaying an old body with a
   * fresh timestamp fails — which is the property that matters.
   */
  verifyWebhook(rawBody: Buffer, signature: string, timestamp?: string): NormalisedEvent {
    const { secret } = this.credentials();
    if (!timestamp) throw new Error('Missing webhook timestamp');

    const expected = createHmac('sha256', secret)
      .update(timestamp + rawBody.toString('utf8'))
      .digest('base64');

    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    // Constant time: a plain === leaks the signature a character at a time.
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new Error('Invalid webhook signature');
    }

    const event = JSON.parse(rawBody.toString('utf8')) as {
      type?: string;
      data?: Record<string, any>;
      event_time?: string;
    };
    const type = EVENT_MAP[event.type ?? ''] ?? 'unknown';
    const data = event.data ?? {};
    const order = data.order ?? {};
    const payment = data.payment ?? {};
    const transfer = data.transfer ?? {};
    const refundData = data.refund ?? {};

    // Each event type carries its amount under a different key, and taking the
    // wrong one is how a partial refund moves the full charge.
    const rawAmount =
      type === 'refund.succeeded'
        ? refundData.refund_amount
        : type === 'payout.paid' || type === 'payout.failed'
          ? transfer.transfer_amount
          : (payment.payment_amount ?? order.order_amount);

    return {
      id: String(data.payment?.cf_payment_id ?? refundData.cf_refund_id ?? transfer.cf_transfer_id ?? event.event_time ?? ''),
      type,
      providerRef: String(order.order_id ?? transfer.transfer_id ?? refundData.refund_id ?? ''),
      money:
        rawAmount !== undefined && rawAmount !== null
          ? { amount: rupeesToPaise(rawAmount), currency: String(order.order_currency ?? 'INR').toUpperCase() }
          : undefined,
      // Set as order_tags when the order was created.
      metadata: (order.order_tags ?? {}) as Record<string, string>,
      raw: event,
    };
  }
}
