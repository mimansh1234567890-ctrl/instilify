import { BadRequestException, Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { IsIn } from 'class-validator';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PLANS, SubscriptionsService } from './subscriptions.service';

/** An interface here has no runtime metatype, so ValidationPipe would skip it. */
class StartTrialDto {
  @IsIn(Object.keys(PLANS))
  tier!: string;
}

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
  /**
   * `orgId` is nullable on the token, and both of these passed it straight
   * through. `grant(null, …)` was a Prisma validation error — an unhandled 500
   * where a 400 belonged. `cancel(null, …)` was worse: `findFirst({ orgId: null })`
   * matches ANY org-less subscription row, so one user could have cancelled a
   * stranger's plan.
   */
  private orgOf(req: any): string {
    const orgId = req.user?.orgId;
    if (!orgId) {
      throw new BadRequestException('Plans belong to an organisation. Create or join one first.');
    }
    return orgId;
  }

  @Post('trial')
  @ApiOperation({ summary: 'Start a trial of a plan' })
  async startTrial(@Req() req: any, @Body() body: StartTrialDto) {
    return this.subs.grant(this.orgOf(req), body.tier, req.user.id, { trial: true });
  }

  @Post('cancel')
  @ApiOperation({ summary: 'Leave the current plan at the end of the period' })
  async cancel(@Req() req: any) {
    return this.subs.cancel(this.orgOf(req), req.user.id);
  }
}
