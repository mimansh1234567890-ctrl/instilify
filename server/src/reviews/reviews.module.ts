import { Module } from '@nestjs/common';

import { GamificationModule } from '../gamification/gamification.module';
import { ReputationModule } from './reputation.module';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

@Module({
  // GamificationModule can be imported now that reputation is its own module:
  // gamification no longer depends on reviews, so this closes no cycle.
  imports: [ReputationModule, GamificationModule],
  controllers: [ReviewsController],
  providers: [ReviewsService],
  exports: [ReviewsService, ReputationModule],
})
export class ReviewsModule {}
