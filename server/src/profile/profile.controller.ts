import { Controller, Get, Req, UseGuards } from '@nestjs/common';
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
  @ApiOperation({ summary: 'Returns the user\'s media kit data' })
  async getMediaKit(@Req() req: any) {
    return {
      mediaKit: {
        followers: 0,
        demographics: {},
        pastWorks: []
      }
    };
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
