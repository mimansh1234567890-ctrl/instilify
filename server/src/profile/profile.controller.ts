import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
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
  @ApiOperation({ summary: 'Returns a curated list of past campaigns' })
  async getPortfolio(@Req() req: any) {
    return {
      portfolio: []
    };
  }
}
