import { BadRequestException, Injectable, Logger } from '@nestjs/common';

import { AffiliateService } from '../affiliate/affiliate.service';
import { PrismaService } from '../common/prisma.service';
import { CommerceShopsService } from './commerce-shops.service';
import { ORDER_PAID, REFUND_CREATED, SHOPIFY, readOrder, readRefund, signatureMatches } from './shopify';

/** What a delivery did, in the vocabulary the payment webhooks already use. */
export type Outcome =
  | 'processed'
  | 'duplicate'
  | 'ignored'
  | 'ambiguous'
  | 'unattributed'
  | 'unsupported'
  /** The engine declined on business grounds. Terminal, and not a fault. */
  | 'refused';

export class UnverifiedDelivery extends Error {}

/**
 * Identity, and why the shop is in both of these.
 *
 * `WebhookEvent` is unique on `(provider, eventId)`, and the first version of
 * this used `provider: 'shopify'` for every store. Shopify does not coordinate
 * `X-Shopify-Webhook-Id` between merchants, so two unrelated stores can deliver
 * the same id — and the second one was answered `duplicate` and its sale
 * silently swallowed. A test of exactly that is what found it.
 *
 * The conversion's own identity moved into the schema instead of into a string:
 * `Conversion.shopId` plus `@@unique([shopId, externalId])` says "one order, one
 * conversion" where the database can enforce it, and leaves the merchant's own
 * order number readable rather than encoded.
 *
 * The shop id rather than its domain: a domain can be renamed and an identity
 * that moves is not one.
 */
const deliveryKey = (shopId: string, webhookId: string) => `${shopId}:${webhookId}`;

/**
 * And the sale, for the same reason and one more.
 *
 * `Conversion` already carried `@@unique([promoCodeId, externalId])` — written
 * for the API path, where the brand supplies the id and owns its uniqueness. An
 * order number is not that: it is unique only inside the store that issued it,
 * so one brand with two stores, both numbering from 1, had its second sale
 * refused as a repeat of the first.
 *
 * Qualifying the id with the shop makes that constraint true again. It does not
 * cover the other case — the same order arriving under a *different* code,
 * which opens a different deduplication scope — and that is what
 * `@@unique([shopId, externalId])` is for. Both are needed; neither is the
 * other.
 *
 * The merchant's own number stays in the conversion's metadata, so a brand
 * reconciling against their store has something to match on.
 */
const saleKey = (shopId: string, orderId: string) => `${shopId}:${orderId}`;

/**
 * Where an order becomes a commission.
 *
 * Almost nothing here is new. `AffiliateService.redeem` and `clawBack` are
 * ordinary service methods that already take a `brandId`, and every rule they
 * enforce — commission rate, per-creator override, attribution window, pool
 * ceiling, redemption limit, deduplication by `externalId` — was written and
 * tested before this file existed. What was missing was a caller that did not
 * require the brand to operate a backend.
 *
 * The order of operations is the safety property: identity, then signature,
 * then the idempotency claim, and only then anything that touches money.
 */
@Injectable()
export class CommerceWebhooksService {
  private readonly log = new Logger(CommerceWebhooksService.name);

  constructor(
    private prisma: PrismaService,
    private shops: CommerceShopsService,
    private affiliate: AffiliateService,
  ) {}

  async handleShopify(headers: {
    domain?: string;
    signature?: string;
    webhookId?: string;
    topic?: string;
  }, rawBody: Buffer): Promise<{ status: Outcome }> {
    const { domain, signature, webhookId, topic } = headers;

    /*
     * An unknown store and a bad signature answer identically.
     *
     * Whether a domain is connected here is not something an unauthenticated
     * caller may learn by watching which of two errors comes back.
     */
    const shop = domain ? await this.shops.forDelivery(SHOPIFY, domain) : null;
    if (!shop || !signatureMatches(rawBody, signature, shop.secret)) {
      throw new UnverifiedDelivery('This delivery could not be verified');
    }

    if (!webhookId) throw new UnverifiedDelivery('This delivery could not be verified');

    /*
     * The claim, before any effect.
     *
     * `WebhookEvent` was built for Cashfree and its `provider` has always been
     * a free string with a unique on (provider, eventId) — so a commerce
     * delivery needs no new deduplication table, only a different value in a
     * column that already exists. `X-Shopify-Webhook-Id` is documented as the
     * key for exactly this.
     */
    const claimed = await this.claim(deliveryKey(shop.id, webhookId), topic ?? '', rawBody);
    if (!claimed) return { status: 'duplicate' };

    let outcome: Outcome = 'unsupported';
    try {
      /*
       * A refusal is not a failure.
       *
       * `redeem` raises `BadRequestException` for conditions that are permanent
       * for this order — a paused or expired code, a sale outside the
       * attribution window, a campaign with no terms. Letting that reach the
       * controller answered 4xx, and Shopify reads any non-2xx as "not
       * delivered" and retries for two days over a sale that can never be
       * attributed.
       *
       * Recording it and answering normally stops the retries and keeps the
       * reason. Anything that is *not* a refusal still throws, because a real
       * fault is exactly what a retry is for.
       */
      try {
        if (topic === ORDER_PAID) outcome = await this.order(shop, rawBody);
        else if (topic === REFUND_CREATED) outcome = await this.refund(shop, rawBody);
      } catch (err) {
        if (!(err instanceof BadRequestException)) throw err;
        this.log.warn(`Delivery ${webhookId} refused: ${err.message}`);
        outcome = 'refused';
      }

      await this.settle(deliveryKey(shop.id, webhookId), outcome);
      await this.shops.sawDelivery(shop.id);
      return { status: outcome };
    } catch (err) {
      await this.settle(deliveryKey(shop.id, webhookId), 'failed', err);
      throw err;
    }
  }

  /** True if this delivery is ours to process; false if it has been seen. */
  private async claim(eventId: string, type: string, rawBody: Buffer): Promise<boolean> {
    const existing = await this.prisma.webhookEvent.findUnique({
      where: { provider_eventId: { provider: SHOPIFY, eventId } },
      select: { status: true },
    });

    /*
     * PROCESSED and IGNORED are finished; everything else is not.
     *
     * This read `status !== 'RECEIVED'`, which made FAILED terminal — so a
     * delivery that lost a database connection for a moment was answered
     * `duplicate` on every retry and the sale was never recorded. Silent, and
     * the money belonged to a creator.
     *
     * The Cashfree handler beside this has always treated only PROCESSED and
     * IGNORED as done, for exactly this reason: a provider's retry is the
     * recovery mechanism, and refusing it throws the recovery away.
     */
    if (existing && (existing.status === 'PROCESSED' || existing.status === 'IGNORED')) {
      return false;
    }

    if (!existing) {
      try {
        await this.prisma.webhookEvent.create({
          data: {
            provider: SHOPIFY,
            eventId,
            type,
            // Kept as evidence that it arrived, exactly as the Cashfree rows are.
            payload: JSON.parse(rawBody.toString('utf8')) as never,
          },
        });
      } catch (err) {
        /*
         * Two deliveries of the same event at once. The read above is a read,
         * so both see nothing and both insert; the unique index refuses the
         * second. Falling through is the same path a RECEIVED row takes, and
         * the work below is idempotent by `externalId` regardless.
         */
        if ((err as { code?: string })?.code !== 'P2002') throw err;
      }
    }
    return true;
  }

  private async settle(eventId: string, outcome: string, err?: unknown) {
    await this.prisma.webhookEvent.updateMany({
      // Not scoped to RECEIVED: a row this run reclaimed may have been FAILED.
      where: { provider: SHOPIFY, eventId, status: { in: ['RECEIVED', 'FAILED'] } },
      data: {
        status: outcome === 'failed' ? 'FAILED' : outcome === 'processed' ? 'PROCESSED' : 'IGNORED',
        processedAt: new Date(),
        error: err instanceof Error ? err.message.slice(0, 500) : undefined,
      },
    });
  }

  /**
   * An order, attributed by discount code and by nothing else.
   *
   * A code survives what a click does not: another device, a cleared cookie, an
   * ad blocker, a week between seeing the post and buying. `LinkClick` exists
   * but nothing carries a click identity into somebody else's checkout, so link
   * attribution needs a primitive this does not have yet.
   */
  private async order(
    shop: { id: string; brandId: string },
    rawBody: Buffer,
  ): Promise<Outcome> {
    const brandId = shop.brandId;
    const order = readOrder(this.parse(rawBody));
    if (!order) return 'ignored';

    /*
     * The engine is INR throughout — BigInt paise, an INR ledger, TDS and GST
     * withheld in rupees. Converting a foreign order at a rate nobody agreed
     * would be inventing money, so a non-INR order is recorded as arrived and
     * left alone.
     */
    if (order.currency && order.currency !== 'INR') return 'ignored';

    const ours = await this.prisma.promoCode.findMany({
      where: {
        code: { in: order.codes },
        campaign: { brandId },
      },
      select: { code: true },
    });

    if (ours.length === 0) return 'unattributed';

    /*
     * Two of our codes on one order is a question, not an answer.
     *
     * Splitting a commission between two creators on a guess is worse than
     * declining to guess, and picking the first is a guess wearing a rule. The
     * delivery is recorded so a brand can settle it deliberately.
     */
    if (ours.length > 1) {
      this.log.warn(
        `Order ${order.externalId} carries ${ours.length} codes for one brand; nothing credited`,
      );
      return 'ambiguous';
    }

    /*
     * The constraint decides, not the read.
     *
     * `@@unique([shopId, externalId])` is what makes one order one conversion
     * however many codes name it. A violation here means this sale is already
     * attributed — which is the answer, not a fault.
     */
    let outcome: Outcome = 'processed';
    try {
      await this.affiliate.redeem(ours[0].code, brandId, {
      externalId: saleKey(shop.id, order.externalId),
      shopId: shop.id,
      revenueMinor: order.revenueMinor,
      occurredAt: order.occurredAt,
      // The merchant's own number, kept readable so a brand reconciling against
      // their store has something to match on.
        metadata: { source: SHOPIFY, orderId: order.externalId },
      });
    } catch (err) {
      if ((err as { code?: string })?.code !== 'P2002') throw err;
      outcome = 'duplicate';
    }

    /*
     * Run on the duplicate path too, deliberately.
     *
     * If the clawback below fails once, this delivery is recorded FAILED and
     * retried — and on the retry `redeem` is a duplicate. Reconciling only
     * after a fresh redemption would mean the retry skipped the very thing it
     * was retrying for.
     */
    await this.settleAgainstRefunds(shop, brandId, order.externalId, order.revenueMinor, ours[0].code);

    return outcome;
  }

  /**
   * The refund that arrived before this order, if one did.
   *
   * Webhook topics are not ordered, and an `orders/paid` that hit a transient
   * fault is retried seconds later, so a `refunds/create` can reach us while
   * the sale is still in flight. `refund()` parks what it cannot attribute;
   * this is where it is read.
   *
   * Ordered so a failure is recoverable: the clawback happens first and the
   * row is removed only once the question has actually been answered. Deleting
   * first would mean a transient error lost the refund entirely, since the
   * retry would find nothing parked.
   */
  /**
   * Claws back when the refunds we know about reach the sale.
   *
   * Called from both sides, because either can be the last to arrive: a refund
   * that overtook its own order is read here when the order lands, and a refund
   * for a known order is checked here as it comes in.
   *
   * The comparison is against the SUM, which is the fix. Each refund used to be
   * weighed against the order alone, so a ₹5,000 order refunded as five ₹1,000
   * refunds was never "full" and the commission stood — a loophole a brand
   * could use on purpose by splitting a refund. Nothing about the reversal
   * changed; it is the same all-or-nothing clawback, triggered by the right
   * number.
   */
  private async settleAgainstRefunds(
    shop: { id: string },
    brandId: string,
    orderExternalId: string,
    revenueMinor: bigint,
    code: string,
  ): Promise<'reversed' | 'short' | 'none'> {
    const refunded = await this.refundedSoFar(shop.id, orderExternalId);
    if (refunded === 0n) return 'none';

    if (refunded < revenueMinor) {
      this.log.warn(
        `Order ${orderExternalId} is refunded ${refunded} of ${revenueMinor}; the commission stands until they reach it`,
      );
      return 'short';
    }

    try {
      await this.affiliate.clawBack(
        code,
        saleKey(shop.id, orderExternalId),
        brandId,
        'The order was refunded in full at the store',
      );
    } catch (err) {
      if (!(err instanceof BadRequestException)) throw err;
      /*
       * A permanent refusal — a commission already released, most likely, which
       * `clawBack` declines because recovering paid money is a refund and has
       * to go back through the escrow it came from. Retrying cannot change it.
       */
      this.log.warn(`Order ${orderExternalId} could not be clawed back: ${err.message}`);
    }
    return 'reversed';
  }

  /** Everything this store has told us it refunded against one order. */
  private async refundedSoFar(shopId: string, orderExternalId: string): Promise<bigint> {
    const rows = await this.prisma.commerceRefund.findMany({
      where: { shopId, orderExternalId },
      select: { amountPaise: true },
    });
    return rows.reduce((sum, r) => sum + r.amountPaise, 0n);
  }

  /**
   * Remembers one refund, once.
   *
   * Keyed on the provider's own refund id, so the same refund delivered under
   * three webhook ids is counted once while three different refunds against one
   * order are counted three times. The unique index decides that, not a read.
   */
  private async record(
    shopId: string,
    externalId: string,
    orderExternalId: string,
    amountPaise: bigint,
  ): Promise<void> {
    try {
      await this.prisma.commerceRefund.create({
        data: { shopId, externalId, orderExternalId, amountPaise },
      });
    } catch (err) {
      // P2002 means this refund is already counted, which is the answer.
      if ((err as { code?: string })?.code !== 'P2002') throw err;
    }
  }

  /**
   * Forgets refunds whose order was never attributed.
   *
   * Rows belonging to a real sale are kept: a refund arriving a year later has
   * to count against the ones before it, and that is the whole mechanism. What
   * can go are refunds on orders that carry no code of ours — indistinguishable
   * from one that overtook its order when it arrives, and certainly not coming
   * once the provider has stopped retrying.
   *
   * Reads a bounded batch rather than every old row, for the same reason the
   * integrity sweep does.
   */
  async purgeStale(olderThanDays = 30, batch = 500): Promise<number> {
    const before = new Date(Date.now() - olderThanDays * 86_400_000);

    const old = await this.prisma.commerceRefund.findMany({
      where: { seenAt: { lt: before } },
      select: { id: true, shopId: true, orderExternalId: true },
      orderBy: { seenAt: 'asc' },
      take: batch,
    });
    if (old.length === 0) return 0;

    const attributed = new Set(
      (
        await this.prisma.conversion.findMany({
          where: { externalId: { in: old.map((r) => saleKey(r.shopId, r.orderExternalId)) } },
          select: { externalId: true },
        })
      ).map((c) => c.externalId),
    );

    const removable = old
      .filter((r) => !attributed.has(saleKey(r.shopId, r.orderExternalId)))
      .map((r) => r.id);
    if (removable.length === 0) return 0;

    const { count } = await this.prisma.commerceRefund.deleteMany({
      where: { id: { in: removable } },
    });
    return count;
  }

  private async refund(
    shop: { id: string; brandId: string },
    rawBody: Buffer,
  ): Promise<Outcome> {
    const brandId = shop.brandId;
    const refund = readRefund(this.parse(rawBody));
    if (!refund) {
      // No order id, or no refund id — and a refund that cannot be identified
      // cannot be counted without counting it twice.
      this.log.warn('A refunds/create delivery carried no refund id or no order id');
      return 'ignored';
    }

    /*
     * Written down before anything is decided.
     *
     * The row is the record whether or not the order is known yet: a refund can
     * reach us before the `orders/paid` it reverses, and one that is answered
     * and forgotten leaves the commission standing on a refunded sale.
     */
    await this.record(shop.id, refund.externalId, refund.orderExternalId, refund.refundedMinor);

    const conversion = await this.prisma.conversion.findFirst({
      where: {
        shopId: shop.id,
        externalId: saleKey(shop.id, refund.orderExternalId),
        promoCode: { campaign: { brandId } },
      },
      select: { revenuePaise: true, promoCode: { select: { code: true } } },
    });
    if (!conversion?.promoCode) return 'unattributed';

    const settled = await this.settleAgainstRefunds(
      shop,
      brandId,
      refund.orderExternalId,
      conversion.revenuePaise ?? 0n,
      conversion.promoCode.code,
    );
    return settled === 'reversed' ? 'processed' : 'ambiguous';
  }

  /** A body that is not JSON is not a delivery we can act on. */
  private parse(rawBody: Buffer): unknown {
    try {
      return JSON.parse(rawBody.toString('utf8'));
    } catch {
      return null;
    }
  }
}
