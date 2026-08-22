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
    @Body() body: { externalId: string; type?: string; revenuePaise?: number; metadata?: any },
  ) {
    return this.tracking.recordConversion({
      shortCode: code,
      apiKey: apiKey || '',
      externalId: body.externalId,
      type: body.type as any,
      revenuePaise: body.revenuePaise,
      metadata: body.metadata,
    });
  }

  // ── Authenticated management endpoints ──────────────────────────────

  /**
   * `POST /api/tracking/links` — create a tracking link for a creator on a campaign.
   */
  @Post('api/tracking/links')
  @UseGuards(JwtAuthGuard)
  async createLink(
    @Req() req: any,
    @Body() body: { campaignId: string; creatorId: string; destinationUrl: string; utmCampaign?: string },
  ) {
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
  @Get('api/tracking/campaigns/:id')
  @UseGuards(JwtAuthGuard)
  async getCampaignAttribution(@Param('id') id: string, @Req() req: any) {
    return this.tracking.getCampaignAttribution(id, req.user.id);
  }

  /**
   * `GET /api/tracking/my-links` — a creator's own tracking links across all campaigns.
   */
  @Get('api/tracking/my-links')
  @UseGuards(JwtAuthGuard)
  async getMyLinks(@Req() req: any) {
    return this.tracking.getMyLinks(req.user.id);
  }

  /**
   * `DELETE /api/tracking/links/:id` — deactivate a tracking link.
   */
  @Delete('api/tracking/links/:id')
  @UseGuards(JwtAuthGuard)
  async deactivateLink(@Param('id') id: string, @Req() req: any) {
    await this.tracking.deactivateLink(id, req.user.id);
    return { deactivated: true };
  }
}
