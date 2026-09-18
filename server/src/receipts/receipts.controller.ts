import { Controller, Get, Param, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';

import { sendDocument } from '../common/document-page';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { CreatorCardService } from './creator-card.service';
import { ReceiptsService } from './receipts.service';

@ApiTags('receipts')
@Controller()
export class ReceiptsController {
  constructor(
    private receipts: ReceiptsService,
    private cards: CreatorCardService,
    private config: ConfigService,
  ) {}

  /**
   * A creator's public card, by handle.
   *
   * Public because the whole point is forwarding it to a brand who has no
   * account. Everything on it is derived from settled deals; what is
   * deliberately absent is listed on the page itself.
   */
  @Get('c/:handle')
  @ApiOperation({ summary: 'Public creator card' })
  async creatorCard(@Param('handle') handle: string, @Res() res: Response) {
    const data = await this.cards.byHandle(handle);
    const base = this.config.get<string>('PUBLIC_URL', 'http://localhost:3001');
    // Cached briefly: a card that is forwarded around should not hit the
    // database once per recipient, and it changes only when a deal settles.
    res.set('Cache-Control', 'public, max-age=300');
    sendDocument(res, this.cards.html(data, base));
  }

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
    @Query('creator') creatorId: string,
    @Query('expires') expires: string,
    @Query('signature') signature: string,
    @Res() res: Response,
  ) {
    const html = await this.receipts.renderAgreement(campaignId, creatorId, expires, signature);
    sendDocument(res, html);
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
    sendDocument(res, html);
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
  agreementLink(
    @Param('campaignId') campaignId: string,
    @Req() req: any,
    @Query('creator') forCreatorId?: string,
  ) {
    return this.receipts.agreementLinkFor(campaignId, req.user.id, forCreatorId);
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
