import { LedgerDirection, type PrismaClient } from '@prisma/client';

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
 */
export async function seedFundedEscrow(
  prisma: PrismaClient,
  params: {
    campaignId: string;
    brandId: string;
    creatorId: string;
    /** Paise. */
    amount: bigint;
    platformFee: bigint;
    creatorAmount: bigint;
    /** Must be unique per run — the column is unique. */
    fundingKey: string;
  },
) {
  const escrow = await prisma.escrow.create({
    data: {
      campaignId: params.campaignId,
      brandId: params.brandId,
      creatorId: params.creatorId,
      amount: params.amount,
      platformFee: params.platformFee,
      creatorAmount: params.creatorAmount,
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
