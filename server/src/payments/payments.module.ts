import { Module } from '@nestjs/common';

import { PAYMENT_PROVIDER } from './payment-provider.interface';
import { StripeProvider } from './stripe.provider';
import { WebhooksController } from './webhooks.controller';
import { WebhooksService } from './webhooks.service';

@Module({
  controllers: [WebhooksController],
  providers: [
    StripeProvider,
    WebhooksService,
    // The one place that picks an adapter. Razorpay slots in here without
    // any consumer changing.
    { provide: PAYMENT_PROVIDER, useExisting: StripeProvider },
  ],
  exports: [StripeProvider, PAYMENT_PROVIDER],
})
export class PaymentsModule {}
