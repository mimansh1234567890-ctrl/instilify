import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, timingSafeEqual } from 'crypto';

import {
  ProviderNotConfiguredError,
  ProviderUnknownError,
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
/**
 * How long a provider call may take before the answer is "we do not know".
 *
 * Twenty seconds is comfortably above Cashfree's normal response time and well
 * below any sensible request budget. The number matters less than the fact that
 * there is one: an unbounded money call has no failure mode, only a hang.
 */
export const PROVIDER_TIMEOUT_MS = 20_000;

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

/** How stale a signed webhook may be before it is refused. */
const WEBHOOK_MAX_AGE_MS = 5 * 60 * 1000;

/**
 * The instant a webhook header names, in milliseconds, or null.
 *
 * Cashfree sends epoch seconds today. Epoch milliseconds and ISO-8601 are the
 * other two shapes a payment provider plausibly moves to, and reading all
 * three costs nothing. Anything else returns null so the caller can refuse:
 * an unreadable timestamp must never be the same as a fresh one.
 */
export function webhookTimestampMs(timestamp: string): number | null {
  const text = timestamp.trim();
  if (!text) return null;

  if (/^\d{1,14}$/.test(text)) {
    const n = Number(text);
    // Ten digits or fewer is seconds until the year 2286; more is milliseconds.
    return text.length <= 10 ? n * 1000 : n;
  }

  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Cashfree's event names, mapped to ours. */
const EVENT_MAP: Record<string, NormalisedEventType> = {
  PAYMENT_SUCCESS_WEBHOOK: 'payment.succeeded',
  PAYMENT_FAILED_WEBHOOK: 'payment.failed',
  PAYMENT_USER_DROPPED_WEBHOOK: 'payment.failed',
  TRANSFER_SUCCESS: 'payout.paid',
  TRANSFER_FAILED: 'payout.failed',
  TRANSFER_REVERSED: 'payout.failed',
  // Cashfree rejects a transfer with its own event, which was not mapped: a
  // rejection normalised to 'unknown', was IGNORED, and the creator's
  // reservation was never returned. Terminal, so it is a failure.
  TRANSFER_REJECTED: 'payout.failed',
  REFUND_STATUS_WEBHOOK: 'refund.succeeded',
};

/**
 * Payouts V2 puts transfer fields directly on `data`.
 *
 * The gateway nests (`data.order`, `data.payment`); Payouts does not — its
 * documented body is `{ "data": { "transfer_id": …, "cf_transfer_id": …,
 * "status": …, "status_code": … }, "type": "TRANSFER_SUCCESS" }`. This adapter
 * read `data.transfer`, which is never present, so every payout webhook
 * normalised to an empty `providerRef`, matched no withdrawal and returned
 * IGNORED — after the creator's balance had already been debited.
 *
 * <https://www.cashfree.com/docs/api-reference/payouts/v2/webhooks/webhooks-v2>
 */
/**
 * The key that decides whether a delivery has already been handled.
 *
 * It has to identify the **event**, and for a long time it identified the
 * **object**: `cf_transfer_id`, `cf_payment_id`, `cf_refund_id`. Those are
 * stable for the life of the thing they name, and the comment beside them
 * argued that made them right — "unique per transfer, so it is the right
 * idempotency key". Unique per transfer is the problem. Every event about one
 * transfer shared a key, `(provider, eventId)` is unique, and
 * `WebhookService.handle` returns `duplicate` for any row already PROCESSED or
 * IGNORED before `apply` is reached. So the second thing Cashfree said about
 * anything was thrown away:
 *
 *   - `TRANSFER_ACKNOWLEDGED` is in `PAYOUT_EVENTS` and not in `EVENT_MAP`, so
 *     it normalises to `unknown` and is recorded IGNORED. The `TRANSFER_SUCCESS`
 *     behind it was then a duplicate: the withdrawal stayed PENDING for ever,
 *     the creator's transaction stayed PENDING, and nobody was told the payout
 *     had landed — for a payout that had.
 *   - `TRANSFER_SUCCESS` then `TRANSFER_REVERSED` made `reverseSettledPayout`
 *     unreachable. The ledger said the money had left the creator and Cashfree
 *     had it back.
 *   - A refund reporting PENDING and then SUCCESS dropped the settlement, so
 *     `ESCROW_HELD` was never debited.
 *
 * Type, object and status together: a genuine redelivery is byte-identical in
 * all three and still deduplicates, while two different things said about one
 * object no longer collide. The status is what separates a refund's PENDING
 * from its SUCCESS, which share both the other two.
 */
function eventKey(rawType: string, objectId: unknown, status: unknown, rawBody: Buffer): string {
  if (objectId === undefined || objectId === null || objectId === '') {
    // Unidentifiable, so the body is its own identity — a redelivery hashes the
    // same, and two different unidentifiable events no longer share `''`.
    return `${rawType}:${createHash('sha256').update(rawBody).digest('hex').slice(0, 32)}`;
  }
  return `${rawType}:${String(objectId)}:${status == null ? '' : String(status)}`;
}

const PAYOUT_EVENTS = new Set([
  'TRANSFER_SUCCESS',
  'TRANSFER_FAILED',
  'TRANSFER_REVERSED',
  'TRANSFER_REJECTED',
  'TRANSFER_ACKNOWLEDGED',
]);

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

  /** The gateway and Payouts are versioned independently and do not accept each other's. */
  private pgVersion(): string {
    return this.config.get<string>('CASHFREE_API_VERSION') ?? '2023-08-01';
  }

  private payoutVersion(): string {
    return this.config.get<string>('CASHFREE_PAYOUT_API_VERSION') ?? '2024-01-01';
  }

  /**
   * `version` is a required argument rather than a default.
   *
   * It defaulted to the gateway's version, and `createTransfer` used this same
   * helper — so every payout request was sent to the Payouts host carrying the
   * *Payment Gateway* API version. Cashfree rejects that, so no creator could
   * ever have been paid. Beneficiary registration lives in its own service and
   * had the right version, which is exactly why the mismatch was easy to miss.
   *
   * Making it an argument means the next endpoint added here cannot inherit the
   * wrong one by omission.
   */
  private async call<T>(
    url: string,
    init: { method: string; version: string; body?: unknown; headers?: Record<string, string> },
  ): Promise<T> {
    const { id, secret } = this.credentials();

    /**
     * Bounded, and the boundary means something.
     *
     * This was a bare `fetch`, so a money call inherited undici's defaults —
     * roughly five minutes — and then failed with a network error that every
     * caller read as "the provider did nothing". That reading is the dangerous
     * one: a refund request that timed out may well have been accepted, and
     * treating it as a failure is what let a cancellation roll an escrow back
     * to spendable while real money was on its way to the brand.
     */
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), PROVIDER_TIMEOUT_MS);

    let res: Response;
    try {
      res = await fetch(url, {
        method: init.method,
        headers: {
          'Content-Type': 'application/json',
          'x-client-id': id,
          'x-client-secret': secret,
          'x-api-version': init.version,
          ...init.headers,
        },
        signal: abort.signal,
        ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
      });
    } catch (err) {
      /**
       * Nothing came back. The request may have arrived and been acted on.
       *
       * A timeout, a reset connection, DNS failure — none of them says the
       * provider did nothing, and the caller must not assume it. Callers that
       * move money catch this specifically and park the operation as UNKNOWN
       * for an operator, rather than reversing anything.
       */
      clearTimeout(timer);
      const cause = abort.signal.aborted ? `no response within ${PROVIDER_TIMEOUT_MS}ms` : String(err);
      throw new ProviderUnknownError(`Cashfree ${init.method} ${url}`, cause);
    }
    clearTimeout(timer);

    let text: string;
    try {
      text = await res.text();
    } catch (err) {
      // The status arrived but the body did not. Still ambiguous.
      throw new ProviderUnknownError(`Cashfree ${init.method} ${url}`, `body unreadable: ${String(err)}`);
    }

    if (!res.ok) {
      /**
       * 4xx is the provider's own verdict; 5xx is not a verdict at all.
       *
       * A 400 carries Cashfree's reason and means the request was rejected —
       * nothing moved, and retrying the same thing will fail the same way. A
       * 502 or a 503 says their side broke, which tells us nothing about
       * whether our request was processed first.
       */
      if (res.status >= 500 || res.status === 429) {
        throw new ProviderUnknownError(
          `Cashfree ${init.method} ${url}`,
          `HTTP ${res.status}: ${text.slice(0, 200)}`,
        );
      }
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
    }>(`${this.pgBase()}/orders`, { method: 'POST', version: this.pgVersion(), body });

    return {
      /**
       * The **merchant** order id, not `cf_order_id`.
       *
       * This preferred `cf_order_id`, and that value is stored as
       * `escrow.paymentIntentId` and later used as the `{order_id}` path
       * parameter when refunding. Cashfree's refund endpoint documents that
       * parameter as "the ID which uniquely identifies **your** order" — so
       * every dispute refund would have 404'd, and no brand share could ever
       * have been returned.
       *
       * It is also the id Cashfree echoes back as `order.order_id` on payment
       * webhooks, so storing it is what lets a webhook find its escrow when
       * `order_tags` are absent.
       */
      providerRef: String(order.order_id ?? order.cf_order_id),
      /** Cashfree's own id, kept for dashboard lookups. Never used in a URL. */
      providerId: order.cf_order_id != null ? String(order.cf_order_id) : undefined,
      // What the mobile SDK needs to open checkout.
      clientSecret: order.payment_session_id,
      status: order.order_status === 'PAID' ? 'succeeded' : 'processing',
    };
  }

  /** Cashfree caps `transfer_id` at 40 characters. */
  transferRefFor(idempotencyKey: string): string {
    return providerRefFor(idempotencyKey, 40);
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
      transfer_id: this.transferRefFor(params.idempotencyKey),
      transfer_amount: Number(paiseToRupeeString(params.money.amount)),
      beneficiary_details: { beneficiary_id: params.destinationAccountId },
      transfer_remarks: params.description.slice(0, 70),
    };

    const transfer = await this.call<{ transfer_id?: string; cf_transfer_id?: string | number; status?: string }>(
      `${this.payoutBase()}/transfers`,
      { method: 'POST', version: this.payoutVersion(), body },
    );

    return {
      /**
       * The **merchant** transfer id, for the same reason as orders above.
       *
       * This preferred `cf_transfer_id`, which is stored as
       * `withdrawal.providerTxId` — while the settlement webhook carries
       * `transfer_id`, the merchant one. Cashfree's own sample shows the two
       * differing ("123456" vs "JUNOB2018"), so the lookup could never match:
       * every payout would have stayed PENDING with the creator's balance
       * already debited.
       *
       * `body.transfer_id` rather than the response, so the id is the one we
       * sent even if the response shape surprises us.
       */
      providerRef: body.transfer_id,
      providerId: transfer.cf_transfer_id != null ? String(transfer.cf_transfer_id) : undefined,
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
        version: this.pgVersion(),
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

    /**
     * A signature that is valid forever is a replayable one.
     *
     * The timestamp is inside the signed payload, so it cannot be swapped — but
     * nothing stopped the *original* pair being replayed months later. A
     * WebhookEvent row makes that harmless once an event is PROCESSED, and
     * `handle` deliberately re-applies FAILED ones, so a captured body replayed
     * during a recovery window would be acted on again. Five minutes is
     * Cashfree's own retry cadence with room to spare.
     */
    const sentAt = webhookTimestampMs(timestamp);
    /*
     * A timestamp that cannot be read is refused, not waved through.
     *
     * This was `Number.isFinite(age) && age > MAX` — so anything `Number()`
     * could not parse became NaN, the condition was false, and the only
     * defence against replaying a captured delivery vanished. Nothing was
     * forgeable, because the signature still had to match; the danger was that
     * the day this header's format changed, replay protection would switch
     * itself off and no test would say so.
     *
     * `webhookTimestampMs` reads the two shapes a provider plausibly sends —
     * epoch and ISO-8601 — and returns null for anything else, which lands
     * here as a refusal an operator can see.
     */
    if (sentAt === null) {
      throw new Error(`Webhook timestamp is not a time this can read: ${timestamp.slice(0, 40)}`);
    }
    if (Math.abs(Date.now() - sentAt) > WEBHOOK_MAX_AGE_MS) {
      throw new Error('Webhook timestamp is too old');
    }

    /*
     * Signed over bytes, not over a re-encoded string.
     *
     * `rawBody.toString('utf8')` round-trips only while the body is valid
     * UTF-8; a stray byte becomes U+FFFD and the signature of a genuine
     * delivery stops matching. Two `update` calls hash exactly the timestamp
     * followed by exactly the bytes that arrived.
     */
    const expected = createHmac('sha256', secret)
      .update(timestamp, 'utf8')
      .update(rawBody)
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
    return this.normalise(event);
  }

  /**
   * Turns a Cashfree body into a normalised event, **without checking a
   * signature**.
   *
   * Split out of `verifyWebhook` so the two concerns are separate: that method
   * authenticates and then calls this one. Exposed for exactly one caller —
   * operations replaying a stored event that was already verified when it
   * arrived, where the raw bytes are gone and only the parsed body was kept.
   *
   * It must never be reachable from an unauthenticated path. The signature is
   * the entire access control on the webhook endpoint, and a public method that
   * skips it would be the hole that endpoint exists to close.
   */
  normalise(event: {
    type?: string;
    data?: Record<string, any>;
    event_time?: string;
  }): NormalisedEvent {
    const rawBody = Buffer.from(JSON.stringify(event));
    const rawType = event.type ?? '';
    const type = EVENT_MAP[rawType] ?? 'unknown';
    const data = event.data ?? {};

    // Payouts is flat, the gateway is nested. Branching on the event name is
    // the only way to read either correctly.
    if (PAYOUT_EVENTS.has(rawType)) {
      const amount = data.transfer_amount;
      return {
        /** See `eventKey`: the event, not the transfer it is about. */
        id: eventKey(rawType, data.cf_transfer_id ?? data.transfer_id, data.status, rawBody),
        type,
        // The merchant id, which is what `withdrawal.providerTxId` holds.
        providerRef: data.transfer_id != null ? String(data.transfer_id) : undefined,
        money:
          amount !== undefined && amount !== null
            ? { amount: rupeesToPaise(amount), currency: String(data.transfer_currency ?? 'INR').toUpperCase() }
            : undefined,
        metadata: {
          // Cashfree treats a transfer as settled only when the status is
          // SUCCESS *and* the status code is COMPLETED. Carried through rather
          // than acted on here, so the handler can decide and an operator can
          // see what the provider actually said.
          ...(data.status && { status: String(data.status) }),
          ...(data.status_code && { statusCode: String(data.status_code) }),
        },
        raw: event,
      };
    }

    const order = data.order ?? {};
    const payment = data.payment ?? {};
    const refundData = data.refund ?? {};

    // Each event type carries its amount under a different key, and taking the
    // wrong one is how a partial refund moves the full charge.
    const rawAmount =
      type === 'refund.succeeded' ? refundData.refund_amount : (payment.payment_amount ?? order.order_amount);

    return {
      /**
       * See `eventKey`: the event, not the payment, refund or order it is about.
       *
       * The status matters most here. `REFUND_STATUS_WEBHOOK` is one type and
       * one `cf_refund_id` for both the PENDING report and the SUCCESS behind
       * it, so without it the settlement was a duplicate of the notice and
       * `ESCROW_HELD` was never debited.
       */
      id: eventKey(
        rawType,
        payment.cf_payment_id ?? refundData.cf_refund_id ?? order.order_id,
        refundData.refund_status ?? payment.payment_status ?? order.order_status,
        rawBody,
      ),
      type,
      // The merchant order id — the same value stored as escrow.paymentIntentId.
      providerRef: String(order.order_id ?? refundData.refund_id ?? ''),
      money:
        rawAmount !== undefined && rawAmount !== null
          ? { amount: rupeesToPaise(rawAmount), currency: String(order.order_currency ?? 'INR').toUpperCase() }
          : undefined,
      /**
       * `order_tags` are best-effort: Cashfree's own samples show them as
       * `null`. The handler must be able to find the escrow without them, which
       * is what `providerRef` above is for.
       */
      metadata: (order.order_tags ?? {}) as Record<string, string>,
      /** Refund status, so a pending or failed refund is not booked as settled. */
      refundStatus: refundData.refund_status ? String(refundData.refund_status) : undefined,
      /** Our own refund id, echoed back — the link to the Refund row. */
      refundRef: refundData.refund_id ? String(refundData.refund_id) : undefined,
      raw: event,
    };
  }

  /**
   * A stored payload, re-read for an operations replay.
   *
   * Returns null rather than throwing on anything unrecognisable, because the
   * caller is a person looking at a list of failures and "this one cannot be
   * re-read" is a more useful answer than a stack trace.
   */
  normaliseStored(payload: unknown): NormalisedEvent | null {
    if (typeof payload !== 'object' || payload === null) return null;
    try {
      return this.normalise(payload as { type?: string; data?: Record<string, any> });
    } catch {
      return null;
    }
  }
}
