import { Global, Module } from '@nestjs/common';
import { LedgerService } from './ledger.service';

// Global: money touches several modules, and they should all post through the
// same service rather than each reaching for Prisma directly.
@Global()
@Module({
  providers: [LedgerService],
  exports: [LedgerService],
})
export class LedgerModule {}
