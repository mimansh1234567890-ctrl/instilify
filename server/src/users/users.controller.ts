import { Controller, Get, Put, Body, UseGuards, Req, Param } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import {
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Max,
  Min,
} from 'class-validator';

import { IsStrictBoolean } from '../common/is-strict-boolean';
import { ContentPlatform } from '@prisma/client';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UsersService } from './users.service';

/**
 * Typed bodies, not `@Body() body: any`.
 *
 * The services already whitelist their fields, and that is what actually
 * stops `role` or `passwordHash` being written. These add the second layer
 * the ValidationPipe was configured for and could never apply: with no class
 * metatype it skips the parameter entirely, so `whitelist` and
 * `forbidNonWhitelisted` were inert on every one of these routes.
 */
class UpdateProfileDto {
  @IsOptional() @IsString() @Length(1, 80) name?: string;
  @IsOptional() @IsString() @Length(0, 500) bio?: string;
  @IsOptional() @IsUrl() avatarUrl?: string;
  @IsOptional() @IsString() @Length(2, 30) handle?: string;
  /**
   * Required before a brand can fund an escrow.
   *
   * Cashfree will not create an order without a customer phone, and nothing
   * collected one — so funding would have failed on the first real call. Kept
   * loose on format because Indian numbers arrive with and without +91.
   */
  @IsOptional() @IsString() @Length(6, 20) phone?: string;
}

class UpdateBrandProfileDto {
  @IsOptional() @IsString() @Length(0, 120) companyName?: string;
  @IsOptional() @IsString() @Length(0, 60) industry?: string;
  /*
   * `@IsString() @Length(0, 200)` accepted any scheme at all. Verified through
   * the API: `javascript:alert(document.cookie)`, `file:///etc/passwd` and
   * `http://localhost:6380` were all stored with a 200 — and brand-detail.tsx
   * handed the value to `Linking.openURL` on a profile any creator can open.
   * `followerProofUrl` two fields below was already validated this way.
   */
  @IsOptional() @IsUrl({ protocols: ['http', 'https'], require_protocol: true }) @Length(0, 200) website?: string;
}

class UpdateCreatorProfileDto {
  /** A screenshot of the creator's own analytics, uploaded through /uploads. */
  @IsOptional() @IsUrl({ require_tld: false }) followerProofUrl?: string;
  @IsOptional() @IsString() @Length(0, 60) niche?: string;
  @IsOptional() @IsString() @Length(0, 60) category?: string;
  @IsOptional() @IsInt() @Min(0) totalFollowers?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) avgEngagement?: number;
  /** Paise, like every other amount. */
  /* Paise, like every other amount on this platform. Whole numbers only —
     a fractional paise is not a price anyone can be charged. */
  @IsOptional() @IsInt() @Min(0) ratePerPost?: number;
  @IsOptional() @IsInt() @Min(0) ratePerStory?: number;
  @IsOptional() @IsInt() @Min(0) ratePerReel?: number;
  @IsOptional() @IsInt() @Min(0) ratePerVideo?: number;
  @IsOptional() @IsArray() @IsIn(Object.values(ContentPlatform), { each: true }) platforms?: ContentPlatform[];
  @IsOptional() @IsString() @Length(0, 60) locationCountry?: string;
  @IsOptional() @IsString() @Length(0, 60) locationCity?: string;
  @IsOptional() @IsString() @Length(0, 40) instagramHandle?: string;
  @IsOptional() @IsString() @Length(0, 40) tiktokHandle?: string;
  @IsOptional() @IsString() @Length(0, 40) youtubeHandle?: string;

  /*
   * Three things the profile has always stored and no creator could set.
   *
   * The same shape as the rates above: `languages`, `minimumBudget` and the
   * availability window have been columns on `CreatorProfile` since the
   * beginning with nothing writing to them. A brand searching for "Hindi
   * creators free in November under ₹50,000" was searching three empty
   * columns, so the marketplace could only answer questions about niche and
   * reach.
   */
  @IsOptional() @IsArray() @IsString({ each: true }) @Length(2, 40, { each: true })
  languages?: string[];

  /** Paise. The least a creator will take, and the first thing a brand asks. */
  @IsOptional() @IsInt() @Min(0) minimumBudget?: number;

  @IsOptional() @IsStrictBoolean() available?: boolean;
  @IsOptional() @IsDateString() availableFrom?: string;
  @IsOptional() @IsDateString() availableUntil?: string;
}

class PushTokenDto {
  @IsString() @Length(1, 300) pushToken: string;
}

@ApiTags('users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(private usersService: UsersService) {}

  @Get('me')
  async getMe(@Req() req: any) {
    return this.usersService.findById(req.user.id);
  }

  @Put('me')
  async updateMe(@Req() req: any, @Body() body: UpdateProfileDto) {
    return this.usersService.updateProfile(req.user.id, body as Record<string, unknown>);
  }

  @Put('me/brand-profile')
  async updateBrandProfile(@Req() req: any, @Body() body: UpdateBrandProfileDto) {
    return this.usersService.updateBrandProfile(req.user.id, { ...body });
  }

  @Put('me/creator-profile')
  async updateCreatorProfile(@Req() req: any, @Body() body: UpdateCreatorProfileDto) {
    return this.usersService.updateCreatorProfile(req.user.id, body as Record<string, unknown>);
  }

  @Put('me/push-token')
  async updatePushToken(@Req() req: any, @Body() body: PushTokenDto) {
    return this.usersService.updatePushToken(req.user.id, body.pushToken);
  }

  // Declared last: `me` is a literal segment and Nest matches in declaration
  // order, so `:id` would otherwise swallow every route above it.
  @Get(':id')
  @ApiOperation({ summary: "Somebody else's public profile" })
  async findOne(@Param('id') id: string) {
    return this.usersService.findPublicProfile(id);
  }
}
