import { Module } from '@nestjs/common';
import { TaxController } from './tax.controller';
import { TaxService } from './tax.service';
import { WithholdingService } from './withholding.service';

/**
 * Exports `WithholdingService` because the wallet needs it at funding time.
 *
 * The rates belong here rather than in the wallet: what is deducted from a
 * creator is a tax question, and the wallet's job is to hold and move the
 * result. Keeping the two apart is what lets the rules be tested without an
 * escrow and the escrow be tested without a tax registration.
 */
@Module({
  controllers: [TaxController],
  providers: [TaxService, WithholdingService],
  exports: [TaxService, WithholdingService],
})
export class TaxModule {}
