import { Module } from '@nestjs/common';
import { SystemConfigModule } from '../operations/system-config.module';
import { WalletController } from './wallet.controller';
import { WalletService } from './wallet.service';
import { CashfreePayoutsService } from './cashfree-payouts.service';
import { AuthModule } from '../auth/auth.module';
import { SwitchesModule } from '../operations/switches.module';
import { PaymentsModule } from '../payments/payments.module';
import { TaxModule } from '../tax/tax.module';
import { ReferralsModule } from '../referrals/referrals.module';

@Module({
  // PaymentsModule supplies PAYMENT_PROVIDER. CashfreePayoutsService handles
  // beneficiary registration, which is provider-specific account setup and
  // deliberately not part of the payment interface.
  // TaxModule supplies WithholdingService: the fee, the GST on it and the
  // s.194-O deduction are all decided at funding and snapshotted together.
  // ReferralsModule supplies the conversion the release closes: an invitation
  // becomes real when the person invited completes a funded deal.
  imports: [SystemConfigModule, PaymentsModule, AuthModule, SwitchesModule, TaxModule, ReferralsModule],
  controllers: [WalletController],
  providers: [WalletService, CashfreePayoutsService],
  exports: [WalletService, CashfreePayoutsService],
})
export class WalletModule {}
