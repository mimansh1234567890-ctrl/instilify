import { Injectable, Logger } from '@nestjs/common';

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
  | 'unsupported';

export class UnverifiedDelivery extends Error {}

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
    const claimed = await this.claim(webhookId, topic ?? '', rawBody);
    if (!claimed) return { status: 'duplicate' };

    let outcome: Outcome = 'unsupported';
    try {
      if (topic === ORDER_PAID) outcome = await this.order(shop.brandId, rawBody);
      else if (topic === REFUND_CREATED) outcome = await this.refund(shop.brandId, rawBody);

      await this.settle(webhookId, outcome);
      await this.shops.sawDelivery(shop.id);
      return { status: outcome };
    } catch (err) {
      await this.settle(webhookId, 'failed', err);
      throw err;
    }
  }

  /** True if this delivery is ours to process; false if it has been seen. */
  private async claim(eventId: string, type: string, rawBody: Buffer): Promise<boolean> {
    const existing = await this.prisma.webhookEvent.findUnique({
      where: { provider_eventId: { provider: SHOPIFY, eventId } },
      select: { status: true },
    });
    if (existing && existing.status !== 'RECEIVED') return false;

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
      where: { provider: SHOPIFY, eventId, status: 'RECEIVED' },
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
  private async order(brandId: string, rawBody: Buffer): Promise<Outcome> {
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

    await this.affiliate.redeem(ours[0].code, brandId, {
      externalId: order.externalId,
      revenueMinor: order.revenueMinor,
      occurredAt: order.occurredAt,
      metadata: { source: SHOPIFY },
    });

    return 'processed';
  }

  /**
   * A refund reverses the commission the order earned.
   *
   * Full refunds only. The existing clawback is all-or-nothing, and a
   * proportional reversal changes a financial state machine — that deserves its
   * own design rather than arriving inside an integration. A partial refund is
   * recorded and left for a person.
   *
   * A commission already released is refused by `clawBack` itself, which says
   * that recovering paid money is a refund rather than a clawback and has to go
   * through the escrow it came from. That is correct and is not touched here.
   */
  private async refund(brandId: string, rawBody: Buffer): Promise<Outcome> {
    const refund = readRefund(this.parse(rawBody));
    if (!refund) return 'ignored';

    const conversion = await this.prisma.conversion.findFirst({
      where: { externalId: refund.orderExternalId, promoCode: { campaign: { brandId } } },
      select: { revenuePaise: true, promoCode: { select: { code: true } } },
    });
    if (!conversion?.promoCode) return 'unattributed';

    const sold = conversion.revenuePaise ?? 0n;
    if (refund.refundedMinor < sold) {
      this.log.warn(
        `Order ${refund.orderExternalId} was partly refunded; the commission is unchanged and needs a decision`,
      );
      return 'ambiguous';
    }

    await this.affiliate.clawBack(
      conversion.promoCode.code,
      refund.orderExternalId,
      brandId,
      'The order was refunded in full at the store',
    );
    return 'processed';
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
