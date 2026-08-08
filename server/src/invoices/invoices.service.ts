import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InvoiceStatus } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';

export type LineItem = { description: string; qty: number; rate: number };

/** GST is 18% in India; the app's invoice screen already assumes it. */
const DEFAULT_TAX_RATE = 18;

@Injectable()
export class InvoicesService {
  constructor(private prisma: PrismaService) {}

  /** Everything the user issued or received, newest first. */
  async findAll(userId: string, status?: InvoiceStatus) {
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
      orderBy: { createdAt: 'desc' },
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
    return invoice;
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
      if (!Number.isFinite(item.qty) || item.qty <= 0) throw new BadRequestException('Quantity must be greater than zero');
      if (!Number.isFinite(item.rate) || item.rate < 0) throw new BadRequestException('Rate cannot be negative');
    }

    const recipient = await this.prisma.user.findUnique({ where: { id: data.toUserId }, select: { id: true } });
    if (!recipient) throw new NotFoundException('That recipient does not exist');

    const subtotal = data.lineItems.reduce((sum, i) => sum + i.qty * i.rate, 0);
    const discount = Math.max(0, data.discount ?? 0);
    if (discount > subtotal) throw new BadRequestException('Discount cannot exceed the subtotal');

    const taxRate = data.taxRate ?? DEFAULT_TAX_RATE;
    const taxable = subtotal - discount;
    const taxAmount = Math.round(taxable * (taxRate / 100));
    const total = taxable + taxAmount;

    return this.prisma.invoice.create({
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
    if ((status === InvoiceStatus.SENT || status === InvoiceStatus.CANCELLED) && !isIssuer) {
      throw new ForbiddenException('Only the issuer can send or cancel an invoice');
    }

    return this.prisma.invoice.update({
      where: { id },
      data: { status, paidAt: status === InvoiceStatus.PAID ? new Date() : undefined },
    });
  }

  /** INV-2026-0001, restarting each year. */
  private async nextNumber(): Promise<string> {
    const year = new Date().getFullYear();
    const count = await this.prisma.invoice.count({
      where: { number: { startsWith: `INV-${year}-` } },
    });
    return `INV-${year}-${String(count + 1).padStart(4, '0')}`;
  }
}
