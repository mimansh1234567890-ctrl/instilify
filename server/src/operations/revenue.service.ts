import { Injectable } from '@nestjs/common';
import { EscrowStatus, LedgerAccountType, LedgerDirection } from '@prisma/client';
import { PrismaService } from '../common/prisma.service';

/**
 * What the platform has actually earned, derived from ledger postings.
 *
 * ── Why not read `Escrow.platformFee` ──────────────────────────────────
 *
 * Because that column is what a deal was *priced* at, and this question is what
 * the platform *has*. They separate the moment anything goes wrong: an escrow
 * cancelled after a partial release recognises a pro-rata slice of its fee and
 * refunds the rest, and a summed `platformFee` would report money the platform
 * never kept. Postings are the only record that survives cancellation, partial
 * release, refund and replay with the arithmetic intact.
 *
 * That choice also makes the report immune to the failure modes the rest of the
 * money spine is built around: a duplicate webhook cannot double-count because
 * `LedgerPosting.idempotencyKey` is unique, and a settlement left in an UNKNOWN
 * state contributes nothing until it resolves into a posting — which is the
 * honest answer, not a zero dressed up as certainty.
 *
 * ── What this deliberately does not say ────────────────────────────────
 *
 * Net revenue. The payment provider takes its own cut on the way through, and
 * nothing in this repository records it: no settlement fee, no MDR, no
 * reconciliation file. Subtracting a guessed percentage would produce a number
 * that looks authoritative and is invented, so provider fees are reported as
 * unavailable and net revenue is not computed at all.
 */
@Injectable()
export class RevenueService {
  constructor(private prisma: PrismaService) {}

  async summary(params: { from?: Date; to?: Date; currency?: string }) {
    const { from, to, currency } = params;

    const feeAccounts = await this.prisma.ledgerAccount.findMany({
      where: { type: LedgerAccountType.PLATFORM_FEE, ...(currency ? { currency } : {}) },
      select: { id: true, currency: true },
    });

    /**
     * No early return when there is no fee account yet.
     *
     * Ledger accounts are created lazily, on first posting, so a platform that
     * has funded deals but not yet completed one has no PLATFORM_FEE account at
     * all. Returning empty there reported "no revenue activity" while real
     * money sat reserved in escrow — the reserved figure below is exactly what
     * that operator needs to see.
     */
    const entries = feeAccounts.length === 0 ? [] : await this.prisma.ledgerEntry.findMany({
      where: {
        accountId: { in: feeAccounts.map((a) => a.id) },
        ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
      },
      select: {
        amount: true,
        direction: true,
        currency: true,
        posting: { select: { refType: true, refId: true } },
      },
    });

    /**
     * A credit to PLATFORM_FEE is revenue recognised; a debit is revenue given
     * back. Direction carries the sign — `amount` is always positive — so the
     * two are counted separately rather than netted into a single figure that
     * would hide how much was reversed.
     */
    const byCurrency = new Map<string, { recognised: bigint; reversed: bigint; deals: Set<string> }>();
    for (const e of entries) {
      const row =
        byCurrency.get(e.currency) ??
        { recognised: 0n, reversed: 0n, deals: new Set<string>() };
      if (e.direction === LedgerDirection.CREDIT) row.recognised += e.amount;
      else row.reversed += e.amount;
      if (e.posting?.refId) row.deals.add(e.posting.refId);
      byCurrency.set(e.currency, row);
    }

    /**
     * Fees on escrows that are funded but not finished.
     *
     * This one *is* read from `Escrow.platformFee`, and it is labelled
     * "reserved" rather than earned for exactly that reason: the money is
     * sitting in ESCROW_HELD, it has not been recognised, and a cancellation
     * tomorrow could hand most of it back. It is a forward-looking figure and
     * the naming has to keep saying so.
     */
    const openEscrows = await this.prisma.escrow.findMany({
      where: {
        status: { in: [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE] },
        ...(currency ? { currency } : {}),
        ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
      },
      select: { platformFee: true, currency: true, feeBps: true },
    });

    const reservedByCurrency = new Map<string, bigint>();
    for (const e of openEscrows) {
      reservedByCurrency.set(e.currency, (reservedByCurrency.get(e.currency) ?? 0n) + e.platformFee);
    }

    const currencies = new Set([...byCurrency.keys(), ...reservedByCurrency.keys()]);

    return {
      window: { from: from?.toISOString() ?? null, to: to?.toISOString() ?? null },
      currencies: [...currencies].sort().map((code) => {
        const row = byCurrency.get(code) ?? { recognised: 0n, reversed: 0n, deals: new Set<string>() };
        return {
          currency: code,
          // Strings, not numbers: these are BigInt minor units and JSON has no
          // integer wide enough to be trusted with money.
          grossPlatformFees: (row.recognised + row.reversed).toString(),
          recognisedPlatformRevenue: row.recognised.toString(),
          reversedPlatformFees: row.reversed.toString(),
          reservedPlatformFees: (reservedByCurrency.get(code) ?? 0n).toString(),
          dealsContributing: row.deals.size,
          providerFees: PROVIDER_FEES_UNAVAILABLE,
          netPlatformRevenue: NET_REVENUE_UNAVAILABLE,
        };
      }),
      /**
       * The rates in force, distinct from the rates that priced past deals.
       * Every escrow carries its own `feeBps`, so a report covering a rate
       * change shows more than one here — which is the point of surfacing it.
       */
      feeRatesObserved: [...new Set(openEscrows.map((e) => e.feeBps))].sort((a, b) => a - b),
      derivedFrom: 'ledger postings',
    };
  }

  private empty(from?: Date, to?: Date, currency?: string) {
    return {
      window: { from: from?.toISOString() ?? null, to: to?.toISOString() ?? null },
      currencies: currency ? [] : [],
      feeRatesObserved: [],
      derivedFrom: 'ledger postings',
    };
  }
}

/**
 * Not a number, and deliberately not zero.
 *
 * Zero would be read as "the provider charges nothing", which is false. The
 * string says what is actually true: nobody has recorded it yet.
 */
export const PROVIDER_FEES_UNAVAILABLE =
  'Unverified / unavailable — no settlement fee data is recorded';

export const NET_REVENUE_UNAVAILABLE =
  'Not calculable until provider fees are recorded — gross fees are not net revenue';
