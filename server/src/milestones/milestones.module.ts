import { Module } from '@nestjs/common';

import { ContentModule } from '../content/content.module';
import { GamificationModule } from '../gamification/gamification.module';

import { MilestonesController } from './milestones.controller';
import { MilestonesService } from './milestones.service';

@Module({
  // Approval is what creates content — and what earns most of the badges.
  imports: [ContentModule, GamificationModule],
  controllers: [MilestonesController],
  providers: [MilestonesService],
  exports: [MilestonesService],
})
export class MilestonesModule {}
