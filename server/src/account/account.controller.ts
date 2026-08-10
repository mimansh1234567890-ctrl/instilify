import { Body, Controller, Delete, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import type { Request } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AccountService, CONSENT_DOCUMENTS, type ConsentType } from './account.service';

class ConsentDto {
  @IsIn(Object.keys(CONSENT_DOCUMENTS))
  type: ConsentType;
}

function clientIp(req: Request): string | null {
  return (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() ?? req.ip ?? null;
}

@ApiTags('account')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('account')
export class AccountController {
  constructor(private account: AccountService) {}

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

  @Get('export')
  @ApiOperation({ summary: 'Everything the product holds about you, as JSON' })
  export(@Req() req: any) {
    return this.account.exportData(req.user.id);
  }

  @Delete()
  @ApiOperation({
    summary: 'Delete your account',
    description:
      'Refused while you have a balance, funded escrow, or an open dispute. Your personal data is erased; the financial record is kept so the books and the other party stay intact.',
  })
  delete(@Req() req: any) {
    return this.account.deleteAccount(req.user.id);
  }
}
