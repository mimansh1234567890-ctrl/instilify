import { Module } from '@nestjs/common';

import { EarningsController } from './earnings.controller';
import { EarningsProofService } from './earnings-proof.service';

/** The verified Instilify record, as something a creator can hand to someone. */
@Module({
  controllers: [EarningsController],
  providers: [EarningsProofService],
  exports: [EarningsProofService],
})
export class EarningsModule {}
