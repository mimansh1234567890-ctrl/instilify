import { Controller, Get, Post, Body, Query, UseGuards, Param, Request } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

import { IsStrictBoolean } from '../common/is-strict-boolean';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DiscoverService } from './discover.service';

/**
 * What a brand may ask the marketplace.
 *
 * A class rather than loose `@Query` parameters, so the global pipe actually
 * validates them — a bare `@Query('minFollowers') x?: number` is `+value` and
 * nothing else, which is how `?page=-1` used to reach Postgres as a negative
 * OFFSET.
 *
 * Most of what is here was already on the profile and simply could not be
 * searched: where somebody is, what they speak, whether they are free in the
 * month you need them, what they charge for the format you are actually buying,
 * and whether they finish what they start. The data was collected and then
 * ignored, so a brand could ask "food creators over 100k" and nothing else.
 *
 * Two of these are governed by the creator's privacy settings and are gated in
 * the service, not here: a filter on a figure somebody chose not to publish
 * would answer a question about it.
 */
class CreatorSearchQuery {
  @IsOptional() @IsString() @Length(1, 120) q?: string;
  @IsOptional() @IsString() @Length(1, 60) niche?: string;
  @IsOptional() @IsString() @Length(1, 60) category?: string;

  @IsOptional() @IsInt() @Min(0) minFollowers?: number;

  /** Paise. Read against the rate for `format`. */
  @IsOptional() @IsInt() @Min(0) maxRate?: number;
  @IsOptional() @IsIn(['post', 'story', 'reel', 'video']) format?: 'post' | 'story' | 'reel' | 'video';

  /** Paise the brand has, against the creator's own floor. */
  @IsOptional() @IsInt() @Min(0) budget?: number;

  /** A percentage, as `avgEngagement` is stored. */
  @IsOptional() @IsNumber() @Min(0) @Max(100) minEngagement?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) minCompletionRate?: number;

  @IsOptional() @IsString() @Length(1, 80) location?: string;
  @IsOptional() @IsString() @Length(2, 40) language?: string;

  /** The day the work has to happen on. */
  @IsOptional() @IsDateString() availableOn?: string;

  /* Comma-separated `ContentPlatform` values. The service has filtered on
     platforms since it was written; the controller simply never took them. */
  @IsOptional() @IsString() @Length(1, 200) platforms?: string;

  @IsOptional() @IsStrictBoolean() verified?: boolean;
  @IsOptional() @IsInt() @Min(1) page?: number;
  @IsOptional() @IsInt() @Min(1) limit?: number;
}

/**
 * A brief to match creators against.
 *
 * Inline, so nothing bounded the brief and nothing bounded `maxResults` — and
 * the second is a page size a caller was choosing for a query over every
 * creator on the platform.
 */
class AiMatchDto {
  @IsString() @Length(1, 2000) brief: string;
  @IsOptional() @IsString() @Length(1, 100) niche?: string;
  @IsOptional() @IsInt() @Min(1) @Max(50) maxResults?: number;
}

@ApiTags('discover')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('discover')
export class DiscoverController {
  constructor(private discoverService: DiscoverService) {}

  @Get('creators')
  @ApiOperation({
    summary: 'Find creators',
    description:
      'Filters on what the profile already holds — location, language, availability, ' +
      'budget fit, rate by format, engagement and completion rate — alongside niche and reach.',
  })
  async search(@Query() q: CreatorSearchQuery) {
    return this.discoverService.searchCreators({
      query: q.q,
      niche: q.niche,
      category: q.category,
      minFollowers: q.minFollowers,
      maxRate: q.maxRate,
      format: q.format,
      budget: q.budget,
      minEngagement: q.minEngagement,
      minCompletionRate: q.minCompletionRate,
      location: q.location,
      language: q.language,
      availableOn: q.availableOn,
      verified: q.verified,
      platforms: q.platforms ? q.platforms.split(',').filter(Boolean) : undefined,
      page: q.page,
      limit: q.limit,
    });
  }

  @Post('ai-match')
  async aiMatch(@Body() body: AiMatchDto) {
    return this.discoverService.aiMatch(body.brief, body.niche, body.maxResults);
  }

  @Get('leaderboard')
  async getLeaderboard(@Query('category') category: 'earnings' | 'engagement' | 'growth' | 'campaigns') {
    const valid = ['earnings', 'engagement', 'growth', 'campaigns'];
    const cat = valid.includes(category) ? category : 'earnings';
    return this.discoverService.getLeaderboard(cat as any);
  }

  @Get('hashtags/:hashtag')
  async getHashtagAnalytics(@Param('hashtag') hashtag: string) {
    return this.discoverService.getHashtagAnalytics(hashtag);
  }

  @Get('collab-suggestions')
  async getCollabSuggestions(@Request() req: any) {
    return this.discoverService.getCollabSuggestions(req.user.id);
  }

  @Get('platform-breakdown')
  async getPlatformBreakdown() {
    return this.discoverService.getPlatformBreakdown();
  }
}

