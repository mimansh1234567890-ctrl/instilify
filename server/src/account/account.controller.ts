import { Body, Controller, Delete, Get, HttpCode, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import type { Request } from 'express';

import { IsStrictBoolean } from '../common/is-strict-boolean';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { StepUpAction, StepUpService } from '../auth/step-up.service';
import { AccountService, CONSENT_DOCUMENTS, type ConsentType } from './account.service';

class ConsentDto {
  @IsIn(Object.keys(CONSENT_DOCUMENTS))
  type: ConsentType;
}

/**
 * The proof, obtained from POST /auth/step-up, that the person is still there.
 *
 * Required rather than optional: an omitted token has to be a refusal, because
 * treating it as "no second factor configured" would let the caller opt out of
 * the check by leaving the field off.
 */
class StepUpDto {
  @IsString()
  stepUpToken: string;
}

function clientIp(req: Request): string | null {
  return (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() ?? req.ip ?? null;
}

/**
 * Every field optional, so a client can send just the switch that moved.
 *
 * The service applies only the keys present rather than filling absent ones
 * with defaults, which is what keeps an older client from silently resetting a
 * preference it does not know about.
 */
class PrivacyDto {
  @IsOptional() @IsStrictBoolean() discoverable?: boolean;
  @IsOptional() @IsStrictBoolean() showAudienceSize?: boolean;
  @IsOptional() @IsStrictBoolean() showRates?: boolean;
  @IsOptional() @IsStrictBoolean() showEarnings?: boolean;
  @IsOptional() @IsStrictBoolean() allowDirectMessages?: boolean;
}

@ApiTags('account')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('account')
export class AccountController {
  constructor(
    private account: AccountService,
    private stepUp: StepUpService,
  ) {}

  @Get('consents')
  @ApiOperation({ summary: 'Which documents you have accepted, and whether they are current' })
  consents(@Req() req: any) {
    return this.account.consentStatus(req.user.id);
  }

  @Post('consents')
  @ApiOperation({ summary: 'Record acceptance of a document version' })
  accept(@Req() req: any, @Body() body: ConsentDto) {
    return this.account.recordConsent(req.user.id, body.type, clientIp(req));
  }

  @Get('privacy')
  @ApiOperation({ summary: 'What you have chosen to keep to yourself' })
  privacy(@Req() req: any) {
    return this.account.privacy(req.user.id);
  }

  @Patch('privacy')
  @ApiOperation({
    summary: 'Change a privacy preference',
    description:
      'Each of these is enforced somewhere: discoverable in creator search, the two display switches on your public profile, and direct messages where a conversation is opened.',
  })
  updatePrivacy(@Req() req: any, @Body() body: PrivacyDto) {
    return this.account.updatePrivacy(req.user.id, body);
  }

  /**
   * POST rather than GET because the request carries a step-up proof.
   *
   * A GET cannot hold a body, and the alternative — the token in the query
   * string — would write a live credential into access logs, browser history
   * and any proxy in between. The response is also the one thing in the product
   * that should never be cached, which a GET invites.
   */
  @Post('export')
  // Reads, so it answers 200 rather than Nest's POST default of 201: nothing
  // was created, and a client should not be told otherwise.
  @HttpCode(200)
  @ApiOperation({
    summary: 'Everything the product holds about you, as JSON',
    description:
      'Requires a step-up proof for EXPORT_DATA: this is every piece of your personal data in one response.',
  })
  async export(@Req() req: any, @Body() body: StepUpDto) {
    await this.stepUp.consume(body.stepUpToken, req.user.id, StepUpAction.EXPORT_DATA);
    return this.account.exportData(req.user.id);
  }

  @Delete()
  @ApiOperation({
    summary: 'Delete your account',
    description:
      'Requires a step-up proof for DELETE_ACCOUNT. Refused while you have a balance, funded escrow, or an open dispute. Your personal data is erased; the financial record is kept so the books and the other party stay intact.',
  })
  async delete(@Req() req: any, @Body() body: StepUpDto) {
    await this.stepUp.consume(body.stepUpToken, req.user.id, StepUpAction.DELETE_ACCOUNT);
    return this.account.deleteAccount(req.user.id);
  }
}
