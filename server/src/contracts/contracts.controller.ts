import { Body, Controller, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ContractStatus } from '@prisma/client';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsDateString, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Length, Min } from 'class-validator';
import { Prisma } from '@prisma/client';
import type { Request } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ContractsService } from './contracts.service';

/**
 * Proper DTOs so the global ValidationPipe validates every field. The
 * previous `ContractDraft` type was invisible to class-validator.
 */
class CreateContractDto {
  @IsString() @IsNotEmpty() creatorId: string;
  @IsString() @Length(1, 200) title: string;
  @IsString() @Length(1, 50000) content: string;
  /** Paise. */
  @IsInt() @Min(1) totalAmount: number;
  @IsOptional() @IsString() campaignId?: string;
  @IsOptional() terms?: Prisma.InputJsonValue;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @IsDateString() endDate?: string;
}

class UpdateContractDto {
  @IsOptional() @IsString() @Length(1, 200) title?: string;
  @IsOptional() @IsString() @Length(1, 50000) content?: string;
  @IsOptional() @IsInt() @Min(1) totalAmount?: number;
  @IsOptional() terms?: Prisma.InputJsonValue;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @IsDateString() endDate?: string;
}

/** A six-digit authenticator code. */
class SendContractDto {
  /** ISO date. After this the contract can no longer be accepted. */
  @IsOptional() @IsDateString() expiresAt?: string;
}

class TransitionContractDto {
  @IsEnum(ContractStatus) status: ContractStatus;
}

function actor(req: Request) {
  return {
    // Behind a proxy the socket address is the proxy, so the forwarded header
    // is used when present. It is client-controlled and therefore evidence of
    // nothing on its own — which is part of why acceptance here is a record,
    // not a signature.
    ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() ?? req.ip ?? null,
    userAgent: (req.headers['user-agent'] as string) ?? null,
  };
}

@ApiTags('contracts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('contracts')
export class ContractsController {
  constructor(private contracts: ContractsService) {}

  @Get()
  findAll(
    @Req() req: any,
    @Query('status') status?: ContractStatus,
    @Query('cursor') cursor?: string,
    @Query('take') take?: number,
  ) {
    return this.contracts.findAll(req.user.id, status, cursor, take);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Req() req: any) {
    return this.contracts.findById(id, req.user.id);
  }

  @Get(':id/history')
  @ApiOperation({ summary: 'Everything that has happened to this contract' })
  history(@Param('id') id: string, @Req() req: any) {
    return this.contracts.history(id, req.user.id);
  }

  // Brands draft contracts; a creator accepts or declines one.
  @Post()
  @Roles('BRAND')
  create(@Req() req: any, @Body() body: CreateContractDto) {
    return this.contracts.create(req.user.id, body, actor(req));
  }

  @Put(':id')
  @Roles('BRAND')
  update(@Param('id') id: string, @Req() req: any, @Body() body: UpdateContractDto) {
    return this.contracts.update(id, req.user.id, body, actor(req));
  }

  @Post(':id/send')
  @Roles('BRAND')
  send(@Param('id') id: string, @Req() req: any, @Body() body: SendContractDto) {
    // A deadline is optional: some deals genuinely have none, and inventing
    // one would expire a contract nobody agreed to time-limit.
    const expiresAt = body?.expiresAt ? new Date(body.expiresAt) : undefined;
    return this.contracts.send(id, req.user.id, expiresAt, actor(req));
  }

  @Post(':id/accept')
  @ApiOperation({
    summary: 'Record that you accept this contract as written',
    description:
      'This records acceptance — who, when, and from where. It is not a legally binding electronic signature, and is not represented as one.',
  })
  accept(@Param('id') id: string, @Req() req: any) {
    return this.contracts.accept(id, req.user.id, actor(req));
  }

  @Post(':id/status')
  @ApiOperation({ summary: 'Move the contract through its lifecycle' })
  transition(@Param('id') id: string, @Req() req: any, @Body() body: TransitionContractDto) {
    return this.contracts.transition(id, req.user.id, body.status, actor(req));
  }
}

