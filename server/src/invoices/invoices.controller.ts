import { Body, Controller, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { InvoiceStatus } from '@prisma/client';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { InvoicesService, type LineItem } from './invoices.service';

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
  async create(
    @Req() req: any,
    @Body()
    body: {
      toUserId: string;
      campaignId?: string;
      lineItems: LineItem[];
      taxRate?: number;
      discount?: number;
      dueDate?: string;
      notes?: string;
    },
  ) {
    return this.invoicesService.create(req.user.id, body);
  }

  @Put(':id/status')
  async updateStatus(@Param('id') id: string, @Req() req: any, @Body() body: { status: InvoiceStatus }) {
    return this.invoicesService.updateStatus(id, req.user.id, body.status);
  }
}
