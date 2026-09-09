import { Controller, Get, Post, Param, Query, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Staff, StaffGuard } from '../operations/staff.guard';
import { AnalyticsService } from './analytics.service';
import { CampaignMetricsService } from './campaign-metrics.service';
import { AIInsightsService } from './ai-insights.service';

@ApiTags('analytics')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('analytics')
export class AnalyticsController {
  constructor(
    private analyticsService: AnalyticsService,
    private aiInsights: AIInsightsService,
    private metrics: CampaignMetricsService,
  ) {}

  @Get('dashboard')
  async getDashboard(@Req() req: any) {
    return this.analyticsService.getDashboard(req.user.id);
  }

  @Get('creator-dashboard')
  async getCreatorDashboard(@Req() req: any) {
    return this.analyticsService.getCreatorDashboard(req.user.id);
  }

  /**
   * What a creator has been like to work with.
   *
   * Readable by any signed-in account, like reviews and reputation, because it
   * is the same kind of thing: a record of settled work that the other party
   * is entitled to see before agreeing to more of it. Nothing here identifies
   * a counterparty or names a campaign — it is three medians and a count.
   */
  @Get('reliability/:userId')
  async getReliability(@Param('userId') userId: string) {
    return this.analyticsService.getReliability(userId);
  }

  /**
   * Whether the marketplace is working — staff only.
   *
   * Fill rate, time to first match and activation are the three numbers this
   * business runs on, and they are about the platform rather than about any
   * one account. Behind `StaffGuard` rather than `@Roles(ADMIN)`, because
   * `RolesGuard` waves staff through every `@Roles` check and so `@Roles(ADMIN)`
   * reads as a guard while acting as a suggestion.
   */
  @Get('product-metrics')
  @UseGuards(StaffGuard)
  @Staff('READ')
  async productMetrics() {
    return this.analyticsService.productMetrics();
  }

  @Get('revenue')
  async getMonthlyRevenue(@Req() req: any, @Query('months') months?: number) {
    return this.analyticsService.getMonthlyRevenue(req.user.id, months);
  }

  @Get('campaigns/:id')
  async getCampaignAnalytics(@Param('id') id: string, @Req() req: any) {
    return this.analyticsService.getCampaignAnalytics(id, req.user.id);
  }

  /**
   * Audience movement over a window, from recorded snapshots.
   *
   * Days is clamped rather than trusted: an unbounded window would scan every
   * snapshot a creator has ever had, and the screen only ever asks for a few.
   */
  @Get('growth')
  async growth(@Req() req: any, @Query('days') days?: string) {
    const parsed = Number(days);
    const window = Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, 365) : 30;
    return this.analyticsService.growth(req.user.id, window);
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

  /**
   * A campaign's numbers day by day, over a window.
   *
   * Read through the service, never by summing the rows here: impressions and
   * engagement are cumulative snapshots and adding them across days
   * double-counts. The service is the only place that knows which columns may
   * be added.
   */
  @Get('campaigns/:id/series')
  async campaignSeries(
    @Req() req: any,
    @Param('id') id: string,
    @Query('days') days?: string,
  ) {
    const owned = await this.analyticsService.getCampaignAnalytics(id, req.user.id);
    // Same refusal shape the snapshot uses, so this route cannot be used to
    // test whether a campaign id is real.
    if (!owned) return null;

    const window = Math.min(Math.max(Number(days) || 30, 1), 365);
    const to = new Date();
    const from = new Date(to.getTime() - window * 86_400_000);
    return this.metrics.readRange(id, from, to);
  }
}


