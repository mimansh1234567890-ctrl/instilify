import { Body, Controller, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { InvoiceStatus } from '@prisma/client';

import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { InvoicesService } from './invoices.service';

/**
 * These were `@Body() body: { … }` — a type annotation, which is erased before
 * it can validate anything, so `forbidNonWhitelisted` had nothing to work with
 * and every field on the invoice endpoints was unvalidated and unfiltered.
 */
class InvoiceLineItemDto {
  @IsString() @Length(1, 500) description: string;
  @IsInt() @Min(1) qty: number;
  /** Paise. A fraction means the caller sent rupees. */
  @IsInt() @Min(0) rate: number;
}

class CreateInvoiceDto {
  @IsString() @Length(1, 64) toUserId: string;
  @IsOptional() @IsString() @Length(1, 64) campaignId?: string;
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => InvoiceLineItemDto)
  lineItems: InvoiceLineItemDto[];
  @IsOptional() @IsNumber() @Min(0) @Max(100) taxRate?: number;
  @IsOptional() @IsInt() @Min(0) discount?: number;
  @IsOptional() @IsDateString() dueDate?: string;
  @IsOptional() @IsString() @Length(0, 2000) notes?: string;
}

class UpdateInvoiceStatusDto {
  @IsEnum(InvoiceStatus) status: InvoiceStatus;
}

@ApiTags('invoices')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('invoices')
export class InvoicesController {
  constructor(private invoicesService: InvoicesService) {}

  @Get()
  async findAll(
    @Req() req: any,
    @Query('status') status?: InvoiceStatus,
    @Query('cursor') cursor?: string,
    @Query('take') take?: number,
  ) {
    return this.invoicesService.findAll(req.user.id, status, cursor, take);
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @Req() req: any) {
    return this.invoicesService.findById(id, req.user.id);
  }

  // Either side can issue an invoice, so this is not role-restricted — a
  // creator bills a brand, and an agency bills a creator.
  @Post()
  async create(@Req() req: any, @Body() body: CreateInvoiceDto) {
    return this.invoicesService.create(req.user.id, body);
  }

  @Put(':id/status')
  async updateStatus(@Param('id') id: string, @Req() req: any, @Body() body: UpdateInvoiceStatusDto) {
    return this.invoicesService.updateStatus(id, req.user.id, body.status);
  }
}
