import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { AccountController } from './account.controller';
import { AccountService } from './account.service';

@Module({
  imports: [LedgerModule, AuthModule],
  controllers: [AccountController],
  providers: [AccountService],
  exports: [AccountService],
})
export class AccountModule {}
