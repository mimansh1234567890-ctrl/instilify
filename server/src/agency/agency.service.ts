import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';

@Injectable()
export class AgencyService {
  constructor(private prisma: PrismaService) {}

  async getDashboard(userId: string) {
    // Return aggregated mock metrics across the agency's portfolio
    return {
      overview: {
        totalSpend: '₹14,50,000',
        activeCampaigns: 12,
        rosterUtilization: '78%',
        pendingDeliverables: 34,
      },
      recentActivity: [
        { id: '1', brand: 'Nike India', type: 'deliverable_approved', creator: 'SneakerHead', time: '2 hours ago' },
        { id: '2', brand: "L'Oréal", type: 'campaign_launched', creator: 'GlamGuru', time: '5 hours ago' },
      ],
      revenueChart: [
        { month: 'Jan', value: 120000 },
        { month: 'Feb', value: 250000 },
        { month: 'Mar', value: 180000 },
        { month: 'Apr', value: 340000 },
        { month: 'May', value: 420000 },
        { month: 'Jun', value: 550000 },
      ],
    };
  }

  async getClients(userId: string) {
    return [
      { id: 'b1', name: 'Nike India', industry: 'Sports', activeCampaigns: 4, budgetAllocated: '₹8,00,000', status: 'active' },
      { id: 'b2', name: "L'Oréal Paris", industry: 'Beauty', activeCampaigns: 3, budgetAllocated: '₹4,50,000', status: 'active' },
      { id: 'b3', name: 'Zomato', industry: 'Food', activeCampaigns: 5, budgetAllocated: '₹2,00,000', status: 'paused' },
    ];
  }

  async getRoster(userId: string) {
    return [
      { id: 'c1', name: 'Arjun Fitness', niche: 'Health', tier: 'Pro', bookingRate: '85%', nextAvailable: 'Now' },
      { id: 'c2', name: 'Neha Beauty', niche: 'Lifestyle', tier: 'Elite', bookingRate: '100%', nextAvailable: 'Sep 15' },
      { id: 'c3', name: 'Techie Raj', niche: 'Tech', tier: 'Rising', bookingRate: '40%', nextAvailable: 'Now' },
    ];
  }

  async getBilling(userId: string) {
    return {
      outstanding: '₹3,25,000',
      totalBilled: '₹28,40,000',
      invoices: [
        { id: 'INV-001', client: 'Nike India', amount: '₹1,50,000', status: 'paid', date: '2026-08-01' },
        { id: 'INV-002', client: "L'Oréal Paris", amount: '₹1,25,000', status: 'pending', date: '2026-08-15' },
        { id: 'INV-003', client: 'Zomato', amount: '₹2,00,000', status: 'overdue', date: '2026-07-20' },
      ],
    };
  }
}
