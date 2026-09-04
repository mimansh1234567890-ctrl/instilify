import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdPermissionPlatform, UserRole } from '@prisma/client';
import { IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { MAX_DURATION_DAYS, MIN_DURATION_DAYS } from './ad-permission-rules';
import { PartnershipsService } from './partnerships.service';

class RequestPermissionDto {
  @IsUUID() creatorId!: string;
  @IsEnum(AdPermissionPlatform) platform!: AdPermissionPlatform;
  /** Required for TikTok, optional for Meta — the service explains why. */
  @IsOptional() @IsUUID() contentId?: string;
  @IsOptional() @IsString() @Length(0, 500) message?: string;
  @IsOptional() @IsInt() @Min(MIN_DURATION_DAYS) @Max(MAX_DURATION_DAYS) durationDays?: number;
}

class GrantDto {
  /**
   * The code the creator generated on the platform.
   *
   * Length only — the format is Meta's and TikTok's to define and both have
   * changed theirs before. A regex here would reject valid codes the day
   * either of them adds a character, and the failure would look like the
   * creator doing it wrong.
   */
  @IsString() @Length(4, 500) authorizationCode!: string;
}

class RevokeDto {
  @IsOptional() @IsString() @Length(0, 500) reason?: string;
}

/**
 * Partnership Ads and Spark Ads.
 *
 * A brand asks; the creator answers with a code their own account issued.
 * Nothing here talks to Meta or TikTok, and no response claims a code was
 * checked — see `ad-permission-rules.ts`.
 */
@ApiTags('partnerships')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('partnerships')
export class PartnershipsController {
  constructor(private partnerships: PartnershipsService) {}

  // ── Brand ───────────────────────────────────────────────────────────

  @Post('campaigns/:campaignId/permissions')
  @Roles(UserRole.BRAND)
  @ApiOperation({
    summary: 'Ask a creator for permission to advertise as them',
    description:
      'Only a creator already on the campaign. TikTok needs a specific post; Meta does not.',
  })
  request(
    @Param('campaignId') campaignId: string,
    @Req() req: any,
    @Body() body: RequestPermissionDto,
  ) {
    return this.partnerships.request(campaignId, req.user.id, body);
  }

  @Get('permissions')
  @Roles(UserRole.BRAND)
  @ApiOperation({
    summary: 'Permissions you hold or have asked for',
    description: 'Never carries an authorisation code — fetch one permission to read its code.',
  })
  listForBrand(@Req() req: any, @Query('campaignId') campaignId?: string) {
    return this.partnerships.listForBrand(req.user.id, campaignId);
  }

  @Get('permissions/:id')
  @Roles(UserRole.BRAND)
  @ApiOperation({
    summary: 'One permission, with its code while the grant is live',
    description:
      'The code is a credential: it lets you spend money in a creator’s name. It is returned only to the brand it was granted to, and only until the grant expires or is withdrawn.',
  })
  forBrand(@Param('id') id: string, @Req() req: any) {
    return this.partnerships.forBrand(id, req.user.id);
  }

  // ── Creator ─────────────────────────────────────────────────────────

  @Get('requests')
  @Roles(UserRole.CREATOR)
  @ApiOperation({ summary: 'Brands asking to advertise as you' })
  listForCreator(@Req() req: any) {
    return this.partnerships.listForCreator(req.user.id);
  }

  @Post('requests/:id/grant')
  @Roles(UserRole.CREATOR)
  @ApiOperation({
    summary: 'Grant it, with the code your account issued',
    description: 'The code is not checked here. It is stored encrypted and passed to the brand.',
  })
  grant(@Param('id') id: string, @Req() req: any, @Body() body: GrantDto) {
    return this.partnerships.grant(id, req.user.id, body.authorizationCode);
  }

  @Post('requests/:id/decline')
  @Roles(UserRole.CREATOR)
  @ApiOperation({ summary: 'Say no' })
  decline(@Param('id') id: string, @Req() req: any) {
    return this.partnerships.decline(id, req.user.id);
  }

  @Post('requests/:id/revoke')
  @Roles(UserRole.CREATOR)
  @ApiOperation({
    summary: 'Withdraw a permission you granted',
    description:
      'Recorded here, and not enforceable here: the code was issued by your own account, so only you can cancel it on the platform. The response says where.',
  })
  revoke(@Param('id') id: string, @Req() req: any, @Body() body: RevokeDto) {
    return this.partnerships.revoke(id, req.user.id, body.reason ?? '');
  }
}
