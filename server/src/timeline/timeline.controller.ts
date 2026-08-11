import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { TimelineService } from './timeline.service';

@ApiTags('timeline')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class TimelineController {
  constructor(private timeline: TimelineService) {}

  @Get('campaigns/:campaignId/timeline')
  @ApiOperation({
    summary: 'Everything that happened on this deal, in order',
    description:
      'A read model over the audit log — the brand sees the whole campaign, a creator sees their own deal.',
  })
  forCampaign(@Param('campaignId') campaignId: string, @Req() req: any) {
    return this.timeline.forCampaign(campaignId, req.user.id);
  }
}
