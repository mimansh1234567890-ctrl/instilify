import { Module } from '@nestjs/common';

import { RefundsModule } from '../refunds/refunds.module';

import { LedgerModule } from '../ledger/ledger.module';
import { PaymentsModule } from '../payments/payments.module';
import { DisputePackController, DisputesController } from './disputes.controller';
import { DisputePackService } from './dispute-pack.service';
import { DisputesService } from './disputes.service';

@Module({
  imports: [LedgerModule, PaymentsModule, RefundsModule],
  controllers: [DisputesController, DisputePackController],
  providers: [DisputesService, DisputePackService],
  exports: [DisputesService],
})
export class DisputesModule {}
