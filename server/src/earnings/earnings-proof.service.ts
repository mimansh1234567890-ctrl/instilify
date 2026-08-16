import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { EscrowStatus, LedgerAccountType, LedgerDirection, Prisma } from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../common/prisma.service';
import { fromMinor } from '../common/money';

/**
 * A creator's earnings on Instilify, stated in a form someone else can check.
 *
 * This is the thing the platform has that nobody else can produce. A creator
 * asking a landlord, a bank or a visa officer to believe what they earn has
 * screenshots of a payments app and a spreadsheet. Instilify holds the other
 * half — approved work, a double-entry ledger, an audit row on every
 * transition — so it can state a figure and hand over something that verifies
 * against the record rather than asking to be trusted.
 *
 * ── The terminology is load-bearing ────────────────────────────────────
 *
 * This is **verified Instilify earnings**. It is never "income verification"
 * and never "verified income". It covers this platform only and excludes every
 * rupee earned anywhere else, and "income verification" carries a regulatory
 * meaning in lending and visa contexts that this data does not support. Saying
 * it would be the same class of error as the fabricated payout history removed
 * from this product earlier, except aimed at someone's mortgage application.
 *
 * Every page this issues says what it counts and what it does not.
 */

/** Rounded down so a proof never overstates. */
const HMAC_ALGO = 'sha256';

@Injectable()
export class EarningsProofService {
  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private audit: AuditService,
  ) {}

  /**
   * What this creator was actually paid, between two dates.
   *
   * The ledger is the source, not the wallet cache and not the transaction
   * list. `USER_AVAILABLE` credits arising from escrow releases are money that
   * genuinely moved: each one was posted inside a release transaction against
   * an approved milestone, balanced against a debit from `ESCROW_HELD`.
   *
   * Deliberately **not** counted:
   *
   *   • payouts — moving your own balance to your own bank is not earning
   *   • pending or failed releases — no posting exists for them
   *   • dispute awards — those post under a different reference, and money
   *     awarded by staff after a disagreement is not the same claim as money a
   *     brand released against work it accepted
   *   • anything on an escrow still awaiting payment
   */
  async compute(creatorId: string, periodStart: Date, periodEnd: Date) {
    if (periodEnd <= periodStart) {
      throw new BadRequestException('The period has to end after it starts');
    }
    if (periodEnd.getTime() > Date.now()) {
      throw new BadRequestException('A period cannot run into the future');
    }

    const account = await this.prisma.ledgerAccount.findFirst({
      where: { type: LedgerAccountType.USER_AVAILABLE, userId: creatorId, currency: 'INR' },
      select: { id: true },
    });
    if (!account) {
      return { grossPaise: 0n, dealCount: 0, brandCount: 0, escrowIds: [] as string[] };
    }

    const entries = await this.prisma.ledgerEntry.findMany({
      where: {
        accountId: account.id,
        direction: LedgerDirection.CREDIT,
        createdAt: { gte: periodStart, lte: periodEnd },
        // Releases only. The reference is the escrow they came from.
        posting: { refType: 'escrow', description: { startsWith: 'Escrow released' } },
      },
      select: { amount: true, posting: { select: { refId: true } } },
    });

    const escrowIds = [...new Set(entries.map((e) => e.posting.refId).filter((id): id is string => !!id))];
    const grossPaise = entries.reduce((sum, e) => sum + e.amount, 0n);

    // Distinct brands, because "₹4L from one brand" and "₹4L from nine" are
    // different facts about a career.
    const escrows = escrowIds.length
      ? await this.prisma.escrow.findMany({
          where: { id: { in: escrowIds } },
          select: { brandId: true },
        })
      : [];

    return {
      grossPaise,
      dealCount: escrowIds.length,
      brandCount: new Set(escrows.map((e) => e.brandId)).size,
      escrowIds,
    };
  }

  /**
   * Issues a proof for a period, or returns the one already issued.
   *
   * The figures are frozen at issue. A proof is a statement about a period that
   * has closed, so recomputing it later — after a dispute award, say — would
   * change a document somebody has already handed to a third party. If the
   * record changes, the honest move is to revoke and issue a new one, which is
   * why `revokedAt` exists.
   */
  async issue(creatorId: string, periodStart: Date, periodEnd: Date) {
    const existing = await this.prisma.earningsProof.findUnique({
      where: { creatorId_periodStart_periodEnd: { creatorId, periodStart, periodEnd } },
    });
    if (existing && !existing.revokedAt) return this.present(existing);

    const totals = await this.compute(creatorId, periodStart, periodEnd);
    if (totals.dealCount === 0) {
      throw new BadRequestException('There are no settled payments in that period to prove');
    }

    const signature = this.sign({
      creatorId,
      periodStart,
      periodEnd,
      grossPaise: totals.grossPaise,
      dealCount: totals.dealCount,
      brandCount: totals.brandCount,
    });

    const proof = await this.prisma.earningsProof
      .upsert({
        where: { creatorId_periodStart_periodEnd: { creatorId, periodStart, periodEnd } },
        create: {
          creatorId,
          periodStart,
          periodEnd,
          dealCount: totals.dealCount,
          brandCount: totals.brandCount,
          grossPaise: totals.grossPaise,
          signature,
        },
        // Reissuing a revoked proof for the same period replaces it, which is
        // the correction path rather than a second contradictory document.
        update: {
          dealCount: totals.dealCount,
          brandCount: totals.brandCount,
          grossPaise: totals.grossPaise,
          signature,
          issuedAt: new Date(),
          revokedAt: null,
        },
      })
      .catch((err) => {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new BadRequestException('A proof for this period is already being issued');
        }
        throw err;
      });

    await this.audit.record({
      userId: creatorId,
      action: 'earnings_proof.issued',
      resourceType: 'earnings_proof',
      resourceId: proof.id,
      metadata: {
        periodStart: periodStart.toISOString(),
        periodEnd: periodEnd.toISOString(),
        grossPaise: totals.grossPaise.toString(),
        dealCount: totals.dealCount,
      },
    });

    return this.present(proof);
  }

  /** The creator's own proofs. Nobody else's. */
  async mine(creatorId: string) {
    const rows = await this.prisma.earningsProof.findMany({
      where: { creatorId },
      orderBy: { issuedAt: 'desc' },
    });
    return rows.map((r) => this.present(r));
  }

  /**
   * Withdraws a proof.
   *
   * The creator's to revoke, because it is their document and their figures.
   * The row is kept — a proof someone may already have shown to a third party
   * should be answerable later, and deleting it would make "was this ever
   * real?" unanswerable.
   */
  async revoke(id: string, creatorId: string) {
    const proof = await this.prisma.earningsProof.findUnique({ where: { id } });
    if (!proof || proof.creatorId !== creatorId) throw new NotFoundException('Proof not found');
    if (proof.revokedAt) return this.present(proof);

    const updated = await this.prisma.earningsProof.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
    await this.audit.record({
      userId: creatorId,
      action: 'earnings_proof.revoked',
      resourceType: 'earnings_proof',
      resourceId: id,
      metadata: {},
    });
    return this.present(updated);
  }

  /**
   * Reads a proof from its signature, for whoever was handed the link.
   *
   * The signature covers the figures, so a link with an edited amount does not
   * open — which is the whole point of signing rather than publishing an id.
   * Constant-time comparison, like the receipts it borrows the scheme from.
   */
  async verify(id: string, signature: string) {
    const proof = await this.prisma.earningsProof.findUnique({
      where: { id },
      include: { creator: { select: { name: true, handle: true } } },
    });
    if (!proof) throw new NotFoundException('Proof not found');

    const expected = this.sign({
      creatorId: proof.creatorId,
      periodStart: proof.periodStart,
      periodEnd: proof.periodEnd,
      grossPaise: proof.grossPaise,
      dealCount: proof.dealCount,
      brandCount: proof.brandCount,
    });
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new NotFoundException('Proof not found');
    }

    return {
      valid: !proof.revokedAt,
      revoked: !!proof.revokedAt,
      creator: proof.creator,
      periodStart: proof.periodStart,
      periodEnd: proof.periodEnd,
      dealCount: proof.dealCount,
      brandCount: proof.brandCount,
      grossPaise: proof.grossPaise,
      issuedAt: proof.issuedAt,
    };
  }

  /**
   * The page a third party actually reads.
   *
   * The scope statement is not a disclaimer in small print at the bottom — it
   * is in the document, above the number, because someone reading this is
   * deciding something and needs to know what the figure does not include
   * before they read it, not after.
   */
  html(data: Awaited<ReturnType<EarningsProofService['verify']>>, baseUrl: string): string {
    const esc = (v: string) =>
      v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const date = (d: Date) =>
      new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Verified Instilify earnings · ${esc(data.creator.name)}</title>
  <style>
    :root { color-scheme: light; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
           background: #f4f4f7; color: #14142e; margin: 0; padding: 28px 16px; }
    .card { max-width: 560px; margin: 0 auto; background: #fff; border-radius: 16px;
            padding: 32px; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
    .revoked { background: #fdecec; border: 1px solid #f5b5b5; border-radius: 10px;
               padding: 14px; margin-bottom: 20px; color: #8b1f1f; font-size: 14px; }
    h1 { font-size: 15px; text-transform: uppercase; letter-spacing: .9px; color: #6b6b8d;
         margin: 0 0 4px; font-weight: 700; }
    .who { font-size: 22px; font-weight: 700; margin: 0 0 20px; }
    .scope { background: #f0f0f5; border-radius: 10px; padding: 14px; font-size: 13px;
             line-height: 20px; color: #4a4a68; margin-bottom: 22px; }
    .amount { font-size: 40px; font-weight: 800; letter-spacing: -1px; }
    .period { color: #6b6b8d; font-size: 14px; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-top: 22px; }
    td { padding: 10px 0; border-bottom: 1px solid #ececf2; font-size: 14px; }
    td:last-child { text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; }
    .foot { margin-top: 26px; border-top: 1px solid #ececf2; padding-top: 16px;
            color: #6b6b8d; font-size: 12px; line-height: 19px; }
    @media print { body { background: #fff; padding: 0; } .card { box-shadow: none; padding: 0; } }
  </style>
</head>
<body>
  <div class="card">
    ${
      data.revoked
        ? `<div class="revoked"><strong>This proof has been withdrawn.</strong> The creator revoked it, so it should not be relied on. Ask them for a current one.</div>`
        : ''
    }
    <h1>Verified Instilify earnings</h1>
    <p class="who">${esc(data.creator.name)}${data.creator.handle ? ` · @${esc(data.creator.handle)}` : ''}</p>

    <div class="scope">
      <strong>What this is.</strong> Money released to this creator through Instilify
      between the dates below, for work a brand approved. Every figure comes from
      Instilify's own double-entry ledger.
      <br /><br />
      <strong>What this is not.</strong> This is not a statement of total income. It
      excludes everything earned outside Instilify, and it is not an income
      verification for lending, tax or immigration purposes.
    </div>

    <div class="amount">₹${fromMinor(data.grossPaise).toLocaleString('en-IN')}</div>
    <div class="period">${date(data.periodStart)} — ${date(data.periodEnd)}</div>

    <table>
      <tr><td>Deals settled</td><td>${data.dealCount}</td></tr>
      <tr><td>Brands paid by</td><td>${data.brandCount}</td></tr>
      <tr><td>Issued</td><td>${date(data.issuedAt)}</td></tr>
    </table>

    <div class="foot">
      Each payment counted here was released from escrow against a milestone the
      brand had approved. Payouts to a bank account are not counted — moving your
      own balance is not earning.
      <br /><br />
      This page is signed. Editing any figure in the link breaks it and the page
      will not open.
      <br /><br />
      <a href="${esc(baseUrl)}">instilify</a>
    </div>
  </div>
</body>
</html>`;
  }

  // ── internals ──────────────────────────────────────────────────────

  /**
   * Signs the figures, not just the id.
   *
   * Every number a reader relies on is inside the signature, so a link cannot
   * be edited to claim a larger amount. The same HMAC scheme the receipts and
   * agreements already use, rather than a second one — one signing convention
   * is easier to reason about than two.
   */
  private sign(p: {
    creatorId: string;
    periodStart: Date;
    periodEnd: Date;
    grossPaise: bigint;
    dealCount: number;
    brandCount: number;
  }): string {
    const secret = this.config.get<string>('JWT_SECRET')!;
    const payload = [
      'earnings',
      p.creatorId,
      p.periodStart.toISOString(),
      p.periodEnd.toISOString(),
      p.grossPaise.toString(),
      p.dealCount,
      p.brandCount,
    ].join(':');
    return createHmac(HMAC_ALGO, secret).update(payload).digest('hex');
  }

  private present(proof: {
    id: string;
    periodStart: Date;
    periodEnd: Date;
    dealCount: number;
    brandCount: number;
    grossPaise: bigint;
    signature: string;
    issuedAt: Date;
    revokedAt: Date | null;
  }) {
    return {
      id: proof.id,
      periodStart: proof.periodStart,
      periodEnd: proof.periodEnd,
      dealCount: proof.dealCount,
      brandCount: proof.brandCount,
      grossPaise: proof.grossPaise,
      issuedAt: proof.issuedAt,
      revokedAt: proof.revokedAt,
      /** The shareable link. The signature is what makes it verifiable. */
      sharePath: `/proof/${proof.id}?s=${proof.signature}`,
    };
  }
}
