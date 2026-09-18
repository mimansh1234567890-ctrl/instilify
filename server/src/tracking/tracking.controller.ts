import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Ip,
  Logger,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ConversionType } from '@prisma/client';
import {
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Max,
  Min,
} from 'class-validator';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TrackingService } from './tracking.service';

/**
 * Attribution tracking endpoints.
 *
 * Two audiences: the **public** redirect endpoint (no auth, no body, no
 * response — just a 302), and the **authenticated** management and dashboard
 * endpoints that live under `/api/tracking`.
 *
 * The redirect sits at `/t/:code` to keep it short in bio links. Everything
 * else sits behind the auth guard.
 */
/**
 * The conversion postback body, as a class so it is actually validated.
 *
 * It was an inline type, and an inline type has no runtime metatype — the
 * global `ValidationPipe` skips the parameter entirely, so `whitelist` and
 * `forbidNonWhitelisted` never applied and nothing checked a single field.
 * `auth.controller.ts`, `users.controller.ts` and `subscriptions.controller.ts`
 * each carry a note saying exactly this; this endpoint had not been given one.
 *
 * What got through:
 *
 *   - `revenuePaise` reached `BigInt()`, which throws on anything that is not
 *     an integer. `"abc"` and `{}` raise a SyntaxError and `1.5` a RangeError,
 *     so a postback with a mistyped amount answered 500 instead of 400.
 *   - A negative amount was accepted and summed into the campaign's reported
 *     revenue, where it subtracts. The affiliate channel writing the same
 *     column already refuses one — "A sale cannot be negative. Report a
 *     reversal as a clawback." — so the two ways of recording a sale disagreed
 *     about a rule this codebase has already decided.
 *   - `type` was cast with `as any` onto an enum column, so an unknown value
 *     became a database error rather than a rejected field.
 *
 * `Max` on the amount is ten billion paise — one hundred crore rupees — which
 * is past any real sale and short of anything that makes a total meaningless.
 */
class ConvertDto {
  /** The caller's own id for the sale. The deduplication key. */
  @IsString() @Length(1, 200) externalId: string;

  @IsOptional() @IsEnum(ConversionType) type?: ConversionType;

  @IsOptional() @IsInt() @Min(0) @Max(10_000_000_000) revenuePaise?: number;

  @IsOptional() @IsObject() metadata?: Record<string, unknown>;
}

/**
 * A tracking link, as a class so the pipe validates it.
 *
 * It was an inline type, which compiles to `Object` and is therefore skipped
 * entirely — so `destinationUrl` reached the service as whatever was sent, of
 * whatever length, alongside any other properties the caller cared to include,
 * which were then spread into the service call.
 */
class CreateLinkDto {
  @IsString() @Length(1, 64) campaignId: string;
  @IsString() @Length(1, 64) creatorId: string;

  /**
   * The scheme is asserted here as well as in the service.
   *
   * `@IsUrl` accepts `ftp://` by default and the service is the authority on
   * what a destination may be — but a caller sending nonsense should be told at
   * the edge rather than after two database reads.
   */
  @IsString()
  @Length(1, 2048)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  destinationUrl: string;

  @IsOptional() @IsString() @Length(1, 200) utmCampaign?: string;
}

@Controller()
export class TrackingController {
  private readonly logger = new Logger(TrackingController.name);

  constructor(private tracking: TrackingService) {}

  // ── Public redirect ─────────────────────────────────────────────────

  /**
   * `GET /t/:code` — the link a creator puts in their bio or video description.
   *
   * No auth, no body, no JSON. Records the click and returns a 302 redirect.
   * If the link doesn't exist or has expired, returns 404.
   */
  @Get('t/:code')
  async redirect(
    @Param('code') code: string,
    @Ip() ip: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const result = await this.tracking.resolveLink(code);

    if (!result) {
      res.status(404).send('Link not found');
      return;
    }

    // Fire-and-forget — the redirect must not wait for the DB write
    this.tracking
      .recordClick(result.id, ip, req.headers['user-agent'] || '', req.headers['referer'] || '')
      .catch(err => this.logger.error(`Click recording failed: ${err.message}`, err.stack));

    res.redirect(302, result.url);
  }

  // ── Conversion postback ─────────────────────────────────────────────

  /**
   * `POST /t/:code/convert` — the brand's server calls this when a conversion
   * happens (sale, signup, etc.).
   *
   * Authenticated by the per-link API key in the `X-Tracking-Key` header,
   * not by the session JWT — the brand's backend server is the caller, not
   * a logged-in user.
   */
  @Post('t/:code/convert')
  async postbackConversion(
    @Param('code') code: string,
    @Headers('x-tracking-key') apiKey: string,
    @Body() body: ConvertDto,
  ) {
    return this.tracking.recordConversion({
      shortCode: code,
      apiKey: apiKey || '',
      externalId: body.externalId,
      type: body.type,
      revenuePaise: body.revenuePaise,
      metadata: body.metadata,
    });
  }

  // ── Authenticated management endpoints ──────────────────────────────

  /**
   * `POST /api/tracking/links` — create a tracking link for a creator on a campaign.
   */
  @Post('tracking/links')
  @UseGuards(JwtAuthGuard)
  async createLink(@Req() req: any, @Body() body: CreateLinkDto) {
    return this.tracking.createLink({
      ...body,
      requesterId: req.user.id,
    });
  }

  /**
   * `GET /api/tracking/campaigns/:id` — attribution dashboard for a campaign.
   *
   * Brands see all creators' stats. Creators see only their own.
   */
  @Get('tracking/campaigns/:id')
  @UseGuards(JwtAuthGuard)
  async getCampaignAttribution(@Param('id') id: string, @Req() req: any) {
    return this.tracking.getCampaignAttribution(id, req.user.id);
  }

  /**
   * `GET /api/tracking/my-links` — a creator's own tracking links across all campaigns.
   */
  @Get('tracking/my-links')
  @UseGuards(JwtAuthGuard)
  async getMyLinks(@Req() req: any) {
    return this.tracking.getMyLinks(req.user.id);
  }

  /**
   * `DELETE /api/tracking/links/:id` — deactivate a tracking link.
   */
  @Delete('tracking/links/:id')
  @UseGuards(JwtAuthGuard)
  async deactivateLink(@Param('id') id: string, @Req() req: any) {
    await this.tracking.deactivateLink(id, req.user.id);
    return { deactivated: true };
  }
}
