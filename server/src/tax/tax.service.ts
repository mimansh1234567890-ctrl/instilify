import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TaxEntityType } from '@prisma/client';

import { encryptSecret } from '../auth/secret-crypto';
import { PrismaService } from '../common/prisma.service';
import { WithholdingService } from './withholding.service';
import {
  TDS_194O_EXEMPTION_LIMIT,
  financialYearLabelUtc,
  financialYearRangeUtc,
  tdsBpsFor,
} from './withholding';

/** PAN: five letters, four digits, one letter. Uppercased before checking. */
const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$/;

/**
 * A creator's tax identity, and what has been deducted from them.
 *
 * The identity used to be written into `User.metadata` as an untyped JSON
 * blob: unvalidated, unindexed, in clear, beside forty unrelated keys. Those
 * values decide how much money is withheld from every deal the person is paid
 * for, so they are now a table with constraints, and the PAN is encrypted
 * under its own key.
 */
@Injectable()
export class TaxService {
  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private withholding: WithholdingService,
  ) {}

  /**
   * What the app may show about a person's own tax identity.
   *
   * Never the PAN. It is stored so a return can be filed against it, not so it
   * can be read back — the last four are enough for someone to recognise which
   * PAN is on file, and enough for support to confirm it without an operation
   * that decrypts a national identifier.
   */
  async getTaxInfo(userId: string) {
    const profile = await this.prisma.taxProfile.findUnique({
      where: { userId },
      select: {
        panLast4: true,
        panVerified: true,
        gstin: true,
        legalName: true,
        entityType: true,
        stateCode: true,
        taxResidency: true,
        updatedAt: true,
      },
    });

    const gross = await this.withholding.grossCreditedThisYear(userId);
    const deductee = {
      hasPan: Boolean(profile?.panLast4),
      isIndividualOrHuf:
        profile?.entityType === undefined ||
        profile.entityType === TaxEntityType.INDIVIDUAL ||
        profile.entityType === TaxEntityType.HUF,
      grossCreditedThisYear: gross,
    };

    /**
     * The rate once the threshold no longer protects this creator.
     *
     * This asked `tdsBpsFor(deductee, 0n)` — the rate a **zero-rupee** deal
     * would attract, which is zero for anybody still under the limit however
     * close to it they are. A creator ₹4,90,000 into the year was shown "0%"
     * and then deducted on their next ₹50,000 deal, which is exactly the
     * surprise this field exists to prevent.
     *
     * Asking past the limit answers the question the screen is really asking:
     * what happens when a deduction does apply. How much room is left before
     * it does is `thresholdRemaining`, and the two together are what the app
     * needs to say something true.
     */
    const rateBps = tdsBpsFor(deductee, TDS_194O_EXEMPTION_LIMIT + 1n);

    /**
     * How much more can be credited this year before deductions begin.
     *
     * Zero means they have already begun — either the limit is passed, or it
     * never applied: a creator with no PAN is deducted from the first rupee,
     * and so is any entity that is not an individual or a HUF.
     */
    const remainingBefore =
      deductee.hasPan && deductee.isIndividualOrHuf && gross < TDS_194O_EXEMPTION_LIMIT
        ? TDS_194O_EXEMPTION_LIMIT - gross
        : 0n;

    return {
      panLast4: profile?.panLast4 ?? null,
      panOnFile: Boolean(profile?.panLast4),
      panVerified: profile?.panVerified ?? false,
      gstin: profile?.gstin ?? null,
      legalName: profile?.legalName ?? null,
      entityType: profile?.entityType ?? TaxEntityType.INDIVIDUAL,
      stateCode: profile?.stateCode ?? null,
      taxResidency: profile?.taxResidency ?? 'IN',
      /**
       * What the *next* deal will be deducted at, and why.
       *
       * Shown because the difference between 0.1% and 5% is a PAN, and a
       * creator who learns that after a deal is funded cannot fix it — the
       * rate is snapshotted at funding and the shortfall has to be reclaimed
       * in their own return. This is the one place the app can be loud about
       * it while it still costs nothing.
       */
      withholding: {
        active: this.withholding.tan() !== null,
        /** The rate that applies once a deduction is due. */
        nextDealRateBps: rateBps,
        /** Whether one is due on the very next rupee. */
        deductingNow: remainingBefore === 0n,
        /** Paise still creditable before deductions begin. 0 once they have. */
        thresholdRemaining: remainingBefore.toString(),
        grossThisYear: gross.toString(),
        thresholdApplies: TDS_194O_EXEMPTION_LIMIT.toString(),
        financialYear: financialYearLabelUtc(new Date()),
      },
    };
  }

  /**
   * Records a tax identity.
   *
   * Validated rather than trimmed-and-trusted: a malformed PAN stored here is
   * not discovered until a return is rejected, months after the deductions it
   * was supposed to carry.
   */
  async updateTaxInfo(
    userId: string,
    data: {
      panNumber?: string;
      gstNumber?: string;
      legalName?: string;
      taxResidency?: string;
      entityType?: TaxEntityType;
      stateCode?: string;
    },
  ) {
    const update: Record<string, unknown> = {};

    if (data.panNumber !== undefined) {
      const pan = data.panNumber.trim().toUpperCase();
      if (!PAN_PATTERN.test(pan)) {
        throw new BadRequestException('That is not a valid PAN — it is five letters, four digits, then a letter');
      }
      const key = this.config.get<string>('TAX_ENCRYPTION_KEY')?.trim();
      if (!key) {
        /**
         * Refuse rather than store it in clear.
         *
         * Boot validation requires this key wherever a TAN is configured, so
         * reaching here means deductions are not being made anyway and there
         * is nothing to lose by declining. Writing the PAN unencrypted to be
         * helpful would be the one outcome that cannot be undone.
         */
        throw new BadRequestException('PAN cannot be stored: the server has no TAX_ENCRYPTION_KEY configured');
      }
      update.panEnc = encryptSecret(pan, key);
      update.panLast4 = pan.slice(-4);
      // A changed PAN is an unverified PAN. Carrying the old flag forward would
      // mark a number nobody has checked as checked.
      update.panVerified = false;
    }

    if (data.gstNumber !== undefined) {
      const gstin = data.gstNumber.trim().toUpperCase();
      if (gstin !== '' && !GSTIN_PATTERN.test(gstin)) {
        throw new BadRequestException('That is not a valid GSTIN');
      }
      update.gstin = gstin || null;
      // The first two digits of a GSTIN are the state code, so supplying one
      // answers the place-of-supply question for free.
      if (gstin) update.stateCode = gstin.slice(0, 2);
    }

    if (data.stateCode !== undefined) {
      const code = data.stateCode.trim();
      if (code !== '' && !/^\d{2}$/.test(code)) {
        throw new BadRequestException('State code must be the two-digit GST state code');
      }
      update.stateCode = code || null;
    }

    if (data.legalName !== undefined) update.legalName = data.legalName.trim() || null;
    if (data.taxResidency !== undefined) update.taxResidency = data.taxResidency.trim() || 'IN';
    if (data.entityType !== undefined) update.entityType = data.entityType;

    await this.prisma.taxProfile.upsert({
      where: { userId },
      create: { userId, ...update },
      update,
    });

    return this.getTaxInfo(userId);
  }

  /**
   * A creator's deductions for a financial year — their side of Form 26AS.
   *
   * Read from `TdsRecord`, which was written when each deduction was made, and
   * never recomputed. A rate or a threshold that has changed since must not
   * retroactively alter a deduction that has already been taken from someone
   * and possibly already deposited.
   */
  async getTdsStatement(userId: string, financialYear?: string) {
    const year = financialYear ?? financialYearLabelUtc(new Date());

    const records = await this.prisma.tdsRecord.findMany({
      where: { deducteeId: userId, financialYear: year },
      select: {
        escrowId: true,
        section: true,
        grossAmount: true,
        rateBps: true,
        tdsAmount: true,
        quarter: true,
        panLast4: true,
        depositedAt: true,
        challanNumber: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    const total = records.reduce((sum, r) => sum + r.tdsAmount, 0n);
    const gross = records.reduce((sum, r) => sum + r.grossAmount, 0n);
    const deposited = records
      .filter((r) => r.depositedAt !== null)
      .reduce((sum, r) => sum + r.tdsAmount, 0n);

    return {
      financialYear: year,
      grossCredited: gross.toString(),
      tdsDeducted: total.toString(),
      /**
       * Deducted and deposited are different numbers and are reported
       * separately. Only the deposited part can be claimed by the creator; the
       * rest is money Instilify is holding and owes, which is the state that
       * carries interest.
       */
      tdsDeposited: deposited.toString(),
      deductions: records.map((r) => ({
        escrowId: r.escrowId,
        section: r.section,
        quarter: r.quarter,
        panLast4: r.panLast4,
        grossAmount: r.grossAmount.toString(),
        rateBps: r.rateBps,
        tdsAmount: r.tdsAmount.toString(),
        depositedAt: r.depositedAt,
        challanNumber: r.challanNumber,
        deductedAt: r.createdAt,
      })),
    };
  }

  /**
   * What the user earned in a year, from the invoices they issued.
   *
   * This matched on `toUserId` — the party an invoice is billed TO, which is
   * the one who pays it. So a creator's Tax Center totalled what they had
   * been charged and labelled it "Total Income". `create(fromUserId, {
   * toUserId })` settles the direction: the issuer is `fromUserId`, and the
   * issuer is who gets paid.
   *
   * Amounts are paise, like everything else on an invoice. `taxCollected` is
   * the GST charged on those invoices — it is not TDS, and the screen must
   * not label it as tax deducted at source.
   */
  async getTaxSummary(userId: string, fyStartYear: number) {
    /**
     * A year, or a refusal.
     *
     * `Number(req.query.year)` produces NaN for anything that is not a number,
     * and `new Date(NaN, 3, 1)` is an Invalid Date that Prisma rejects deep
     * inside the query — so `?year=abc` answered 500 where it should have
     * answered 400. The `/tax/tds` endpoint beside this one validates its year;
     * this one took a bare `@Query`.
     */
    if (!Number.isInteger(fyStartYear) || fyStartYear < 2000 || fyStartYear > 2200) {
      throw new BadRequestException('year must be the starting calendar year of a financial year, e.g. 2026');
    }

    /**
     * Indian financial year: 1 April to 31 March, in IST.
     *
     * The screen has always shown an "FY 2026-27" badge over a
     * January-to-December total, which is not a period anyone files against
     * here. The boundaries were then built with `new Date(y, 3, 1)`, which is
     * midnight in **the server's** timezone — UTC in production, so five and a
     * half hours of 1 April fell into the previous year while the closing bound
     * claimed them too. Every other date in this module goes through
     * `financialYearRangeUtc`; this one now does as well.
     *
     * Half-open, so an invoice paid on the boundary belongs to exactly one year.
     */
    const { start, end } = financialYearRangeUtc(new Date(Date.UTC(fyStartYear, 6, 1)));

    const [issued, received] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { fromUserId: userId, status: 'PAID', paidAt: { gte: start, lt: end } },
        select: { total: true, taxAmount: true },
      }),
      this.prisma.invoice.findMany({
        where: { toUserId: userId, status: 'PAID', paidAt: { gte: start, lt: end } },
        select: { total: true, taxAmount: true },
      }),
    ]);

    /*
     * Summed in BigInt, which is the rule everywhere else money is added.
     *
     * These accumulated in Number. Integer paise are exact in a Number below
     * 2^53, so nothing was wrong at any figure this platform will reach — but
     * a yearly tax total is the last place to leave a conversion that becomes
     * lossy at some size nobody has written down. The serializer turns a
     * BigInt into a Number on the wire, so the response is byte-identical.
     */
    const sum = (rows: { total: bigint }[]) => rows.reduce((t, r) => t + r.total, 0n);
    const sumTax = (rows: { taxAmount: bigint }[]) => rows.reduce((t, r) => t + r.taxAmount, 0n);

    return {
      fyStartYear,
      /** "2026-27" — the label the Tax Center shows. */
      fy: `${fyStartYear}-${String((fyStartYear + 1) % 100).padStart(2, '0')}`,
      /** Paise. What the user billed and was paid. */
      totalIncome: sum(issued),
      /** Paise. GST charged on those invoices. */
      taxCollected: sumTax(issued),
      /** Paise. What the user was billed and paid out. */
      totalPaid: sum(received),
      taxPaid: sumTax(received),
      invoiceCount: issued.length,
      billCount: received.length,
    };
  }
}
