import {
  BadRequestException,
  Controller,
  Headers,
  Post,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';

import { ProviderNotConfiguredError } from './payment-provider.interface';
import { StripeProvider } from './stripe.provider';
import { WebhooksService } from './webhooks.service';

/**
 * Provider callbacks.
 *
 * Deliberately outside JwtAuthGuard: the caller is Stripe, not a user. The
 * signature over the raw body *is* the authentication, so an unverified
 * request must never reach the ledger.
 *
 * Hidden from Swagger — providers read their own docs, and publishing the
 * shape only helps someone probing it.
 */
@ApiExcludeController()
@Controller('webhooks')
export class WebhooksController {
  constructor(
    private stripe: StripeProvider,
    private webhooks: WebhooksService,
  ) {}

  @Post('stripe')
  async stripeWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature?: string,
  ) {
    if (!signature) throw new BadRequestException('Missing signature');
    if (!req.rawBody) {
      // Without rawBody the bytes have been reparsed and the signature can
      // never match; failing loudly beats accepting unverified money events.
      throw new BadRequestException('Raw body unavailable');
    }

    let event;
    try {
      event = this.stripe.verifyWebhook(req.rawBody, signature);
    } catch (err) {
      if (err instanceof ProviderNotConfiguredError) {
        // Our problem, not theirs — 503 invites a retry once we are set up.
        throw new ServiceUnavailableException('Webhooks are not configured');
      }
      // A bad signature is the caller's problem. Returning 500 told the
      // provider to retry, so a forged request could drive endless redelivery.
      throw new BadRequestException('Invalid signature');
    }

    return this.webhooks.handle(this.stripe.name, event);
  }
}
