import { Controller, Get, Param, Query, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AnalyticsService } from './analytics.service';

@ApiTags('analytics')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('analytics')
export class AnalyticsController {
  constructor(private analyticsService: AnalyticsService) {}

  @Get('dashboard')
  async getDashboard(@Req() req: any) {
    return this.analyticsService.getDashboard(req.user.id);
  }

  @Get('revenue')
  async getMonthlyRevenue(@Req() req: any, @Query('months') months?: number) {
    return this.analyticsService.getMonthlyRevenue(req.user.id, months);
  }

  @Get('campaigns/:id')
  async getCampaignAnalytics(@Param('id') id: string, @Req() req: any) {
    return this.analyticsService.getCampaignAnalytics(id, req.user.id);
  }
}
