import { Controller, Get, Param, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { ReceiptsService } from './receipts.service';

@ApiTags('receipts')
@Controller()
export class ReceiptsController {
  constructor(private receipts: ReceiptsService) {}

  /**
   * The page itself, opened by whoever was sent the link.
   *
   * Unauthenticated on purpose: the point is that a brand can forward it to an
   * accountant who has no Instilify login. The signature is what protects it,
   * and it expires, so it never becomes a permanent public record of someone's
   * earnings.
   */
  @Get('agreements/:campaignId')
  @ApiOperation({ summary: 'Printable one-pager of what the two sides agreed (signed link)' })
  async agreement(
    @Param('campaignId') campaignId: string,
    @Query('expires') expires: string,
    @Query('signature') signature: string,
    @Res() res: Response,
  ) {
    const html = await this.receipts.renderAgreement(campaignId, expires, signature);
    res.type('html').send(html);
  }

  @Get('receipts/:escrowId')
  @ApiOperation({ summary: 'Printable payment receipt (signed link)' })
  async render(
    @Param('escrowId') escrowId: string,
    @Query('expires') expires: string,
    @Query('signature') signature: string,
    @Res() res: Response,
  ) {
    const html = await this.receipts.render(escrowId, expires, signature);
    res.type('html').send(html);
  }
}

@ApiTags('receipts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class ReceiptLinksController {
  constructor(private receipts: ReceiptsService) {}

  @Get('campaigns/:campaignId/agreement')
  @ApiOperation({
    summary: 'A shareable link to the deal one-pager',
    description: 'Either party may ask. Signed and time-limited so it can be forwarded.',
  })
  agreementLink(@Param('campaignId') campaignId: string, @Req() req: any) {
    return this.receipts.agreementLinkFor(campaignId, req.user.id);
  }

  @Get('wallet/escrow/:escrowId/receipt')
  @ApiOperation({
    summary: 'A shareable link to this escrow’s receipt',
    description: 'Either party may ask. Signed and time-limited so it can be forwarded.',
  })
  link(@Param('escrowId') escrowId: string, @Req() req: any) {
    return this.receipts.linkFor(escrowId, req.user.id);
  }
}
