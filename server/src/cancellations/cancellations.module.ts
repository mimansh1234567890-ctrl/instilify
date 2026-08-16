import { Module } from '@nestjs/common';

import { PaymentsModule } from '../payments/payments.module';
import { RefundsModule } from '../refunds/refunds.module';
import { CancellationsController } from './cancellations.controller';
import { CancellationsService } from './cancellations.service';

/** Ending a funded deal by agreement, rather than by dispute. */
@Module({
  imports: [PaymentsModule, RefundsModule],
  controllers: [CancellationsController],
  providers: [CancellationsService],
  exports: [CancellationsService],
})
export class CancellationsModule {}
