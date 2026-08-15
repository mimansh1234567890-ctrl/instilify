import { Module } from '@nestjs/common';

import { ReceiptLinksController, ReceiptsController } from './receipts.controller';
import { CreatorCardService } from './creator-card.service';
import { ReceiptsService } from './receipts.service';
import { ReviewsModule } from '../reviews/reviews.module';

@Module({
  // ReviewsModule exports ReputationService: the card's numbers are the same
  // ones the score uses, computed in one place.
  imports: [ReviewsModule],
  controllers: [ReceiptsController, ReceiptLinksController],
  providers: [ReceiptsService, CreatorCardService],
  exports: [ReceiptsService, CreatorCardService],
})
export class ReceiptsModule {}
