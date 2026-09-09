import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { AIInsightsService } from './ai-insights.service';
import { CampaignMetricsService } from './campaign-metrics.service';

@Module({
  controllers: [AnalyticsController],
  providers: [AnalyticsService, AIInsightsService, CampaignMetricsService],
  exports: [AnalyticsService, AIInsightsService, CampaignMetricsService],
})
export class AnalyticsModule {}
