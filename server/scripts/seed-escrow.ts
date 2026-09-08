import { LedgerDirection, type PrismaClient } from '@prisma/client';

import { splitWithholdings, type WithholdingRates } from '../src/tax/withholding';

/**
 * A funded escrow that is funded in the books as well as in the row.
 *
 * ── Why this exists ────────────────────────────────────────────────────
 *
 * Six verification scripts created escrows with `status: 'FUNDED'` and then
 * released against them. The row said the money was there; the ledger was never
 * told. Every release therefore debited ESCROW_HELD with no matching credit,
 * and months of runs accumulated to **ESCROW_HELD = −₹5,19,000** in the
 * development database — while `reconcile()` reported balanced the whole time,
 * because each individual posting balanced perfectly.
 *
 * The integrity detector found it immediately, which is the strongest argument
 * for the detector and the strongest argument against the fixtures. The right
 * response is not to relax the detector: it is to make the fixture create a
 * state the application could actually produce.
 *
 * ── What this does, and what it deliberately does not ──────────────────
 *
 * It writes the escrow **and** the funding posting the payment webhook would
 * write: DEBIT PLATFORM_CASH, CREDIT ESCROW_HELD, referenced to the escrow so
 * per-escrow attribution works. That is the only ledger movement funding makes.
 *
 * It does not pretend to be the payment path. There are no Cashfree
 * credentials in this repository, so no script can produce a real charge — the
 * scripts say so where they call this, and that honesty is the point. What this
 * guarantees is narrower and sufficient: the books afterwards say exactly what
 * they would say if a brand really had paid.
 *
 * ── The withholdings, for the same reason ──────────────────────────────
 *
 * This took `platformFee` and `creatorAmount` and nothing else, which stopped
 * being a state the application could produce the moment funding began
 * withholding GST and s.194-O TDS as well. A fixture escrow on a platform with
 * a TAN would carry a fee and no deduction — so a release against it would post
 * no tax, write no `TdsRecord`, and quietly demonstrate the exact bug the tax
 * spine exists to prevent.
 *
 * So the split is no longer passed in at all: the caller names the deal value
 * and the rates, and `splitWithholdings` — the same function funding uses —
 * produces the four parts. A fixture cannot then disagree with the application
 * about what a ₹3,000 deal is worth, which is what happened when seven scripts
 * each carried their own hand-written `platformFee` and `creatorAmount`.
 *
 * These scripts are not covered by either tsconfig, so nothing would have
 * flagged the drift; the arithmetic being borrowed rather than copied is the
 * only guard available here.
 */
export async function seedFundedEscrow(
  prisma: PrismaClient,
  params: {
    campaignId: string;
    brandId: string;
    creatorId: string;
    /** The deal value, in paise. The split is derived, never passed. */
    amount: bigint;
    /**
     * What the platform was registered to withhold when this deal was funded.
     *
     * Defaults to the unregistered shape — 5% fee, no GST, no TDS — which is
     * what every caller of this fixture was already producing by hand and what
     * a deployment without a GSTIN or a TAN still produces today.
     */
    rates?: WithholdingRates;
    /** Must be unique per run — the column is unique. */
    fundingKey: string;
  },
) {
  const rates = params.rates ?? { feeBps: 500, gstBps: 0, tdsBps: 0 };
  const split = splitWithholdings(params.amount, rates);

  const escrow = await prisma.escrow.create({
    data: {
      campaignId: params.campaignId,
      brandId: params.brandId,
      creatorId: params.creatorId,
      amount: params.amount,
      platformFee: split.platformFee,
      feeBps: rates.feeBps,
      gstOnFee: split.gstOnFee,
      gstBps: rates.gstBps,
      tdsAmount: split.tds,
      tdsBps: rates.tdsBps,
      creatorAmount: split.creatorAmount,
      status: 'FUNDED',
      fundedAt: new Date(),
      fundingKey: params.fundingKey,
    },
  });

  const [cash, held] = await Promise.all([
    accountFor(prisma, 'PLATFORM_CASH'),
    accountFor(prisma, 'ESCROW_HELD'),
  ]);

  await prisma.ledgerPosting.create({
    data: {
      // Shaped like the webhook's key so it is obvious in a statement where
      // this money came from, and unique so a re-run cannot post twice.
      idempotencyKey: `seed-fund:${escrow.id}`,
      description: 'Campaign funded (verification fixture)',
      refType: 'escrow',
      refId: escrow.id,
      entries: {
        create: [
          { accountId: cash, direction: LedgerDirection.DEBIT, amount: params.amount, currency: 'INR' },
          { accountId: held, direction: LedgerDirection.CREDIT, amount: params.amount, currency: 'INR' },
        ],
      },
    },
  });

  return escrow;
}

/** The platform account of a given type, created once and reused. */
async function accountFor(prisma: PrismaClient, type: 'PLATFORM_CASH' | 'ESCROW_HELD'): Promise<string> {
  const existing = await prisma.ledgerAccount.findFirst({
    where: { type, userId: null, currency: 'INR' },
    select: { id: true },
  });
  if (existing) return existing.id;
  const created = await prisma.ledgerAccount.create({
    data: { type, currency: 'INR' },
    select: { id: true },
  });
  return created.id;
}
