import { Body, Controller, Get, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ContentPlatform, LicenceScope, OutcomeWindow } from '@prisma/client';
import { IsDateString, IsEnum, IsInt, IsOptional, IsString, Length, Max, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

import { IsStrictBoolean } from '../common/is-strict-boolean';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { ContentService } from './content.service';
import { AICaptionGeneratorService } from './ai-caption-generator.service';

class PublicationDto {
  @IsEnum(ContentPlatform) platform: ContentPlatform;
  @IsString() @Length(8, 500) url: string;
  @IsOptional() @IsDateString() publishedAt?: string;
}

class LicenceDto {
  @IsEnum(LicenceScope) scope: LicenceScope;
  @IsOptional() @IsString() @Length(2, 60) territory?: string;
  /** Null means perpetual, which a buyout legitimately can be. */
  @IsOptional() @IsInt() @Min(1) @Max(3650) durationDays?: number;
  @IsOptional() @IsInt() @Min(1) @Max(3650) exclusivityDays?: number;
  @IsOptional() @IsString() @Length(0, 200) exclusivityScope?: string;
  @IsOptional() @IsStrictBoolean() renewable?: boolean;
}

class RenewDto {
  @IsInt() @Min(1) @Max(3650) durationDays: number;
}

/** Whole numbers only: a fractional view is a client that has mangled something. */
class MetricsDto {
  @IsOptional() @IsInt() @Min(0) views?: number;
  @IsOptional() @IsInt() @Min(0) likes?: number;
  @IsOptional() @IsInt() @Min(0) comments?: number;
  @IsOptional() @IsInt() @Min(0) shares?: number;
  @IsOptional() @IsInt() @Min(0) saves?: number;
  @IsOptional() @IsInt() @Min(0) clicks?: number;
}

class OutcomeDto {
  /** The post being measured. The same content elsewhere is a different post. */
  @IsString() @Length(1, 64) publicationId: string;
  @IsOptional() @IsEnum(OutcomeWindow) window?: OutcomeWindow;
  @ValidateNested() @Type(() => MetricsDto) metrics: MetricsDto;
}

class FeatureDto {
  @IsStrictBoolean() featured: boolean;
}

class AICaptionPromptDto {
  @IsString() @Length(1, 1000) prompt: string;
  @IsString() @Length(1, 50) tone: string;
  @IsString() @Length(1, 50) platform: string;
}

class UploadDocumentDto {
  @IsString() name: string;
  @IsString() type: string;
}


/**
 * The verified work record.
 *
 * Content is created by the approval transition and never by a request — there
 * is deliberately no POST for it. What a party can add afterwards is where it
 * went, what rights were granted, and how it did.
 *
 * `source` and `verificationMethod` are always derived from who is asking,
 * never accepted from the body: a caller must not be able to label their own
 * figure as API-verified.
 */
@ApiTags('content')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class ContentController {
  constructor(
    private content: ContentService,
    private aiCaptionService: AICaptionGeneratorService,
  ) {}

  @Post('ai/captions')
  async generateAiCaptions(@Body() body: AICaptionPromptDto) {
    return this.aiCaptionService.generateCaptions(body);
  }

  @Get('campaigns/:campaignId/content')
  @ApiOperation({ summary: 'Everything produced on a campaign' })
  forCampaign(@Param('campaignId') campaignId: string, @Req() req: any) {
    return this.content.forCampaign(campaignId, req.user.id);
  }


  @Post('content/:id/publications')
  @ApiOperation({
    summary: 'Record where this went live',
    description:
      'Reported, not verified — and it starts the licence clock, because a term is thirty days of the post being live, not thirty days from signing.',
  })
  addPublication(@Param('id') id: string, @Req() req: any, @Body() body: PublicationDto) {
    return this.content.addPublication(id, req.user.id, body);
  }

  @Post('content/:id/licences')
  @ApiOperation({ summary: 'What the brand may do with this, and until when' })
  addLicence(@Param('id') id: string, @Req() req: any, @Body() body: LicenceDto) {
    return this.content.addLicence(id, req.user.id, body);
  }

  @Post('licences/:id/renew')
  @ApiOperation({ summary: 'Extend a term with a new licence; the old one is untouched' })
  renew(@Param('id') id: string, @Req() req: any, @Body() body: RenewDto) {
    return this.content.renewLicence(id, req.user.id, body.durationDays);
  }

  @Post('content/:id/outcomes')
  @ApiOperation({
    summary: 'A performance snapshot, with its source recorded',
    description: 'Snapshots are never overwritten. A correction is another snapshot.',
  })
  recordOutcome(@Param('id') id: string, @Req() req: any, @Body() body: OutcomeDto) {
    return this.content.recordOutcome(id, req.user.id, body);
  }

  @Put('content/:id/featured')
  @ApiOperation({ summary: 'The creator chooses what appears on their public card' })
  setFeatured(@Param('id') id: string, @Req() req: any, @Body() body: FeatureDto) {
    return this.content.setFeatured(id, req.user.id, body.featured);
  }

  @Get('content/library')
  @ApiOperation({ summary: 'Library of content assets' })
  async getLibrary(@Req() req: any) {
    return this.content.getLibrary(req.user.id);
  }

  @Get('content/performance')
  @ApiOperation({ summary: 'Content performance metrics' })
  async getPerformance(@Req() req: any) {
    return this.content.getPerformance(req.user.id);
  }

  @Get('content/reviews')
  @ApiOperation({ summary: 'Content pending review' })
  async getReviews(@Req() req: any) {
    return this.content.getReviews(req.user.id);
  }

  @Get('content/schedule')
  @ApiOperation({ summary: 'Scheduled content calendar' })
  async getSchedule(@Req() req: any) {
    return this.content.getSchedule(req.user.id);
  }

  @Get('content/documents')
  @ApiOperation({ summary: 'Legal and campaign documents' })
  async getDocuments(@Req() req: any) {
    return this.content.getDocuments(req.user.id);
  }

  @Post('content/documents')
  @ApiOperation({ summary: 'Upload a document' })
  async uploadDocument(@Req() req: any, @Body() body: UploadDocumentDto) {
    return this.content.uploadDocument(req.user.id, body.name, body.type);
  }

  @Get('content/files')
  @ApiOperation({ summary: 'Raw files and assets' })
  async getFiles(@Req() req: any) {
    return this.content.getFiles(req.user.id);
  }

  /**
   * Declared last on purpose.
   *
   * Nest matches routes in declaration order, so a parameterised path shadows
   * every literal one below it. With this above `content/library`,
   * `content/reviews` and `content/documents`, those words were being read as
   * an id — the request reached this handler, found no content with the id
   * "documents", and returned a 404 that looked like a missing route rather
   * than a shadowed one.
   */
  @Get('content/:id')
  findById(@Param('id') id: string, @Req() req: any) {
    return this.content.findById(id, req.user.id);
  }

}
