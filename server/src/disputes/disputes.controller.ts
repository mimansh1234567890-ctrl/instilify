import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { DisputeStatus, Prisma } from '@prisma/client';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Length, Min } from 'class-validator';
import type { Request } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { DisputesService } from './disputes.service';

/**
 * Proper DTOs so the global ValidationPipe can do its job. The previous
 * inline types were invisible to `class-validator` — status, reason and
 * amounts passed through unvalidated.
 */
class FileDisputeDto {
  @IsString() @IsNotEmpty() escrowId: string;
  @IsString() @Length(3, 2000) reason: string;
  @IsOptional() evidence?: Prisma.InputJsonValue;
}

class TransitionDisputeDto {
  @IsEnum(DisputeStatus) status: DisputeStatus;
}

class ResolveDisputeDto {
  /** Paise returned to the brand. Refunded through the payment provider. */
  @IsInt() @Min(0) amountBrand: number;
  /** Paise credited to the creator's available balance. */
  @IsInt() @Min(0) amountCreator: number;
  @IsString() @Length(3, 2000) resolution: string;
}

function actor(req: Request) {
  return {
    ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() ?? req.ip ?? null,
    userAgent: (req.headers['user-agent'] as string) ?? null,
  };
}

/** The caller, as the service wants it. Role decides staff powers. */
function caller(req: any) {
  return { id: req.user.id, role: req.user.role };
}

@ApiTags('disputes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('disputes')
export class DisputesController {
  constructor(private disputes: DisputesService) {}

  @Get()
  findAll(
    @Req() req: any,
    @Query('status') status?: DisputeStatus,
    @Query('cursor') cursor?: string,
    @Query('take') take?: number,
  ) {
    return this.disputes.findAll(caller(req), status, cursor, take);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Req() req: any) {
    return this.disputes.findById(id, caller(req));
  }

  @Get(':id/history')
  history(@Param('id') id: string, @Req() req: any) {
    return this.disputes.history(id, caller(req));
  }

  @Post()
  @ApiOperation({ summary: 'Dispute an escrow you are party to. This holds it shut.' })
  file(@Req() req: any, @Body() body: FileDisputeDto) {
    return this.disputes.file(req.user.id, body, actor(req));
  }

  // Review, escalation and withdrawal. No role decorator: who may do what
  // depends on the target state and on who filed it, so the service decides
  // rather than the route.
  @Post(':id/status')
  @ApiOperation({ summary: 'Review, escalate, or withdraw' })
  transition(@Param('id') id: string, @Req() req: any, @Body() body: TransitionDisputeDto) {
    return this.disputes.transition(id, caller(req), body.status, actor(req));
  }

  @Post(':id/resolve')
  @ApiOperation({
    summary: 'Staff award the escrowed money',
    description:
      'The award must add up to exactly what is still held. The creator share is credited immediately; the brand share is refunded through the payment provider and lands when the provider confirms it.',
  })
  resolve(@Param('id') id: string, @Req() req: any, @Body() body: ResolveDisputeDto) {
    return this.disputes.resolve(id, caller(req), body, actor(req));
  }
}
