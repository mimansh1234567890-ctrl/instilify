import { Body, Controller, Get, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { IsDateString } from 'class-validator';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '@prisma/client';
import { EarningsProofService } from './earnings-proof.service';

class IssueDto {
  @IsDateString() periodStart: string;
  @IsDateString() periodEnd: string;
}

/**
 * Verified Instilify earnings.
 *
 * The private half needs a session; the public page does not, because the whole
 * point is handing a link to someone who has no Instilify account. The
 * signature is what protects it — every figure a reader relies on is inside it,
 * so an edited link does not open.
 */
@ApiTags('earnings')
@Controller()
export class EarningsController {
  constructor(
    private proofs: EarningsProofService,
    private config: ConfigService,
  ) {}

  @Get('earnings/proofs')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CREATOR)
  @ApiBearerAuth()
  mine(@Req() req: any) {
    return this.proofs.mine(req.user.id);
  }

  @Post('earnings/proofs')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CREATOR)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Issue a proof for a closed period',
    description:
      'Counts money released from escrow against approved work. Excludes payouts, dispute awards and anything unsettled.',
  })
  issue(@Req() req: any, @Body() body: IssueDto) {
    return this.proofs.issue(req.user.id, new Date(body.periodStart), new Date(body.periodEnd));
  }

  @Post('earnings/proofs/:id/revoke')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CREATOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Withdraw a proof. The row is kept so it stays answerable.' })
  revoke(@Param('id') id: string, @Req() req: any) {
    return this.proofs.revoke(id, req.user.id);
  }

  /**
   * The page whoever was handed the link opens.
   *
   * Unauthenticated by design and excluded from Swagger: publishing the shape
   * of a signed URL helps nobody but someone probing it.
   */
  /**
   * Whether a document somebody is holding is real.
   *
   * Public, because the reader is a landlord or a bank with no reason to have
   * an Instilify account — and a proof only a customer can check is not a
   * proof. Listed in Swagger, unlike the signed page: a verification route is
   * meant to be found.
   */
  @Get('verify/:code')
  @ApiOperation({ summary: 'Confirm an earnings statement against the record' })
  verifyCode(@Param('code') code: string) {
    return this.proofs.verifyByCode(code);
  }

  @Get('proof/:id')
  @ApiExcludeEndpoint()
  async page(@Param('id') id: string, @Query('s') signature: string, @Res() res: Response) {
    const data = await this.proofs.verify(id, signature ?? '');
    const base = this.config.get<string>('PUBLIC_URL', 'http://localhost:3001');
    // Never cached. A revoked proof must stop being shown immediately, and a
    // shared cache would keep serving a document the creator withdrew.
    res.set('Cache-Control', 'no-store');
    res.type('html').send(this.proofs.html(data, base));
  }
}
