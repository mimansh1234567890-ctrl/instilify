import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentsModule } from '../payments/payments.module';
import { IntegrityModule } from '../integrity/integrity.module';
import { RefundsModule } from '../refunds/refunds.module';
import { AutomationsController } from './automations.controller';
import { AutomationsService } from './automations.service';
import { OperationsController } from './operations.controller';
import { AccountsService } from './accounts.service';
import { OperationsService } from './operations.service';
import { RestoreCheckService } from './restore-check.service';
import { SwitchesModule } from './switches.module';
import { RevenueService } from './revenue.service';
import { StaffGuard } from './staff.guard';
import { SystemConfigService } from './system-config.service';

/** The control plane. Read models over what already exists, plus two retries. */
@Module({
  imports: [PaymentsModule, IntegrityModule, RefundsModule, SwitchesModule, AuditModule, NotificationsModule],
  controllers: [OperationsController, AutomationsController],
  providers: [
    AccountsService,
    OperationsService,
    RevenueService,
    RestoreCheckService,
    StaffGuard,
    SystemConfigService,
    AutomationsService,
  ],
  exports: [SystemConfigService, AutomationsService],
})
export class OperationsModule {}
