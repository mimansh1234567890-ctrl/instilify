import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsPositive, IsString, Length, Min } from 'class-validator';
import type { Request } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { OffersService } from './offers.service';

class ProposeDto {
  /** Paise. Validated as an integer so a rupee figure cannot slip through. */
  @IsInt() @IsPositive() amount: number;
  @IsOptional() @IsString() @Length(0, 2000) deliverables?: string;
  @IsOptional() @IsString() @Length(0, 2000) message?: string;
  @IsOptional() @IsString() deadline?: string;
  @IsOptional() @IsInt() @Min(0) revisionLimit?: number;
  @IsOptional() @IsString() @Length(0, 2000) usageRights?: string;
  @IsOptional() @IsInt() @Min(0) exclusivityDays?: number;
}

function actor(req: Request) {
  return {
    ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() ?? req.ip ?? null,
    userAgent: (req.headers['user-agent'] as string) ?? null,
  };
}

/**
 * Negotiation.
 *
 * No `@Roles`: both parties may open and counter, and who may accept depends on
 * who made the offer — that is the service's decision, not the route's.
 */
@ApiTags('offers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class OffersController {
  constructor(private offers: OffersService) {}

  @Get('applications/:applicationId/offers')
  @ApiOperation({ summary: 'The negotiation history for an application' })
  findForApplication(
    @Param('applicationId') applicationId: string,
    @Req() req: any,
    @Query('cursor') cursor?: string,
    @Query('take') take?: number,
  ) {
    return this.offers.findForApplication(applicationId, req.user.id, cursor, take);
  }

  @Post('applications/:applicationId/offers')
  @ApiOperation({
    summary: 'Make an offer, or counter the live one',
    description: 'Countering supersedes the current offer, so only one is ever open.',
  })
  propose(@Param('applicationId') applicationId: string, @Req() req: any, @Body() body: ProposeDto) {
    return this.offers.propose(applicationId, req.user.id, body, actor(req));
  }

  @Post('offers/:id/accept')
  @ApiOperation({
    summary: 'Accept the live offer',
    description: 'Only the party who did not make it. Sets the agreed price the escrow funds from.',
  })
  accept(@Param('id') id: string, @Req() req: any) {
    return this.offers.accept(id, req.user.id, actor(req));
  }

  @Post('offers/:id/reject')
  reject(@Param('id') id: string, @Req() req: any) {
    return this.offers.reject(id, req.user.id, actor(req));
  }

  @Post('offers/:id/withdraw')
  @ApiOperation({ summary: 'Take back your own offer' })
  withdraw(@Param('id') id: string, @Req() req: any) {
    return this.offers.withdraw(id, req.user.id, actor(req));
  }
}
