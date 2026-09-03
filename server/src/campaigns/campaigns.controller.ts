import { Controller, Get, Post, Put, Body, Param, Query, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { BRIEF_TEMPLATES } from './brief-templates';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsDateString, IsEnum, IsIn, IsInt, IsOptional, IsString,
  Length, Max, Min, ValidateNested,
} from 'class-validator';
import { CampaignsService } from './campaigns.service';
import { AICampaignGeneratorService } from './ai-campaign-generator.service';
import { CampaignStatus, ApplicationStatus, ContentPlatform } from '@prisma/client';

/**
 * Typed bodies, not `@Body() body: any`.
 *
 * The service whitelists its fields — that is what stops `brandId` being
 * reassigned — and these add the layer the ValidationPipe was configured for
 * but could never apply: with no class metatype it skips the parameter, so
 * `whitelist`/`forbidNonWhitelisted` were inert on these routes.
 *
 * Money is paise and integer-only, which is also where a rupee figure sent by
 * a client now gets rejected rather than quietly stored a hundredth of size.
 */
/**
 * One thing the creator has to make.
 *
 * The campaign carried a title, a budget and free text, so "what am I actually
 * being asked for" had no structured answer anywhere — negotiation was a rupee
 * figure attached to a slogan, and milestones were invented after the money
 * moved. `Campaign.deliverables` has been a Json column the whole time with
 * nothing writing it.
 */
class DeliverableDto {
  @IsString() @Length(1, 120) format: string;
  @IsInt() @Min(1) @Max(50) quantity: number;
  @IsOptional() @IsEnum(ContentPlatform) platform?: ContentPlatform;
  @IsOptional() @IsString() @Length(0, 500) notes?: string;
}

class CampaignBodyDto {
  @IsOptional() @IsString() @Length(1, 140) title?: string;
  @IsOptional() @IsString() @Length(0, 5000) description?: string;
  @IsOptional() @IsString() @Length(0, 5000) brief?: string;
  @IsOptional() @IsInt() @Min(0) budgetTotal?: number;
  @IsOptional() @IsEnum(CampaignStatus) status?: CampaignStatus;
  @IsOptional() @IsInt() @Min(1) maxCreators?: number;
  @IsOptional() @IsString() @Length(0, 60) niche?: string;
  @IsOptional() @IsArray() @IsIn(Object.values(ContentPlatform), { each: true }) platforms?: ContentPlatform[];
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @IsDateString() endDate?: string;
  /** After this, the campaign stops taking applications. */
  @IsOptional() @IsDateString() applicationDeadline?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => DeliverableDto)
  deliverables?: DeliverableDto[];
  @IsOptional() @IsString() @Length(0, 5000) requirements?: string;
  /** The things brands assume are obvious and creators cannot know. */
  @IsOptional() @IsArray() @ArrayMaxSize(15) @IsString({ each: true }) @Length(1, 200, { each: true })
  dos?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(15) @IsString({ each: true }) @Length(1, 200, { each: true })
  donts?: string[];
  @IsOptional() @IsInt() @Min(0) @Max(10) revisionLimit?: number;
  @IsOptional() @IsString() @Length(0, 500) usageRights?: string;
}

class CreateCampaignDto extends CampaignBodyDto {
  @IsString() @Length(1, 140) declare title: string;
}

class InviteDto {
  @IsString() @Length(1, 64) creatorId: string;
  @IsString() @Length(10, 2000) message: string;
  /** Paise. The opening offer; the creator can counter it. */
  @IsInt() @Min(1) amount: number;
}

class ApplyDto {
  @IsString() @Length(1, 2000) pitch: string;
  /** Paise. */
  @IsOptional() @IsInt() @Min(0) proposedRate?: number;
}

class ApplicationNoteDto {
  @IsString() @Length(0, 2000) note: string;
}

/**
 * Only the three statuses a brand may actually set. The service enforces
 * this too (BRAND_SETTABLE), but the DTO is the first gate and should not
 * accept values the service will always refuse.
 */
const BRAND_SETTABLE_STATUSES = [
  ApplicationStatus.SHORTLISTED,
  ApplicationStatus.ACCEPTED,
  ApplicationStatus.REJECTED,
] as const;

class ApplicationStatusDto {
  @IsIn(BRAND_SETTABLE_STATUSES) status: ApplicationStatus;
  /** The brand's own words, sent to the creator with the rejection. */
  @IsOptional() @IsString() @Length(0, 500) reason?: string;
}

class MilestoneDto {
  @IsString() @Length(1, 140) title: string;
  /** Paise. */
  @IsInt() @Min(0) amount: number;
  @IsOptional() @IsDateString() dueDate?: string;
}

class AICampaignPromptDto {
  @IsString() @Length(10, 1000) prompt: string;
}


@ApiTags('campaigns')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('campaigns')
export class CampaignsController {
  constructor(
    private campaignsService: CampaignsService,
    private aiGenerator: AICampaignGeneratorService,
  ) {}

  // Only brands run campaigns.
  @Roles(UserRole.BRAND)
  @Post()
  async create(@Req() req: any, @Body() body: CreateCampaignDto) {
    return this.campaignsService.create(req.user.id, body);
  }

  @Roles(UserRole.BRAND)
  @Post('ai/generate')
  async generateAiCampaign(@Body() body: AICampaignPromptDto) {
    return this.aiGenerator.generateCampaign(body.prompt);
  }

  @Get()
  async findAll(
    @Query('status') status?: CampaignStatus,
    @Query('minBudget') minBudget?: number,
    @Query('maxBudget') maxBudget?: number,
    @Query('niche') niche?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.campaignsService.findAll({ status, niche, minBudget, maxBudget, page, limit });
  }

  @Get('mine')
  async findMine(@Req() req: any, @Query('page') page?: number) {
    return this.campaignsService.findAll({ brandId: req.user.id, page });
  }

  // Declared above `:id` on purpose: Nest matches in order, so a literal
  // segment placed after the wildcard is swallowed by it — the route existed
  // and answered with a campaign lookup for an id of "brief-templates".
  @Get('brief-templates')
  @ApiOperation({
    summary: 'Starting points for a campaign brief',
    description:
      'Plain text a human wrote, not generated copy. A brief becomes a contract term, which is the wrong place for invention.',
  })
  briefTemplates() {
    return BRIEF_TEMPLATES;
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @Req() req: any) {
    return this.campaignsService.findById(id, req.user.id);
  }

  @Roles(UserRole.BRAND)
  @Put(':id')
  async update(@Param('id') id: string, @Req() req: any, @Body() body: CampaignBodyDto) {
    return this.campaignsService.update(id, req.user.id, body);
  }

  /**
   * Run the same brief again.
   *
   * Always creates a DRAFT, and deliberately does not carry the dates: a
   * duplicate that went live on creation would be published without anybody
   * re-reading it, with an application deadline already in the past.
   */
  @Roles(UserRole.BRAND)
  @Post(':id/duplicate')
  async duplicate(@Param('id') id: string, @Req() req: any) {
    return this.campaignsService.duplicate(id, req.user.id);
  }

  // Only creators apply to campaigns.
  @Roles(UserRole.CREATOR)
  @Post(':id/apply')
  async apply(@Param('id') id: string, @Req() req: any, @Body() body: ApplyDto) {
    return this.campaignsService.apply(id, req.user.id, body.pitch, body.proposedRate);
  }

  @Roles(UserRole.CREATOR)
  @Get('applications/mine')
  @ApiOperation({
    summary: 'Your applications and invitations',
    description:
      'A creator had no list of their own. An invitation is useless if it arrives somewhere nobody looks.',
  })
  myApplications(@Req() req: any, @Query('cursor') cursor?: string, @Query('take') take?: number) {
    return this.campaignsService.myApplications(req.user.id, cursor, take);
  }

  @Get('applications/:appId')
  @ApiOperation({
    summary: 'One application',
    description:
      'Reading it as the brand marks it VIEWED — the creator then sees that it was opened.',
  })
  findApplication(@Param('appId') appId: string, @Req() req: any) {
    return this.campaignsService.findApplication(appId, req.user.id);
  }

  @Roles(UserRole.BRAND)
  @Post(':id/invite')
  @ApiOperation({
    summary: 'Invite a creator to this campaign with an opening offer',
    description:
      'Creates the application and the first offer together. The existing negotiation, contract and escrow flow continues unchanged from there.',
  })
  invite(@Param('id') id: string, @Req() req: any, @Body() body: InviteDto) {
    return this.campaignsService.invite(id, req.user.id, body, { ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() ?? req.ip ?? null, userAgent: (req.headers['user-agent'] as string) ?? null });
  }

  // The brand accepts or rejects applications to its own campaign.
  @Roles(UserRole.BRAND)
  @Put('applications/:appId')
  async updateApplication(@Param('appId') appId: string, @Req() req: any, @Body() body: ApplicationStatusDto) {
    return this.campaignsService.updateApplication(appId, req.user.id, body.status, body.reason);
  }

  /**
   * A private note on an applicant.
   *
   * `brandNotes` has been a column with nothing reading or writing it. A brand
   * working through twenty pitches had nowhere to put "good fit, wrong price",
   * so by the bottom of the list they had forgotten the top of it.
   */
  @Roles(UserRole.BRAND)
  @Put('applications/:appId/note')
  @ApiOperation({ summary: "The brand's private note on an applicant" })
  async setApplicationNote(@Param('appId') appId: string, @Req() req: any, @Body() body: ApplicationNoteDto) {
    return this.campaignsService.setApplicationNote(appId, req.user.id, body.note);
  }

  @Roles(UserRole.BRAND)
  @Post(':id/milestones')
  async addMilestone(@Param('id') id: string, @Req() req: any, @Body() body: MilestoneDto) {
    return this.campaignsService.addMilestone(id, req.user.id, body);
  }
}
