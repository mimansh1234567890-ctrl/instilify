import { Module } from '@nestjs/common';

import { TaxModule } from '../tax/tax.module';
import { LedgerModule } from '../ledger/ledger.module';
import { IntegrityService } from './integrity.service';
import { ReconciliationController } from './reconciliation.controller';

/**
 * The detector, as its own module.
 *
 * Deliberately not folded into `OperationsModule`: it depends on nothing in
 * operations, and keeping it separate means it can be called from a script or a
 * test without booting the staff surface.
 */
@Module({
  // TaxModule supplies WithholdingService, which the threshold check asks
  // whether the company is registered to deduct at all.
  imports: [LedgerModule, TaxModule],
  controllers: [ReconciliationController],
  providers: [IntegrityService],
  exports: [IntegrityService],
})
export class IntegrityModule {}
