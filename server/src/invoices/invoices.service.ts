import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ApplicationStatus, InvoiceStatus } from '@prisma/client';
import { clampTake } from '../common/pagination';

import { PrismaService } from '../common/prisma.service';

export type LineItem = { description: string; qty: number; rate: number };

/** GST is 18% in India; the app's invoice screen already assumes it. */
const DEFAULT_TAX_RATE = 18;

@Injectable()
export class InvoicesService {
  constructor(private prisma: PrismaService) {}

  /** Everything the user issued or received, newest first. */
  async findAll(userId: string, status?: InvoiceStatus, cursor?: string, take?: number) {
    return this.prisma.invoice.findMany({
      where: {
        OR: [{ fromUserId: userId }, { toUserId: userId }],
        ...(status && { status }),
      },
      include: {
        fromUser: { select: { id: true, name: true, handle: true } },
        toUser: { select: { id: true, name: true, handle: true } },
        campaign: { select: { id: true, title: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: clampTake(take),
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
    });
  }

  async findById(id: string, userId: string) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        fromUser: { select: { id: true, name: true, handle: true, email: true } },
        toUser: { select: { id: true, name: true, handle: true, email: true } },
        campaign: { select: { id: true, title: true } },
      },
    });
    if (!invoice) throw new NotFoundException('Invoice not found');

    // An invoice is between two parties; nobody else may read it.
    if (invoice.fromUserId !== userId && invoice.toUserId !== userId) {
      throw new ForbiddenException('This invoice is not addressed to you');
    }

    return { ...invoice, platformFee: await this.feeDisclosure(invoice.campaignId) };
  }

  /**
   * What Instilify charged on the deal behind this invoice, shown alongside the
   * invoice rather than inside it.
   *
   * ── Why it is not a line item ──────────────────────────────────────────
   *
   * Invoices here are authored by the party sending them: they carry their own
   * line items, their own discount and their own tax rate, and the totals are
   * derived from those. Adding the platform fee into `subtotal` would change
   * what an already-issued invoice says it charges, and would recompute
   * historical documents from today's configuration. Both are exactly the kind
   * of retroactive edit an invoice exists to prevent.
   *
   * So this is a disclosure attached to the response, read from the escrow's
   * own snapshot. It cannot drift when the configured rate changes, because the
   * snapshot is what the deal was priced at.
   *
   * ── Tax ────────────────────────────────────────────────────────────────
   *
   * Deliberately absent. The fee is reported as a fee. Whether it attracts GST,
   * who bears it, and how it should appear on a tax document are business and
   * legal questions this codebase has never answered, and inventing a treatment
   * here would put a wrong number on a financial record. `taxRate`, `taxAmount`
   * and `taxInfo` are untouched.
   */
  private async feeDisclosure(campaignId: string | null) {
    if (!campaignId) return null;

    const escrow = await this.prisma.escrow.findFirst({
      where: { campaignId },
      select: { id: true, platformFee: true, feeBps: true, currency: true, amount: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!escrow || escrow.platformFee <= 0n) return null;

    return {
      // Minor units as a string, matching how every other amount crosses this
      // boundary — a BigInt is not JSON-serialisable and a Number is not safe.
      amount: escrow.platformFee.toString(),
      currency: escrow.currency,
      rateBps: escrow.feeBps,
      label: 'Platform Fee',
      appliesTo: escrow.amount.toString(),
      taxTreatment: PLATFORM_FEE_TAX_TREATMENT,
    };
  }

  /**
   * Totals are computed here, never taken from the client.
   *
   * A caller could otherwise post `total: 1` alongside real line items and
   * the invoice would say something different from what it charges for.
   */
  async create(
    fromUserId: string,
    data: { toUserId: string; campaignId?: string; lineItems: LineItem[]; taxRate?: number; discount?: number; dueDate?: string; notes?: string },
  ) {
    if (!data.lineItems?.length) {
      throw new BadRequestException('An invoice needs at least one line item');
    }
    if (data.toUserId === fromUserId) {
      throw new BadRequestException('You cannot invoice yourself');
    }

    for (const item of data.lineItems) {
      if (!item.description?.trim()) throw new BadRequestException('Every line item needs a description');
      if (!Number.isInteger(item.qty) || item.qty <= 0) throw new BadRequestException('Quantity must be a whole number greater than zero');
      // Rates arrive in paise, so a fraction is not a smaller amount — it is a
      // caller that has sent rupees by mistake, and accepting it would bill
      // them a hundredth of what they meant.
      if (!Number.isInteger(item.rate) || item.rate < 0) {
        throw new BadRequestException('Rate must be a whole number of paise, not rupees');
      }
    }

    /**
     * You may only attach an invoice to a campaign you are party to.
     *
     * `campaignId` was taken from the body and stored unchecked, so anyone
     * authenticated could hang an invoice off any brand's campaign id — it then
     * appears in that campaign's records and in exports, attributed to a deal
     * its owner never made. Nothing moves money, which is why this is not a
     * theft; it is an integrity hole in the records the money is reconciled
     * against.
     */
    if (data.campaignId) {
      const campaign = await this.prisma.campaign.findUnique({
        where: { id: data.campaignId },
        select: { brandId: true },
      });
      const partyToIt =
        campaign &&
        (campaign.brandId === fromUserId ||
          campaign.brandId === data.toUserId ||
          (await this.prisma.campaignApplication.findFirst({
            where: {
              campaignId: data.campaignId,
              creatorId: { in: [fromUserId, data.toUserId] },
              status: ApplicationStatus.ACCEPTED,
            },
            select: { id: true },
          })));
      // 404 rather than 403: a stranger should not learn the id exists.
      if (!partyToIt) throw new NotFoundException('Campaign not found');
    }

    const recipient = await this.prisma.user.findUnique({ where: { id: data.toUserId }, select: { id: true } });
    if (!recipient) throw new NotFoundException('That recipient does not exist');

    // BigInt from here down. Every amount is paise, matching the columns and
    // the rest of the API — nothing on the wire is in rupees.
    const subtotal = data.lineItems.reduce((sum, i) => sum + BigInt(i.qty) * BigInt(i.rate), 0n);
    const discount = BigInt(Math.max(0, Math.round(data.discount ?? 0)));
    if (discount > subtotal) throw new BadRequestException('Discount cannot exceed the subtotal');

    const taxRate = data.taxRate ?? DEFAULT_TAX_RATE;
    const taxable = subtotal - discount;
    // taxRate is a percentage and genuinely fractional, so it is scaled to
    // basis points to keep the multiplication in integer space. Dividing last
    // means an 18% tax on 1 paisa rounds once, at the end, rather than twice.
    const taxAmount = (taxable * BigInt(Math.round(taxRate * 100))) / 10000n;
    const total = taxable + taxAmount;

    /**
     * Retried, because the number is derived from a count.
     *
     * Two creates in the same moment read the same count and build the same
     * `INV-2026-0001`; the unique index refuses the second, and that surfaced
     * as a 500 on an ordinary request. Recomputing and retrying is the fix that
     * keeps numbering gapless — a Postgres sequence would not, because it burns
     * a value on every rollback and invoices are expected to run consecutively.
     *
     * Bounded at three: beyond that the contention is the story, not the
     * number, and an unbounded loop would hang the request.
     */
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.prisma.invoice.create({
      data: {
            number: await this.nextNumber(),
            fromUserId,
            toUserId: data.toUserId,
            campaignId: data.campaignId,
            status: InvoiceStatus.DRAFT,
            subtotal,
            taxRate,
            taxAmount,
            discount,
            total,
            dueDate: data.dueDate ? new Date(data.dueDate) : undefined,
            notes: data.notes ?? '',
            lineItems: data.lineItems as never,
          },
        });
      } catch (err) {
        const duplicateNumber =
          typeof err === 'object' &&
          err !== null &&
          (err as { code?: string }).code === 'P2002' &&
          String((err as { meta?: { target?: unknown } }).meta?.target ?? '').includes('number');
        if (!duplicateNumber || attempt >= 2) throw err;
      }
    }
  }

  /** Issuer sends it; recipient marks it paid. Neither can do the other's half. */
  async updateStatus(id: string, userId: string, status: InvoiceStatus) {
    const invoice = await this.prisma.invoice.findUnique({ where: { id } });
    if (!invoice) throw new NotFoundException('Invoice not found');

    const isIssuer = invoice.fromUserId === userId;
    const isRecipient = invoice.toUserId === userId;
    if (!isIssuer && !isRecipient) throw new ForbiddenException('This invoice is not yours');

    // A settled invoice is settled regardless of who is asking, so say that
    // first — behind the role checks, a recipient trying to cancel a paid
    // invoice was told they lacked permission rather than that it was paid.
    if (invoice.status === InvoiceStatus.PAID) {
      throw new BadRequestException('This invoice is already paid');
    }

    if (status === InvoiceStatus.PAID && !isRecipient) {
      throw new ForbiddenException('Only the recipient can mark an invoice paid');
    }

    /**
     * PAID is a bookkeeping note, and it must not contradict the ledger.
     *
     * Marking an invoice paid moves no money — there is no posting, no escrow
     * release, nothing. For an invoice recorded against work done off Instilify
     * that is exactly right, and it is the reason the status exists. For an
     * invoice attached to a campaign it is a lie waiting to happen: money on a
     * campaign moves through escrow and release, so a PAID invoice beside an
     * unreleased escrow says the creator has been paid when the ledger says
     * they have not.
     *
     * Refused rather than silently allowed, because the two records are read by
     * the same people for the same question.
     */
    if (status === InvoiceStatus.PAID && invoice.campaignId) {
      throw new BadRequestException(
        'This invoice is attached to a campaign, so it is settled by releasing the escrow — not by marking it paid here',
      );
    }
    if ((status === InvoiceStatus.SENT || status === InvoiceStatus.CANCELLED) && !isIssuer) {
      throw new ForbiddenException('Only the issuer can send or cancel an invoice');
    }

    return this.prisma.invoice.update({
      where: { id },
      data: { status, paidAt: status === InvoiceStatus.PAID ? new Date() : undefined },
    });
  }

  /** INV-2026-0001, restarting each year. */
  /**
   * The next invoice number for this year.
   *
   * `count + 1` with no lock: two creates at the same moment both read the same
   * count, both build `INV-2026-0001`, and the unique index turns the loser
   * into a 500 on a perfectly ordinary request. Postgres has no gap-free
   * sequence that survives rollbacks anyway, and invoice numbering is expected
   * to be gapless, so the honest fix is to retry rather than to pretend a
   * sequence solves it.
   *
   * Bounded, because an unbounded retry under real contention is a hang.
   */
  private async nextNumber(): Promise<string> {
    const year = new Date().getFullYear();
    const count = await this.prisma.invoice.count({
      where: { number: { startsWith: `INV-${year}-` } },
    });
    return `INV-${year}-${String(count + 1).padStart(4, '0')}`;
  }

}

/**
 * Stated rather than assumed, so nobody reads the absence as a decision.
 */
export const PLATFORM_FEE_TAX_TREATMENT =
  'Not determined — requires business and legal confirmation before this fee is presented on a tax document';
