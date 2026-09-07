import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EscrowStatus, TaxEntityType } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';
import {
  GST_ON_COMMISSION_BPS,
  financialYearRangeUtc,
  tdsBpsFor,
  type Deductee,
  type WithholdingRates,
} from './withholding';

/**
 * Which withholding rates a particular deal attracts.
 *
 * The arithmetic lives in `withholding.ts` and knows nothing about the
 * database; this is the part that looks up who is being paid and what the
 * company is registered to collect.
 *
 * **Both taxes are off until the company is registered to charge them.** GST on
 * the commission requires a GSTIN and TDS requires a TAN, and deducting either
 * without one is not a cautious over-collection — it is money taken from a
 * creator that cannot be deposited anywhere or credited to anyone. So an
 * unconfigured deployment produces zero rates and behaves exactly as the
 * platform did before this existed, and turning the registrations on is a
 * configuration change rather than a release.
 */
@Injectable()
export class WithholdingService {
  private readonly log = new Logger(WithholdingService.name);

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
  ) {}

  /** Set once the company can actually issue a tax invoice. */
  gstin(): string | null {
    return this.config.get<string>('PLATFORM_GSTIN')?.trim() || null;
  }

  /** Set once the company can actually deposit a deduction. */
  tan(): string | null {
    return this.config.get<string>('PLATFORM_TAN')?.trim() || null;
  }

  /** The platform's own GST state code, for CGST+SGST versus IGST. */
  stateCode(): string {
    return this.config.get<string>('PLATFORM_STATE_CODE')?.trim() || '';
  }

  /**
   * Rates for one deal, at the moment it is funded.
   *
   * `feeBps` is passed in rather than read here: the fee is the wallet's
   * concern and is already snapshotted onto the escrow by the caller. This
   * function only decides the two tax rates that sit beside it.
   */
  async ratesFor(creatorUserId: string, gross: bigint, feeBps: number): Promise<WithholdingRates> {
    const gstBps = this.gstin() ? GST_ON_COMMISSION_BPS : 0;

    if (!this.tan()) return { feeBps, gstBps, tdsBps: 0 };

    const profile = await this.prisma.taxProfile.findUnique({
      where: { userId: creatorUserId },
      select: { panLast4: true, entityType: true },
    });

    const deductee: Deductee = {
      /**
       * A PAN is "on file" when the last-four is stored, not when the encrypted
       * value is. The two are written together and only `panLast4` can be read
       * without the key, so asking about it keeps this path free of decryption
       * — and a rate decision should never be able to fail because a key is
       * misconfigured.
       */
      hasPan: Boolean(profile?.panLast4),
      isIndividualOrHuf:
        profile?.entityType === undefined ||
        profile.entityType === TaxEntityType.INDIVIDUAL ||
        profile.entityType === TaxEntityType.HUF,
      grossCreditedThisYear: await this.grossCreditedThisYear(creatorUserId),
    };

    return { feeBps, gstBps, tdsBps: tdsBpsFor(deductee, gross) };
  }

  /**
   * Gross credited to a creator so far this financial year, in paise.
   *
   * Summed over escrows that were actually paid for — a `PENDING_PAYMENT` row
   * is an intention, and counting it would push a creator over the threshold on
   * the strength of a deal that never funded. Cancelled and refunded escrows
   * are excluded for the same reason: nothing was credited.
   */
  async grossCreditedThisYear(creatorUserId: string, at = new Date()): Promise<bigint> {
    const { start, end } = financialYearRangeUtc(at);

    const result = await this.prisma.escrow.aggregate({
      _sum: { amount: true },
      where: {
        creatorId: creatorUserId,
        fundedAt: { gte: start, lt: end },
        /**
         * Rupees only.
         *
         * The threshold is ₹5,00,000 in paise and the sum is compared against
         * it directly, so a deal in any other currency would be added to it as
         * though its minor units were paise — 300000 cents and 300000 paise are
         * the same integer and different money, which is the same confusion the
         * funding webhook already refuses. Everything is INR today; this is
         * what keeps that assumption from becoming a silent one.
         */
        currency: 'INR',
        status: {
          in: [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE, EscrowStatus.RELEASED],
        },
      },
    });

    return result._sum.amount ?? 0n;
  }
}
