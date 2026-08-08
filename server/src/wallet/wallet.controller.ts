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

  // Creators withdraw what they have earned.
  @Roles(UserRole.CREATOR)
  @Post('payout')
  async requestPayout(@Req() req: any, @Body() body: { amount: number }) {
    return this.walletService.requestPayout(req.user.id, body.amount);
  }
}
