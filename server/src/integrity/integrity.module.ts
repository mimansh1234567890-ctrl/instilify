import { Module } from '@nestjs/common';

import { LedgerModule } from '../ledger/ledger.module';
import { IntegrityService } from './integrity.service';

/**
 * The detector, as its own module.
 *
 * Deliberately not folded into `OperationsModule`: it depends on nothing in
 * operations, and keeping it separate means it can be called from a script or a
 * test without booting the staff surface.
 */
@Module({
  imports: [LedgerModule],
  providers: [IntegrityService],
  exports: [IntegrityService],
})
export class IntegrityModule {}
