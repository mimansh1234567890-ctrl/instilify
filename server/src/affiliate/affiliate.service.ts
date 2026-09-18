import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CampaignType, CommissionStatus, ConversionType, Prisma, PromoCodeStatus } from '@prisma/client';
import { randomBytes } from 'crypto';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../common/prisma.service';
import { NothingToSettle, maySettle, planSettlement } from './settlement';
import {
  accrualFor,
  assertValidBps,
  commissionOn,
  payableAt,
  rateFor,
  withinAttributionWindow,
} from './commission';

/**
 * Affiliate terms, promo codes, and what a sale earns.
 *
 * The one rule this service is built around: a creator is never shown a
 * number climbing past what the brand agreed to.
 *
 * Accruals stop at the campaign's committed pool, and when it runs out the
 * accrual is capped and the caller is told.
 *
 * That pool is a CEILING, not money held. An affiliate pool has no named
 * creator to open an escrow against, so nothing can be pre-funded into one
 * without ledger work this service deliberately does not do. It was called
 * `fundedPoolMinor` here first, and described as what the brand had put in —
 * which was not true of anything, and is the exact defect this codebase
 * keeps taking out of other people's screens.
 *
 * The money moves when a confirmed commission is paid, through the same
 * escrow every other payment on this platform uses. Nothing here moves it.
 */
@Injectable()
export class AffiliateService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  // ── Terms ───────────────────────────────────────────────────────────

  private async ownedCampaign(campaignId: string, brandId: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true, brandId: true, type: true, title: true },
    });
    if (!campaign) throw new NotFoundException('No such campaign.');
    // Same refusal for someone else's campaign as for one that does not
    // exist: whether a campaign id is real is not a brand's business.
    if (campaign.brandId !== brandId) throw new NotFoundException('No such campaign.');
    return campaign;
  }

  async setTerms(
    campaignId: string,
    brandId: string,
    input: {
      commissionBps: number;
      attributionWindowDays?: number;
      holdDays?: number;
      minPayoutMinor?: bigint;
    },
  ) {
    const campaign = await this.ownedCampaign(campaignId, brandId);
    if (campaign.type !== CampaignType.AFFILIATE) {
      throw new BadRequestException(
        'Only an affiliate campaign has commission terms. Change the campaign type first.',
      );
    }
    assertValidBps(input.commissionBps);

    const data = {
      commissionBps: input.commissionBps,
      ...(input.attributionWindowDays != null
        ? { attributionWindowDays: input.attributionWindowDays }
        : {}),
      ...(input.holdDays != null ? { holdDays: input.holdDays } : {}),
      ...(input.minPayoutMinor != null ? { minPayoutMinor: input.minPayoutMinor } : {}),
    };

    const terms = await this.prisma.affiliateTerms.upsert({
      where: { campaignId },
      create: { campaignId, ...data },
      update: data,
    });

    await this.audit.record({
      userId: brandId,
      action: 'affiliate.terms_set',
      resourceType: 'campaign',
      resourceId: campaignId,
      metadata: { commissionBps: input.commissionBps },
    });

    return terms;
  }

  /**
   * The commission terms for a campaign.
   *
   * This took no caller and carried no role, so any signed-in account could
   * read any brand's rate, hold period and pool — and `overrides` names the
   * creators who were given a better deal and why, which is the one part of it
   * no creator should see about another.
   *
   * A creator who holds a code on the campaign has to know what they earn, so
   * they get the terms with **only their own** override. Everyone else gets the
   * same answer as a campaign that has no terms at all.
   */
  async getTerms(campaignId: string, userId: string) {
    const terms = await this.prisma.affiliateTerms.findUnique({
      where: { campaignId },
      include: {
        overrides: { select: { creatorId: true, commissionBps: true, reason: true } },
        campaign: { select: { brandId: true } },
      },
    });
    const absent = new NotFoundException('This campaign has no affiliate terms.');
    if (!terms) throw absent;

    const { campaign, ...rest } = terms;
    if (campaign.brandId === userId) return rest;

    const holdsCode = await this.prisma.promoCode.findFirst({
      where: { campaignId, creatorId: userId },
      select: { id: true },
    });
    if (!holdsCode) throw absent;

    return { ...rest, overrides: rest.overrides.filter((o) => o.creatorId === userId) };
  }

  async setOverride(
    campaignId: string,
    brandId: string,
    creatorId: string,
    commissionBps: number,
    reason: string,
  ) {
    await this.ownedCampaign(campaignId, brandId);
    assertValidBps(commissionBps);

    const terms = await this.prisma.affiliateTerms.findUnique({ where: { campaignId } });
    if (!terms) throw new BadRequestException('Set the campaign terms before overriding one.');

    const override = await this.prisma.affiliateOverride.upsert({
      where: { termsId_creatorId: { termsId: terms.id, creatorId } },
      create: { termsId: terms.id, creatorId, commissionBps, reason },
      update: { commissionBps, reason },
    });

    await this.audit.record({
      userId: brandId,
      action: 'affiliate.override_set',
      resourceType: 'campaign',
      resourceId: campaignId,
      metadata: { creatorId, commissionBps, reason },
    });

    return override;
  }

  // ── Promo codes ─────────────────────────────────────────────────────

  /**
   * Codes people have to type, read aloud and get right first time.
   *
   * No 0/O, 1/I/L. A creator reads their code out in a video and a viewer
   * types what they heard; a code that is ambiguous out loud costs that
   * creator the sale, and they never find out why.
   */
  private static readonly ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

  private randomSuffix(length = 4): string {
    const bytes = randomBytes(length);
    let out = '';
    for (let i = 0; i < length; i++) {
      out += AffiliateService.ALPHABET[bytes[i] % AffiliateService.ALPHABET.length];
    }
    return out;
  }

  async issueCode(
    campaignId: string,
    brandId: string,
    creatorId: string,
    options: {
      preferred?: string;
      discountBps?: number;
      discountMinor?: bigint;
      expiresAt?: Date;
      maxRedemptions?: number;
    } = {},
  ) {
    await this.ownedCampaign(campaignId, brandId);

    const creator = await this.prisma.user.findUnique({
      where: { id: creatorId },
      select: { id: true, handle: true, deletedAt: true, suspendedAt: true },
    });
    if (!creator || creator.deletedAt) throw new NotFoundException('No such creator.');
    if (creator.suspendedAt) {
      throw new BadRequestException('That account is suspended and cannot be given a code.');
    }

    /**
     * Built from the creator's handle so it is theirs to say out loud, with a
     * random suffix because two campaigns will want the same creator's name.
     * Retried on collision rather than assumed unique: the code column is
     * unique platform-wide and a clash is a 500 if nobody handles it.
     */
    const base = (options.preferred ?? creator.handle)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 12) || 'CREATOR';

    for (let attempt = 0; attempt < 8; attempt++) {
      const code = attempt === 0 && options.preferred ? base : `${base}${this.randomSuffix()}`;
      try {
        const promo = await this.prisma.promoCode.create({
          data: {
            campaignId,
            creatorId,
            code,
            discountBps: options.discountBps ?? null,
            discountMinor: options.discountMinor ?? null,
            expiresAt: options.expiresAt ?? null,
            maxRedemptions: options.maxRedemptions ?? null,
          },
        });

        await this.audit.record({
          userId: brandId,
          action: 'affiliate.code_issued',
          resourceType: 'campaign',
          resourceId: campaignId,
          metadata: { creatorId, code },
        });

        return promo;
      } catch (e) {
        const taken =
          e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
        if (!taken) throw e;
        // Try again with a different suffix. A caller who asked for a specific
        // code and cannot have it should be told, not given a different one.
        if (options.preferred && attempt === 0) {
          throw new BadRequestException(`The code ${base} is already in use.`);
        }
      }
    }
    throw new BadRequestException('Could not find an unused code. Try a different name.');
  }

  async setCodeStatus(codeId: string, brandId: string, status: PromoCodeStatus) {
    const promo = await this.prisma.promoCode.findUnique({
      where: { id: codeId },
      select: { id: true, code: true, campaign: { select: { brandId: true, id: true } } },
    });
    if (!promo || promo.campaign.brandId !== brandId) throw new NotFoundException('No such code.');

    const updated = await this.prisma.promoCode.update({ where: { id: codeId }, data: { status } });

    await this.audit.record({
      userId: brandId,
      action: 'affiliate.code_status_set',
      resourceType: 'promoCode',
      resourceId: codeId,
      metadata: { code: promo.code, status },
    });

    return updated;
  }

  // ── Redemption ──────────────────────────────────────────────────────

  /**
   * A sale the brand attributes to a code.
   *
   * Reported by the brand's own checkout, which means it can arrive twice —
   * webhooks retry, and a brand backfilling a day of orders will re-send
   * ones it already sent. So a repeat is a no-op that returns what already
   * exists rather than an error: a brand should not have to be careful for
   * a creator not to be paid twice.
   */
  async redeem(
    code: string,
    brandId: string,
    input: {
      externalId: string;
      revenueMinor: bigint;
      occurredAt?: Date;
      metadata?: Prisma.InputJsonValue;
      /**
       * The store this sale came from, when it came from one.
       *
       * Carried so `@@unique([shopId, externalId])` can hold "one order, one
       * conversion" at the database. Deduplicating on (promoCode, externalId)
       * alone let a second code open a second scope for the same sale.
       */
      shopId?: string;
    },
  ) {
    const promo = await this.prisma.promoCode.findUnique({
      where: { code: code.toUpperCase() },
      include: {
        campaign: {
          select: { id: true, brandId: true, affiliateTerms: { include: { overrides: true } } },
        },
      },
    });
    /**
     * The code alone was the whole authorisation.
     *
     * `@Roles(UserRole.BRAND)` proves the caller is *a* brand, never *this*
     * brand, and nothing here read the campaign's owner — so any brand account
     * could report sales against a competitor's code and drain their committed
     * pool into commissions for a creator they had never hired. Promo codes are
     * public by design: they are handed to creators and printed in captions,
     * so knowing one is not evidence of anything.
     *
     * The comment above this method already claimed this was prevented. It was
     * not; every other write in this module goes through `ownedCampaign` or the
     * same brandId comparison, and this one was the exception.
     *
     * `NotFoundException`, like `ownedCampaign` and `clawBack`: a brand that
     * does not own the code learns nothing about whether it exists. Checked
     * before the idempotency lookup below, or the reply to a repeated
     * `externalId` would answer that question anyway.
     */
    if (!promo || promo.campaign.brandId !== brandId) throw new NotFoundException('No such code.');

    /*
     * Scoped to the store, too.
     *
     * An order number is only unique inside the store that issued it, so one
     * brand with two stores — both numbering from 1 — had its second sale read
     * as a repeat of the first. `shopId` is null for a sale reported through
     * the API, which keeps those matching each other and nothing else.
     *
     * This is the cheap half. The half that cannot be raced is
     * `@@unique([shopId, externalId])`, which also catches the case this read
     * cannot see: the same order arriving under a *different* code.
     */
    const existing = await this.prisma.conversion.findFirst({
      where: {
        promoCodeId: promo.id,
        externalId: input.externalId,
        shopId: input.shopId ?? null,
      },
      include: { commission: true },
    });
    if (existing) return { conversion: existing, accrual: existing.commission, repeated: true };

    if (promo.status !== PromoCodeStatus.ACTIVE) {
      throw new BadRequestException('That code is not active.');
    }
    const occurredAt = input.occurredAt ?? new Date();
    if (promo.expiresAt && occurredAt > promo.expiresAt) {
      throw new BadRequestException('That code had expired when the sale happened.');
    }
    if (promo.maxRedemptions != null && promo.redemptionCount >= promo.maxRedemptions) {
      throw new BadRequestException('That code has reached its redemption limit.');
    }
    if (input.revenueMinor < 0n) {
      throw new BadRequestException('A sale cannot be negative. Report a reversal as a clawback.');
    }

    const terms = promo.campaign.affiliateTerms;
    if (!terms) throw new BadRequestException('This campaign has no affiliate terms.');

    if (!withinAttributionWindow(promo.createdAt, occurredAt, terms.attributionWindowDays)) {
      throw new BadRequestException(
        'That sale is outside the attribution window for this code.',
      );
    }

    const override = terms.overrides.find((o) => o.creatorId === promo.creatorId);
    const bps = rateFor(terms.commissionBps, override?.commissionBps);
    const earned = commissionOn(input.revenueMinor, bps);

    const decision = accrualFor(earned, {
      fundedMinor: terms.committedPoolMinor,
      accruedMinor: terms.accruedMinor,
      releasedMinor: terms.releasedMinor,
    });

    /**
     * One transaction, because the counters and the accrual have to agree.
     *
     * A conversion recorded without its accrual is a sale nobody is paid
     * for; an accrual without the pool moving is a promise against money
     * that is still shown as available to the next sale.
     */
    return this.prisma.$transaction(async (tx) => {
      const conversion = await tx.conversion.create({
        data: {
          promoCodeId: promo.id,
          shopId: input.shopId ?? null,
          externalId: input.externalId,
          type: ConversionType.SALE,
          revenuePaise: input.revenueMinor,
          metadata: input.metadata ?? {},
          attributedAt: occurredAt,
        },
      });

      /**
       * The redemption limit is re-tested here, for the same reason the pool is.
       *
       * The check near the top compares `promo.redemptionCount` — read before
       * this transaction — against `maxRedemptions`. Two sales arriving
       * together both read the same count, both find room, and both increment,
       * so a code capped at one use can be redeemed twice. The limit is a
       * promise to the brand about how many times it will pay.
       *
       * The cap itself does not race; only the count does. So the literal read
       * above is safe to compare against, and the `where` simply refuses to let
       * the count pass it.
       */
      const limitGuard =
        promo.maxRedemptions == null
          ? {}
          : { redemptionCount: { lt: promo.maxRedemptions } };

      const claimedRedemption = await tx.promoCode.updateMany({
        where: { id: promo.id, ...limitGuard },
        data: {
          redemptionCount: { increment: 1 },
          revenueMinor: { increment: input.revenueMinor },
        },
      });

      if (claimedRedemption.count === 0) {
        // Rolls the conversion back with it: a sale that was never allowed to
        // redeem should leave nothing behind, which is what the sequential
        // refusal above already does.
        throw new BadRequestException('That code has reached its redemption limit.');
      }

      if (!decision.accrue) {
        // The sale is still recorded. A brand whose pool ran dry needs to see
        // the sales it is not paying for, not lose them.
        return { conversion, accrual: null, repeated: false, poolEmpty: true, capped: false };
      }

      /**
       * The pool is claimed before the accrual is written, and conditionally.
       *
       * `accrualFor` decided there was headroom from `terms`, which was read
       * before this transaction opened. Two sales arriving together both read
       * the same `accruedMinor`, both find the same room, and both increment —
       * so a campaign can accrue past its own ceiling by as much as the
       * headroom, twice over. `poolHeadroom` says what that costs in as many
       * words: it "would let a campaign accrue commissions it has no money
       * behind, and the creator would find out at payout".
       *
       * The `where` re-tests the ceiling against the row as it stands now:
       * `accruedMinor` may only grow while what is already claimed plus this
       * accrual still fits inside what the brand committed. A sale that loses
       * the race is recorded and simply earns nothing, which is the behaviour a
       * dry pool already has.
       */
      const ceiling = terms.committedPoolMinor - terms.releasedMinor - decision.amountMinor;
      const claimedPool = await tx.affiliateTerms.updateMany({
        where: { id: terms.id, accruedMinor: { lte: ceiling } },
        data: { accruedMinor: { increment: decision.amountMinor } },
      });

      if (claimedPool.count === 0) {
        return { conversion, accrual: null, repeated: false, poolEmpty: true, capped: false };
      }

      const accrual = await tx.commissionAccrual.create({
        data: {
          conversionId: conversion.id,
          campaignId: promo.campaignId,
          creatorId: promo.creatorId,
          saleRevenueMinor: input.revenueMinor,
          commissionBps: bps,
          commissionMinor: decision.amountMinor,
          status: CommissionStatus.PENDING,
          payableAt: payableAt(occurredAt, terms.holdDays),
        },
      });

      return {
        conversion,
        accrual,
        repeated: false,
        poolEmpty: false,
        capped: decision.capped,
      };
    });
  }

  /**
   * The brand telling us a sale was reversed.
   *
   * The accrual is marked and the pool is given back what it had set aside.
   * Nothing is recovered from the creator here, because nothing has been
   * paid: an accrual is not money that has moved. A clawback after release
   * is a different problem and this deliberately refuses it rather than
   * pretending to handle it.
   */
  async clawBack(code: string, externalId: string, brandId: string, reason: string) {
    const conversion = await this.prisma.conversion.findFirst({
      where: { externalId, promoCode: { code: code.toUpperCase() } },
      include: {
        commission: true,
        promoCode: { include: { campaign: { select: { brandId: true } }, } },
      },
    });
    if (!conversion || conversion.promoCode?.campaign.brandId !== brandId) {
      throw new NotFoundException('No such sale.');
    }
    const accrual = conversion.commission;
    if (!accrual) throw new BadRequestException('That sale earned no commission to reverse.');
    if (accrual.status === CommissionStatus.CLAWED_BACK) return accrual;
    if (accrual.status === CommissionStatus.RELEASED) {
      throw new BadRequestException(
        'That commission has already been paid. Recovering it is a refund, not a clawback, and has to go through the escrow it was released from.',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      /**
       * Guarded on status inside the write, not only in the read above.
       *
       * The refusal a few lines up — a released commission is a refund, not a
       * clawback — was enforced by reading the row, deciding, and then writing
       * unconditionally. A settlement committing in that window turns the
       * refusal into exactly the thing it refuses: `settleForEscrow` moves
       * CONFIRMED to RELEASED and pays the creator through the escrow, and this
       * would then overwrite RELEASED with CLAWED_BACK and hand the pool back
       * money that had already left it. The accrual would read reversed while
       * the payment stood.
       *
       * Settlement already does exactly this, and says so in its own comment.
       * Clawback is the one side of the pair that was left on a read-then-write
       * check.
       */
      const claimed = await tx.commissionAccrual.updateMany({
        where: {
          id: accrual.id,
          status: { in: [CommissionStatus.PENDING, CommissionStatus.CONFIRMED] },
        },
        data: {
          status: CommissionStatus.CLAWED_BACK,
          clawedBackAt: new Date(),
          clawedBackReason: reason,
        },
      });

      if (claimed.count === 0) {
        // Somebody settled it between the read and here. Say the same thing the
        // sequential path says, rather than reporting a reversal that did not
        // happen.
        throw new BadRequestException(
          'That commission has already been paid. Recovering it is a refund, not a clawback, and has to go through the escrow it was released from.',
        );
      }

      // Only once the claim is won: a pool given back money that was never
      // set aside is the same defect in the other direction.
      const terms = await tx.affiliateTerms.findUnique({
        where: { campaignId: accrual.campaignId },
      });
      if (terms) {
        await tx.affiliateTerms.update({
          where: { id: terms.id },
          data: { accruedMinor: { decrement: accrual.commissionMinor } },
        });
      }

      return tx.commissionAccrual.findUniqueOrThrow({ where: { id: accrual.id } });
    });

    await this.audit.record({
      userId: brandId,
      action: 'affiliate.commission_clawed_back',
      resourceType: 'commissionAccrual',
      resourceId: accrual.id,
      metadata: { reason, amountMinor: accrual.commissionMinor.toString() },
    });

    return updated;
  }

  // ── Reading ─────────────────────────────────────────────────────────

  /** What a creator has earned on affiliate work, and what is payable. */
  async earningsFor(creatorId: string) {
    const rows = await this.prisma.commissionAccrual.groupBy({
      by: ['status'],
      where: { creatorId },
      _sum: { commissionMinor: true },
      _count: true,
    });

    const by = (s: CommissionStatus) =>
      rows.find((r) => r.status === s)?._sum.commissionMinor ?? 0n;

    return {
      pendingMinor: by(CommissionStatus.PENDING),
      confirmedMinor: by(CommissionStatus.CONFIRMED),
      releasedMinor: by(CommissionStatus.RELEASED),
      clawedBackMinor: by(CommissionStatus.CLAWED_BACK),
      counts: Object.fromEntries(rows.map((r) => [r.status, r._count])),
    };
  }

  /**
   * Each accrual with the date it becomes payable.
   *
   * `earningsFor` returns totals by status, which answers "how much" and not
   * "when" — and when is the question a creator planning their month is
   * actually asking. Terminal states are left out: a reversed commission is
   * not incoming, and a released one has already arrived.
   */
  async upcomingFor(creatorId: string) {
    return this.prisma.commissionAccrual.findMany({
      where: {
        creatorId,
        status: { in: [CommissionStatus.PENDING, CommissionStatus.CONFIRMED] },
      },
      orderBy: { payableAt: 'asc' },
      select: {
        id: true,
        status: true,
        commissionMinor: true,
        payableAt: true,
        campaign: { select: { id: true, title: true } },
      },
    });
  }

  // ── Paying it ───────────────────────────────────────────────────────

  /**
   * What this brand owes in confirmed commissions, by creator.
   *
   * The question a brand has to answer before it can pay anybody, and there
   * was no way to ask it. Confirmed only: a PENDING commission is still inside
   * its refund window and paying it early is money the brand may have to chase.
   */
  async payoutsDue(brandId: string) {
    const rows = await this.prisma.commissionAccrual.findMany({
      where: {
        status: CommissionStatus.CONFIRMED,
        campaign: { brandId },
      },
      select: {
        id: true, commissionMinor: true, payableAt: true,
        creator: { select: { id: true, name: true, handle: true, avatarUrl: true } },
        campaign: { select: { id: true, title: true } },
      },
      orderBy: { payableAt: 'asc' },
    });

    const byCreator = new Map<string, {
      creator: (typeof rows)[number]['creator'];
      campaign: (typeof rows)[number]['campaign'];
      totalMinor: bigint;
      oldestPayableAt: Date | null;
      count: number;
    }>();

    for (const r of rows) {
      // Grouped per creator *and* campaign: an escrow is funded against one
      // campaign, so a total spanning two of them is not a figure anybody can
      // pay in one go.
      const key = `${r.creator.id}:${r.campaign.id}`;
      const existing = byCreator.get(key) ?? {
        creator: r.creator, campaign: r.campaign,
        totalMinor: 0n, oldestPayableAt: r.payableAt, count: 0,
      };
      existing.totalMinor += r.commissionMinor;
      existing.count += 1;
      byCreator.set(key, existing);
    }

    return [...byCreator.values()]
      .map((g) => ({ ...g, totalMinor: g.totalMinor.toString() }))
      .sort((a, b) => Number(BigInt(b.totalMinor) - BigInt(a.totalMinor)));
  }

  /**
   * Close commissions against an escrow that has already paid the creator.
   *
   * `CommissionStatus.RELEASED` was documented as "the money moved through
   * escrow" and written by nothing — a commission became payable and stayed
   * that way forever. This is the missing step, and it deliberately moves no
   * money: the brand funds and releases an escrow the ordinary way, and this
   * records which commissions that release paid off.
   *
   * Reading the escrow rather than writing it is also what keeps the fee
   * question answered once. The payout is an ordinary escrow, so it already
   * carries the platform fee and the withholdings taken at funding — affiliate
   * needs no fee of its own.
   */
  async settle(escrowId: string, brandId: string, creatorId: string) {
    const escrow = await this.prisma.escrow.findUnique({
      where: { id: escrowId },
      select: {
        id: true, brandId: true, creatorId: true, campaignId: true,
        status: true, releasedAmount: true,
      },
    });

    const verdict = maySettle(escrow, brandId, creatorId);
    if (!verdict.ok) {
      // "Escrow not found" is a 404; anything else is a state the caller can
      // act on.
      if (verdict.reason === 'Escrow not found') throw new NotFoundException(verdict.reason);
      throw new BadRequestException(verdict.reason);
    }

    const [accruals, alreadySettled] = await Promise.all([
      this.prisma.commissionAccrual.findMany({
        where: {
          creatorId,
          campaignId: escrow!.campaignId,
          status: CommissionStatus.CONFIRMED,
        },
        select: { id: true, commissionMinor: true },
        orderBy: { payableAt: 'asc' },
      }),
      this.prisma.commissionAccrual.aggregate({
        where: { escrowId, status: CommissionStatus.RELEASED },
        _sum: { commissionMinor: true },
      }),
    ]);

    let plan;
    try {
      plan = planSettlement({
        accruals,
        releasedMinor: escrow!.releasedAmount,
        alreadySettledMinor: alreadySettled._sum.commissionMinor ?? 0n,
      });
    } catch (err) {
      if (err instanceof NothingToSettle) throw new BadRequestException(err.message);
      throw err;
    }

    const releasedAt = new Date();
    /**
     * Guarded on status inside the write, not only in the read above.
     *
     * Two settlements racing would both plan against the same CONFIRMED rows.
     * `status: CONFIRMED` in the where clause means the second one updates
     * nothing, and `count` tells us it happened rather than letting a
     * duplicate look like a success.
     */
    const updated = await this.prisma.commissionAccrual.updateMany({
      where: { id: { in: plan.settle }, status: CommissionStatus.CONFIRMED },
      data: { status: CommissionStatus.RELEASED, releasedAt, escrowId },
    });

    if (updated.count === 0) {
      throw new BadRequestException('Those commissions were settled by another request.');
    }

    await this.audit.record({
      userId: brandId,
      action: 'affiliate.settled',
      resourceType: 'escrow',
      resourceId: escrowId,
      metadata: {
        creatorId,
        commissions: updated.count,
        settledMinor: plan.settledMinor.toString(),
      },
    });

    return {
      settled: updated.count,
      settledMinor: plan.settledMinor.toString(),
      remainingMinor: plan.remainingMinor.toString(),
      note: plan.note,
    };
  }

  /** The codes a creator holds, with what each has actually driven. */
  async codesFor(creatorId: string) {
    return this.prisma.promoCode.findMany({
      where: { creatorId },
      orderBy: { createdAt: 'desc' },
      include: { campaign: { select: { id: true, title: true } } },
    });
  }

  /**
   * Move accruals past their hold into CONFIRMED.
   *
   * Run on a schedule. Separate from redemption because the passage of time
   * is not an event anybody sends us, and a commission that only becomes
   * payable when the next sale happens to arrive would leave a creator
   * waiting on a stranger.
   */
  async confirmMatured(now = new Date()) {
    const { count } = await this.prisma.commissionAccrual.updateMany({
      where: { status: CommissionStatus.PENDING, payableAt: { lte: now } },
      data: { status: CommissionStatus.CONFIRMED },
    });
    return { confirmed: count };
  }
}
