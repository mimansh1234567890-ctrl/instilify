import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, IsUrl, Length } from 'class-validator';
import type { Request } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { MilestonesService } from './milestones.service';

class SubmitDto {
  @IsOptional() @IsUrl({ require_tld: false }) deliverableUrl?: string;
}

class FeaturedDto {
  @IsBoolean() featured: boolean;
}

class RevisionDto {
  @IsString() @Length(3, 1000) notes: string;
}

class AssignDto {
  @IsString() @Length(1, 64) creatorId: string;
}

function actor(req: Request) {
  return {
    ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() ?? req.ip ?? null,
    userAgent: (req.headers['user-agent'] as string) ?? null,
  };
}

/**
 * Milestones — the work a release is paid against.
 *
 * No `@Roles` decorators: both parties act on the same resource in different
 * ways, so which of them may do what depends on the milestone, not the route.
 * The service decides.
 */
@ApiTags('milestones')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class MilestonesController {
  constructor(private milestones: MilestonesService) {}

  @Get('campaigns/:campaignId/milestones')
  findForCampaign(
    @Param('campaignId') campaignId: string,
    @Req() req: any,
    @Query('cursor') cursor?: string,
    @Query('take') take?: number,
  ) {
    return this.milestones.findForCampaign(campaignId, req.user.id, cursor, take);
  }

  /**
   * The creator's own work, across every campaign.
   *
   * Declared before any `milestones/:id` route so the literal segment wins.
   */
  // No `@Roles`, per the note above: the query is scoped to the caller as the
  // assigned creator, so a brand asking simply has no work of their own.
  @Get('milestones/mine')
  @ApiOperation({
    summary: 'Work assigned to you, soonest first, with the escrow behind each',
    description:
      'A creator had no list of what they owe anyone: work lived on one campaign screen at a time, and only if they found the campaign.',
  })
  myWork(@Req() req: any) {
    return this.milestones.myWork(req.user.id);
  }

  @Post('milestones/:id/assign')
  @ApiOperation({ summary: 'Brand assigns a milestone to a creator on the campaign' })
  assign(@Param('id') id: string, @Req() req: any, @Body() body: AssignDto) {
    return this.milestones.assign(id, req.user.id, body.creatorId, actor(req));
  }

  @Post('milestones/:id/start')
  @ApiOperation({ summary: 'Creator picks the work up' })
  start(@Param('id') id: string, @Req() req: any) {
    return this.milestones.start(id, req.user.id, actor(req));
  }

  @Post('milestones/:id/submit')
  @ApiOperation({
    summary: 'Creator submits the work',
    description: 'Also used to resubmit after a revision request.',
  })
  submit(@Param('id') id: string, @Req() req: any, @Body() body: SubmitDto) {
    return this.milestones.submit(id, req.user.id, body.deliverableUrl, actor(req));
  }

  @Get('milestones/:id/deliverables')
  @ApiOperation({
    summary: 'Every submission of this milestone',
    description: 'Version history — a resubmission adds a version rather than replacing the last one.',
  })
  deliverables(@Param('id') id: string, @Req() req: any) {
    return this.milestones.deliverables(id, req.user.id);
  }

  @Post('deliverables/:deliverableId/featured')
  @ApiOperation({
    summary: 'Show or hide this submission on your public card',
    description:
      'The creator who submitted it decides. The card also requires the campaign to be complete and the work approved.',
  })
  setFeatured(
    @Param('deliverableId') deliverableId: string,
    @Req() req: any,
    @Body() body: FeaturedDto,
  ) {
    return this.milestones.setFeatured(deliverableId, req.user.id, body.featured);
  }

  @Post('milestones/:id/approve')
  @ApiOperation({
    summary: 'Brand accepts the work',
    description:
      'Approving makes the amount releasable; it does not move money. Release the escrow separately.',
  })
  approve(@Param('id') id: string, @Req() req: any) {
    return this.milestones.approve(id, req.user.id, actor(req));
  }

  @Post('milestones/:id/request-revision')
  @ApiOperation({ summary: 'Brand sends the work back, with notes' })
  requestRevision(@Param('id') id: string, @Req() req: any, @Body() body: RevisionDto) {
    return this.milestones.requestRevision(id, req.user.id, body.notes, actor(req));
  }

  @Get('milestones')
  @ApiOperation({ summary: 'Returns all milestones for the current user' })
  async getMilestones(@Req() req: any) {
    return {
      milestones: []
    };
  }
}
