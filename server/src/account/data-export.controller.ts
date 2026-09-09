import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DataExportService } from './data-export.service';

/**
 * No role guard, deliberately.
 *
 * Asking for your own data is not a brand feature or a creator feature — every
 * account holder has the same right to it, and the service scopes every query
 * to the session's user id rather than to a role.
 */
@ApiTags('account')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('account/exports')
export class DataExportController {
  constructor(private exports: DataExportService) {}

  @Get()
  @ApiOperation({ summary: 'Exports you have asked for' })
  async list(@Req() req: any) {
    return this.exports.list(req.user.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One export, with a short-lived download link if it is ready' })
  async get(@Req() req: any, @Param('id') id: string) {
    return this.exports.get(req.user.id, id);
  }

  @Post()
  @ApiOperation({ summary: 'Ask for a copy of your data. Built in the background.' })
  async request(
    @Req() req: any,
    @Body() body: { type: string; filters?: Record<string, unknown> },
  ) {
    return this.exports.request(req.user.id, body?.type, body?.filters ?? {});
  }
}
