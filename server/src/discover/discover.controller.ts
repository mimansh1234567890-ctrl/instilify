import { Controller, Get, Post, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DiscoverService } from './discover.service';

@ApiTags('discover')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('discover')
export class DiscoverController {
  constructor(private discoverService: DiscoverService) {}

  @Get('creators')
  async search(
    @Query('q') query?: string,
    @Query('niche') niche?: string,
    @Query('category') category?: string,
    @Query('minFollowers') minFollowers?: number,
    @Query('maxRate') maxRate?: number,
    @Query('verified') verified?: boolean,
    /**
     * Comma-separated `ContentPlatform` values.
     *
     * The service has filtered on platforms since it was written and the
     * controller never accepted the parameter, so the one filter a brand asks
     * for first — "who actually posts on Instagram" — could not be sent.
     */
    @Query('platforms') platforms?: string,
    @Query('page') page?: number,
  ) {
    return this.discoverService.searchCreators({
      query,
      niche,
      category,
      minFollowers,
      maxRate,
      verified,
      platforms: platforms ? platforms.split(',').filter(Boolean) : undefined,
      page,
    });
  }

  @Post('ai-match')
  async aiMatch(@Body() body: { brief: string; niche?: string; maxResults?: number }) {
    return this.discoverService.aiMatch(body.brief, body.niche, body.maxResults);
  }
}
