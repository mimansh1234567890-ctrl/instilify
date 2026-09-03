import { forwardRef, Module } from '@nestjs/common';

import { CashfreeProvider } from './cashfree.provider';
import { CheckoutService } from './checkout.service';
import { CheckoutLinkController, CheckoutPageController } from './checkout.controller';
import { WalletModule } from '../wallet/wallet.module';
import { PAYMENT_PROVIDER } from './payment-provider.interface';
import { WebhooksController } from './webhooks.controller';
import { WebhooksService } from './webhooks.service';

@Module({
  imports: [forwardRef(() => WalletModule)],
  controllers: [WebhooksController, CheckoutPageController, CheckoutLinkController],
  providers: [
    CashfreeProvider,
    CheckoutService,
    WebhooksService,
    // The one place that picks an adapter. Everything else depends on
    // PAYMENT_PROVIDER, which is how Stripe was removed and Cashfree put in
    // without a single consumer changing.
    { provide: PAYMENT_PROVIDER, useExisting: CashfreeProvider },
  ],
  // WebhooksService is exported for the operations replay, which re-drives a
  // stored event through the same handler rather than reimplementing it.
  exports: [CashfreeProvider, PAYMENT_PROVIDER, WebhooksService, CheckoutService],
})
export class PaymentsModule {}
