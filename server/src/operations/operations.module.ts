import { Module } from '@nestjs/common';

import { PaymentsModule } from '../payments/payments.module';
import { IntegrityModule } from '../integrity/integrity.module';
import { RefundsModule } from '../refunds/refunds.module';
import { OperationsController } from './operations.controller';
import { AccountsService } from './accounts.service';
import { OperationsService } from './operations.service';
import { RestoreCheckService } from './restore-check.service';
import { SwitchesModule } from './switches.module';
import { SwitchesService } from './switches.service';
import { RevenueService } from './revenue.service';
import { StaffGuard } from './staff.guard';

/** The control plane. Read models over what already exists, plus two retries. */
@Module({
  imports: [PaymentsModule, IntegrityModule, RefundsModule, SwitchesModule],
  controllers: [OperationsController],
  providers: [AccountsService, OperationsService, RevenueService, RestoreCheckService, StaffGuard],
})
export class OperationsModule {}
