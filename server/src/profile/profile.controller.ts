import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { CampaignStatus, DeliverableStatus, MilestoneStatus } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';

/** The four formats CreatorProfile prices, in the order a brand reads them. */
const RATE_KINDS = [
  { kind: 'post', column: 'ratePerPost', label: 'Per post' },
  { kind: 'reel', column: 'ratePerReel', label: 'Per reel' },
  { kind: 'story', column: 'ratePerStory', label: 'Per story' },
  { kind: 'video', column: 'ratePerVideo', label: 'Per video' },
] as const;

@ApiTags('profile')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('profile')
export class ProfileController {
  constructor(private prisma: PrismaService) {}

  @Get('media-kit')
  @ApiOperation({
    summary: 'Returns the user\'s media kit with real aggregated data',
    description:
      'Aggregates follower data from connected social accounts (AudienceSnapshot), ' +
      'engagement from ContentOutcome, audience demographics from CreatorProfile, ' +
      'and any custom blocks the creator has saved.',
  })
  async getMediaKit(@Req() req: any) {
    const userId = req.user.id;

    // 1. Creator profile with social handles and audience data
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { userId },
      select: {
        totalFollowers: true,
        avgEngagement: true,
        niche: true,
        category: true,
        audienceData: true,
        mediaKitData: true,
        instagramHandle: true,
        instagramFollowers: true,
        tiktokHandle: true,
        tiktokFollowers: true,
        youtubeHandle: true,
        youtubeSubscribers: true,
        twitterHandle: true,
        twitterFollowers: true,
        ratePerPost: true,
        ratePerReel: true,
        ratePerStory: true,
        ratePerVideo: true,
        totalCampaigns: true,
        totalEarnings: true,
      },
    });

    if (!profile) {
      return { mediaKit: { followers: 0, demographics: {}, pastWorks: [] } };
    }

    // 2. Connected social accounts with latest snapshots
    const socialAccounts = await this.prisma.creatorSocialAccount.findMany({
      where: { userId, status: 'CONNECTED' },
      select: {
        platform: true,
        username: true,
        snapshots: {
          take: 1,
          orderBy: { fetchedAt: 'desc' },
          select: { followers: true, mediaCount: true, totalViews: true, fetchedAt: true },
        },
      },
    });

    // 3. Aggregate engagement from ContentOutcome (last 90 days)
    const ninetyDaysAgo = new Date();
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

    const outcomes = await this.prisma.contentOutcome.findMany({
      where: {
        content: { creatorId: userId },
        capturedAt: { gte: ninetyDaysAgo },
      },
      select: { views: true, likes: true, comments: true, shares: true, saves: true },
    });

    const totalViews = outcomes.reduce((sum, o) => sum + Number(o.views), 0);
    const totalLikes = outcomes.reduce((sum, o) => sum + Number(o.likes), 0);
    const totalComments = outcomes.reduce((sum, o) => sum + Number(o.comments), 0);
    const totalShares = outcomes.reduce((sum, o) => sum + Number(o.shares), 0);

    // 4. Past works from completed campaigns
    const pastWorks = await this.prisma.content.findMany({
      where: {
        creatorId: userId,
        campaign: { status: CampaignStatus.COMPLETED },
      },
      take: 10,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        format: true,
        platform: true,
        campaign: { select: { title: true, brand: { select: { name: true } } } },
      },
    });

    // 5. Build platforms array from connected accounts
    const platforms = socialAccounts.map(sa => ({
      platform: sa.platform,
      username: sa.username,
      followers: sa.snapshots[0]?.followers ?? 0,
      mediaCount: sa.snapshots[0]?.mediaCount ?? 0,
      totalViews: String(sa.snapshots[0]?.totalViews ?? 0n),
      lastSynced: sa.snapshots[0]?.fetchedAt ?? null,
    }));

    // 6. Get saved custom blocks from mediaKitData JSON
    const savedData = (profile.mediaKitData as any) ?? {};

    // 7. Build rates
    const rates = RATE_KINDS
      .filter(({ column }) => (profile[column] ?? 0n) > 0n)
      .map(({ kind, column, label }) => ({
        kind,
        label,
        amountMinor: String(profile[column]),
        currency: 'INR' as const,
      }));

    return {
      mediaKit: {
        followers: profile.totalFollowers,
        engagement: profile.avgEngagement,
        niche: profile.niche,
        category: profile.category,
        demographics: profile.audienceData,
        platforms,
        recentMetrics: {
          totalViews,
          totalLikes,
          totalComments,
          totalShares,
          postsAnalyzed: outcomes.length,
          period: '90d',
        },
        pastWorks: pastWorks.map(w => ({
          id: w.id,
          format: w.format,
          platform: w.platform,
          campaign: w.campaign?.title ?? null,
          brand: w.campaign?.brand?.name ?? null,
        })),
        rates,
        completedCampaigns: profile.totalCampaigns,
      },
      // Custom blocks the creator has arranged in the editor
      blocks: savedData.blocks ?? [
        { id: '1', type: 'Profile', visible: true, locked: true },
        { id: '2', type: 'Audience Demographics', visible: true, locked: false },
        { id: '3', type: 'Recent Work', visible: true, locked: false },
        { id: '4', type: 'Rate Card', visible: false, locked: false },
        { id: '5', type: 'Testimonials', visible: true, locked: false },
      ],
    };
  }

  @Put('media-kit')
  @ApiOperation({
    summary: 'Save media kit block arrangement and customizations',
    description:
      'Persists the creator\'s custom block layout, visibility toggles, and any ' +
      'custom sections into CreatorProfile.mediaKitData JSON field.',
  })
  async saveMediaKit(@Req() req: any, @Body() body: { blocks?: any[] }) {
    const userId = req.user.id;

    await this.prisma.creatorProfile.update({
      where: { userId },
      data: {
        mediaKitData: { blocks: body.blocks ?? [] },
      },
    });

    return { success: true, message: 'Media kit saved' };
  }

  @Get('rate-card')
  @ApiOperation({
    summary: 'What this creator charges, per format',
    description:
      'Reads the four rate columns on CreatorProfile. Only formats with a price set are returned — a zero is "not priced", not "free".',
  })
  async getRateCard(@Req() req: any) {
    /**
     * This returned a hardcoded empty array, so the rate card screen was empty
     * for everyone and read as a feature that did not exist. The prices were
     * already in the database: discover filters on `ratePerPost`, the public
     * creator card prints "From ₹X / post", and the profile honours a
     * `showRates` privacy setting. Only the read was missing.
     *
     * Keyed `rates`, which is what the client has always read
     * (`setRates(res.rates || [])`) — the old `rateCard` key meant the screen
     * would have shown nothing even if this had returned data.
     */
    const profile = await this.prisma.creatorProfile.findUnique({
      where: { userId: req.user.id },
      select: { ratePerPost: true, ratePerReel: true, ratePerStory: true, ratePerVideo: true },
    });

    const rates = profile
      ? RATE_KINDS
          // A zero means the creator has not priced that format. Publishing it
          // as ₹0 would advertise free work nobody offered.
          .filter(({ column }) => (profile[column] ?? 0n) > 0n)
          .map(({ kind, column, label }) => ({
            kind,
            label,
            /** Paise, as a string — BigInt does not survive JSON. */
            amountMinor: String(profile[column]),
            currency: 'INR' as const,
          }))
      : [];

    return { rates };
  }

  @Get('portfolio')
  @ApiOperation({
    summary: 'Work this creator has chosen to show, from campaigns that finished',
    description:
      'A view over MilestoneDeliverable.featuredOnProfile — never a table a creator types into, so work they did not do cannot be claimed.',
  })
  async getPortfolio(@Req() req: any) {
    /**
     * The schema already decided what a portfolio is:
     *
     *   "The portfolio is a view over this flag, never a separate table a
     *    creator can type into — work they did not do must not be claimable."
     *
     * This endpoint returned a hardcoded empty array, so the screen was blank
     * for everyone while the pieces were all in place: the flag exists on
     * MilestoneDeliverable, there is an index on
     * `[creatorId, featuredOnProfile]`, `POST deliverables/:id/featured`
     * toggles it, and the public creator card already renders the result.
     * Only the creator's own view of it was missing.
     *
     * The conditions are the creator card's, deliberately unchanged: an
     * explicit opt-in, an approved deliverable, and a campaign that has
     * finished. A deliverable is an asset a brand paid for, so publishing one
     * before the campaign completes would hand out live campaign material.
     *
     * The card takes three; this is the creator's own list, so it takes all of
     * them, and carries the brand and campaign because it is their own data.
     */
    const featured = await this.prisma.milestoneDeliverable.findMany({
      where: {
        submittedById: req.user.id,
        featuredOnProfile: true,
        status: DeliverableStatus.APPROVED,
        milestone: {
          status: { in: [MilestoneStatus.APPROVED, MilestoneStatus.PAID] },
          campaign: { status: CampaignStatus.COMPLETED },
        },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        url: true,
        createdAt: true,
        milestone: {
          select: {
            title: true,
            campaign: { select: { id: true, title: true, brand: { select: { name: true } } } },
          },
        },
      },
    });

    return {
      portfolio: featured.map((d) => ({
        id: d.id,
        url: d.url,
        title: d.milestone.title,
        campaign: d.milestone.campaign?.title ?? null,
        brand: d.milestone.campaign?.brand?.name ?? null,
        deliveredAt: d.createdAt,
      })),
    };
  }
}
