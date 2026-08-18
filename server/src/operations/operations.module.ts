import { Module } from '@nestjs/common';

import { PaymentsModule } from '../payments/payments.module';
import { IntegrityModule } from '../integrity/integrity.module';
import { RefundsModule } from '../refunds/refunds.module';
import { OperationsController } from './operations.controller';
import { OperationsService } from './operations.service';
import { RevenueService } from './revenue.service';
import { StaffGuard } from './staff.guard';

/** The control plane. Read models over what already exists, plus two retries. */
@Module({
  imports: [PaymentsModule, IntegrityModule, RefundsModule],
  controllers: [OperationsController],
  providers: [OperationsService, RevenueService, StaffGuard],
})
export class OperationsModule {}
