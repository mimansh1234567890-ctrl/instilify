import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { AIInsightsService } from './ai-insights.service';
import { CampaignMetricsService } from './campaign-metrics.service';
import { SavedReportsController } from './saved-reports.controller';
import { SavedReportsService } from './saved-reports.service';

@Module({
  controllers: [AnalyticsController, SavedReportsController],
  providers: [AnalyticsService, AIInsightsService, CampaignMetricsService, SavedReportsService],
  exports: [AnalyticsService, AIInsightsService, CampaignMetricsService, SavedReportsService],
})
export class AnalyticsModule {}
