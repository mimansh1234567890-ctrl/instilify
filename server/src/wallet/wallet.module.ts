import { Module } from '@nestjs/common';
import { WalletController } from './wallet.controller';
import { WalletService } from './wallet.service';
import { StripeService } from './stripe.service';
import { PaymentsModule } from '../payments/payments.module';

@Module({
  // PaymentsModule supplies PAYMENT_PROVIDER. StripeService stays for the
  // Connect-onboarding calls that are not part of the payment interface.
  imports: [PaymentsModule],
  controllers: [WalletController],
  providers: [WalletService, StripeService],
  exports: [WalletService, StripeService],
})
export class WalletModule {}
