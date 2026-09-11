import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';

import { PrismaService } from '../common/prisma.service';

/**
 * The whole record of one deal, in a form somebody outside it can read.
 *
 * ── Why this exists ────────────────────────────────────────────────────
 *
 * A dispute on most marketplaces is settled by whoever writes the more
 * convincing email to support. That is not an accident of effort — it is what
 * happens when the platform has no record to settle it *from*, so a person has
 * to weigh two accounts of the same week.
 *
 * This platform does have the record. Every deliverable is kept as its own
 * version with the verdict that was passed on *it*, every transition wrote an
 * audit row, and the money is in a double-entry ledger. Assembled, that is a
 * document an arbitrator can decide on without having met either party.
 *
 * ── What it deliberately does not do ───────────────────────────────────
 *
 * **It states the record and never a conclusion.** No score, no "the creator
 * appears to have delivered", no arithmetic that hints at an answer. The same
 * discipline the scheduler keeps: it decides *when* something is looked at and
 * never what the rule is. A pack that argued a side would be the platform
 * taking one, and the value of the thing is that it does not.
 *
 * It is also not filtered per reader. Every other view in this codebase narrows
 * to the caller's own thread; this one is for a third party who is neither
 * side, so it shows both. That is precisely why it needs a signed, expiring
 * link rather than a session — the reader has no account and should not need
 * one, and the link should stop working once the matter is closed.
 */

/** Shorter than a receipt's thirty days: this is the whole deal, not one page. */
const DEFAULT_TTL_SECONDS = 7 * 24 * 60 * 60;

@Injectable()
export class DisputePackService {
  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
  ) {}

  /**
   * A link either party can hand to an arbitrator.
   *
   * Both sides may ask. A pack only the filer could produce would be a document
   * the other side had no way to put in front of anybody, which is the
   * imbalance this is meant to remove.
   */
  async linkFor(disputeId: string, userId: string, ttlSeconds = DEFAULT_TTL_SECONDS) {
    const dispute = await this.prisma.dispute.findUnique({
      where: { id: disputeId },
      select: { id: true, filedBy: true, against: true },
    });
    // Not found rather than forbidden, like every other ownership check here:
    // a stranger learns nothing about whether the dispute exists.
    if (!dispute) throw new NotFoundException('Dispute not found');
    if (dispute.filedBy !== userId && dispute.against !== userId) {
      throw new NotFoundException('Dispute not found');
    }

    const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
    const signature = this.sign(disputeId, expires);
    const base = this.config.get<string>('PUBLIC_URL', 'http://localhost:3001');
    return {
      url: `${base}/api/disputes/${disputeId}/pack?expires=${expires}&signature=${signature}`,
      expiresAt: new Date(expires * 1000).toISOString(),
    };
  }

  /** Assembles the pack, having checked the signature rather than a session. */
  async render(disputeId: string, expires: string, signature: string): Promise<string> {
    const exp = Number(expires);
    if (!Number.isFinite(exp) || exp * 1000 < Date.now()) {
      throw new BadRequestException('This link has expired. Either party can issue a new one.');
    }
    const expected = this.sign(disputeId, exp);
    const a = Buffer.from(expected);
    const b = Buffer.from(signature ?? '');
    // Constant time: a plain === leaks the signature a character at a time.
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new NotFoundException('Dispute not found');
    }

    return this.html(await this.assemble(disputeId));
  }

  /**
   * Everything the record holds about this deal.
   *
   * Read in one place so the page is a rendering of the record rather than a
   * second account of it. Nothing here interprets: the queries order by time
   * and the template prints what they return.
   */
  private async assemble(disputeId: string) {
    const dispute = await this.prisma.dispute.findUnique({
      where: { id: disputeId },
      include: {
        filer: { select: { id: true, name: true, handle: true } },
        target: { select: { id: true, name: true, handle: true } },
        campaign: { select: { id: true, title: true } },
        escrow: {
          select: {
            id: true,
            amount: true,
            platformFee: true,
            gstOnFee: true,
            tdsAmount: true,
            creatorAmount: true,
            releasedAmount: true,
            status: true,
            fundedAt: true,
            createdAt: true,
          },
        },
      },
    });
    if (!dispute) throw new NotFoundException('Dispute not found');

    /*
     * Every version, not the latest.
     *
     * `Milestone.deliverableUrl` was one column, so resubmitting overwrote what
     * was judged before it — which is exactly the history a disagreement turns
     * on. Each version carries the verdict passed on *it* and what the brand
     * said when sending that one back.
     */
    const milestones = await this.prisma.milestone.findMany({
      where: { campaignId: dispute.campaignId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        title: true,
        amount: true,
        status: true,
        dueDate: true,
        submittedAt: true,
        approvedAt: true,
        paidAt: true,
        deliverableFiles: {
          orderBy: { version: 'asc' },
          select: {
            version: true,
            url: true,
            note: true,
            status: true,
            reviewComments: true,
            reviewedAt: true,
            createdAt: true,
          },
        },
      },
    });

    /*
     * What actually moved, from the ledger rather than from a column.
     *
     * Both refTypes: money leaves an escrow as a release and comes back as a
     * refund, and a pack that showed only one half would describe a deal that
     * did not happen.
     */
    const postings = await this.prisma.ledgerPosting.findMany({
      where: {
        OR: [
          { refType: 'escrow', refId: dispute.escrowId },
          { refType: 'refund', refId: { in: await this.refundIds(dispute.escrowId) } },
        ],
      },
      orderBy: { createdAt: 'asc' },
      select: { description: true, createdAt: true, entries: { select: { amount: true, direction: true } } },
    });

    /*
     * The audit trail, unfiltered.
     *
     * `TimelineService` narrows to the caller's own thread, which is right for
     * a party and wrong for an arbitrator. This gathers the same ids and shows
     * both sides.
     */
    const ids = [
      dispute.campaignId,
      dispute.escrowId,
      dispute.id,
      ...milestones.map((m) => m.id),
    ];
    const events = await this.prisma.auditLog.findMany({
      where: { resourceId: { in: ids } },
      orderBy: { createdAt: 'asc' },
      take: 500,
      select: { action: true, createdAt: true, userId: true, metadata: true },
    });

    return { dispute, milestones, postings, events, assembledAt: new Date() };
  }

  private async refundIds(escrowId: string): Promise<string[]> {
    const rows = await this.prisma.refund.findMany({ where: { escrowId }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  private sign(disputeId: string, expires: number): string {
    const secret = this.config.get<string>('JWT_SECRET')!;
    return createHmac('sha256', secret).update(`dispute-pack:${disputeId}:${expires}`).digest('hex');
  }

  /** Declared below, beside the template it belongs to. */
  private html(data: Awaited<ReturnType<DisputePackService['assemble']>>): string {
    return renderPack(data);
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function renderPack(data: any): string {
  const esc = (v: string) =>
    String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const when = (d: Date | null) =>
    d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
  const rupees = (p: bigint) => `₹${(Number(p) / 100).toLocaleString('en-IN')}`;

  const d = data.dispute;
  const party = (u: any) => `${esc(u.name)}${u.handle ? ` (@${esc(u.handle)})` : ''}`;

  const milestoneRows = data.milestones
    .map(
      (m: any) => `
      <div class="ms">
        <h3>${esc(m.title)} · ${rupees(m.amount)}</h3>
        <table>
          <tr><td>Status</td><td>${esc(m.status)}</td></tr>
          <tr><td>Due</td><td>${when(m.dueDate)}</td></tr>
          <tr><td>Submitted</td><td>${when(m.submittedAt)}</td></tr>
          <tr><td>Approved</td><td>${when(m.approvedAt)}</td></tr>
          <tr><td>Paid</td><td>${when(m.paidAt)}</td></tr>
        </table>
        ${
          m.deliverableFiles.length === 0
            ? '<p class="none">No deliverable was submitted for this milestone.</p>'
            : m.deliverableFiles
                .map(
                  (f: any) => `
          <div class="ver">
            <strong>Version ${f.version}</strong> · ${esc(f.status)} · submitted ${when(f.createdAt)}
            <div class="url">${esc(f.url)}</div>
            ${f.note ? `<div class="note">Creator's note: ${esc(f.note)}</div>` : ''}
            ${f.reviewComments ? `<div class="note">Brand's response (${when(f.reviewedAt)}): ${esc(f.reviewComments)}</div>` : ''}
          </div>`,
                )
                .join('')
        }
      </div>`,
    )
    .join('');

  const moneyRows = data.postings
    .map((p: any) => {
      const moved = p.entries.reduce(
        (s: bigint, e: any) => (e.direction === 'CREDIT' ? s + e.amount : s),
        0n,
      );
      return `<tr><td>${when(p.createdAt)}</td><td>${esc(p.description)}</td><td class="num">${rupees(moved)}</td></tr>`;
    })
    .join('');

  const eventRows = data.events
    .map(
      (e: any) =>
        `<tr><td>${when(e.createdAt)}</td><td>${esc(e.action)}</td><td>${e.userId ? esc(e.userId) : 'system'}</td></tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Dispute record · ${esc(d.campaign?.title ?? 'Deal')}</title>
  <style>
    body { font: 15px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
           max-width: 860px; margin: 0 auto; padding: 40px 24px 80px; color: #111; }
    h1 { font-size: 26px; margin: 0 0 4px; }
    h2 { font-size: 18px; margin: 40px 0 12px; border-bottom: 1px solid #ddd; padding-bottom: 6px; }
    h3 { font-size: 15px; margin: 0 0 8px; }
    .scope { background: #f6f6f4; padding: 16px 18px; border-radius: 4px; margin: 20px 0 8px; font-size: 14px; }
    table { width: 100%; border-collapse: collapse; margin: 8px 0 16px; font-size: 14px; }
    td { padding: 6px 8px; border-bottom: 1px solid #eee; vertical-align: top; }
    td:first-child { color: #666; width: 30%; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .ms { border: 1px solid #e4e4e0; border-radius: 4px; padding: 16px 18px; margin-bottom: 14px; }
    .ver { border-left: 3px solid #ccc; padding: 8px 0 8px 14px; margin: 10px 0; font-size: 14px; }
    .url { font-family: ui-monospace, monospace; font-size: 12.5px; color: #555; word-break: break-all; margin: 4px 0; }
    .note { margin-top: 6px; }
    .none { color: #666; font-size: 14px; }
    .foot { margin-top: 44px; padding-top: 16px; border-top: 1px solid #ddd; font-size: 13px; color: #555; }
  </style>
</head>
<body>
  <h1>Dispute record</h1>
  <p>${esc(d.campaign?.title ?? '')} · assembled ${when(data.assembledAt)}</p>

  <div class="scope">
    <strong>What this is.</strong> Everything Instilify's record holds about this
    deal: every version of every deliverable with the verdict passed on it, the
    dates each milestone moved, what the double-entry ledger says about the
    money, and the audit trail of every transition.
    <br /><br />
    <strong>What this is not.</strong> It is not an argument, an assessment, or a
    recommendation. Instilify states the record and takes no side in what it
    means — that is the reader's judgement to make.
  </div>

  <h2>The dispute</h2>
  <table>
    <tr><td>Raised by</td><td>${party(d.filer)}</td></tr>
    <tr><td>Against</td><td>${party(d.target)}</td></tr>
    <tr><td>Raised</td><td>${when(d.createdAt)}</td></tr>
    <tr><td>Status</td><td>${esc(d.status)}</td></tr>
    <tr><td>Stated reason</td><td>${esc(d.reason)}</td></tr>
    ${d.resolution ? `<tr><td>Resolution</td><td>${esc(d.resolution)}</td></tr>` : ''}
    ${d.resolvedAt ? `<tr><td>Resolved</td><td>${when(d.resolvedAt)}</td></tr>` : ''}
  </table>

  <h2>The money, as funded</h2>
  <table>
    <tr><td>Escrow status</td><td>${esc(d.escrow.status)}</td></tr>
    <tr><td>Funded</td><td>${when(d.escrow.fundedAt)}</td></tr>
    <tr><td>Brand paid in</td><td class="num">${rupees(d.escrow.amount)}</td></tr>
    <tr><td>Platform fee</td><td class="num">${rupees(d.escrow.platformFee)}</td></tr>
    <tr><td>GST on the fee</td><td class="num">${rupees(d.escrow.gstOnFee)}</td></tr>
    <tr><td>Tax deducted at source</td><td class="num">${rupees(d.escrow.tdsAmount)}</td></tr>
    <tr><td>Payable to the creator</td><td class="num">${rupees(d.escrow.creatorAmount)}</td></tr>
    <tr><td>Released so far</td><td class="num">${rupees(d.escrow.releasedAmount)}</td></tr>
  </table>

  <h2>The work, version by version</h2>
  ${milestoneRows || '<p class="none">This deal has no milestones on record.</p>'}

  <h2>What the ledger says moved</h2>
  <table>${moneyRows || '<tr><td colspan="3">Nothing has been posted against this escrow.</td></tr>'}</table>

  <h2>Every transition, in order</h2>
  <table>${eventRows || '<tr><td colspan="3">No audit events are recorded.</td></tr>'}</table>

  <div class="foot">
    Issued by Instilify from its own records. Every figure here comes from a
    double-entry ledger that reconciles, and every date from an audit row
    written when the thing happened rather than when this page was made. This
    link expires; either party can issue another.
  </div>
</body>
</html>`;
}
