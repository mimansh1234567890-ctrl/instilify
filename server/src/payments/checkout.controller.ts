import { Controller, Get, Param, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { sendCheckout } from '../common/document-page';
import { CheckoutService } from './checkout.service';

/**
 * Two halves of one journey.
 *
 * The link is minted for the signed-in brand; the page is opened by a browser
 * that carries no token, so the signature on the URL is what authorises it —
 * the same split the receipt and agreement pages already use.
 */
@ApiTags('payments')
@Controller()
export class CheckoutPageController {
  constructor(private checkout: CheckoutService) {}

  /**
   * The payment page.
   *
   * Unauthenticated on purpose: it is opened in a browser tab or the system
   * browser, neither of which carries the app's bearer token. The signature
   * is the authentication, and it expires in ten minutes.
   */
  @Get('pay/:escrowId')
  @ApiOperation({ summary: 'Hosted checkout hand-off (signed link)' })
  async pay(
    @Param('escrowId') escrowId: string,
    @Query('expires') expires: string,
    @Query('signature') signature: string,
    @Res() res: Response,
  ) {
    const html = await this.checkout.renderCheckout(escrowId, expires, signature);
    // Never cached: it carries a one-time session and a short-lived signature.
    res.set('Cache-Control', 'no-store');
    sendCheckout(res, html);
  }
}

@ApiTags('payments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('wallet')
export class CheckoutLinkController {
  constructor(private checkout: CheckoutService) {}

  @Get('escrow/:escrowId/checkout')
  @ApiOperation({
    summary: 'A link the brand can open to pay this escrow',
    description:
      'Signed and short-lived. Refused once the escrow is funded — a second payment is money the platform would have to give back.',
  })
  link(@Param('escrowId') escrowId: string, @Req() req: Request) {
    return this.checkout.linkFor(escrowId, (req as unknown as { user: { id: string } }).user.id);
  }
}
