import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { ScheduledTaskModule } from '../scheduler/scheduled-task.module';
import { StorageModule } from '../storage/storage.module';
import { AccountController } from './account.controller';
import { AccountService } from './account.service';
import { DataExportController } from './data-export.controller';
import { DataExportService } from './data-export.service';

@Module({
  imports: [LedgerModule, AuthModule, StorageModule, ScheduledTaskModule],
  controllers: [AccountController, DataExportController],
  providers: [AccountService, DataExportService],
  exports: [AccountService, DataExportService],
})
export class AccountModule {}
