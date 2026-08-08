import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { CampaignStatus, ApplicationStatus, ContentPlatform } from '@prisma/client';

@Injectable()
export class CampaignsService {
  constructor(private prisma: PrismaService) {}

  async create(brandId: string, data: {
    title: string;
    description?: string;
    brief?: string;
    budgetTotal?: number;
    maxCreators?: number;
    niche?: string;
    platforms?: ContentPlatform[];
    startDate?: Date;
    endDate?: Date;
  }) {
    return this.prisma.campaign.create({
      data: {
        brandId,
        title: data.title,
        description: data.description || '',
        brief: data.brief,
        budgetTotal: data.budgetTotal || 0,
        maxCreators: data.maxCreators,
        niche: data.niche,
        platforms: data.platforms,
        startDate: data.startDate,
        endDate: data.endDate,
      },
    });
  }

  async findAll(filters?: {
    status?: CampaignStatus;
    niche?: string;
    brandId?: string;
    page?: number;
    limit?: number;
  }) {
    const page = filters?.page || 1;
    const limit = filters?.limit || 20;

    const [campaigns, total] = await Promise.all([
      this.prisma.campaign.findMany({
        where: {
          ...(filters?.status && { status: filters.status }),
          ...(filters?.niche && { niche: { contains: filters.niche, mode: 'insensitive' as const } }),
          ...(filters?.brandId && { brandId: filters.brandId }),
        },
        include: {
          brand: { select: { id: true, name: true, avatarUrl: true } },
          _count: { select: { applications: true, milestones: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.campaign.count({
        where: {
          ...(filters?.status && { status: filters.status }),
          ...(filters?.niche && { niche: { contains: filters.niche, mode: 'insensitive' as const } }),
          ...(filters?.brandId && { brandId: filters.brandId }),
        },
      }),
    ]);

    return { campaigns, total, page, totalPages: Math.ceil(total / limit) };
  }

  async findById(id: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id },
      include: {
        brand: { select: { id: true, name: true, avatarUrl: true } },
        applications: {
          include: { creator: { select: { id: true, name: true, handle: true, avatarUrl: true } } },
        },
        milestones: { orderBy: { createdAt: 'asc' } },
        escrows: true,
      },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');
    return campaign;
  }

  async update(id: string, brandId: string, data: Partial<{
    title: string;
    description: string;
    brief: string;
    budgetTotal: number;
    status: CampaignStatus;
    maxCreators: number;
    niche: string;
    platforms: ContentPlatform[];
    startDate: Date;
    endDate: Date;
  }>) {
    const campaign = await this.prisma.campaign.findUnique({ where: { id } });
    if (!campaign) throw new NotFoundException();
    if (campaign.brandId !== brandId) throw new ForbiddenException();
    return this.prisma.campaign.update({ where: { id }, data });
  }

  async apply(campaignId: string, creatorId: string, pitch: string, proposedRate?: number) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true, status: true, maxCreators: true, acceptedCount: true },
    });
    // Without this the missing row surfaced as a foreign-key violation, i.e. a
    // 500 where the answer is plainly "no such campaign".
    if (!campaign) throw new NotFoundException('Campaign not found');

    // A draft, finished or cancelled campaign is not taking applications.
    const open: CampaignStatus[] = [CampaignStatus.ACTIVE, CampaignStatus.REVIEW];
    if (!open.includes(campaign.status)) {
      throw new BadRequestException('This campaign is not accepting applications');
    }

    if (campaign.acceptedCount >= campaign.maxCreators) {
      throw new BadRequestException('This campaign has filled all its creator slots');
    }

    // The (campaignId, creatorId) unique index already stops duplicates, but
    // it surfaced as a raw P2002 — a 500 for a case the creator should simply
    // be told about.
    const existing = await this.prisma.campaignApplication.findUnique({
      where: { campaignId_creatorId: { campaignId, creatorId } },
      select: { id: true },
    });
    if (existing) throw new BadRequestException('You have already applied to this campaign');

    return this.prisma.campaignApplication.create({
      data: { campaignId, creatorId, pitch, proposedRate },
    });
  }

  async updateApplication(id: string, brandId: string, status: ApplicationStatus) {
    const app = await this.prisma.campaignApplication.findUnique({
      where: { id },
      include: { campaign: true },
    });
    if (!app) throw new NotFoundException();
    if (app.campaign.brandId !== brandId) throw new ForbiddenException();
    return this.prisma.campaignApplication.update({ where: { id }, data: { status } });
  }

  async addMilestone(campaignId: string, brandId: string, data: {
    title: string;
    description?: string;
    amount?: number;
    dueDate?: Date;
  }) {
    const campaign = await this.prisma.campaign.findUnique({ where: { id: campaignId } });
    if (!campaign) throw new NotFoundException();
    if (campaign.brandId !== brandId) throw new ForbiddenException();
    return this.prisma.milestone.create({
      data: {
        campaignId,
        title: data.title,
        description: data.description,
        amount: data.amount || 0,
        dueDate: data.dueDate,
      },
    });
  }
}
