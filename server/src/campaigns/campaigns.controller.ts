import { Controller, Get, Post, Put, Body, Param, Query, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '@prisma/client';
import { CampaignsService } from './campaigns.service';
import { CampaignStatus, ApplicationStatus } from '@prisma/client';

@ApiTags('campaigns')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('campaigns')
export class CampaignsController {
  constructor(private campaignsService: CampaignsService) {}

  // Only brands run campaigns.
  @Roles(UserRole.BRAND)
  @Post()
  async create(@Req() req: any, @Body() body: any) {
    return this.campaignsService.create(req.user.id, body);
  }

  @Get()
  async findAll(
    @Query('status') status?: CampaignStatus,
    @Query('niche') niche?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.campaignsService.findAll({ status, niche, page, limit });
  }

  @Get('mine')
  async findMine(@Req() req: any, @Query('page') page?: number) {
    return this.campaignsService.findAll({ brandId: req.user.id, page });
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @Req() req: any) {
    return this.campaignsService.findById(id, req.user.id);
  }

  @Roles(UserRole.BRAND)
  @Put(':id')
  async update(@Param('id') id: string, @Req() req: any, @Body() body: any) {
    return this.campaignsService.update(id, req.user.id, body);
  }

  // Only creators apply to campaigns.
  @Roles(UserRole.CREATOR)
  @Post(':id/apply')
  async apply(@Param('id') id: string, @Req() req: any, @Body() body: { pitch: string; proposedRate?: number }) {
    return this.campaignsService.apply(id, req.user.id, body.pitch, body.proposedRate);
  }

  // The brand accepts or rejects applications to its own campaign.
  @Roles(UserRole.BRAND)
  @Put('applications/:appId')
  async updateApplication(@Param('appId') appId: string, @Req() req: any, @Body() body: { status: ApplicationStatus }) {
    return this.campaignsService.updateApplication(appId, req.user.id, body.status);
  }

  @Roles(UserRole.BRAND)
  @Post(':id/milestones')
  async addMilestone(@Param('id') id: string, @Req() req: any, @Body() body: any) {
    return this.campaignsService.addMilestone(id, req.user.id, body);
  }
}
