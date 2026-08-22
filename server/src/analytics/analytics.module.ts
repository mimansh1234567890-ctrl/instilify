import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { AIInsightsService } from './ai-insights.service';

@Module({
  controllers: [AnalyticsController],
  providers: [AnalyticsService, AIInsightsService],
  exports: [AnalyticsService, AIInsightsService],
})
export class AnalyticsModule {}
