import { Module } from '@nestjs/common';

import { ReputationService } from './reputation.service';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

@Module({
  controllers: [ReviewsController],
  providers: [ReviewsService, ReputationService],
  exports: [ReviewsService, ReputationService],
})
export class ReviewsModule {}
