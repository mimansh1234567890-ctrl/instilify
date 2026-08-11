import { Controller, Get, Post, Body, Query, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '@prisma/client';
import { IsEmail, IsOptional, IsString, Length, Matches } from 'class-validator';
import { WalletService } from './wallet.service';

/** Either a bank account with IFSC, or a UPI id. Validated before it leaves. */
class PayoutAccountDto {
  @IsString() @Length(6, 20) phone: string;
  @IsOptional() @IsString() @Length(2, 100) name?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @Length(6, 20) bankAccount?: string;
  @IsOptional() @IsString() @Matches(/^[A-Z]{4}0[A-Z0-9]{6}$/, { message: 'IFSC looks invalid' }) ifsc?: string;
  @IsOptional() @IsString() @Matches(/^[\w.-]+@[\w.-]+$/, { message: 'UPI id looks invalid' }) vpa?: string;
}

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

  /**
   * Registers a payout destination.
   *
   * Cashfree has no hosted onboarding page, so this takes the account details
   * directly rather than returning a redirect URL as the Stripe version did.
   * A DTO, not `@Body() any`: these are bank details, and the pipe rejecting
   * anything unlisted is what keeps a stray field out of the provider call.
   */
  @Roles(UserRole.CREATOR)
  @Post('payout/account')
  async registerPayoutAccount(@Req() req: any, @Body() body: PayoutAccountDto) {
    return this.walletService.registerPayoutAccount(req.user.id, body);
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

}
