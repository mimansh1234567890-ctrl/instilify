import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { LedgerAccountType, LedgerDirection, Prisma } from '@prisma/client';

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
      return {
        receivedPaise: 0n,
        tdsWithheldPaise: 0n,
        dealCount: 0,
        brandCount: 0,
        escrowIds: [] as string[],
      };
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

    /*
     * Per escrow, because the deduction is apportioned by it.
     *
     * These credits are release postings, so what they sum to is what actually
     * reached the balance — the fee, the GST on it and the s.194-O deduction
     * were all taken at funding. Calling that `gross` understated the creator's
     * own tax position by exactly the TDS, which is their money, already paid
     * to the department against their PAN and claimable by them.
     */
    const byEscrow = new Map<string, bigint>();
    for (const e of entries) {
      const id = e.posting.refId;
      if (id) byEscrow.set(id, (byEscrow.get(id) ?? 0n) + e.amount);
    }
    const escrowIds = [...byEscrow.keys()];
    const receivedPaise = entries.reduce((sum, e) => sum + e.amount, 0n);

    // Distinct brands, because "₹4L from one brand" and "₹4L from nine" are
    // different facts about a career.
    const escrows = escrowIds.length
      ? await this.prisma.escrow.findMany({
          where: { id: { in: escrowIds } },
          select: { id: true, brandId: true, tdsAmount: true, creatorAmount: true },
        })
      : [];

    /*
     * The deduction attributable to this period's receipts.
     *
     * TDS is withheld once, at funding, against the whole escrow — not again at
     * each release. So a period statement cannot simply add up deductions that
     * happened inside it: it apportions each escrow's deduction by the share of
     * `creatorAmount` that was actually released inside the period. Over a
     * fully released escrow the shares sum back to the whole deduction.
     *
     * Floored, in the same direction as everything else on this document: a
     * proof must never overstate a credit somebody is going to claim.
     */
    const tdsWithheldPaise = escrows.reduce((sum, e) => {
      const received = byEscrow.get(e.id) ?? 0n;
      if (e.creatorAmount <= 0n || received <= 0n) return sum;
      return sum + (e.tdsAmount * received) / e.creatorAmount;
    }, 0n);

    return {
      receivedPaise,
      tdsWithheldPaise,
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
      receivedPaise: totals.receivedPaise,
      tdsWithheldPaise: totals.tdsWithheldPaise,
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
          receivedPaise: totals.receivedPaise,
          tdsWithheldPaise: totals.tdsWithheldPaise,
          signature,
        },
        // Reissuing a revoked proof for the same period replaces it, which is
        // the correction path rather than a second contradictory document.
        update: {
          dealCount: totals.dealCount,
          brandCount: totals.brandCount,
          receivedPaise: totals.receivedPaise,
          tdsWithheldPaise: totals.tdsWithheldPaise,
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
        receivedPaise: totals.receivedPaise.toString(),
        tdsWithheldPaise: totals.tdsWithheldPaise.toString(),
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
      receivedPaise: proof.receivedPaise,
      tdsWithheldPaise: proof.tdsWithheldPaise,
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
      receivedPaise: proof.receivedPaise,
      tdsWithheldPaise: proof.tdsWithheldPaise,
      /** Derived. An accountant needs receipts before the deduction. */
      grossPaise: proof.receivedPaise + proof.tdsWithheldPaise,
      issuedAt: proof.issuedAt,
      /**
       * Printed on the page, so a reader with no account can check it.
       *
       * From the signature this call recomputed rather than the stored column:
       * that is the value the document was just authenticated against, and it
       * is the one a mismatch would already have refused on.
       */
      verificationCode: EarningsProofService.codeFrom(expected),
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

    <div class="amount">₹${fromMinor(data.receivedPaise).toLocaleString('en-IN')}</div>
    <div class="period">${date(data.periodStart)} — ${date(data.periodEnd)}</div>

    <table>
      <tr><td>Received</td><td>₹${fromMinor(data.receivedPaise).toLocaleString('en-IN')}</td></tr>
      <tr><td>Tax deducted at source</td><td>₹${fromMinor(data.tdsWithheldPaise).toLocaleString('en-IN')}</td></tr>
      <tr><td>Before deduction</td><td>₹${fromMinor(data.receivedPaise + data.tdsWithheldPaise).toLocaleString('en-IN')}</td></tr>
      <tr><td>Deals settled</td><td>${data.dealCount}</td></tr>
      <tr><td>Brands paid by</td><td>${data.brandCount}</td></tr>
      <tr><td>Issued</td><td>${date(data.issuedAt)}</td></tr>
    </table>

    <div class="scope">
      <strong>Checking this document.</strong> Anyone can confirm it against
      Instilify's own record — no account needed — at
      <strong>${esc(baseUrl)}/api/verify/${esc(data.verificationCode)}</strong>.
      If the figures there do not match the ones above, this copy has been
      altered. A withdrawn document stops confirming immediately.
    </div>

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
  /**
   * Covers the deduction as well as the receipts.
   *
   * A signature that certified less than the page states would let a forged
   * document blank the TDS line and still verify — and that line is the one a
   * creator's accountant acts on. Documents issued under the older payload,
   * which did not cover it, stop verifying; `revokedAt` and reissue are the
   * path for that, and nothing has been issued in anger yet.
   */
  /**
   * The printed code, and the lookup key behind it.
   *
   * Twelve hex characters of an HMAC — around 48 bits, unguessable, and short
   * enough to read aloud. Grouped in fours because people transcribe it: a
   * landlord typing `9F2A-C4E1-70BD` off a page makes fewer mistakes than one
   * typing twelve characters in a row.
   */
  static codeFrom(signature: string): string {
    const raw = signature.slice(0, 12).toUpperCase();
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
  }

  /**
   * Answers "is this document real", for somebody with no account.
   *
   * The figures come back, because whoever has the code is holding the page
   * they are printed on — withholding them would only stop the reader checking
   * that the copy in their hand was not altered, which is the entire point.
   * What it will not do is confirm a code that matches more than one proof: an
   * ambiguous answer about somebody's income is worse than none.
   */
  async verifyByCode(code: string) {
    const prefix = code.replace(/[^0-9a-fA-F]/g, '').toLowerCase();
    if (prefix.length !== 12) throw new NotFoundException('No such verification code');

    const matches = await this.prisma.earningsProof.findMany({
      where: { signature: { startsWith: prefix } },
      take: 2,
      include: { creator: { select: { name: true, handle: true } } },
    });
    if (matches.length !== 1) throw new NotFoundException('No such verification code');

    const proof = matches[0];
    return {
      valid: !proof.revokedAt,
      revoked: !!proof.revokedAt,
      issuer: 'Instilify',
      creator: proof.creator,
      periodStart: proof.periodStart,
      periodEnd: proof.periodEnd,
      dealCount: proof.dealCount,
      brandCount: proof.brandCount,
      receivedPaise: proof.receivedPaise,
      tdsWithheldPaise: proof.tdsWithheldPaise,
      grossPaise: proof.receivedPaise + proof.tdsWithheldPaise,
      issuedAt: proof.issuedAt,
    };
  }

  private sign(p: {
    creatorId: string;
    periodStart: Date;
    periodEnd: Date;
    receivedPaise: bigint;
    tdsWithheldPaise: bigint;
    dealCount: number;
    brandCount: number;
  }): string {
    const secret = this.config.get<string>('JWT_SECRET')!;
    const payload = [
      'earnings',
      p.creatorId,
      p.periodStart.toISOString(),
      p.periodEnd.toISOString(),
      p.receivedPaise.toString(),
      p.tdsWithheldPaise.toString(),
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
    receivedPaise: bigint;
    tdsWithheldPaise: bigint;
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
      receivedPaise: proof.receivedPaise,
      tdsWithheldPaise: proof.tdsWithheldPaise,
      /**
       * Derived, never stored: it is the sum of the two above.
       *
       * This is the figure an accountant needs — receipts before the deduction
       * — and storing it would be a third number free to disagree with the two
       * it comes from.
       */
      grossPaise: proof.receivedPaise + proof.tdsWithheldPaise,
      issuedAt: proof.issuedAt,
      revokedAt: proof.revokedAt,
      /** The shareable link. The signature is what makes it verifiable. */
      sharePath: `/proof/${proof.id}?s=${proof.signature}`,
      /**
       * The same thing, short enough to read down a phone.
       *
       * A signed URL works when the document arrives as a link. It does not
       * when a landlord is holding a printed page, or a bank has the PDF in a
       * folder and wants to know whether it is real — and that is the case
       * this document exists for. So the page carries a code a person can type.
       *
       * Derived from the signature rather than stored: it is a *view* of the
       * thing that already authenticates the proof, so it cannot drift from it,
       * needs no column, and revoking the proof invalidates the code with it.
       */
      verificationCode: EarningsProofService.codeFrom(proof.signature),
    };
  }
}
