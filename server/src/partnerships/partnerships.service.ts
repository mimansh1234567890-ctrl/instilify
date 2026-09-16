import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AdPermissionPlatform, AdPermissionStatus } from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { decryptSecret, encryptSecret } from '../auth/secret-crypto';
import { PrismaService } from '../common/prisma.service';
import {
  effectiveStatus,
  expiryFor,
  isLive,
  mayDecide,
  mayReadCode,
  mayRequest,
  revocationNotice,
} from './ad-permission-rules';

/**
 * Partnership Ads and Spark Ads — a brand advertising as a creator.
 *
 * The rules and every honesty constraint live in `ad-permission-rules.ts`.
 * This is the plumbing: who may ask, who may answer, and how the code is kept.
 *
 * ── Built to the provider boundary, and stopping there ─────────────────
 *
 * Nothing here calls Meta or TikTok. The creator generates the code in their
 * own account and pastes it in; Instilify carries it, dates it, and records
 * consent. Verifying a code needs Meta app review and TikTok's marketing API —
 * a months-long external process — so the model, the flow and the tests exist
 * now and the credential wait happens beside them rather than in front of
 * them.
 *
 * That means GRANTED is a claim by the creator, never a check by us, and the
 * responses say so rather than letting a green badge imply otherwise.
 */
@Injectable()
export class PartnershipsService {
  private readonly log = new Logger(PartnershipsService.name);

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private audit: AuditService,
  ) {}

  /**
   * The same key the social tokens use.
   *
   * Refused rather than defaulted: a missing key must not silently mean
   * plaintext credentials in a column, which is what a `?? ''` here would do.
   */
  private key(): string {
    const key = this.config.get<string>('SOCIAL_ENCRYPTION_KEY');
    if (!key) {
      throw new BadRequestException(
        'Advertising permissions are not configured on this server.',
      );
    }
    return key;
  }

  private async ownedCampaign(campaignId: string, brandId: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true, brandId: true, title: true },
    });
    // Same refusal for somebody else's campaign as for one that does not
    // exist, so ids cannot be probed.
    if (!campaign || campaign.brandId !== brandId) {
      throw new NotFoundException('Campaign not found');
    }
    return campaign;
  }

  // ── The brand's side ────────────────────────────────────────────────

  async request(
    campaignId: string,
    brandId: string,
    input: {
      creatorId: string;
      platform: AdPermissionPlatform;
      contentId?: string;
      message?: string;
      durationDays?: number;
    },
  ) {
    const campaign = await this.ownedCampaign(campaignId, brandId);

    const durationDays = input.durationDays ?? 30;
    const verdict = mayRequest(input.platform, input.contentId ?? null, durationDays);
    if (!verdict.ok) throw new BadRequestException(verdict.reason);

    /**
     * Only somebody actually on the campaign.
     *
     * A permission request is a message asking to advertise in a person's
     * name. Sending one to a creator who never agreed to work with this brand
     * would make the feature a cold-outreach channel with a credential
     * attached.
     */
    const onTheCampaign = await this.prisma.campaignApplication.count({
      where: { campaignId, creatorId: input.creatorId, status: { in: ['ACCEPTED', 'COMPLETED'] } },
    });
    if (onTheCampaign === 0) {
      throw new BadRequestException(
        'You can only ask a creator who is on this campaign for advertising permission.',
      );
    }

    /**
     * `findFirst`, not `findUnique`, and the reason is not cosmetic.
     *
     * The `@@unique` on the model includes `contentId`, which is nullable —
     * and Postgres treats NULLs as distinct, so the constraint does *not* stop
     * two handle-wide requests for the same brand, creator and platform. It
     * only covers the per-post case.
     *
     * So this check is the real guard, not a convenience in front of a
     * database one. Prisma also refuses a nullable field in a compound
     * `findUnique`, which is what surfaced it.
     */
    const existing = await this.prisma.adPermission.findFirst({
      where: {
        campaignId,
        creatorId: input.creatorId,
        platform: input.platform,
        contentId: input.contentId ?? null,
      },
      select: { id: true, status: true, expiresAt: true },
      orderBy: { requestedAt: 'desc' },
    });

    if (existing) {
      const live = effectiveStatus(existing.status, existing.expiresAt, new Date());
      if (live === AdPermissionStatus.REQUESTED) {
        // Asking twice is the same ask. Returning the open one is better than
        // an error the brand has to interpret.
        return this.forBrand(existing.id, brandId);
      }
      if (live === AdPermissionStatus.GRANTED) {
        throw new BadRequestException('You already have permission for this.');
      }
      /**
       * A closed one is replaced rather than reopened.
       *
       * `mayDecide` refuses to re-answer a decided row, so reusing it would
       * produce a request nobody could accept. Resetting it starts a fresh
       * question — and clears the old code, which must not survive a grant
       * that ended.
       */
      await this.prisma.adPermission.update({
        where: { id: existing.id },
        data: {
          status: AdPermissionStatus.REQUESTED,
          message: input.message ?? '',
          durationDays,
          requestedAt: new Date(),
          authorizationCodeEnc: null,
          grantedAt: null,
          expiresAt: null,
          declinedAt: null,
          revokedAt: null,
          revokedReason: '',
        },
      });
      return this.forBrand(existing.id, brandId);
    }

    /**
     * The index decides the race, not the read above.
     *
     * `findFirst` then `create` is two statements: two requests sent at once
     * both read nothing and both write. A duplicate is worse here than it looks
     * — `revoke` takes one id, so a second granted row would keep its
     * authorization code and outlive the revocation.
     *
     * A unique violation therefore means somebody else's identical request
     * landed first, which is the same ask. Return theirs, exactly as the
     * REQUESTED branch above returns an open one.
     */
    let created: { id: string };
    try {
      created = await this.prisma.adPermission.create({
        data: {
          campaignId,
          brandId,
          creatorId: input.creatorId,
          platform: input.platform,
          contentId: input.contentId ?? null,
          message: input.message ?? '',
          durationDays,
        },
        select: { id: true },
      });
    } catch (err) {
      if ((err as { code?: string })?.code !== 'P2002') throw err;
      const won = await this.prisma.adPermission.findFirst({
        where: {
          campaignId,
          creatorId: input.creatorId,
          platform: input.platform,
          contentId: input.contentId ?? null,
        },
        select: { id: true },
        orderBy: { requestedAt: 'desc' },
      });
      if (!won) throw err;
      return this.forBrand(won.id, brandId);
    }

    await this.audit.record({
      userId: brandId,
      action: 'adPermission.requested',
      resourceType: 'adPermission',
      resourceId: created.id,
      // No code exists yet, and none is ever recorded here.
      metadata: { platform: input.platform, campaign: campaign.title, durationDays },
    });

    return this.forBrand(created.id, brandId);
  }

  /** What the brand sees. The code only when the grant is live. */
  async forBrand(id: string, brandId: string) {
    const row = await this.prisma.adPermission.findUnique({
      where: { id },
      include: {
        creator: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        campaign: { select: { id: true, title: true } },
      },
    });
    if (!row || row.brandId !== brandId) throw new NotFoundException('Permission not found');

    const now = new Date();
    const status = effectiveStatus(row.status, row.expiresAt, now);

    let authorizationCode: string | null = null;
    if (row.authorizationCodeEnc && mayReadCode(brandId, row.brandId, row.status, row.expiresAt, now)) {
      try {
        authorizationCode = decryptSecret(row.authorizationCodeEnc, this.key());
      } catch {
        /**
         * A code that will not decrypt is not shown as absent.
         *
         * Absent reads as "the creator has not answered yet", and this one
         * has. The key has changed or the row is damaged, and the brand needs
         * to know to ask again rather than to keep waiting.
         */
        this.log.error(`Ad permission ${id}: stored code did not decrypt`);
        authorizationCode = null;
        return {
          ...this.shape(row, status),
          authorizationCode: null,
          codeUnreadable: true,
        };
      }
    }

    return { ...this.shape(row, status), authorizationCode, codeUnreadable: false };
  }

  async listForBrand(brandId: string, campaignId?: string) {
    const rows = await this.prisma.adPermission.findMany({
      where: { brandId, ...(campaignId ? { campaignId } : {}) },
      include: {
        creator: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        campaign: { select: { id: true, title: true } },
      },
      orderBy: { requestedAt: 'desc' },
      take: 200,
    });
    const now = new Date();
    // The list never carries codes. A screen showing twenty credentials at
    // once is twenty chances to leak one.
    return rows.map((r) => this.shape(r, effectiveStatus(r.status, r.expiresAt, now)));
  }

  // ── The creator's side ──────────────────────────────────────────────

  async listForCreator(creatorId: string) {
    const rows = await this.prisma.adPermission.findMany({
      where: { creatorId },
      include: {
        brand: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        campaign: { select: { id: true, title: true } },
      },
      orderBy: { requestedAt: 'desc' },
      take: 200,
    });
    const now = new Date();
    return rows.map((r) => ({
      ...this.shape(r, effectiveStatus(r.status, r.expiresAt, now)),
      brand: r.brand,
    }));
  }

  /**
   * The creator grants it, by pasting the code their own account issued.
   *
   * The code is never validated — see the file header. What is stored is the
   * creator's word plus an end date, and the response says exactly that.
   */
  async grant(id: string, creatorId: string, authorizationCode: string) {
    const row = await this.prisma.adPermission.findUnique({ where: { id } });
    if (!row || row.creatorId !== creatorId) throw new NotFoundException('Request not found');

    const verdict = mayDecide(row.status);
    if (!verdict.ok) throw new BadRequestException(verdict.reason);

    const code = authorizationCode.trim();
    if (code.length < 4) {
      throw new BadRequestException('Paste the authorisation code from the platform.');
    }

    const grantedAt = new Date();
    await this.prisma.adPermission.update({
      where: { id },
      data: {
        status: AdPermissionStatus.GRANTED,
        authorizationCodeEnc: encryptSecret(code, this.key()),
        grantedAt,
        expiresAt: expiryFor(grantedAt, row.durationDays),
      },
    });

    await this.audit.record({
      userId: creatorId,
      action: 'adPermission.granted',
      resourceType: 'adPermission',
      resourceId: id,
      /**
       * The code is never in an audit row.
       *
       * Audit rows are read by staff and exported; a credential in one is a
       * credential in every copy of the export.
       */
      metadata: { platform: row.platform, durationDays: row.durationDays },
    });

    return {
      id,
      status: AdPermissionStatus.GRANTED,
      expiresAt: expiryFor(grantedAt, row.durationDays),
      notice:
        'The brand can now run ads under your handle until this expires. ' +
        'We did not check the code — it goes straight to them as you pasted it.',
    };
  }

  async decline(id: string, creatorId: string) {
    const row = await this.prisma.adPermission.findUnique({ where: { id } });
    if (!row || row.creatorId !== creatorId) throw new NotFoundException('Request not found');

    const verdict = mayDecide(row.status);
    if (!verdict.ok) throw new BadRequestException(verdict.reason);

    await this.prisma.adPermission.update({
      where: { id },
      data: { status: AdPermissionStatus.DECLINED, declinedAt: new Date() },
    });
    return { id, status: AdPermissionStatus.DECLINED };
  }

  /**
   * The creator withdraws it — and is told what that does and does not do.
   *
   * The code was issued by their own account, so only that account can cancel
   * it. Recording the withdrawal and greying out a row while saying nothing
   * would tell a creator they are protected when they are not.
   */
  async revoke(id: string, creatorId: string, reason: string) {
    const row = await this.prisma.adPermission.findUnique({ where: { id } });
    if (!row || row.creatorId !== creatorId) throw new NotFoundException('Request not found');

    if (!isLive(row.status, row.expiresAt, new Date())) {
      throw new BadRequestException('There is nothing live to withdraw.');
    }

    await this.prisma.adPermission.update({
      where: { id },
      data: {
        status: AdPermissionStatus.REVOKED,
        revokedAt: new Date(),
        revokedReason: reason.slice(0, 500),
        // The stored code goes with the grant. Keeping it would leave a live
        // credential readable by nothing but a bug.
        authorizationCodeEnc: null,
      },
    });

    await this.audit.record({
      userId: creatorId,
      action: 'adPermission.revoked',
      resourceType: 'adPermission',
      resourceId: id,
      metadata: { platform: row.platform },
    });

    return {
      id,
      status: AdPermissionStatus.REVOKED,
      notice: revocationNotice(row.platform),
    };
  }

  /**
   * Moves grants whose date has passed to EXPIRED, and drops their codes.
   *
   * `effectiveStatus` already reads an out-of-date row correctly, so nothing
   * depends on this having run — it is here so the stored code does not
   * outlive the permission it belonged to.
   */
  async expireMatured(now = new Date()) {
    const matured = await this.prisma.adPermission.findMany({
      where: { status: AdPermissionStatus.GRANTED, expiresAt: { lte: now } },
      select: { id: true },
    });
    if (matured.length === 0) return { expired: 0 };

    await this.prisma.adPermission.updateMany({
      where: { id: { in: matured.map((m) => m.id) } },
      data: { status: AdPermissionStatus.EXPIRED, authorizationCodeEnc: null },
    });
    return { expired: matured.length };
  }

  /** The public shape, with no credential in it. */
  private shape(
    row: {
      id: string;
      platform: AdPermissionPlatform;
      contentId: string | null;
      message: string;
      durationDays: number;
      requestedAt: Date;
      grantedAt: Date | null;
      expiresAt: Date | null;
      revokedReason: string;
      creator?: unknown;
      campaign?: unknown;
    },
    status: AdPermissionStatus,
  ) {
    return {
      id: row.id,
      status,
      platform: row.platform,
      contentId: row.contentId,
      message: row.message,
      durationDays: row.durationDays,
      requestedAt: row.requestedAt,
      grantedAt: row.grantedAt,
      expiresAt: row.expiresAt,
      revokedReason: row.revokedReason,
      creator: row.creator,
      campaign: row.campaign,
      /**
       * Said in every response, not only on the grant.
       *
       * A brand reading a GRANTED row a month later has no other way to know
       * that nothing was verified, and that is exactly when it matters.
       */
      verified: false,
    };
  }
}
