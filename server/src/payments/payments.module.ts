import { Module } from '@nestjs/common';

import { StripeProvider } from './stripe.provider';
import { WebhooksController } from './webhooks.controller';
import { WebhooksService } from './webhooks.service';

@Module({
  controllers: [WebhooksController],
  providers: [StripeProvider, WebhooksService],
  exports: [StripeProvider],
})
export class PaymentsModule {}
