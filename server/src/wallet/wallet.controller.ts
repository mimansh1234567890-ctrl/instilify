import { Controller, Get, Post, Body, Param, Query, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { StepUpAction, StepUpService } from '../auth/step-up.service';
import { Switch, SwitchesService } from '../operations/switches.service';
import { UserRole } from '@prisma/client';
import { IsEmail, IsIn, IsInt, IsNotEmpty, IsOptional, IsPositive, IsString, Length, Matches, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { WalletService } from './wallet.service';

/** Either a bank account with IFSC, or a UPI id. Validated before it leaves. */
class PayoutAccountDto {
  /** Proof of a fresh re-authentication, bound to this action and this user. */
  @IsString() @IsNotEmpty() stepUpToken: string;

  @IsString() @Length(6, 20) phone: string;
  @IsOptional() @IsString() @Length(2, 100) name?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @Length(6, 20) bankAccount?: string;
  @IsOptional() @IsString() @Matches(/^[A-Z]{4}0[A-Z0-9]{6}$/, { message: 'IFSC looks invalid' }) ifsc?: string;
  @IsOptional() @IsString() @Matches(/^[\w.-]+@[\w.-]+$/, { message: 'UPI id looks invalid' }) vpa?: string;
}

/**
 * Money in, money out.
 *
 * These took a bare `@Body() body: { … }` — a type annotation, which is erased
 * before it can validate anything, so the money endpoints were the only ones in
 * the app with no DTO. Nothing was exploitable: the services read named fields
 * rather than spreading the body, and each guards its own amount. But the
 * whitelist is what keeps that true of the next change as well, so the money
 * paths should not be the place it is missing.
 *
 * Amounts are paise, and `@IsInt` is what rejects a sub-paise float at the
 * boundary rather than rounding it into existence deeper in.
 *
 * The id checks are weaker than they look: the pipe runs with
 * `enableImplicitConversion`, which stringifies anything before `@IsString`
 * sees it, so a malformed id becomes a harmless 404 rather than a 400. That
 * option is load-bearing for the numeric query params across the app, so it
 * stays; the services do not trust these ids anyway — each re-reads the row and
 * checks ownership.
 */
class FundEscrowDto {
  @IsString() @Length(1, 64) campaignId: string;
  @IsString() @Length(1, 64) creatorUserId: string;
  @IsInt() @IsPositive() amount: number;
}

class ReleaseEscrowDto {
  @IsString() @Length(1, 64) escrowId: string;
  @IsString() @Length(1, 64) creatorUserId: string;
  @IsInt() @IsPositive() amount: number;
  /// Which piece of accepted work this pays for. Required on any campaign
  /// that uses milestones; a one-shot deal has none to name.
  @IsOptional() @IsString() @Length(1, 64) milestoneId?: string;
}

class PayoutDto {
  @IsInt() @IsPositive() amount: number;
}

class EscrowsQueryDto {
  @IsOptional() @IsString() cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) take?: number;
}

class TransactionsQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}

class StatementQueryDto {
  /* Which of the caller's own two balances. Not an account id: the server
     resolves the account from the signed-in user, so there is nothing here a
     client could point at somebody else. */
  @IsOptional() @IsIn(['available', 'pending']) which?: 'available' | 'pending';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) take?: number;
}

@ApiTags('wallet')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('wallet')
export class WalletController {
  constructor(
    private walletService: WalletService,
    private stepUp: StepUpService,
    private switches: SwitchesService,
  ) {}

  @Get('balance')
  async getBalance(@Req() req: any) {
    return this.walletService.getBalance(req.user.id);
  }

  // Either side of an escrow can see it. Creators previously had no view of
  // money being held for them at all.
  @Get('escrows')
  async listEscrows(
    @Req() req: any,
    @Query() query: EscrowsQueryDto,
  ) {
    return this.walletService.listEscrows(req.user.id, query.cursor, query.take);
  }

  @Get('transactions')
  async getTransactions(@Req() req: any, @Query() query: TransactionsQueryDto) {
    return this.walletService.getTransactions(req.user.id, query.page);
  }

  /**
   * The double-entry record behind the balance.
   *
   * `transactions` above lists `Transaction` rows — what the user asked the
   * platform to do. This is the ledger underneath: what actually moved, and
   * against what. It is the answer to a dispute, and to "why is my balance
   * this number", and until now nothing exposed it at all.
   */
  @Get('statement')
  @ApiOperation({ summary: 'Every ledger entry behind your own balance' })
  async getStatement(@Req() req: any, @Query() query: StatementQueryDto) {
    return this.walletService.statement(req.user.id, query.which, query.take);
  }

  // Funding and releasing escrow is the brand's side of the deal.
  @Roles(UserRole.BRAND)
  @Post('escrow/fund')
  async fundEscrow(@Req() req: any, @Body() body: FundEscrowDto) {
    /**
     * Checked before anything is created, not after.
     *
     * The point of the switch is to stop new exposure the moment somebody
     * decides funding is going wrong; a check after the order exists would let
     * through the very requests it was thrown for. Money already in escrow is
     * untouched — pausing intake is the safe half.
     */
    await this.switches.assertRunning(Switch.ESCROW_FUNDING);

    return this.walletService.fundEscrow(body.campaignId, req.user.id, body.creatorUserId, body.amount);
  }

  @Roles(UserRole.BRAND)
  @Get('escrow/ready')
  @ApiOperation({
    summary: 'Whether this deal can be funded, and what is missing if not',
    description:
      'Asked before showing a Fund button. Returns reasons rather than a boolean, because the brand needs to know what to fix.',
  })
  async readyToFund(
    @Req() req: any,
    @Query('campaignId') campaignId: string,
    @Query('creatorUserId') creatorUserId: string,
  ) {
    return this.walletService.readyToFund(campaignId, req.user.id, creatorUserId);
  }

  @Get('escrow/:escrowId/status')
  @ApiOperation({
    summary: 'Whether this escrow has been paid for yet',
    description:
      'Polled after checkout: the escrow becomes FUNDED when the provider webhook confirms the payment, not when the payer returns to the app.',
  })
  async escrowStatus(@Req() req: any, @Param('escrowId') escrowId: string) {
    return this.walletService.escrowStatus(escrowId, req.user.id);
  }

  @Get('escrow/:escrowId/releasable')
  @ApiOperation({
    summary: 'What can be released from this escrow, and for exactly how much',
    description:
      'So the app does not have to reimplement the fee split to know what amount a release will accept.',
  })
  async releasable(@Req() req: any, @Param('escrowId') escrowId: string) {
    return this.walletService.releasableFor(escrowId, req.user.id);
  }

  @Roles(UserRole.BRAND)
  @Post('escrow/release')
  async releaseEscrow(
    @Req() req: any,
    @Body() body: ReleaseEscrowDto,
  ) {
    // The caller is now passed through so the service can verify they own the
    // campaign this escrow belongs to.
    return this.walletService.releaseEscrow(
      req.user.id,
      body.escrowId,
      body.creatorUserId,
      body.amount,
      body.milestoneId,
    );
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
  /**
   * Requires a fresh step-up proof, because this decides where money goes.
   *
   * The route overwrites `wallet.payoutAccountId`, so anyone holding a stolen
   * access token could point every future payout at their own bank for the
   * fifteen minutes that token stays valid — and access tokens cannot be
   * revoked inside that window. A second factor closes it.
   *
   * The proof is consumed before the provider call: a replayed one must not
   * reach Cashfree, and a failed consume must leave the existing destination
   * exactly as it was. No money maths, no ledger posting and no payout
   * calculation is touched here — only who is allowed to ask.
   */
  /**
   * Where payouts are set to go, for the screen that asks that question.
   *
   * Creator-only, like the rest of the payout surface: a brand has no payout
   * destination, so the route would have nothing to say to one.
   */
  @Roles(UserRole.CREATOR)
  @Get('payment-methods')
  async paymentMethods(@Req() req: any) {
    return this.walletService.paymentMethods(req.user.id);
  }

  @Roles(UserRole.CREATOR)
  @Post('payout/account')
  async registerPayoutAccount(@Req() req: any, @Body() body: PayoutAccountDto) {
    await this.stepUp.consume(
      body.stepUpToken,
      req.user.id,
      StepUpAction.CHANGE_PAYOUT_ACCOUNT,
    );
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
  async requestPayout(@Req() req: any, @Body() body: PayoutDto) {
    return this.walletService.requestPayout(req.user.id, body.amount);
  }

}
