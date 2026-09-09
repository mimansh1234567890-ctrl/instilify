import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SubscriptionsService } from './subscriptions.service';

@ApiTags('account')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('account/subscription')
export class SubscriptionsController {
  constructor(private subs: SubscriptionsService) {}

  /**
   * The plans, with prices as they actually stand.
   *
   * Served rather than hard-coded in the client, so a pricing screen cannot
   * show a number the server has never heard of — and so the day a price is
   * decided, every surface changes at once.
   */
  @Get('plans')
  @ApiOperation({ summary: 'Every plan, and whether its price is published' })
  plans() {
    return this.subs.catalogue();
  }

  @Get()
  @ApiOperation({ summary: 'What this organisation is on, and how many seats are used' })
  async current(@Req() req: any) {
    const orgId = req.user.orgId;
    if (!orgId) {
      // A person with no organisation is on the free plan by definition; there
      // is nothing to look up and nothing to fail.
      return { tier: 'FREE', seatsUsed: 1, seatsLimit: 1, status: 'active' };
    }
    return this.subs.current(orgId);
  }

  /**
   * Starting a trial is the one plan change an account holder can make alone.
   * Everything else needs a price, and no price is published — so the rest is
   * granted by staff, which is honest about what the system can do today.
   */
  @Post('trial')
  @ApiOperation({ summary: 'Start a trial of a plan' })
  async startTrial(@Req() req: any, @Body() body: { tier: string }) {
    return this.subs.grant(req.user.orgId, body?.tier, req.user.id, { trial: true });
  }

  @Post('cancel')
  @ApiOperation({ summary: 'Leave the current plan at the end of the period' })
  async cancel(@Req() req: any) {
    return this.subs.cancel(req.user.orgId, req.user.id);
  }
}
