import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { SavedService } from './saved.service';

@ApiTags('saved')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('saved')
export class SavedController {
  constructor(private saved: SavedService) {}

  @Get()
  @ApiOperation({ summary: 'Campaigns this user kept to look at again' })
  async getSaved(@Req() req: any) {
    return this.saved.list(req.user.id);
  }

  @Post('campaigns/:campaignId')
  @ApiOperation({ summary: 'Keep a campaign' })
  async save(@Req() req: any, @Param('campaignId') campaignId: string) {
    return this.saved.save(req.user.id, campaignId);
  }

  @Delete('campaigns/:campaignId')
  @ApiOperation({ summary: 'Stop keeping a campaign' })
  async unsave(@Req() req: any, @Param('campaignId') campaignId: string) {
    return this.saved.unsave(req.user.id, campaignId);
  }
}
