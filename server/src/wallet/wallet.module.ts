import { Module } from '@nestjs/common';
import { WalletController } from './wallet.controller';
import { WalletService } from './wallet.service';
import { CashfreePayoutsService } from './cashfree-payouts.service';
import { AuthModule } from '../auth/auth.module';
import { OperationsModule } from '../operations/operations.module';
import { PaymentsModule } from '../payments/payments.module';

@Module({
  // PaymentsModule supplies PAYMENT_PROVIDER. CashfreePayoutsService handles
  // beneficiary registration, which is provider-specific account setup and
  // deliberately not part of the payment interface.
  imports: [PaymentsModule, AuthModule, OperationsModule],
  controllers: [WalletController],
  providers: [WalletService, CashfreePayoutsService],
  exports: [WalletService, CashfreePayoutsService],
})
export class WalletModule {}
