import { Module } from '@nestjs/common';

import { ReceiptLinksController, ReceiptsController } from './receipts.controller';
import { CreatorCardService } from './creator-card.service';
import { ReceiptsService } from './receipts.service';
import { ReputationModule } from '../reviews/reputation.module';

@Module({
  // ReputationModule, not ReviewsModule: the card's numbers are the same
  // ones the score uses, computed in one place.
  imports: [ReputationModule],
  controllers: [ReceiptsController, ReceiptLinksController],
  providers: [ReceiptsService, CreatorCardService],
  exports: [ReceiptsService, CreatorCardService],
})
export class ReceiptsModule {}
