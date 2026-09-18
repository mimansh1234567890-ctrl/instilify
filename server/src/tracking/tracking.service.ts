import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { timingSafeEqual } from 'crypto';
import { createHash, randomBytes } from 'crypto';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../common/prisma.service';

/**
 * Attribution tracking — the link between a creator's post and the brand's
 * sales.
 *
 * Every tracking link is a redirect: the creator shares `api.instilify.com/t/aB3x9Yz1`,
 * and when someone clicks it, the click is recorded, the IP is hashed, and the
 * visitor is sent to the brand's destination URL with UTM parameters.
 *
 * **Privacy**: IPs are SHA-256 hashed with a daily rotating salt before storage.
 * The raw IP is never persisted and cannot be recovered.
 *
 * **Deduplication**: Conversions are deduplicated on `(trackingLinkId, externalId)`.
 * A brand's webhook calling twice with the same order ID creates one conversion.
 */

const SHORT_CODE_LENGTH = 8;
const SHORT_CODE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** Unique clicks from the same IP hash within this window count as one. */
const UNIQUE_CLICK_WINDOW_MS = 60_000;

/** Known bot user-agent substrings. Clicks from these are silently ignored. */
const BOT_PATTERNS = [
  'googlebot', 'bingbot', 'yandexbot', 'baiduspider', 'duckduckbot',
  'slurp', 'facebookexternalhit', 'twitterbot', 'linkedinbot',
  'whatsapp', 'telegrambot', 'discordbot', 'applebot', 'semrushbot',
  'ahrefsbot', 'mj12bot', 'dotbot', 'petalbot', 'bytespider',
];

function generateShortCode(): string {
  const bytes = randomBytes(SHORT_CODE_LENGTH);
  let code = '';
  for (let i = 0; i < SHORT_CODE_LENGTH; i++) {
    code += SHORT_CODE_CHARS[bytes[i] % SHORT_CODE_CHARS.length];
  }
  return code;
}

function generateApiKey(): string {
  return `itk_${randomBytes(24).toString('base64url')}`;
}

/**
 * Daily-rotating salt ensures the same IP hashes differently on different days,
 * so a long-term profile cannot be built from the click log.
 */
function hashIp(ip: string): string {
  const daySalt = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  return createHash('sha256').update(`${ip}:${daySalt}`).digest('hex');
}

function isBot(userAgent: string): boolean {
  const lower = userAgent.toLowerCase();
  return BOT_PATTERNS.some(p => lower.includes(p));
}

/**
 * The destination, parsed, if it is somewhere a browser should be sent.
 *
 * `new URL(x)` was the whole check, and it answers a different question:
 * `javascript:alert(1)`, `data:text/html,...`, `file:///etc/passwd` and
 * `vbscript:` all parse. Those were stored and then handed to whatever renders
 * a link's destination, and any `http(s)` host at all turned
 * `instilify.com/t/XXXXXXXX` into a redirect to it — on the one domain this
 * product exists to get creators to post in public.
 *
 * Credentials are refused as well: `https://instilify.com@evil.example/` reads
 * as our domain to a person and resolves to theirs.
 */
export function webAddress(value: string): URL | null {
  if (typeof value !== 'string' || value.length > 2048) return null;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (!url.hostname) return null;

  return url;
}

@Injectable()
export class TrackingService {
  private readonly logger = new Logger(TrackingService.name);

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  // ── Link management ─────────────────────────────────────────────────

  /**
   * Creates a tracking link for a creator on a campaign.
   *
   * Only the brand who owns the campaign, or the creator themselves (if accepted
   * on the campaign), can create a tracking link. Short codes are collision-retried.
   */
  async createLink(params: {
    campaignId: string;
    creatorId: string;
    destinationUrl: string;
    utmCampaign?: string;
    requesterId: string;
  }) {
    // Validate the campaign exists and the requester has access
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: params.campaignId },
      select: { id: true, brandId: true, title: true },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');

    const isBrand = campaign.brandId === params.requesterId;
    const isCreator = params.creatorId === params.requesterId;

    if (!isBrand && !isCreator) {
      throw new ForbiddenException('Only the campaign brand or the creator can create tracking links');
    }

    // If creator is creating their own link, verify they're accepted on the campaign
    if (isCreator) {
      const application = await this.prisma.campaignApplication.findFirst({
        where: {
          campaignId: params.campaignId,
          creatorId: params.creatorId,
          status: 'ACCEPTED',
        },
        select: { id: true },
      });
      if (!application) {
        throw new ForbiddenException('Creator must be accepted on the campaign to create a tracking link');
      }
    }

    // A destination is a web address, and `new URL` does not ask that.
    if (!webAddress(params.destinationUrl)) {
      throw new BadRequestException(
        'A destination has to be an http or https web address, without a username in it',
      );
    }

    // Generate short code with collision retry
    let shortCode: string;
    let attempts = 0;
    do {
      shortCode = generateShortCode();
      attempts++;
      if (attempts > 10) throw new Error('Failed to generate unique short code');
    } while (
      await this.prisma.trackingLink.findUnique({ where: { shortCode } })
    );

    const conversionApiKey = generateApiKey();

    try {
      const link = await this.prisma.trackingLink.create({
        data: {
          campaignId: params.campaignId,
          creatorId: params.creatorId,
          shortCode,
          destinationUrl: params.destinationUrl,
          utmCampaign: params.utmCampaign || campaign.title.toLowerCase().replace(/\s+/g, '-'),
          conversionApiKey,
        },
      });

      await this.audit.record({
        userId: params.requesterId,
        action: 'tracking_link.created',
        resourceType: 'TrackingLink',
        resourceId: link.id,
        metadata: { campaignId: params.campaignId, creatorId: params.creatorId },
      });

      // Return the API key exactly once — it is never retrievable again
      return {
        id: link.id,
        shortCode: link.shortCode,
        destinationUrl: link.destinationUrl,
        utmSource: link.utmSource,
        utmMedium: link.utmMedium,
        utmCampaign: link.utmCampaign,
        conversionApiKey,
        createdAt: link.createdAt,
      };
    } catch (e: any) {
      if (e?.code === 'P2002') {
        throw new BadRequestException('A tracking link already exists for this creator on this campaign');
      }
      throw e;
    }
  }

  /**
   * Resolves a short code to its tracking link and destination URL.
   * Returns null if the link doesn't exist, is inactive, or has expired.
   */
  async resolveLink(shortCode: string) {
    const link = await this.prisma.trackingLink.findUnique({
      where: { shortCode },
      select: {
        id: true,
        destinationUrl: true,
        utmSource: true,
        utmMedium: true,
        utmCampaign: true,
        active: true,
        expiresAt: true,
      },
    });

    if (!link || !link.active) return null;
    if (link.expiresAt && link.expiresAt < new Date()) return null;

    /*
     * Checked again on the way out, not only on the way in.
     *
     * Rows written before the rule existed are still in the table, and this is
     * the line that hands a string to `res.redirect`. A link whose destination
     * is not a web address is treated as missing rather than redirected to.
     */
    const url = webAddress(link.destinationUrl);
    if (!url) return null;

    if (link.utmSource) url.searchParams.set('utm_source', link.utmSource);
    if (link.utmMedium) url.searchParams.set('utm_medium', link.utmMedium);
    if (link.utmCampaign) url.searchParams.set('utm_campaign', link.utmCampaign);

    return { id: link.id, url: url.toString() };
  }

  // ── Click recording ─────────────────────────────────────────────────

  /**
   * Records a click. Called from the public redirect endpoint.
   *
   * Bot clicks are silently dropped. Same-IP clicks within 60s are recorded
   * but not counted as unique.
   */
  async recordClick(trackingLinkId: string, ip: string, userAgent: string, referer: string) {
    if (isBot(userAgent)) return;

    const ipHashed = hashIp(ip);

    // Check if this IP clicked this link in the last 60 seconds
    const cutoff = new Date(Date.now() - UNIQUE_CLICK_WINDOW_MS);
    const recentClick = await this.prisma.linkClick.findFirst({
      where: {
        trackingLinkId,
        ipHash: ipHashed,
        clickedAt: { gte: cutoff },
      },
      select: { id: true },
    });

    const isUnique = !recentClick;

    await this.prisma.$transaction([
      this.prisma.linkClick.create({
        data: {
          trackingLinkId,
          ipHash: ipHashed,
          userAgent: userAgent.slice(0, 500),
          referer: referer.slice(0, 2000),
          isUnique,
        },
      }),
      this.prisma.trackingLink.update({
        where: { id: trackingLinkId },
        data: {
          totalClicks: { increment: 1 },
          ...(isUnique ? { uniqueClicks: { increment: 1 } } : {}),
        },
      }),
    ]);
  }

  // ── Conversion recording ────────────────────────────────────────────

  /**
   * Records a conversion attributed to a tracking link.
   *
   * Called from the postback endpoint. Requires the per-link API key for auth.
   * Deduplicates on `(trackingLinkId, externalId)`.
   */
  async recordConversion(params: {
    shortCode: string;
    apiKey: string;
    externalId: string;
    type?: 'SALE' | 'SIGNUP' | 'DOWNLOAD' | 'CUSTOM';
    revenuePaise?: number;
    metadata?: Record<string, any>;
  }) {
    const link = await this.prisma.trackingLink.findUnique({
      where: { shortCode: params.shortCode },
      select: { id: true, conversionApiKey: true, active: true },
    });

    if (!link || !link.active) {
      throw new NotFoundException('Tracking link not found');
    }

    /**
     * Constant time, like the metrics token and the receipt signature.
     *
     * A plain `!==` returns as soon as two bytes differ, which leaks the key a
     * character at a time to a caller willing to measure. This endpoint creates
     * commission accruals, so the key guards money. `metrics.controller.ts`
     * says the same thing in its own comment; this call site had simply not
     * been given the same treatment.
     *
     * Lengths are compared first because `timingSafeEqual` throws on a
     * mismatch — and a length check leaks only the length, which the caller
     * chose.
     */
    /*
     * A missing key refuses; it does not match a missing header.
     *
     * `conversionApiKey` is nullable. `Buffer.from(null ?? '')` is empty, a
     * caller who sends no header supplies an empty buffer too, and
     * `timingSafeEqual` of two empty buffers is `true` — so a link with no key
     * would accept a conversion from anyone able to read the short code, which
     * is printed in a creator's bio. This endpoint creates commission accruals,
     * so that is money.
     *
     * No row can be null today: the column has been nullable since the table
     * was created, and the one code path that writes a link always generates a
     * key. That is a property of today's code rather than of the schema, and a
     * guard on money should not depend on it — a seed, a data migration or a
     * second way to create a link would open the endpoint permanently and
     * silently. `metrics.controller.ts` already refuses rather than comparing
     * when its own token is unset; this is the same rule.
     *
     * One message for both, so nothing says which side was missing.
     */
    if (!link.conversionApiKey || !params.apiKey) {
      throw new ForbiddenException('Invalid conversion API key');
    }

    const expected = Buffer.from(link.conversionApiKey);
    const supplied = Buffer.from(params.apiKey);
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
      throw new ForbiddenException('Invalid conversion API key');
    }

    if (!params.externalId?.trim()) {
      throw new BadRequestException('externalId is required for deduplication');
    }

    try {
      await this.prisma.$transaction([
        this.prisma.conversion.create({
          data: {
            trackingLinkId: link.id,
            externalId: params.externalId.trim(),
            type: params.type || 'CUSTOM',
            revenuePaise: params.revenuePaise != null ? BigInt(params.revenuePaise) : null,
            metadata: params.metadata || {},
          },
        }),
        this.prisma.trackingLink.update({
          where: { id: link.id },
          data: { conversions: { increment: 1 } },
        }),
      ]);

      return { recorded: true, externalId: params.externalId };
    } catch (e: any) {
      if (e?.code === 'P2002') {
        // Idempotent — the conversion was already recorded
        return { recorded: false, externalId: params.externalId, reason: 'duplicate' };
      }
      throw e;
    }
  }

  // ── Stats ───────────────────────────────────────────────────────────

  /**
   * Per-creator tracking link stats for a campaign.
   *
   * The brand sees all creators; a creator sees only their own.
   */
  async getCampaignAttribution(campaignId: string, requesterId: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { brandId: true },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');

    const isBrand = campaign.brandId === requesterId;

    const links = await this.prisma.trackingLink.findMany({
      where: {
        campaignId,
        ...(isBrand ? {} : { creatorId: requesterId }),
      },
      select: {
        id: true,
        shortCode: true,
        destinationUrl: true,
        totalClicks: true,
        uniqueClicks: true,
        conversions: true,
        active: true,
        createdAt: true,
        creator: {
          select: { id: true, name: true, handle: true, avatarUrl: true },
        },
      },
      orderBy: { uniqueClicks: 'desc' },
    });

    return links.map(link => ({
      id: link.id,
      shortCode: link.shortCode,
      destinationUrl: link.destinationUrl,
      totalClicks: Number(link.totalClicks),
      uniqueClicks: Number(link.uniqueClicks),
      conversions: link.conversions,
      conversionRate: Number(link.uniqueClicks) > 0
        ? ((link.conversions / Number(link.uniqueClicks)) * 100).toFixed(1)
        : '0.0',
      active: link.active,
      createdAt: link.createdAt,
      creator: link.creator,
    }));
  }

  /**
   * A creator's own tracking links across all campaigns.
   */
  async getMyLinks(creatorId: string) {
    const links = await this.prisma.trackingLink.findMany({
      where: { creatorId },
      select: {
        id: true,
        shortCode: true,
        destinationUrl: true,
        totalClicks: true,
        uniqueClicks: true,
        conversions: true,
        active: true,
        createdAt: true,
        campaign: {
          select: { id: true, title: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return links.map(link => ({
      id: link.id,
      shortCode: link.shortCode,
      destinationUrl: link.destinationUrl,
      totalClicks: Number(link.totalClicks),
      uniqueClicks: Number(link.uniqueClicks),
      conversions: link.conversions,
      conversionRate: Number(link.uniqueClicks) > 0
        ? ((link.conversions / Number(link.uniqueClicks)) * 100).toFixed(1)
        : '0.0',
      active: link.active,
      createdAt: link.createdAt,
      campaign: link.campaign,
    }));
  }

  /**
   * Deactivates a tracking link. Clicks on inactive links return 404.
   */
  async deactivateLink(linkId: string, requesterId: string) {
    const link = await this.prisma.trackingLink.findUnique({
      where: { id: linkId },
      select: { id: true, creatorId: true, campaign: { select: { brandId: true } } },
    });
    if (!link) throw new NotFoundException('Tracking link not found');

    if (link.creatorId !== requesterId && link.campaign.brandId !== requesterId) {
      throw new ForbiddenException('Not authorized');
    }

    await this.prisma.trackingLink.update({
      where: { id: linkId },
      data: { active: false },
    });

    await this.audit.record({
      userId: requesterId,
      action: 'tracking_link.deactivated',
      resourceType: 'TrackingLink',
      resourceId: linkId,
    });
  }
}
