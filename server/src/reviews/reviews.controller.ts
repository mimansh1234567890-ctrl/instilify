import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import type { Request } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { ReputationService } from './reputation.service';
import { ReviewsService } from './reviews.service';

class CreateReviewDto {
  @IsInt() @Min(1) @Max(5) rating: number;
  @IsOptional() @IsString() @Length(0, 140) title?: string;
  @IsOptional() @IsString() @Length(0, 2000) comment?: string;
  @IsOptional() @IsInt() @Min(1) @Max(5) communication?: number;
  @IsOptional() @IsInt() @Min(1) @Max(5) quality?: number;
  @IsOptional() @IsInt() @Min(1) @Max(5) timeliness?: number;
  @IsOptional() @IsInt() @Min(1) @Max(5) professionalism?: number;
}

class RespondDto {
  @IsString() @Length(1, 2000) response: string;
}

function actor(req: Request) {
  return {
    ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() ?? req.ip ?? null,
    userAgent: (req.headers['user-agent'] as string) ?? null,
  };
}

/**
 * Reviews and the reputation they feed.
 *
 * There is no `revieweeId` anywhere in these routes: who is being reviewed is
 * derived from the settled deal, so a caller cannot name a person they never
 * worked with.
 */
@ApiTags('reviews')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class ReviewsController {
  constructor(
    private reviews: ReviewsService,
    private reputation: ReputationService,
  ) {}

  @Get('campaigns/:campaignId/review-eligibility')
  @ApiOperation({
    summary: 'Whether this campaign can be reviewed by the caller, and why not',
    description: 'So the app can offer the prompt only when it would actually work.',
  })
  eligibility(@Param('campaignId') campaignId: string, @Req() req: any) {
    return this.reviews.eligibility(campaignId, req.user.id);
  }

  @Post('campaigns/:campaignId/reviews')
  @ApiOperation({
    summary: 'Review the other side of a completed deal',
    description:
      'Requires the campaign to be COMPLETED and an escrow between the two parties to have been RELEASED.',
  })
  create(@Param('campaignId') campaignId: string, @Req() req: any, @Body() body: CreateReviewDto) {
    return this.reviews.create(campaignId, req.user.id, body, actor(req));
  }

  @Get('users/:userId/reviews')
  @ApiOperation({ summary: 'Public reviews of a user' })
  forUser(
    @Param('userId') userId: string,
    @Query('cursor') cursor?: string,
    @Query('take') take?: number,
  ) {
    return this.reviews.findForUser(userId, cursor, take);
  }

  @Post('reviews/:id/respond')
  @ApiOperation({ summary: 'The reviewed party replies, once' })
  respond(@Param('id') id: string, @Req() req: any, @Body() body: RespondDto) {
    return this.reviews.respond(id, req.user.id, body.response, actor(req));
  }

  @Get('users/:userId/reputation')
  @ApiOperation({
    summary: 'Creator score, with every input that produced it',
    description:
      'Returns the working, not just the number: the weights, each factor, and whether it counted.',
  })
  reputationFor(@Param('userId') userId: string) {
    return this.reputation.forCreator(userId);
  }

  @Get('me/reputation')
  @ApiOperation({ summary: 'Your own score — "what affects my score?" answered directly' })
  myReputation(@Req() req: any) {
    return this.reputation.forCreator(req.user.id);
  }

  @Get('reviews')
  @ApiOperation({ summary: 'Returns pending content submissions or received reviews' })
  async getReviews(@Req() req: any) {
    return {
      reviews: []
    };
  }
}
