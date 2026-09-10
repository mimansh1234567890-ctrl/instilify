import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { PromoCodeStatus, UserRole } from '@prisma/client';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  IsEnum,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';
import type { Request } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AffiliateService } from './affiliate.service';
import { MAX_COMMISSION_BPS } from './commission';

/**
 * Basis points on the wire too, not a percentage.
 *
 * A client sending 10 and meaning 10% against a field that means 0.1% is
 * the sort of mistake nobody notices until a payout run, so the field is
 * named for what it holds.
 */
class TermsDto {
  @IsInt() @Min(0) @Max(MAX_COMMISSION_BPS) commissionBps!: number;
  @IsOptional() @IsInt() @Min(0) @Max(365) attributionWindowDays?: number;
  @IsOptional() @IsInt() @Min(0) @Max(180) holdDays?: number;
  /// Paise, as a string, because a rupee amount in paise exceeds what a JSON
  /// number holds safely long before it exceeds what a brand might fund.
  @IsOptional() @IsString() minPayoutMinor?: string;
}

class OverrideDto {
  @IsString() @IsNotEmpty() creatorId!: string;
  @IsInt() @Min(0) @Max(MAX_COMMISSION_BPS) commissionBps!: number;
  @IsString() @Length(3, 500) reason!: string;
}

class IssueCodeDto {
  @IsString() @IsNotEmpty() creatorId!: string;
  /// Ask for a specific code; refused rather than altered if it is taken.
  @IsOptional() @IsString() @Length(3, 20) preferred?: string;
  @IsOptional() @IsInt() @Min(0) @Max(10_000) discountBps?: number;
  @IsOptional() @IsString() discountMinor?: string;
  @IsOptional() @IsISO8601() expiresAt?: string;
  @IsOptional() @IsInt() @Min(1) maxRedemptions?: number;
}

class StatusDto {
  @IsEnum(PromoCodeStatus) status!: PromoCodeStatus;
}

/**
 * A sale, reported by the brand's own checkout.
 *
 * `externalId` is the brand's order id and is what makes a repeat harmless.
 * It is required for that reason: without it a retried webhook is
 * indistinguishable from a second sale.
 */
class RedeemDto {
  @IsString() @IsNotEmpty() externalId!: string;
  @IsString() @IsNotEmpty() revenueMinor!: string;
  @IsOptional() @IsISO8601() occurredAt?: string;
}

class SettleDto {
  @IsUUID() escrowId!: string;
  @IsUUID() creatorId!: string;
}

class ClawbackDto {
  @IsString() @IsNotEmpty() externalId!: string;
  @IsString() @Length(3, 500) reason!: string;
}

function caller(req: Request) {
  return (req as unknown as { user: { id: string } }).user.id;
}

/**
 * The brand-side routes below are BRAND only.
 *
 * They read `@Roles(UserRole.BRAND, UserRole.AGENCY)` when this module was
 * written, copied from the shipping and teams controllers without asking what
 * an agency is. An agency represents creators; giving it the power to set
 * commission rates, issue codes and report sales puts it on the paying side of
 * a deal it is meant to be paid from. See `OrganizationsController` for the
 * whole reasoning — nobody can hold the role today, so this changes no access.
 */
@ApiTags('affiliate')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('affiliate')
export class AffiliateController {
  constructor(private affiliate: AffiliateService) {}

  // ── The brand's side ────────────────────────────────────────────────

  @Post('campaigns/:campaignId/terms')
  @Roles(UserRole.BRAND)
  @ApiOperation({ summary: 'Set the commission terms for an affiliate campaign' })
  setTerms(@Param('campaignId') campaignId: string, @Req() req: Request, @Body() body: TermsDto) {
    return this.affiliate.setTerms(campaignId, caller(req), {
      commissionBps: body.commissionBps,
      attributionWindowDays: body.attributionWindowDays,
      holdDays: body.holdDays,
      minPayoutMinor: body.minPayoutMinor != null ? BigInt(body.minPayoutMinor) : undefined,
    });
  }

  @Get('campaigns/:campaignId/terms')
  @ApiOperation({ summary: 'The commission terms — the brand’s, or a creator’s own rate' })
  getTerms(@Param('campaignId') campaignId: string, @Req() req: Request) {
    return this.affiliate.getTerms(campaignId, caller(req));
  }

  @Post('campaigns/:campaignId/overrides')
  @Roles(UserRole.BRAND)
  @ApiOperation({ summary: 'Give one creator a different rate' })
  setOverride(
    @Param('campaignId') campaignId: string,
    @Req() req: Request,
    @Body() body: OverrideDto,
  ) {
    return this.affiliate.setOverride(
      campaignId,
      caller(req),
      body.creatorId,
      body.commissionBps,
      body.reason,
    );
  }

  @Post('campaigns/:campaignId/codes')
  @Roles(UserRole.BRAND)
  @ApiOperation({ summary: 'Issue a promo code to a creator' })
  issueCode(
    @Param('campaignId') campaignId: string,
    @Req() req: Request,
    @Body() body: IssueCodeDto,
  ) {
    return this.affiliate.issueCode(campaignId, caller(req), body.creatorId, {
      preferred: body.preferred,
      discountBps: body.discountBps,
      discountMinor: body.discountMinor != null ? BigInt(body.discountMinor) : undefined,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : undefined,
      maxRedemptions: body.maxRedemptions,
    });
  }

  @Post('codes/:codeId/status')
  @Roles(UserRole.BRAND)
  setCodeStatus(@Param('codeId') codeId: string, @Req() req: Request, @Body() body: StatusDto) {
    return this.affiliate.setCodeStatus(codeId, caller(req), body.status);
  }

  /**
   * A sale attributed to a code.
   *
   * Brand-authenticated rather than open: this credits a creator, and an
   * endpoint that mints commissions for anyone who knows a code would be a
   * way to spend a brand's pool from outside.
   */
  @Post('codes/:code/redeem')
  @Roles(UserRole.BRAND)
  @ApiOperation({
    summary: 'Report a sale made with a code',
    description:
      'Safe to repeat. A sale already reported under the same externalId returns what exists rather than crediting twice.',
  })
  redeem(@Param('code') code: string, @Req() req: Request, @Body() body: RedeemDto) {
    return this.affiliate.redeem(code, caller(req), {
      externalId: body.externalId,
      revenueMinor: BigInt(body.revenueMinor),
      occurredAt: body.occurredAt ? new Date(body.occurredAt) : undefined,
    });
  }

  @Post('codes/:code/clawback')
  @Roles(UserRole.BRAND)
  @ApiOperation({ summary: 'Report that a sale was reversed' })
  clawBack(@Param('code') code: string, @Req() req: Request, @Body() body: ClawbackDto) {
    return this.affiliate.clawBack(code, body.externalId, caller(req), body.reason);
  }

  /**
   * What this brand owes in confirmed commissions, by creator and campaign.
   *
   * Grouped per campaign as well as per creator, because an escrow is funded
   * against one campaign — a total spanning two is not a figure anybody can
   * pay in one go.
   */
  @Get('payouts/due')
  @Roles(UserRole.BRAND)
  @ApiOperation({ summary: 'Confirmed commissions you owe, by creator' })
  payoutsDue(@Req() req: Request) {
    return this.affiliate.payoutsDue(caller(req));
  }

  /**
   * Close commissions against an escrow that has already paid the creator.
   *
   * Moves no money. The brand funds and releases an escrow the ordinary way;
   * this records which commissions that release paid off, which is the step
   * `CommissionStatus.RELEASED` was documented for and nothing ever performed.
   */
  @Post('payouts/settle')
  @Roles(UserRole.BRAND)
  @ApiOperation({
    summary: 'Mark commissions paid by a released escrow',
    description:
      'Refused unless the escrow is yours, pays this creator, and has actually released. Safe to repeat — a release cannot settle more than it paid.',
  })
  settle(@Req() req: Request, @Body() body: SettleDto) {
    return this.affiliate.settle(body.escrowId, caller(req), body.creatorId);
  }

  // ── The creator's side ──────────────────────────────────────────────

  @Get('me/earnings')
  @ApiOperation({ summary: 'What affiliate work has earned, by state' })
  myEarnings(@Req() req: Request) {
    return this.affiliate.earningsFor(caller(req));
  }

  @Get('me/upcoming')
  @ApiOperation({
    summary: 'Each commission still to arrive, with the date it clears',
    description:
      'Totals answer how much. This answers when, which is the question a creator planning their month is asking.',
  })
  myUpcoming(@Req() req: Request) {
    return this.affiliate.upcomingFor(caller(req));
  }

  @Get('me/codes')
  myCodes(@Req() req: Request) {
    return this.affiliate.codesFor(caller(req));
  }
}
