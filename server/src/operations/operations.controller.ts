import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeController, ApiOperation } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OperationsService } from './operations.service';
import { Staff, StaffGuard } from './staff.guard';

/**
 * A reason is mandatory on every action.
 *
 * The same discipline `grant-admin` already uses: the question asked six months
 * later is never "what happened" — the audit row answers that — it is "why did
 * someone do this", and nobody remembers.
 */
class ReasonDto {
  @IsString() @Length(3, 500) reason: string;
}

/**
 * Operations.
 *
 * Hidden from Swagger: the shape of an internal surface is not something to
 * publish, and `StaffGuard` returns a deliberately vague refusal for the same
 * reason.
 *
 * Everything here is read, or a retry of something already built to be safely
 * re-run. There is no manual ledger entry, no balance write, no way for staff
 * to move money by hand — corrections go through the same services everyone
 * else uses, and dispute resolution stays where it already is.
 */
@ApiExcludeController()
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, StaffGuard)
@Controller('ops')
export class OperationsController {
  constructor(private ops: OperationsService) {}

  @Get('overview')
  @Staff('READ')
  @ApiOperation({ summary: 'What is stuck, in the only terms that matter' })
  overview() {
    return this.ops.overview();
  }

  @Get('ledger')
  @Staff('READ')
  ledger() {
    return this.ops.ledgerPosition();
  }

  @Get('tasks/dead')
  @Staff('READ')
  deadTasks(@Query('take') take?: number) {
    return this.ops.deadTasks(take ? Number(take) : undefined);
  }

  @Post('tasks/:id/retry')
  @Staff('OPERATOR')
  @ApiOperation({ summary: 'Requeue a dead job. Handlers are idempotent by design.' })
  retryTask(@Param('id') id: string, @Req() req: any, @Body() body: ReasonDto) {
    return this.ops.retryTask(id, req.user.id, body.reason);
  }

  @Get('webhooks/failed')
  @Staff('READ')
  failedWebhooks(@Query('take') take?: number) {
    return this.ops.failedWebhooks(take ? Number(take) : undefined);
  }

  /**
   * Replaying a stored provider event.
   *
   * Super-admin, not operator: the raw bytes are gone so the signature cannot
   * be re-checked, and this is the only path in the system that applies a
   * provider event without verifying one. It is safe — the event was verified
   * on arrival and every downstream guard still holds — but "safe" and
   * "available to everyone with an admin login" are different things.
   */
  @Post('webhooks/:id/replay')
  @Staff('SUPER_ADMIN')
  replayWebhook(@Param('id') id: string, @Req() req: any, @Body() body: ReasonDto) {
    return this.ops.replayWebhook(id, req.user.id, body.reason);
  }

  @Get('escrows/ageing')
  @Staff('READ')
  ageingEscrows(@Query('take') take?: number) {
    return this.ops.ageingEscrows(take ? Number(take) : undefined);
  }

  @Get('payouts/stuck')
  @Staff('READ')
  stuckPayouts(@Query('take') take?: number) {
    return this.ops.stuckPayouts(take ? Number(take) : undefined);
  }
}
