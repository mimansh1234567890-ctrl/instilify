import { Controller, Get, Post, Body, Query, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { WalletService } from './wallet.service';

@ApiTags('wallet')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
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

  @Post('escrow/fund')
  async fundEscrow(@Req() req: any, @Body() body: { campaignId: string; creatorUserId: string; amount: number }) {
    return this.walletService.fundEscrow(body.campaignId, req.user.id, body.creatorUserId, body.amount);
  }

  @Post('escrow/release')
  async releaseEscrow(
    @Req() req: any,
    @Body() body: { escrowId: string; creatorUserId: string; amount: number },
  ) {
    // The caller is now passed through so the service can verify they own the
    // campaign this escrow belongs to.
    return this.walletService.releaseEscrow(req.user.id, body.escrowId, body.creatorUserId, body.amount);
  }

  @Post('payout')
  async requestPayout(@Req() req: any, @Body() body: { amount: number }) {
    return this.walletService.requestPayout(req.user.id, body.amount);
  }
}
