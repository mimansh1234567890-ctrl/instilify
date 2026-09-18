import { createHmac, timingSafeEqual } from 'node:crypto';

import { rupeesToPaise } from '../payments/cashfree.provider';

/**
 * The Shopify boundary, as pure functions.
 *
 * Everything here takes bytes or a parsed body and returns a decision. Nothing
 * reaches a database, so the whole boundary is testable without a store — which
 * matters, because there is no store to test against and there will not be one
 * until somebody registers a shop against a public origin.
 *
 * Header names are from Shopify's own documentation rather than memory:
 * `X-Shopify-Topic`, `X-Shopify-Shop-Domain`, `X-Shopify-Hmac-SHA256`,
 * `X-Shopify-Webhook-Id`, `X-Shopify-Event-Id`, `X-Shopify-API-Version` and
 * `X-Shopify-Triggered-At`. The signature is a base64 HMAC-SHA256 taken over the
 * raw, unparsed body.
 */

export const SHOPIFY = 'shopify';

/** The topics this integration subscribes to, and nothing else. */
export const ORDER_PAID = 'orders/paid';
export const REFUND_CREATED = 'refunds/create';

/**
 * Whether these bytes were signed by this store's key.
 *
 * Fails closed on an absent secret. `timingSafeEqual` of two empty buffers is
 * `true`, so a shop row with an empty key would otherwise accept a delivery
 * carrying an empty signature — the same shape as the conversion key defect
 * this codebase already fixed once.
 */
export function signatureMatches(rawBody: Buffer, header: string | undefined, secret: string): boolean {
  if (!secret || !header) return false;

  const expected = Buffer.from(createHmac('sha256', secret).update(rawBody).digest('base64'));
  const given = Buffer.from(header);

  // Length first: `timingSafeEqual` throws on a mismatch, and a length tells an
  // attacker only what they already chose.
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** A decimal amount from a provider, in paise, or null if it is not one. */
export function money(value: unknown): bigint | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? rupeesToPaise(value) : null;
  }
  if (typeof value !== 'string') return null;

  // `rupeesToPaise` reaches `BigInt()`, which raises on anything that is not
  // digits. External input, so the shape is checked before it gets there.
  const text = value.trim();
  if (!/^-?\d{1,15}(\.\d{1,6})?$/.test(text)) return null;
  return rupeesToPaise(text);
}

export type ShopifyOrder = {
  /** Shopify's own id for the order. Becomes the conversion's `externalId`. */
  externalId: string;
  /** Subtotal after discounts, excluding shipping and tax. */
  revenueMinor: bigint;
  currency: string;
  /** Every discount code on the order, upper-cased. */
  codes: string[];
  occurredAt?: Date;
};

/**
 * What an `orders/paid` body is worth reading.
 *
 * Deliberately narrow. The payload carries the customer, their email, their
 * addresses, every line item and the full product catalogue entry for each —
 * none of which Instilify needs to decide what a creator earned, and all of
 * which would be somebody else's customer list sitting in this database.
 *
 * The amount is `current_subtotal_price`: after discounts, before shipping and
 * tax. A creator's commission should not be levied on the brand's delivery cost
 * or on money owed to a tax authority.
 */
export function readOrder(body: unknown): ShopifyOrder | null {
  if (typeof body !== 'object' || body === null) return null;
  const o = body as Record<string, unknown>;

  const id = o.id ?? o.admin_graphql_api_id;
  if (id == null || (typeof id !== 'string' && typeof id !== 'number')) return null;

  const revenueMinor = money(o.current_subtotal_price ?? o.subtotal_price ?? o.total_price);
  if (revenueMinor == null || revenueMinor < 0n) return null;

  const currency = typeof o.currency === 'string' ? o.currency.toUpperCase() : '';

  const raw = Array.isArray(o.discount_codes) ? o.discount_codes : [];
  const codes = raw
    .map((d) => (typeof d === 'object' && d !== null ? (d as { code?: unknown }).code : d))
    .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    .map((c) => c.trim().toUpperCase());

  const at = typeof o.processed_at === 'string' ? new Date(o.processed_at) : undefined;

  return {
    externalId: String(id),
    revenueMinor,
    currency,
    codes: [...new Set(codes)],
    occurredAt: at && !Number.isNaN(at.getTime()) ? at : undefined,
  };
}

export type ShopifyRefund = {
  /**
   * The provider's own id for this refund.
   *
   * Required, because refunds are now counted towards the order they reverse
   * and a thing that is counted has to be identifiable. A body without one is
   * not a `refunds/create` payload.
   */
  externalId: string;
  /** The order this reverses, which is the conversion's `externalId`. */
  orderExternalId: string;
  refundedMinor: bigint;
};

/**
 * A refund, reduced to the order it reverses and how much came back.
 *
 * The amount is summed from the refund's transactions rather than read from a
 * single field, because a refund can settle across more than one.
 */
export function readRefund(body: unknown): ShopifyRefund | null {
  if (typeof body !== 'object' || body === null) return null;
  const r = body as Record<string, unknown>;

  const orderId = r.order_id;
  if (orderId == null || (typeof orderId !== 'string' && typeof orderId !== 'number')) return null;

  const refundId = r.id;
  if (refundId == null || (typeof refundId !== 'string' && typeof refundId !== 'number')) return null;

  const txs = Array.isArray(r.transactions) ? r.transactions : [];
  let refunded = 0n;
  for (const t of txs) {
    if (typeof t !== 'object' || t === null) continue;
    const amount = money((t as { amount?: unknown }).amount);
    if (amount != null && amount > 0n) refunded += amount;
  }

  return {
    externalId: String(refundId),
    orderExternalId: String(orderId),
    refundedMinor: refunded,
  };
}
