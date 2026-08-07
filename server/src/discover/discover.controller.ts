import { Controller, Get, Post, Body, Query, UseGuards, Req } from '@nestjs/common';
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
    @Query('page') page?: number,
  ) {
    return this.discoverService.searchCreators({ query, niche, category, minFollowers, maxRate, verified, page });
  }

  @Post('ai-match')
  async aiMatch(@Body() body: { brief: string; niche?: string; maxResults?: number }) {
    return this.discoverService.aiMatch(body.brief, body.niche, body.maxResults);
  }
}
