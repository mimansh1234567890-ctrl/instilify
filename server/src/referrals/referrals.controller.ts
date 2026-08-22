import { Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ReferralsService } from './referrals.service';

@ApiTags('referrals')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('referrals')
export class ReferralsController {
  constructor(private referrals: ReferralsService) {}

  @Get('code')
  @ApiOperation({ summary: 'Get or generate user referral code' })
  getCode(@Req() req: any) {
    return this.referrals.getMyCode(req.user.id);
  }

  @Get()
  @ApiOperation({ summary: 'List people referred by the user' })
  list(@Req() req: any, @Query('status') status?: string) {
    return this.referrals.listReferrals(req.user.id, { status });
  }

  @Get('stats')
  @ApiOperation({ summary: 'Get referral stats' })
  stats(@Req() req: any) {
    return this.referrals.getStats(req.user.id);
  }

  @Post('apply/:code')
  @ApiOperation({ summary: 'Apply a referral code' })
  applyCode(@Req() req: any, @Param('code') code: string) {
    return this.referrals.applyCode(req.user.id, code);
  }
}
