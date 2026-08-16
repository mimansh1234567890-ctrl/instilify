import {
  BadRequestException,
  Controller,
  Headers,
  Post,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiExcludeController } from '@nestjs/swagger';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';

import { CashfreeProvider } from './cashfree.provider';
import { ProviderNotConfiguredError } from './payment-provider.interface';
import { WebhooksService } from './webhooks.service';

/**
 * Provider callbacks.
 *
 * Deliberately outside JwtAuthGuard: the caller is Cashfree, not a user. The
 * signature over the raw body *is* the authentication, so an unverified
 * request must never reach the ledger.
 *
 * Hidden from Swagger — providers read their own docs, and publishing the
 * shape only helps someone probing it.
 */
@ApiExcludeController()
/**
 * A limit high enough that Cashfree can never hit it, and low enough to bound
 * an unauthenticated flood.
 *
 * ── The abuse model, since removing protection needs one ───────────────
 *
 * This route is unauthenticated by necessity: the provider cannot hold a
 * session. Its authentication is the HMAC signature, checked before any work,
 * and a forged request costs one hash and a 400. What a flood *does* cost is a
 * database read on `WebhookEvent` for anything that passes the signature —
 * which an attacker without the secret cannot reach.
 *
 * So the risk is volume, not forgery, and a bound is still wanted. The global
 * 120/minute was the wrong bound: every Cashfree delivery arrives from a small
 * set of IPs and shares one bucket, so a settlement burst or an operator
 * replaying a backlog would 429 the provider. Cashfree retries, so nothing is
 * lost — but settlement is delayed and the incident reads as an outage.
 *
 * 1200/minute is twenty deliveries a second, far beyond anything this platform
 * will produce at any plausible scale, and still a ceiling.
 */
@Throttle({ default: { limit: 1200, ttl: 60_000 } })
@Controller('webhooks')
export class WebhooksController {
  constructor(
    private cashfree: CashfreeProvider,
    private webhooks: WebhooksService,
  ) {}

  @Post('cashfree')
  async cashfreeWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-webhook-signature') signature?: string,
    @Headers('x-webhook-timestamp') timestamp?: string,
  ) {
    if (!signature) throw new BadRequestException('Missing signature');
    if (!req.rawBody) {
      // Without rawBody the bytes have been reparsed and the signature can
      // never match; failing loudly beats accepting unverified money events.
      throw new BadRequestException('Raw body unavailable');
    }

    let event;
    try {
      event = this.cashfree.verifyWebhook(req.rawBody, signature, timestamp);
    } catch (err) {
      if (err instanceof ProviderNotConfiguredError) {
        // Our problem, not theirs — 503 invites a retry once we are set up.
        throw new ServiceUnavailableException('Webhooks are not configured');
      }
      // A bad signature is the caller's problem. Returning 500 told the
      // provider to retry, so a forged request could drive endless redelivery.
      throw new BadRequestException('Invalid signature');
    }

    return this.webhooks.handle(this.cashfree.name, event);
  }
}
