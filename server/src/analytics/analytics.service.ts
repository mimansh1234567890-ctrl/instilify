import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { TransactionStatus, CampaignStatus } from '@prisma/client';

@Injectable()
export class AnalyticsService {
  constructor(private prisma: PrismaService) {}

  async getDashboard(userId: string) {
    const [
      totalSpend,
      totalEarned,
      activeCampaigns,
      totalCampaigns,
      totalCreators,
      recentTransactions,
    ] = await Promise.all([
      this.prisma.transaction.aggregate({
        where: { userId, amount: { lt: 0 }, status: TransactionStatus.COMPLETED },
        _sum: { amount: true },
      }),
      this.prisma.transaction.aggregate({
        where: { userId, amount: { gt: 0 }, status: TransactionStatus.COMPLETED },
        _sum: { amount: true },
      }),
      this.prisma.campaign.count({ where: { brandId: userId, status: CampaignStatus.ACTIVE } }),
      this.prisma.campaign.count({ where: { brandId: userId } }),
      this.prisma.campaignApplication.count({
        where: { campaign: { brandId: userId }, status: 'ACCEPTED' },
      }),
      this.prisma.transaction.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    const spend = Math.abs(totalSpend._sum.amount || 0);
    const earned = totalEarned._sum.amount || 0;

    return {
      spend,
      earned,
      roi: spend > 0 ? Math.round((earned / spend) * 100) : 0,
      activeCampaigns,
      totalCampaigns,
      totalCreators,
      recentTransactions,
    };
  }

  async getMonthlyRevenue(userId: string, months = 12) {
    const startDate = new Date();
    startDate.setMonth(startDate.getMonth() - months);

    const transactions = await this.prisma.transaction.findMany({
      where: { userId, status: TransactionStatus.COMPLETED, createdAt: { gte: startDate } },
      select: { amount: true, createdAt: true },
    });

    // Group by month
    const monthly = new Map<string, number>();
    for (let i = 0; i < months; i++) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthly.set(key, 0);
    }

    for (const tx of transactions) {
      const key = `${tx.createdAt.getFullYear()}-${String(tx.createdAt.getMonth() + 1).padStart(2, '0')}`;
      if (monthly.has(key)) {
        monthly.set(key, (monthly.get(key) || 0) + Math.abs(tx.amount));
      }
    }

    return Array.from(monthly.entries())
      .sort()
      .map(([month, amount]) => ({ month, amount }));
  }

  async getCampaignAnalytics(campaignId: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      include: {
        applications: { include: { creator: { include: { creatorProfile: true } } } },
        milestones: true,
        escrows: true,
      },
    });

    if (!campaign) return null;

    const accepted = campaign.applications.filter((a: any) => a.status === 'ACCEPTED');
    const totalReach = accepted.reduce((sum: number, a: any) => sum + (a.creator.creatorProfile?.totalFollowers || 0), 0);
    const avgEngagement = accepted.length > 0
      ? accepted.reduce((sum: number, a: any) => sum + (a.creator.creatorProfile?.avgEngagement || 0), 0) / accepted.length
      : 0;
    const completedMilestones = campaign.milestones.filter((m: any) => m.status === 'APPROVED').length;

    return {
      campaign: { id: campaign.id, title: campaign.title, status: campaign.status },
      totalReach,
      avgEngagement: Math.round(avgEngagement * 10) / 10,
      creatorsAccepted: accepted.length,
      creatorsApplied: campaign.applications.length,
      milestonesCompleted: completedMilestones,
      milestonesTotal: campaign.milestones.length,
      budgetSpent: campaign.budgetSpent,
      budgetTotal: campaign.budgetTotal,
    };
  }
}
