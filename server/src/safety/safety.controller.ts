import {
  Body, Controller, Delete, Get, Param, Post, Query, Req, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReportReason, ReportStatus } from '@prisma/client';
import { IsEnum, IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Staff, StaffGuard } from '../operations/staff.guard';
import { SafetyService, type ReportDecision } from './safety.service';

class ReportDto {
  @IsEnum(ReportReason) reason!: ReportReason;
  /**
   * Required in practice even though the column has a default.
   *
   * A reason code on its own tells staff almost nothing — "SCAM" against an
   * account with no context cannot be acted on, and a queue of those wastes
   * the time of the people it was built to reach.
   */
  @IsString() @Length(10, 2000) detail!: string;
  @IsOptional() @IsUUID() conversationId?: string;
  @IsOptional() @IsUUID() campaignId?: string;
}

class BlockDto {
  @IsOptional() @IsString() @Length(0, 300) reason?: string;
}

class DecideDto {
  @IsIn([ReportStatus.UPHELD, ReportStatus.DISMISSED, ReportStatus.REVIEWING])
  status!: ReportDecision;
  @IsString() @Length(0, 2000) resolution!: string;
}

/**
 * Reporting and blocking, for anybody signed in.
 *
 * Neither needs a prior relationship: the person who most needs to report
 * somebody is often the one who has not agreed to work with them.
 */
@ApiTags('safety')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('safety')
export class SafetyController {
  constructor(private safety: SafetyService) {}

  @Post('report/:userId')
  @ApiOperation({
    summary: 'Report an account to staff',
    description:
      'A second open report about the same person is refused — the first is already in the queue.',
  })
  report(@Param('userId') userId: string, @Req() req: any, @Body() body: ReportDto) {
    return this.safety.report(req.user.id, userId, {
      reason: body.reason,
      detail: body.detail,
      conversationId: body.conversationId,
      campaignId: body.campaignId,
    });
  }

  @Get('reports/mine')
  @ApiOperation({ summary: 'Reports you have filed' })
  myReports(@Req() req: any) {
    return this.safety.myReports(req.user.id);
  }

  @Post('block/:userId')
  @ApiOperation({
    summary: 'Stop messages between you and this account',
    description:
      'Refused while an escrow between you still holds money — settle or dispute it first.',
  })
  block(@Param('userId') userId: string, @Req() req: any, @Body() body: BlockDto) {
    return this.safety.block(req.user.id, userId, body.reason ?? '');
  }

  @Delete('block/:userId')
  @ApiOperation({ summary: 'Allow messages again' })
  unblock(@Param('userId') userId: string, @Req() req: any) {
    return this.safety.unblock(req.user.id, userId);
  }

  @Get('blocks')
  @ApiOperation({ summary: 'Accounts you have blocked' })
  myBlocks(@Req() req: any) {
    return this.safety.myBlocks(req.user.id);
  }
}

/**
 * The staff side, behind `StaffGuard` rather than `@Roles(ADMIN)`.
 *
 * `RolesGuard` waves staff through every `@Roles` check, so `@Roles(ADMIN)`
 * would read as a guard and act as a suggestion. This is the same distinction
 * the operations module already draws.
 *
 * READ to look at the queue; SUPER_ADMIN to decide, because a decision here is
 * what a suspension is later justified by.
 */
@ApiTags('operations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, StaffGuard)
@Controller('ops/reports')
export class SafetyOpsController {
  constructor(private safety: SafetyService) {}

  @Get()
  @Staff('READ')
  @ApiOperation({
    summary: 'The report queue, most urgent first',
    description:
      'Urgency is derived, not stored: harassment, anything already upheld against the subject, then scams and impersonation.',
  })
  queue(@Query('status') status?: ReportStatus, @Query('take') take?: string) {
    return this.safety.queue(
      status && status in ReportStatus ? status : undefined,
      take ? Math.min(Number(take) || 50, 200) : 50,
    );
  }

  @Post(':id/decide')
  @Staff('SUPER_ADMIN')
  @ApiOperation({ summary: 'Uphold, dismiss, or pick up a report' })
  decide(@Param('id') id: string, @Req() req: any, @Body() body: DecideDto) {
    return this.safety.decide(id, req.user.id, body.status, body.resolution);
  }
}
