import { Body, Controller, Get, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TaxService } from './tax.service';

class UpdateTaxDto {
  @IsOptional() @IsString() panNumber?: string;
  @IsOptional() @IsString() gstNumber?: string;
  @IsOptional() @IsString() legalName?: string;
  @IsOptional() @IsString() taxResidency?: string;
}

@ApiTags('tax')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('tax')
export class TaxController {
  constructor(private tax: TaxService) {}

  @Get()
  @ApiOperation({ summary: 'Get current user tax information' })
  getTaxInfo(@Req() req: any) {
    return this.tax.getTaxInfo(req.user.id);
  }

  @Put()
  @ApiOperation({ summary: 'Update current user tax information' })
  updateTaxInfo(@Req() req: any, @Body() body: UpdateTaxDto) {
    return this.tax.updateTaxInfo(req.user.id, body);
  }

  @Get('summary')
  @ApiOperation({ summary: 'Get annual tax summary' })
  getTaxSummary(@Req() req: any, @Query('year') year?: number) {
    return this.tax.getTaxSummary(req.user.id, year ?? new Date().getFullYear());
  }
}
