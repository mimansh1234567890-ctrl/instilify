import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../common/prisma.service';
import { decryptSecret, encryptSecret } from '../auth/secret-crypto';
import { SHOPIFY } from './shopify';

/**
 * A brand's stores.
 *
 * The secret is the store's own webhook signing key — the one Shopify shows in
 * Settings → Notifications, which is distinct from any app client secret. That
 * choice is what makes this usable today: connecting a store is pasting two
 * strings, not registering a Partner app and passing review.
 *
 * It is encrypted at rest under its own key, like the social tokens and the
 * two-factor secrets, and no endpoint ever returns it.
 */
@Injectable()
export class CommerceShopsService {
  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private audit: AuditService,
  ) {}

  private key(): string {
    const key = this.config.get<string>('COMMERCE_ENCRYPTION_KEY');
    if (!key) {
      // Named, never printed. `validateEnv` requires it in production, so
      // reaching here is a development server missing a variable — which should
      // say so rather than answering "something went wrong on our end".
      throw new BadRequestException(
        'COMMERCE_ENCRYPTION_KEY is not set on this server, so a store cannot be connected here',
      );
    }
    return key;
  }

  /** What a brand may see about its own stores. Never the secret. */
  private readonly card = {
    id: true,
    provider: true,
    externalId: true,
    status: true,
    connectedAt: true,
    disconnectedAt: true,
    lastEventAt: true,
  } as const;

  async list(brandId: string) {
    return this.prisma.commerceShop.findMany({
      where: { brandId },
      select: this.card,
      orderBy: [{ connectedAt: 'desc' }, { id: 'desc' }],
    });
  }

  /**
   * Connect a store, or reconnect one this brand already owns.
   *
   * The unique index on (provider, externalId) is the real guard. A domain
   * already held by another brand is refused there rather than by a read above
   * it, because two brands connecting the same store at the same moment would
   * both pass a read — and the loser would otherwise be credited for somebody
   * else's orders.
   */
  async connect(brandId: string, input: { provider?: string; domain: string; secret: string }) {
    const provider = (input.provider ?? SHOPIFY).trim().toLowerCase();
    if (provider !== SHOPIFY) {
      throw new BadRequestException(`No integration for ${provider} yet`);
    }

    const externalId = input.domain.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(externalId)) {
      throw new BadRequestException(
        'That does not look like a myshopify.com domain. Use the one in your Shopify admin URL.',
      );
    }
    if (!input.secret.trim()) {
      throw new BadRequestException('The webhook signing secret is required');
    }

    const secretEnc = encryptSecret(input.secret.trim(), this.key());

    const existing = await this.prisma.commerceShop.findUnique({
      where: { provider_externalId: { provider, externalId } },
      select: { id: true, brandId: true },
    });

    if (existing && existing.brandId !== brandId) {
      // Deliberately the same answer as a store that does not exist would give
      // for any other operation: whether a domain is connected elsewhere is not
      // this caller's to learn.
      throw new ConflictException('That store is already connected to another account');
    }

    const shop = existing
      ? await this.prisma.commerceShop.update({
          where: { id: existing.id },
          data: { secretEnc, status: 'CONNECTED', disconnectedAt: null },
          select: this.card,
        })
      : await this.prisma.commerceShop
          .create({
            data: { brandId, provider, externalId, secretEnc },
            select: this.card,
          })
          .catch((err) => {
            // Two brands, same domain, same moment. The index decided.
            if ((err as { code?: string })?.code === 'P2002') {
              throw new ConflictException('That store is already connected to another account');
            }
            throw err;
          });

    await this.audit.record({
      userId: brandId,
      action: 'commerce.shop.connected',
      resourceType: 'commerceShop',
      resourceId: shop.id,
      // The domain is the brand's own and is safe to record. The secret is not.
      metadata: { provider, externalId },
    });

    return shop;
  }

  /**
   * Stop attributing, without erasing what was already earned.
   *
   * Deleting the row would orphan nothing — commissions live on `Conversion`
   * and `CommissionAccrual` — but it would also destroy the record of which
   * store those sales came from.
   */
  async disconnect(brandId: string, shopId: string) {
    const claimed = await this.prisma.commerceShop.updateMany({
      where: { id: shopId, brandId, status: 'CONNECTED' },
      data: { status: 'DISCONNECTED', disconnectedAt: new Date() },
    });
    if (claimed.count === 0) {
      throw new NotFoundException('No connected store with that id on this account');
    }

    await this.audit.record({
      userId: brandId,
      action: 'commerce.shop.disconnected',
      resourceType: 'commerceShop',
      resourceId: shopId,
    });

    return { disconnected: true };
  }

  /**
   * The store a delivery claims to come from, with its secret decrypted.
   *
   * Used only by the webhook path. A disconnected store is not returned, so a
   * delivery arriving after an uninstall verifies against nothing and is
   * refused rather than silently attributed.
   */
  async forDelivery(provider: string, domain: string) {
    const shop = await this.prisma.commerceShop.findUnique({
      where: { provider_externalId: { provider, externalId: domain.trim().toLowerCase() } },
      select: { id: true, brandId: true, secretEnc: true, status: true },
    });
    if (!shop || shop.status !== 'CONNECTED') return null;

    return { id: shop.id, brandId: shop.brandId, secret: decryptSecret(shop.secretEnc, this.key()) };
  }

  /** Recorded so a brand can tell a silent store from a working one. */
  async sawDelivery(shopId: string) {
    await this.prisma.commerceShop.update({
      where: { id: shopId },
      data: { lastEventAt: new Date() },
    });
  }
}
