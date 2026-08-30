import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../common/prisma.service';

/**
 * Campaigns somebody kept to look at again.
 *
 * The marketplace has had a bookmark control, a Saved screen and this endpoint
 * for a while, and none of them were connected: the control kept a Set in React
 * state, the endpoint returned a hardcoded empty array, and the screen read a
 * key that array never had. Nothing in the chain survived a reload.
 *
 * Saving is not applying, so this is its own table rather than a flag on
 * CampaignApplication — a creator saves a brief long before deciding, and a
 * brand may keep one of its own for reference.
 */
@Injectable()
export class SavedService {
  constructor(private prisma: PrismaService) {}

  async list(userId: string) {
    const rows = await this.prisma.savedCampaign.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        createdAt: true,
        campaign: {
          select: {
            id: true,
            title: true,
            status: true,
            niche: true,
            budgetTotal: true,
            budgetPerCreator: true,
            brand: { select: { id: true, name: true, handle: true, avatarUrl: true } },
          },
        },
      },
    });

    return {
      saved: rows.map((r) => ({
        savedAt: r.createdAt,
        type: 'campaign' as const,
        campaign: {
          ...r.campaign,
          // BigInt paise on the wire as strings, like every other amount here.
          budgetTotal: r.campaign.budgetTotal.toString(),
          budgetPerCreator: r.campaign.budgetPerCreator?.toString() ?? null,
        },
      })),
    };
  }

  /** Saving twice is the same save — the unique pair makes that true. */
  async save(userId: string, campaignId: string) {
    const campaign = await this.prisma.campaign.findFirst({
      where: { id: campaignId, deletedAt: null },
      select: { id: true },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');

    await this.prisma.savedCampaign.upsert({
      where: { userId_campaignId: { userId, campaignId } },
      update: {},
      create: { userId, campaignId },
    });
    return { saved: true };
  }

  /** Unsaving something that was never saved is not an error; the end state is the same. */
  async unsave(userId: string, campaignId: string) {
    await this.prisma.savedCampaign.deleteMany({ where: { userId, campaignId } });
    return { saved: false };
  }
}
