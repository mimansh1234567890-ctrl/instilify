import {
  BadRequestException, Body, Controller, Delete, Get, Param, Post, Put, Query, Req, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeController, ApiOperation } from '@nestjs/swagger';
import { IsOptional, IsString, Length } from 'class-validator';

import { IsStrictBoolean } from '../common/is-strict-boolean';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OperationsService } from './operations.service';
import { RestoreCheckService } from './restore-check.service';
import { Switch, SwitchesService } from './switches.service';
import { RevenueService } from './revenue.service';
import { Staff, StaffGuard } from './staff.guard';
import { AccountsService } from './accounts.service';
import { SystemConfigService } from './system-config.service';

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
class SwitchDto {
  @IsStrictBoolean()
  paused!: boolean;
}

class VerifyDto extends ReasonDto {
  @IsStrictBoolean() verified!: boolean;
}

/**
 * An announcement reaches everyone who can sign in, so it is written once and
 * cannot be edited afterwards — the reason it demands a title and a body
 * rather than accepting a bare string.
 */
class AnnounceDto {
  @IsString() @Length(3, 120) title!: string;
  @IsString() @Length(3, 1000) body!: string;
  /** Narrow it to one role, or omit for everyone. */
  @IsOptional() @IsString() role?: string;
}

@ApiExcludeController()
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, StaffGuard)
@Controller('ops')
export class OperationsController {
  constructor(
    private switches: SwitchesService,
    private ops: OperationsService,
    private revenue: RevenueService,
    private restoreCheck: RestoreCheckService,
    private accounts: AccountsService,
    private config: SystemConfigService,
  ) {}

  /**
   * Settings, as opposed to switches.
   *
   * `SwitchesService` owns the booleans — stop funding, stop payouts, stop
   * sign-ups. These carry a value instead: an announcement, a support address,
   * a payout floor. **No money rate is among them**, deliberately; the reason
   * is written out in system-config.service.ts.
   */
  @Get('config')
  @Staff('READ')
  @ApiOperation({ summary: 'Settings an operator may change without a deploy' })
  async listConfig() {
    return this.config.list();
  }

  @Put('config/:key')
  @Staff('OPERATOR')
  @ApiOperation({ summary: 'Change one setting. Audited.' })
  async setConfig(@Req() req: any, @Param('key') key: string, @Body() body: { value: unknown }) {
    return this.config.set(key, body?.value, req.user.id);
  }

  @Delete('config/:key')
  @Staff('OPERATOR')
  @ApiOperation({ summary: 'Back to the shipped default' })
  async resetConfig(@Req() req: any, @Param('key') key: string) {
    return this.config.reset(key, req.user.id);
  }

  /**
   * Accounts.
   *
   * Suspension is the only thing here that changes what a person can do, and
   * it is enforced in `jwt.strategy.ts` on every request rather than recorded
   * as a label — a flag that only shows in this list would let staff believe
   * an account was stopped while it kept working.
   */
  @Get('users')
  @Staff('READ')
  searchUsers(
    @Query('q') q?: string,
    @Query('role') role?: string,
    @Query('take') take?: string,
  ) {
    return this.accounts.search(q, role, take ? Number(take) : undefined);
  }

  @Post('users/:id/suspend')
  @Staff('OPERATOR')
  suspendUser(@Param('id') id: string, @Req() req: any, @Body() body: ReasonDto) {
    return this.accounts.suspend(id, req.user.id, body.reason);
  }

  @Post('users/:id/unsuspend')
  @Staff('OPERATOR')
  unsuspendUser(@Param('id') id: string, @Req() req: any, @Body() body: ReasonDto) {
    return this.accounts.unsuspend(id, req.user.id, body.reason);
  }

  @Post('users/:id/verified')
  @Staff('OPERATOR')
  setVerified(@Param('id') id: string, @Req() req: any, @Body() body: VerifyDto) {
    return this.accounts.setVerified(id, req.user.id, body.verified, body.reason);
  }

  /**
   * Reserved for SUPER_ADMIN: it writes a row for every account on the
   * platform and cannot be taken back once sent.
   */
  @Post('announcements')
  @Staff('SUPER_ADMIN')
  announce(@Req() req: any, @Body() body: AnnounceDto) {
    return this.accounts.announce(req.user.id, body);
  }

  /**
   * What the platform has earned, for staff only.
   *
   * Behind the same `StaffGuard` as the rest of this controller: platform-wide
   * revenue is not a creator's or a brand's business, and the guard's vague
   * refusal keeps the endpoint's existence from being a signal either.
   *
   * READ rather than OPERATOR, because it moves nothing.
   */
  @Get('revenue')
  @Staff('READ')
  @ApiOperation({ summary: 'Platform fees, derived from ledger postings' })
  revenueSummary(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('currency') currency?: string,
  ) {
    // An unparseable date becomes "no bound" rather than an Invalid Date that
    // Prisma would turn into an opaque failure at query time.
    const parse = (v?: string) => {
      if (!v) return undefined;
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? undefined : d;
    };
    return this.revenue.summary({ from: parse(from), to: parse(to), currency });
  }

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

  /**
   * Whether the money is actually right, rather than merely balanced.
   *
   * `GET /ops/ledger` answers the narrow question the global reconciliation
   * asks — did anything write outside `post()`. This asks the six questions it
   * cannot: negative accounts, escrow attribution, stranded terminal escrows,
   * wallet-cache drift, payout reservations and platform fees.
   *
   * OPERATOR rather than READ, and audited on every run: the response contains
   * per-escrow and per-wallet money, which is the most sensitive read surface
   * in the system, and "who looked at the books, when" is worth keeping. It
   * writes nothing — there is deliberately no repair action here, because a
   * detector that fixes what it finds cannot tell you whether it ever happened.
   */
  @Get('integrity')
  @Staff('OPERATOR')
  @ApiOperation({ summary: 'Money invariants beyond double-entry balance' })
  integrity(@Req() req: any) {
    return this.ops.integrityCheck(req.user.id);
  }

  /**
   * Refunds that have not landed.
   *
   * The brand's money sits in ESCROW_HELD from the moment a deal is cancelled
   * until the provider confirms, and nothing surfaced that window — a refund
   * stuck in UNKNOWN looked exactly like one that had settled. UNKNOWN is the
   * important row here: it means a provider call timed out and we genuinely do
   * not know whether the money moved.
   */
  /**
   * Re-asks the provider about a refund nobody could get an answer for.
   *
   * OPERATOR, audited, and deliberately narrow: it re-sends the same request
   * under the same idempotency key, which Cashfree deduplicates, so it cannot
   * make a second refund. It cannot confirm one either — `SUCCEEDED` is
   * unreachable from here and settlement still arrives only as a signed
   * webhook. There is no "mark this refunded" action and there will not be
   * one; operations does not get to invent provider truth.
   */
  @Post('refunds/:id/retry')
  @Staff('OPERATOR')
  @ApiOperation({ summary: 'Re-send a refund whose outcome is unknown' })
  retryRefund(@Param('id') id: string, @Req() req: any, @Body() body: ReasonDto) {
    return this.ops.retryRefund(id, req.user.id, body.reason);
  }

  @Get('refunds/stuck')
  @Staff('READ')
  @ApiOperation({ summary: 'Refunds requested, unknown, or processing too long' })
  stuckRefunds(@Query('take') take?: string) {
    return this.ops.stuckRefunds(take ? Number(take) : undefined);
  }

  /**
   * The switches an operator can throw without a deploy.
   *
   * Deliberately the smallest surface that is useful: three things that can be
   * stopped, and no way to invent a fourth from a request body. A switch that
   * exists only in the database is one nobody can find in the code.
   */
  @Get('switches')
  @Staff('READ')
  @ApiOperation({ summary: 'What can be paused, and what currently is' })
  listSwitches() {
    return this.switches.list();
  }

  @Post('switches/:key')
  /**
   * OPERATOR, not READ. Throwing a kill switch stops escrow funding or payouts
   * for every account on the platform — and until this decorator was added,
   * `StaffGuard` had no level to check and let any signed-in user do it.
   */
  @Staff('OPERATOR')
  @ApiOperation({
    summary: 'Pause or resume one of them',
    description:
      'Takes effect within about five seconds across instances. This stops new activity; it does not touch money already held, and it is not an authorisation boundary.',
  })
  setSwitch(@Req() req: any, @Param('key') key: string, @Body() body: SwitchDto) {
    // Validated against the enum rather than trusted: the closed set is the
    // whole point, and a typo would otherwise create a flag governing nothing.
    if (!Object.values(Switch).includes(key as Switch)) {
      throw new BadRequestException(`Unknown switch. Known: ${Object.values(Switch).join(', ')}`);
    }
    return this.switches.set(key as Switch, body.paused, req.user.id);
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

  /**
   * Whether a restored database is actually usable.
   *
   * Run after any restore, alongside /ops/integrity. Integrity answers whether
   * the money adds up — which a restore can pass while still being unusable,
   * because two-factor secrets are encrypted under a key held outside the
   * database and decryption fails closed. A mismatched key locks every enrolled
   * user out of their own account, and nothing about the server's behaviour
   * says so until people cannot sign in.
   */
  @Get('restore-check')
  @Staff('OPERATOR')
  @ApiOperation({ summary: 'Verify a restored database is usable, not merely present' })
  verifyRestore() {
    return this.restoreCheck.run();
  }
}
