import { Module } from '@nestjs/common';
import { CampaignsController } from './campaigns.controller';
import { CampaignsService } from './campaigns.service';
import { AICampaignGeneratorService } from './ai-campaign-generator.service';

@Module({
  controllers: [CampaignsController],
  providers: [CampaignsService, AICampaignGeneratorService],
  exports: [CampaignsService],
})
export class CampaignsModule {}
