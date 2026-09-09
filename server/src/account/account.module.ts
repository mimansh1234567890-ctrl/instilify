import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { AuditModule } from '../audit/audit.module';
import { SystemConfigModule } from '../operations/system-config.module';
import { ScheduledTaskModule } from '../scheduler/scheduled-task.module';
import { StorageModule } from '../storage/storage.module';
import { AccountController } from './account.controller';
import { AccountService } from './account.service';
import { DataExportController } from './data-export.controller';
import { DataExportService } from './data-export.service';
import { SubscriptionsController } from './subscriptions.controller';
import { SubscriptionsService } from './subscriptions.service';

@Module({
  imports: [LedgerModule, AuthModule, StorageModule, ScheduledTaskModule, AuditModule, SystemConfigModule],
  controllers: [AccountController, DataExportController, SubscriptionsController],
  providers: [AccountService, DataExportService, SubscriptionsService],
  exports: [AccountService, DataExportService, SubscriptionsService],
})
export class AccountModule {}
