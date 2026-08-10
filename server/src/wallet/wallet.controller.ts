import { Controller, Get, Post, Body, Query, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '@prisma/client';
import { WalletService } from './wallet.service';

@ApiTags('wallet')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('wallet')
export class WalletController {
  constructor(private walletService: WalletService) {}

  @Get('balance')
  async getBalance(@Req() req: any) {
    return this.walletService.getBalance(req.user.id);
  }

  // Either side of an escrow can see it. Creators previously had no view of
  // money being held for them at all.
  @Get('escrows')
  async listEscrows(
    @Req() req: any,
    @Query('cursor') cursor?: string,
    @Query('take') take?: number,
  ) {
    return this.walletService.listEscrows(req.user.id, cursor, take);
  }

  @Get('transactions')
  async getTransactions(@Req() req: any, @Query('page') page?: number) {
    return this.walletService.getTransactions(req.user.id, page);
  }

  // Funding and releasing escrow is the brand's side of the deal.
  @Roles(UserRole.BRAND)
  @Post('escrow/fund')
  async fundEscrow(@Req() req: any, @Body() body: { campaignId: string; creatorUserId: string; amount: number }) {
    return this.walletService.fundEscrow(body.campaignId, req.user.id, body.creatorUserId, body.amount);
  }

  @Roles(UserRole.BRAND)
  @Post('escrow/release')
  async releaseEscrow(
    @Req() req: any,
    @Body() body: { escrowId: string; creatorUserId: string; amount: number },
  ) {
    // The caller is now passed through so the service can verify they own the
    // campaign this escrow belongs to.
    return this.walletService.releaseEscrow(req.user.id, body.escrowId, body.creatorUserId, body.amount);
  }

  // Payout onboarding. Without these the creator could never set a connected
  // account, so `requestPayout` always failed on "not connected" — the last
  // step of the money loop had no way to be completed.
  @Roles(UserRole.CREATOR)
  @Get('payout/status')
  async payoutStatus(@Req() req: any) {
    return this.walletService.payoutStatus(req.user.id);
  }

  @Roles(UserRole.CREATOR)
  @Post('payout/onboarding')
  async startPayoutOnboarding(@Req() req: any, @Body() body: { returnUrl?: string }) {
    // The return URL is where Stripe sends the creator back to. Defaulted
    // rather than trusted blindly, since it is a redirect target.
    const returnUrl = this.safeReturnUrl(body?.returnUrl);
    return this.walletService.startPayoutOnboarding(req.user.id, returnUrl);
  }

  // Creators withdraw what they have earned.
  //
  // Declared after the two `payout/*` routes above, which is fine because Nest
  // matches literal segments before this one — but it must exist at all. It
  // was deleted by accident when onboarding was added, and nothing caught it:
  // the service tests call `requestPayout` directly, so they kept passing
  // against a route the app could no longer reach.
  @Roles(UserRole.CREATOR)
  @Post('payout')
  async requestPayout(@Req() req: any, @Body() body: { amount: number }) {
    return this.walletService.requestPayout(req.user.id, body.amount);
  }

  /**
   * Only our own deep link or configured web origin. An attacker-supplied
   * return URL turns onboarding into an open redirect carrying the creator
   * straight off a page they trusted.
   */
  private safeReturnUrl(candidate?: string) {
    const fallback = process.env.PAYOUT_RETURN_URL ?? 'instilify://wallet';
    if (!candidate) return fallback;
    const allowed = (process.env.PAYOUT_RETURN_URL_ALLOWLIST ?? 'instilify://')
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    return allowed.some((prefix) => candidate.startsWith(prefix)) ? candidate : fallback;
  }
}
