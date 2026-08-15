import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EscrowStatus } from '@prisma/client';
import { createHmac, timingSafeEqual } from 'crypto';

import { PrismaService } from '../common/prisma.service';
import { fromMinor } from '../common/money';

/**
 * A receipt for money that actually moved.
 *
 * Deliberately not the "Create Invoice" wizard that used to sit in the app.
 * That let someone compose a document and mark it PAID with nothing behind it,
 * which on a platform that really moves money is the one thing worth never
 * doing. This is the opposite: it cannot be composed at all. It is generated
 * from a released escrow, and if no release happened there is nothing to
 * render.
 *
 * It is a printable page rather than a generated PDF binary. The phone and the
 * browser both turn a page into a PDF far better than a server-side renderer
 * would, and doing it this way needs no library that cannot be tested here.
 * What an Indian brand's accounts team actually needs is a stable link showing
 * who paid whom, how much, when, and what the platform took.
 *
 * The link is signed and time-limited, like the storage URLs, so it can be
 * forwarded to an accountant who has no Instilify login without becoming a
 * permanent public record of someone's earnings.
 */

const DEFAULT_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days — an accounts cycle.

@Injectable()
export class ReceiptsService {
  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
  ) {}

  /** A signed, shareable link to the receipt for a settled escrow. */
  async linkFor(escrowId: string, userId: string, ttlSeconds = DEFAULT_TTL_SECONDS) {
    const escrow = await this.prisma.escrow.findUnique({
      where: { id: escrowId },
      select: { id: true, brandId: true, creatorId: true, status: true, releasedAmount: true },
    });
    if (!escrow) throw new NotFoundException('Escrow not found');
    if (escrow.brandId !== userId && escrow.creatorId !== userId) {
      throw new NotFoundException('Escrow not found');
    }
    if (escrow.releasedAmount <= 0n) {
      throw new BadRequestException('Nothing has been released on this escrow yet');
    }

    const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
    const signature = this.sign(escrowId, expires);
    const base = this.config.get<string>('PUBLIC_URL', 'http://localhost:3001');
    return {
      url: `${base}/api/receipts/${escrowId}?expires=${expires}&signature=${signature}`,
      expiresAt: new Date(expires * 1000).toISOString(),
    };
  }

  /** Renders the receipt, having checked the signature rather than a session. */
  async render(escrowId: string, expires: string, signature: string): Promise<string> {
    const exp = Number(expires);
    if (!Number.isFinite(exp) || exp * 1000 < Date.now()) {
      throw new BadRequestException('This receipt link has expired. Open the deal to get a new one.');
    }
    const expected = this.sign(escrowId, exp);
    const a = Buffer.from(expected);
    const b = Buffer.from(signature ?? '');
    // Constant time: a plain === leaks the signature a character at a time.
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new NotFoundException('Receipt not found');
    }

    const escrow = await this.prisma.escrow.findUnique({
      where: { id: escrowId },
      select: {
        id: true,
        amount: true,
        platformFee: true,
        creatorAmount: true,
        releasedAmount: true,
        status: true,
        releasedAt: true,
        createdAt: true,
        campaign: { select: { title: true } },
        brand: { select: { name: true, email: true } },
        creator: { select: { name: true, email: true, handle: true } },
      },
    });
    if (!escrow) throw new NotFoundException('Receipt not found');

    return this.html(escrow);
  }

  // ── internals ───────────────────────────────────────────────────────────

  private sign(escrowId: string, expires: number): string {
    const secret = this.config.get<string>('JWT_SECRET')!;
    return createHmac('sha256', secret).update(`receipt:${escrowId}:${expires}`).digest('hex');
  }

  /**
   * The document itself.
   *
   * Plain, printable, and free of anything the platform cannot stand behind.
   * There is no "tax invoice" wording and no GSTIN: Instilify is not the
   * seller of the creative work and issuing something that looks like a tax
   * invoice without an accountant behind it would be worse than issuing
   * nothing.
   */
  private html(e: {
    id: string;
    amount: bigint;
    platformFee: bigint;
    creatorAmount: bigint;
    releasedAmount: bigint;
    status: EscrowStatus;
    releasedAt: Date | null;
    createdAt: Date;
    campaign: { title: string } | null;
    brand: { name: string; email: string } | null;
    creator: { name: string; email: string; handle: string | null } | null;
  }): string {
    const esc = (v: string) =>
      v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const date = (d: Date | null) =>
      d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
    const settled = e.releasedAmount >= e.creatorAmount;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Receipt · ${esc(e.campaign?.title ?? 'Instilify')}</title>
  <style>
    :root { color-scheme: light; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
           background: #f4f4f7; color: #14142e; margin: 0; padding: 32px 16px; }
    .sheet { max-width: 640px; margin: 0 auto; background: #fff; border-radius: 14px;
             padding: 40px; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
    .brandmark { font-size: 20px; font-weight: 800; letter-spacing: -.3px; }
    .accent { color: #7c5cfc; }
    h1 { font-size: 15px; text-transform: uppercase; letter-spacing: 1px;
         color: #6b6b8d; margin: 28px 0 4px; font-weight: 700; }
    .campaign { font-size: 24px; font-weight: 700; margin: 0 0 24px; }
    .parties { display: flex; gap: 32px; flex-wrap: wrap; margin-bottom: 28px; }
    .party { flex: 1; min-width: 200px; }
    .label { font-size: 11px; text-transform: uppercase; letter-spacing: .8px; color: #6b6b8d; font-weight: 700; }
    .value { font-size: 15px; margin-top: 4px; }
    .muted { color: #6b6b8d; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    td { padding: 12px 0; border-bottom: 1px solid #ececf2; font-size: 15px; }
    td:last-child { text-align: right; font-variant-numeric: tabular-nums; }
    .total td { border-bottom: none; font-weight: 700; font-size: 18px; padding-top: 18px; }
    .note { margin-top: 28px; font-size: 12px; line-height: 19px; color: #6b6b8d;
            border-top: 1px solid #ececf2; padding-top: 18px; }
    .ref { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: #6b6b8d; }
    @media print { body { background: #fff; padding: 0; } .sheet { box-shadow: none; padding: 0; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="brandmark">Insti<span class="accent">lify</span></div>

    <h1>Payment receipt</h1>
    <p class="campaign">${esc(e.campaign?.title ?? 'Campaign')}</p>

    <div class="parties">
      <div class="party">
        <div class="label">Paid by</div>
        <div class="value">${esc(e.brand?.name ?? '—')}</div>
        <div class="muted">${esc(e.brand?.email ?? '')}</div>
      </div>
      <div class="party">
        <div class="label">Paid to</div>
        <div class="value">${esc(e.creator?.name ?? '—')}</div>
        <div class="muted">${e.creator?.handle ? '@' + esc(e.creator.handle) : esc(e.creator?.email ?? '')}</div>
      </div>
    </div>

    <table>
      <tr><td>Agreed amount</td><td>₹${fromMinor(e.amount).toLocaleString('en-IN')}</td></tr>
      <tr><td>Instilify platform fee</td><td>−₹${fromMinor(e.platformFee).toLocaleString('en-IN')}</td></tr>
      <tr><td>Released to creator</td><td>₹${fromMinor(e.releasedAmount).toLocaleString('en-IN')}</td></tr>
      <tr class="total"><td>${settled ? 'Total paid' : 'Paid so far'}</td><td>₹${fromMinor(e.releasedAmount).toLocaleString('en-IN')}</td></tr>
    </table>

    <div class="note">
      <div><strong>Escrow funded:</strong> ${date(e.createdAt)} &nbsp;·&nbsp;
           <strong>Released:</strong> ${date(e.releasedAt)}</div>
      <div class="ref" style="margin-top:8px">Reference: ${esc(e.id)}</div>
      <p>
        Instilify held this payment in escrow and released it to the creator against approved work.
        Instilify is not the seller of the creative work; the agreement is between the two parties
        named above. This is a payment record, not a tax invoice.
      </p>
    </div>
  </div>
</body>
</html>`;
  }
}
