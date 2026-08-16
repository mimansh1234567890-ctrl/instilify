import { Module } from '@nestjs/common';

import { ContentModule } from '../content/content.module';

import { MilestonesController } from './milestones.controller';
import { MilestonesService } from './milestones.service';

@Module({
  // Approval is what creates content.
  imports: [ContentModule],
  controllers: [MilestonesController],
  providers: [MilestonesService],
  exports: [MilestonesService],
})
export class MilestonesModule {}
