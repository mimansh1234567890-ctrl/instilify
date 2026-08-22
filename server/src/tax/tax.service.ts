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

  async getTaxSummary(userId: string, year: number) {
    const startOfYear = new Date(year, 0, 1);
    const endOfYear = new Date(year, 11, 31, 23, 59, 59);

    const invoices = await this.prisma.invoice.findMany({
      where: {
        toUserId: userId,
        status: 'PAID',
        paidAt: { gte: startOfYear, lte: endOfYear },
      },
      select: { total: true, taxAmount: true },
    });

    const totalIncome = invoices.reduce((sum, i) => sum + Number(i.total), 0);
    const totalTax = invoices.reduce((sum, i) => sum + Number(i.taxAmount), 0);

    return { year, totalIncome, totalTax, invoiceCount: invoices.length };
  }
}
