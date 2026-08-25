import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { clampTake } from '../common/pagination';

@Injectable()
export class TaxService {
  constructor(private prisma: PrismaService) {}

  async getTaxInfo(userId: string) {
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { userId },
      select: {
        totalEarnings: true,
      },
    });
    if (!profile) throw new NotFoundException('Profile not found');
    return profile;
  }

  async updateTaxInfo(userId: string, data: { panNumber?: string; gstNumber?: string; legalName?: string; taxResidency?: string }) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        metadata: {
          ...(user?.metadata as object || {}),
          taxInfo: {
            panNumber: data.panNumber?.trim(),
            gstNumber: data.gstNumber?.trim(),
            legalName: data.legalName?.trim(),
            taxResidency: data.taxResidency?.trim(),
          }
        },
      },
    });
  }

  /**
   * What the user earned in a year, from the invoices they issued.
   *
   * This matched on `toUserId` — the party an invoice is billed TO, which is
   * the one who pays it. So a creator's Tax Center totalled what they had
   * been charged and labelled it "Total Income". `create(fromUserId, {
   * toUserId })` settles the direction: the issuer is `fromUserId`, and the
   * issuer is who gets paid.
   *
   * Amounts are paise, like everything else on an invoice. `taxCollected` is
   * the GST charged on those invoices — it is not TDS, and the screen must
   * not label it as tax deducted at source.
   */
  async getTaxSummary(userId: string, fyStartYear: number) {
    /* Indian financial year: 1 April to 31 March. The screen has always shown
       an "FY 2026-27" badge over a January-to-December total, which is not a
       period anyone files against here. */
    const startOfYear = new Date(fyStartYear, 3, 1);
    const endOfYear = new Date(fyStartYear + 1, 2, 31, 23, 59, 59, 999);

    const [issued, received] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { fromUserId: userId, status: 'PAID', paidAt: { gte: startOfYear, lte: endOfYear } },
        select: { total: true, taxAmount: true },
      }),
      this.prisma.invoice.findMany({
        where: { toUserId: userId, status: 'PAID', paidAt: { gte: startOfYear, lte: endOfYear } },
        select: { total: true, taxAmount: true },
      }),
    ]);

    const sum = (rows: { total: bigint }[]) => rows.reduce((t, r) => t + Number(r.total), 0);
    const sumTax = (rows: { taxAmount: bigint }[]) => rows.reduce((t, r) => t + Number(r.taxAmount), 0);

    return {
      fyStartYear,
      /** "2026-27" — the label the Tax Center shows. */
      fy: `${fyStartYear}-${String((fyStartYear + 1) % 100).padStart(2, '0')}`,
      /** Paise. What the user billed and was paid. */
      totalIncome: sum(issued),
      /** Paise. GST charged on those invoices. */
      taxCollected: sumTax(issued),
      /** Paise. What the user was billed and paid out. */
      totalPaid: sum(received),
      taxPaid: sumTax(received),
      invoiceCount: issued.length,
      billCount: received.length,
    };
  }
}
