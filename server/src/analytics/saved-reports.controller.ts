import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ReportDraft, SavedReportsService } from './saved-reports.service';

/**
 * No role guard: a creator saves earnings reports and a brand saves campaign
 * ones. The service scopes every query to the session's user, which is the
 * check that matters here — a role would only decide which types are useful,
 * and that is the client's problem, not an authorisation one.
 */
@ApiTags('analytics')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('analytics/reports')
export class SavedReportsController {
  constructor(private reports: SavedReportsService) {}

  @Get()
  @ApiOperation({ summary: 'Reports you have saved' })
  list(@Req() req: any) {
    return this.reports.list(req.user.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One saved report' })
  get(@Req() req: any, @Param('id') id: string) {
    return this.reports.get(req.user.id, id);
  }

  @Post()
  @ApiOperation({ summary: 'Save a report so it can be run again' })
  create(@Req() req: any, @Body() body: ReportDraft) {
    return this.reports.create(req.user.id, body);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Change a saved report' })
  update(@Req() req: any, @Param('id') id: string, @Body() body: Partial<ReportDraft>) {
    return this.reports.update(req.user.id, id, body);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove a saved report' })
  remove(@Req() req: any, @Param('id') id: string) {
    return this.reports.remove(req.user.id, id);
  }

  @Post(':id/run')
  @ApiOperation({ summary: 'Answer the saved question with live data' })
  run(@Req() req: any, @Param('id') id: string) {
    return this.reports.run(req.user.id, id);
  }
}
