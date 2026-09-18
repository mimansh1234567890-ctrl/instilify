import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import type { Request } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { UserRole } from '@prisma/client';
import { CommerceShopsService } from './commerce-shops.service';
import { CommerceWebhooksService, UnverifiedDelivery } from './commerce-webhooks.service';
import { SHOPIFY } from './shopify';

class ConnectShopDto {
  @IsOptional() @IsIn([SHOPIFY]) provider?: string;

  /** The store's own domain, as it appears in the Shopify admin URL. */
  @IsString() @Length(3, 120) domain: string;

  /**
   * The signing key from Settings → Notifications, not an app client secret.
   *
   * Write-only. No endpoint returns it and no log prints it.
   */
  @IsString() @Length(8, 400) secret: string;
}

@ApiTags('commerce')
@Controller('commerce')
export class CommerceController {
  constructor(
    private shops: CommerceShopsService,
    private webhooks: CommerceWebhooksService,
  ) {}

  // ── The brand's own stores ──────────────────────────────────────────

  @Get('shops')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.BRAND)
  @ApiOperation({ summary: 'Stores connected to this account' })
  list(@Req() req: { user: { id: string } }) {
    return this.shops.list(req.user.id);
  }

  @Post('shops')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.BRAND)
  @ApiOperation({
    summary: 'Connect a store',
    description:
      'Takes the store domain and the webhook signing key from Settings → Notifications. ' +
      'No app install and no OAuth: orders begin arriving once the store is pointed at the webhook route.',
  })
  connect(@Req() req: { user: { id: string } }, @Body() body: ConnectShopDto) {
    return this.shops.connect(req.user.id, body);
  }

  @Delete('shops/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.BRAND)
  @ApiOperation({
    summary: 'Stop attributing orders from a store',
    description: 'Commissions already earned are untouched; the record of where they came from is kept.',
  })
  disconnect(@Req() req: { user: { id: string } }, @Param('id') id: string) {
    return this.shops.disconnect(req.user.id, id);
  }

  // ── The store's deliveries ──────────────────────────────────────────

  /**
   * No guard, because the signature is the credential.
   *
   * The same reasoning as the Cashfree route beside it: a bearer token cannot
   * be given to somebody else's server, and the HMAC over the raw body is what
   * proves the delivery came from a store this brand connected.
   *
   * The throttle matches that route's for the same reason — every delivery from
   * one store shares a bucket, so the global 120/minute would 429 a merchant
   * having a good day, and Shopify would retry a burst it should not have to.
   */
  @Post('shopify/webhook')
  @Throttle({ default: { limit: 1200, ttl: 60_000 } })
  @ApiExcludeEndpoint()
  async shopifyWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-shopify-shop-domain') domain?: string,
    @Headers('x-shopify-hmac-sha256') signature?: string,
    @Headers('x-shopify-webhook-id') webhookId?: string,
    @Headers('x-shopify-topic') topic?: string,
  ) {
    if (!req.rawBody) {
      // Without the original bytes the HMAC can never match, and accepting a
      // delivery we cannot verify is worse than failing loudly.
      throw new BadRequestException('Raw body unavailable');
    }

    try {
      return await this.webhooks.handleShopify({ domain, signature, webhookId, topic }, req.rawBody);
    } catch (err) {
      if (err instanceof UnverifiedDelivery) {
        // 401 rather than 500: a 5xx tells Shopify to retry, so a forged
        // request could otherwise drive redelivery for two days.
        throw new UnauthorizedException('This delivery could not be verified');
      }
      throw err;
    }
  }
}
