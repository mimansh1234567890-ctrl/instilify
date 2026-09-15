import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DisputeStatus, EscrowStatus } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';

import { PrismaService } from '../common/prisma.service';
import { LedgerService } from '../ledger/ledger.service';

/** The consent documents the product asks users to accept, and their versions. */
export const CONSENT_DOCUMENTS = {
  terms: process.env.TERMS_VERSION ?? '2026-08-01',
  privacy: process.env.PRIVACY_VERSION ?? '2026-08-01',
} as const;

export type ConsentType = keyof typeof CONSENT_DOCUMENTS;

@Injectable()
export class AccountService {
  constructor(
    private prisma: PrismaService,
    private ledger: LedgerService,
  ) {}

  // ── Consent ─────────────────────────────────────────────────────────────

  /**
   * Records that a user accepted a document version.
   *
   * One row per acceptance, never an update, so the history is intact and a
   * changed document can require fresh consent by comparing the latest row's
   * version to the current one.
   */
  async recordConsent(userId: string, type: ConsentType, ipAddress?: string | null) {
    const version = CONSENT_DOCUMENTS[type];
    if (!version) throw new BadRequestException('Unknown consent document');
    return this.prisma.consentRecord.create({
      data: { userId, type, version, accepted: true, ipAddress: ipAddress ?? null },
    });
  }

  /** The latest consent per document, and whether it is current. */
  async consentStatus(userId: string) {
    const records = await this.prisma.consentRecord.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return (Object.keys(CONSENT_DOCUMENTS) as ConsentType[]).map((type) => {
      const latest = records.find((r) => r.type === type);
      return {
        type,
        currentVersion: CONSENT_DOCUMENTS[type],
        acceptedVersion: latest?.version ?? null,
        acceptedAt: latest?.createdAt ?? null,
        upToDate: latest?.accepted === true && latest.version === CONSENT_DOCUMENTS[type],
      };
    });
  }

  // ── Data export ─────────────────────────────────────────────────────────

  /**
   * Everything the product holds about this user, as one JSON document.
   *
   * A user's right to their own data. Selected explicitly rather than dumped,
   * so a new relation with someone else's PII does not silently leak into an
   * export — and the password hash never appears.
   */
  async exportData(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { creatorProfile: true, brandProfile: true, consentRecords: true },
    });
    if (!user) throw new NotFoundException('User not found');
    const { passwordHash: _passwordHash, ...profile } = user;

    const [campaigns, applications, contracts, invoices, transactions, disputes, escrows, reviews] =
      await Promise.all([
        this.prisma.campaign.findMany({ where: { brandId: userId } }),
        this.prisma.campaignApplication.findMany({ where: { creatorId: userId } }),
        this.prisma.contract.findMany({ where: { OR: [{ brandId: userId }, { creatorId: userId }] } }),
        this.prisma.invoice.findMany({ where: { OR: [{ fromUserId: userId }, { toUserId: userId }] } }),
        this.prisma.transaction.findMany({ where: { userId } }),
        this.prisma.dispute.findMany({ where: { OR: [{ filedBy: userId }, { against: userId }] } }),
        /**
         * Projected, not dumped.
         *
         * A data export is the one place a user's own rows leave the system in
         * bulk, so it is the last place to hand over `paymentIntentId`,
         * `fundingKey` or `metadata` — the payment provider's references and
         * ours. What the user is owed is their deal and its money, not the
         * plumbing underneath it.
         */
        this.prisma.escrow.findMany({
          where: { OR: [{ brandId: userId }, { creatorId: userId }] },
          select: {
            id: true, status: true, amount: true, platformFee: true, creatorAmount: true,
            releasedAmount: true, currency: true, campaignId: true, brandId: true,
            creatorId: true, fundedAt: true, releasedAt: true, refundedAt: true, createdAt: true,
          },
        }),
        this.prisma.review.findMany({ where: { OR: [{ reviewerId: userId }, { revieweeId: userId }] } }),
      ]);

    return {
      exportedAt: new Date().toISOString(),
      profile,
      campaigns,
      applications,
      contracts,
      invoices,
      transactions,
      disputes,
      escrows,
      reviews,
    };
  }

  // ── Privacy preferences ─────────────────────────────────────────────────

  /**
   * The defaults, which are also what an account with no row yet means.
   *
   * All but one are permissive. That matches how the product behaved before
   * these were storable, so adding them changes nothing for anyone who never
   * opens the screen — a migration that silently made existing profiles private
   * would cost creators work they were already receiving.
   *
   * `showEarnings` is the exception, and defaults to off. The others describe
   * figures the creator publishes about themselves; that one is what the
   * platform paid them, and the leaderboard was printing it beside their name
   * with nothing to turn off. Carrying that forward under a default of `true`
   * would have been the same disclosure with a switch drawn next to it.
   */
  static readonly PRIVACY_DEFAULTS = {
    discoverable: true,
    showAudienceSize: true,
    showRates: true,
    allowDirectMessages: true,
    showEarnings: false,
  };

  /**
   * What this user has chosen, falling back to the defaults.
   *
   * Read on paths that decide what a *stranger* is shown, so it has to answer
   * for accounts that have never saved a preference rather than throwing.
   */
  async privacy(userId: string) {
    const row = await this.prisma.privacyPreference.findUnique({ where: { userId } });
    return {
      discoverable: row?.discoverable ?? AccountService.PRIVACY_DEFAULTS.discoverable,
      showAudienceSize: row?.showAudienceSize ?? AccountService.PRIVACY_DEFAULTS.showAudienceSize,
      showRates: row?.showRates ?? AccountService.PRIVACY_DEFAULTS.showRates,
      allowDirectMessages:
        row?.allowDirectMessages ?? AccountService.PRIVACY_DEFAULTS.allowDirectMessages,
      showEarnings: row?.showEarnings ?? AccountService.PRIVACY_DEFAULTS.showEarnings,
    };
  }

  /**
   * Saves a partial change.
   *
   * Upserts because the row is created lazily: an account only gets one when it
   * first expresses a preference, so the common case never writes.
   */
  async updatePrivacy(userId: string, patch: Partial<typeof AccountService.PRIVACY_DEFAULTS>) {
    // Only the keys actually sent are applied, so a client that knows about
    // three of these cannot reset the fourth to its default by omission.
    const changes = Object.fromEntries(
      Object.entries(patch).filter(([, v]) => typeof v === 'boolean'),
    );

    await this.prisma.privacyPreference.upsert({
      where: { userId },
      create: { userId, ...changes },
      update: changes,
    });

    return this.privacy(userId);
  }

  // ── Account deletion ────────────────────────────────────────────────────

  /**
   * Refuses to delete an account while money is unsettled or a dispute is open.
   *
   * Deletion is a right, but not a way to walk away from a balance or an
   * argument that is holding someone else's money. The JWT strategy already
   * refuses a soft-deleted account's sessions, so the checks have to happen
   * before the row is tombstoned, not after.
   */
  async assertDeletable(userId: string) {
    const available = await this.ledger.availableBalance(userId);
    if (available > 0n) {
      throw new BadRequestException('Withdraw your balance before deleting your account');
    }

    const heldAsBrand = await this.prisma.escrow.count({
      where: { brandId: userId, status: { in: [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE] } },
    });
    const owedAsCreator = await this.prisma.escrow.count({
      where: { creatorId: userId, status: { in: [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE] } },
    });
    if (heldAsBrand > 0 || owedAsCreator > 0) {
      throw new BadRequestException('You have escrow that is still funded; settle or release it first');
    }

    const openDispute = await this.prisma.dispute.count({
      where: {
        OR: [{ filedBy: userId }, { against: userId }],
        status: { in: [DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW, DisputeStatus.ESCALATED] },
      },
    });
    if (openDispute > 0) {
      throw new BadRequestException('You have an open dispute; it must be resolved first');
    }
  }

  /**
   * Tombstones the account: sever sessions, strip PII, keep the financial
   * record.
   *
   * The row is not deleted, because it is referenced by ledger entries,
   * transactions and invoices that must survive for the books to balance and
   * for the *other* party's records to stay intact. Instead every piece of
   * personal data is overwritten and the unique columns are freed with a
   * random tombstone value so the email and handle can be reused.
   */
  async deleteAccount(userId: string) {
    await this.assertDeletable(userId);

    const tombstone = createHash('sha256').update(userId + randomUUID()).digest('hex').slice(0, 24);

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: {
          deletedAt: new Date(),
          email: `deleted+${tombstone}@instilify.invalid`,
          handle: `deleted_${tombstone}`,
          name: 'Deleted user',
          bio: '',
          avatarUrl: null,
          bannerUrl: null,
          pushToken: null,
          passwordHash: null,
          providerId: null,
        },
      }),
      // End every session immediately, not just the current device.
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      // Contactability data on the creator profile, if any.
      this.prisma.creatorProfile.updateMany({
        where: { userId },
        data: { instagramHandle: null, tiktokHandle: null, youtubeHandle: null },
      }),
    ]);

    return { deleted: true };
  }
}
