import { Controller, Get, Post, Param, Query, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AnalyticsService } from './analytics.service';
import { AIInsightsService } from './ai-insights.service';

@ApiTags('analytics')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('analytics')
export class AnalyticsController {
  constructor(
    private analyticsService: AnalyticsService,
    private aiInsights: AIInsightsService,
  ) {}

  @Get('dashboard')
  async getDashboard(@Req() req: any) {
    return this.analyticsService.getDashboard(req.user.id);
  }

  @Get('creator-dashboard')
  async getCreatorDashboard(@Req() req: any) {
    return this.analyticsService.getCreatorDashboard(req.user.id);
  }

  @Get('revenue')
  async getMonthlyRevenue(@Req() req: any, @Query('months') months?: number) {
    return this.analyticsService.getMonthlyRevenue(req.user.id, months);
  }

  @Get('campaigns/:id')
  async getCampaignAnalytics(@Param('id') id: string, @Req() req: any) {
    return this.analyticsService.getCampaignAnalytics(id, req.user.id);
  }

  @Get('insights')
  async getInsights(@Req() req: any) {
    return this.aiInsights.getInsights(req.user.id);
  }

  @Post('insights/refresh')
  async refreshInsights(@Req() req: any) {
    return this.aiInsights.refreshInsights(req.user.id);
  }

  @Get('competitors')
  async getCompetitors(@Req() req: any) {
    return this.analyticsService.getCompetitorAnalysis(req.user.id);
  }
}


