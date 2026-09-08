import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EscrowStatus, ApplicationStatus } from '@prisma/client';
import { createHmac, timingSafeEqual } from 'crypto';

import { PrismaService } from '../common/prisma.service';
import { fromMinor, rupees } from '../common/money';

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
        // Without these the receipt's own subtraction stops working: the deal
        // value less the fee has not equalled what the creator was paid since
        // the two tax withholdings joined `amount`.
        gstOnFee: true,
        gstBps: true,
        tdsAmount: true,
        tdsBps: true,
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

  /**
   * A shareable one-pager of what the two sides agreed.
   *
   * Not a contract with signatures on it — e-signature does not exist and
   * pretending otherwise would be worse than a plain document. What both sides
   * actually lack is a single page saying "this is the deal": the price, the
   * brief, the milestones and their dates, the usage rights. Today that lives
   * across an offer, a campaign and a milestone list, so neither party can
   * point at one thing, and a disagreement starts with reconstructing what was
   * meant.
   *
   * Signing comes later. Paper that is true comes first.
   */
  async agreementLinkFor(
    campaignId: string,
    userId: string,
    forCreatorId?: string,
    ttlSeconds = DEFAULT_TTL_SECONDS,
  ) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true, brandId: true },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');

    /**
     * Which deal this link is for — decided here, and carried in the signature.
     *
     * ── What this replaces ────────────────────────────────────────────
     *
     * The gate asked only whether the caller had *an* application on the
     * campaign, with no status filter. Applications are self-service, and a
     * rejection sets `status: REJECTED` rather than deleting the row — so a
     * creator the brand had turned down still held a passing row forever. The
     * signature then covered `agreement:{campaignId}:{expires}` and nothing
     * else, and the renderer loaded `findFirst({ campaignId, status:
     * 'ACCEPTED' })` with no reference to who was asking. A rejected applicant
     * could read the winning creator's agreed price, name, handle and email,
     * the brand's email, and every milestone. On a multi-creator campaign it
     * was worse: `findFirst` picks arbitrarily, so an accepted creator opening
     * "their" agreement could be shown a different creator's price.
     *
     * A status check alone would not have fixed the second half. The link has
     * to name a deal, so the token is bound to `creatorId` and the renderer is
     * given no freedom to choose.
     */
    const creatorId = campaign.brandId === userId
      ? await this.soleAcceptedCreator(campaignId, forCreatorId)
      : await this.ownAcceptedApplication(campaignId, userId);

    const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
    const base = this.config.get<string>('PUBLIC_URL', 'http://localhost:3001');
    const signature = this.signAgreement(campaignId, creatorId, expires);
    return {
      url: `${base}/api/agreements/${campaignId}?creator=${creatorId}&expires=${expires}&signature=${signature}`,
      expiresAt: new Date(expires * 1000).toISOString(),
    };
  }

  async renderAgreement(
    campaignId: string,
    creatorId: string,
    expires: string,
    signature: string,
  ): Promise<string> {
    /**
     * The creator is part of what was signed, so it cannot be swapped in the
     * URL to read someone else's deal.
     */
    this.assertSignature(
      this.signAgreement(campaignId, creatorId, Number(expires)),
      expires,
      signature,
    );

    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: {
        id: true,
        title: true,
        brief: true,
        description: true,
        startDate: true,
        endDate: true,
        brand: { select: { name: true, email: true } },
      },
    });
    if (!campaign) throw new NotFoundException('Agreement not found');

    // The accepted application is the deal: it carries the agreed price, and
    // the accepted offer carries the terms the two sides actually discussed.
    const application = await this.prisma.campaignApplication.findFirst({
      // Scoped to the creator the signature names. `findFirst` on campaign
      // alone would return an arbitrary deal on a multi-creator campaign.
      where: { campaignId, creatorId, status: 'ACCEPTED' },
      select: {
        agreedAmount: true,
        creatorId: true,
        creator: { select: { name: true, handle: true, email: true } },
      },
    });
    if (!application) {
      throw new BadRequestException('Nothing has been agreed on this campaign yet');
    }

    const offer = await this.prisma.offer.findFirst({
      where: { application: { campaignId, creatorId: application.creatorId }, status: 'ACCEPTED' },
      select: { deliverables: true, usageRights: true, revisionLimit: true, exclusivityDays: true, deadline: true },
    });

    const milestones = await this.prisma.milestone.findMany({
      where: { campaignId, creatorId: application.creatorId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: { title: true, description: true, amount: true, dueDate: true },
    });

    return this.agreementHtml({ campaign, application, offer, milestones });
  }

  // ── internals ───────────────────────────────────────────────────────────

  private sign(escrowId: string, expires: number): string {
    const secret = this.config.get<string>('JWT_SECRET')!;
    return createHmac('sha256', secret).update(`receipt:${escrowId}:${expires}`).digest('hex');
  }

  /** A different prefix, so a receipt link cannot be replayed as an agreement. */
  /**
   * The creator this caller is entitled to see, or nothing.
   *
   * ACCEPTED only. A pending, viewed, shortlisted or rejected application is
   * not a deal, and the agreement is the deal.
   */
  private async ownAcceptedApplication(campaignId: string, userId: string): Promise<string> {
    const mine = await this.prisma.campaignApplication.findFirst({
      where: { campaignId, creatorId: userId, status: ApplicationStatus.ACCEPTED },
      select: { creatorId: true },
    });
    // NotFound rather than Forbidden: a creator who was turned down should not
    // learn that somebody else's agreement exists.
    if (!mine) throw new NotFoundException('Campaign not found');
    return mine.creatorId;
  }

  /**
   * For the brand, which of their own deals the link is for.
   *
   * A campaign may carry several accepted creators, and each has a different
   * price. Asking the brand to name one is the only unambiguous answer; where
   * there is exactly one, naming it is unnecessary.
   */
  private async soleAcceptedCreator(campaignId: string, asked?: string): Promise<string> {
    const accepted = await this.prisma.campaignApplication.findMany({
      where: { campaignId, status: ApplicationStatus.ACCEPTED },
      select: { creatorId: true },
    });
    if (accepted.length === 0) {
      throw new BadRequestException('Nothing has been agreed on this campaign yet');
    }
    if (asked) {
      if (!accepted.some((a) => a.creatorId === asked)) {
        throw new NotFoundException('Campaign not found');
      }
      return asked;
    }
    if (accepted.length > 1) {
      throw new BadRequestException(
        'This campaign has more than one agreed creator — name the one you want an agreement for',
      );
    }
    return accepted[0].creatorId;
  }

  private signAgreement(campaignId: string, creatorId: string, expires: number): string {
    const secret = this.config.get<string>('JWT_SECRET')!;
    return createHmac('sha256', secret)
      .update(`agreement:${campaignId}:${creatorId}:${expires}`)
      .digest('hex');
  }

  private assertSignature(expected: string, expires: string, signature: string) {
    const exp = Number(expires);
    if (!Number.isFinite(exp) || exp * 1000 < Date.now()) {
      throw new BadRequestException('This link has expired. Open the deal to get a new one.');
    }
    const a = Buffer.from(expected);
    const b = Buffer.from(signature ?? '');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new NotFoundException('Not found');
    }
  }

  /**
   * The one-pager.
   *
   * Reads as a summary rather than a contract, on purpose: nobody has signed
   * anything, and dressing it as a legal instrument would be the same lie the
   * fake e-sign wizard told. It says plainly that it records what was agreed
   * on the platform.
   */
  private agreementHtml(d: {
    campaign: {
      id: string;
      title: string;
      brief: string | null;
      description: string | null;
      startDate: Date | null;
      endDate: Date | null;
      brand: { name: string; email: string } | null;
    };
    application: { agreedAmount: bigint | null; creator: { name: string; handle: string | null; email: string } | null };
    offer: {
      deliverables: string;
      usageRights: string;
      revisionLimit: number | null;
      exclusivityDays: number | null;
      deadline: Date | null;
    } | null;
    milestones: { title: string; description: string | null; amount: bigint; dueDate: Date | null }[];
  }): string {
    const esc = (v: string) =>
      v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const date = (x: Date | null) =>
      x ? new Date(x).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';

    const terms: [string, string][] = [];
    if (d.offer?.deliverables) terms.push(['Deliverables', d.offer.deliverables]);
    if (d.offer?.usageRights) terms.push(['Usage rights', d.offer.usageRights]);
    if (d.offer?.revisionLimit != null) terms.push(['Revisions included', String(d.offer.revisionLimit)]);
    if (d.offer?.exclusivityDays != null) terms.push(['Exclusivity', `${d.offer.exclusivityDays} days`]);
    if (d.offer?.deadline) terms.push(['Deadline', date(d.offer.deadline)]);

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Agreement · ${esc(d.campaign.title)}</title>
  <style>
    :root { color-scheme: light; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
           background: #f4f4f7; color: #14142e; margin: 0; padding: 32px 16px; }
    .sheet { max-width: 680px; margin: 0 auto; background: #fff; border-radius: 14px;
             padding: 40px; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
    .brandmark { font-size: 20px; font-weight: 800; }
    .accent { color: #7c5cfc; }
    h1 { font-size: 13px; text-transform: uppercase; letter-spacing: 1px; color: #6b6b8d;
         margin: 28px 0 6px; font-weight: 700; }
    .campaign { font-size: 26px; font-weight: 700; margin: 0 0 6px; }
    .price { font-size: 30px; font-weight: 800; margin: 18px 0 4px; }
    .priceNote { color: #6b6b8d; font-size: 13px; }
    .parties { display: flex; gap: 32px; flex-wrap: wrap; margin: 24px 0; }
    .party { flex: 1; min-width: 200px; }
    .label { font-size: 11px; text-transform: uppercase; letter-spacing: .8px; color: #6b6b8d; font-weight: 700; }
    .value { font-size: 15px; margin-top: 4px; }
    .muted { color: #6b6b8d; font-size: 13px; }
    p.body { font-size: 14px; line-height: 22px; white-space: pre-wrap; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    td { padding: 11px 0; border-bottom: 1px solid #ececf2; font-size: 14px; vertical-align: top; }
    td:last-child { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .note { margin-top: 28px; font-size: 12px; line-height: 19px; color: #6b6b8d;
            border-top: 1px solid #ececf2; padding-top: 18px; }
    @media print { body { background: #fff; padding: 0; } .sheet { box-shadow: none; padding: 0; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="brandmark">Insti<span class="accent">lify</span></div>

    <h1>What we agreed</h1>
    <p class="campaign">${esc(d.campaign.title)}</p>
    <div class="price">${d.application.agreedAmount != null ? rupees(d.application.agreedAmount) : '—'}</div>
    <div class="priceNote">Agreed price. Held in escrow and released as work is approved.</div>

    <div class="parties">
      <div class="party">
        <div class="label">Brand</div>
        <div class="value">${esc(d.campaign.brand?.name ?? '—')}</div>
        <div class="muted">${esc(d.campaign.brand?.email ?? '')}</div>
      </div>
      <div class="party">
        <div class="label">Creator</div>
        <div class="value">${esc(d.application.creator?.name ?? '—')}</div>
        <div class="muted">${d.application.creator?.handle ? '@' + esc(d.application.creator.handle) : esc(d.application.creator?.email ?? '')}</div>
      </div>
    </div>

    ${d.campaign.brief ? `<h1>Brief</h1><p class="body">${esc(d.campaign.brief)}</p>` : ''}

    ${terms.length ? `<h1>Terms</h1><table>${terms
      .map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`)
      .join('')}</table>` : ''}

    ${d.milestones.length ? `<h1>Milestones</h1><table>${d.milestones
      .map(
        (m) =>
          `<tr><td><strong>${esc(m.title)}</strong>${m.dueDate ? `<br /><span class="muted">Due ${date(m.dueDate)}</span>` : ''}</td><td>${rupees(m.amount)}</td></tr>`,
      )
      .join('')}</table>` : ''}

    <div class="note">
      <p>
        This records what both sides agreed on Instilify on the dates shown. It is a summary, not a
        signed contract — Instilify does not provide e-signature, and neither party has signed
        anything here. The money is held in escrow by Instilify and released to the creator against
        work the brand approves.
      </p>
      <p>Campaign reference: ${esc(d.campaign.id)}</p>
    </div>
  </div>
</body>
</html>`;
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
    gstOnFee: bigint;
    gstBps: number;
    tdsAmount: bigint;
    tdsBps: number;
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

    /**
     * A withholding line, or nothing at all.
     *
     * Both are zero on every deal funded before the tax spine existed, and on
     * every deployment without a GSTIN or a TAN. Printing "−₹0" beside a real
     * fee would invite the reader to wonder what it was for; omitting the row
     * says the same thing without asking them to.
     *
     * The rows exist because the receipt stopped adding up. It showed the deal
     * value, the platform fee and what was released, and once GST and TDS were
     * withheld from the same `amount` the three no longer reconciled: a creator
     * on a ₹1,00,000 deal saw ₹5,000 deducted and ₹94,010 paid, with ₹990
     * unexplained. Money taken from someone has to be visible to them —
     * especially TDS, which they can only claim back if they know it was taken.
     */
    const withholdingRow = (value: bigint, label: string) =>
      value > 0n
        ? `<tr><td>${label}</td><td>−₹${fromMinor(value).toLocaleString('en-IN')}</td></tr>`
        : '';

    /**
     * The rate as this escrow was priced, not as the platform is configured
     * today. Both are snapshotted on the row precisely so a receipt read months
     * later still explains the number printed beside it.
     */
    const pct = (bps: number) => `${Number.isInteger(bps / 100) ? bps / 100 : (bps / 100).toFixed(2)}%`;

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
      ${withholdingRow(e.gstOnFee, `GST on platform fee (${pct(e.gstBps)})`)}
      ${withholdingRow(e.tdsAmount, `TDS deducted, s.194-O (${pct(e.tdsBps)})`)}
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
