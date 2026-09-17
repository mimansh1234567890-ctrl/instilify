import {
  Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, Length, Min, Max } from 'class-validator';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CrmService } from './crm.service';

// ── DTOs ────────────────────────────────────────────────────────────────

class CreateContactDto {
  @IsString() @Length(1, 200) name!: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() company?: string;
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() source?: string;
  @IsOptional() @IsString() stage?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) tags?: string[];
  @IsOptional() @IsString() @Length(0, 5000) notes?: string;
}

class UpdateContactDto {
  @IsOptional() @IsString() @Length(1, 200) name?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() company?: string;
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() stage?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) tags?: string[];
  @IsOptional() @IsString() @Length(0, 5000) notes?: string;
}

class CreateDealDto {
  @IsString() @Length(1, 200) title!: string;
  @IsOptional() @IsString() contactId?: string;
  @IsOptional() @IsString() campaignId?: string;
  /*
   * `@IsInt`, not `@IsNumber`, on all three — each of these is written to a
   * column that cannot hold a fraction, and each reached that column without
   * anything checking.
   *
   *   - `value` is `BigInt` paise and goes through `BigInt()`, which raises a
   *     RangeError on a fraction: a deal worth 1.5 answered 500.
   *   - `probability` is an `Int`; 50.5 reached Prisma and was rejected there.
   *   - `closeDate` was any string at all, so `new Date('garbage')` produced an
   *     invalid Date, which Prisma also rejects rather than ignores.
   *
   * `@Min(0)` on the value because a deal worth less than nothing is not a
   * deal, and nothing downstream subtracts.
   */
  @IsOptional() @IsInt() @Min(0) value?: number;
  @IsOptional() @IsString() stage?: string;
  @IsOptional() @IsString() pipeline?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100) probability?: number;
  @IsOptional() @IsDateString() closeDate?: string;
}

class UpdateDealDto {
  @IsOptional() @IsString() @Length(1, 200) title?: string;
  @IsOptional() @IsInt() @Min(0) value?: number;
  @IsOptional() @IsString() stage?: string;
  @IsOptional() @IsString() pipeline?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100) probability?: number;
  @IsOptional() @IsDateString() closeDate?: string;
  @IsOptional() @IsString() lostReason?: string;
}

class CreateActivityDto {
  @IsString() @IsIn(['note', 'email', 'call', 'meeting', 'task']) type!: string;
  @IsString() @Length(1, 200) title!: string;
  @IsOptional() @IsString() @Length(0, 5000) description?: string;
  @IsOptional() @IsString() contactId?: string;
  @IsOptional() @IsString() dealId?: string;
  @IsOptional() @IsString() dueDate?: string;
}

// ── Controller ──────────────────────────────────────────────────────────

@ApiTags('crm')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('crm')
export class CrmContactsController {
  constructor(private crm: CrmService) {}

  // ── Contacts ──

  @Get('contacts')
  @ApiOperation({ summary: 'List CRM contacts' })
  listContacts(
    @Req() req: any,
    @Query('search') search?: string,
    @Query('stage') stage?: string,
    @Query('tag') tag?: string,
    @Query('source') source?: string,
    @Query('cursor') cursor?: string,
    @Query('take') take?: number,
  ) {
    return this.crm.listContacts(req.user.id, req.user.orgId ?? null, { search, stage, tag, source, cursor, take });
  }

  @Get('contacts/:id')
  @ApiOperation({ summary: 'Get contact with deals and activities' })
  getContact(@Req() req: any, @Param('id') id: string) {
    return this.crm.getContact(req.user.id, id);
  }

  @Post('contacts')
  @ApiOperation({ summary: 'Create a new contact' })
  createContact(@Req() req: any, @Body() body: CreateContactDto) {
    return this.crm.createContact(req.user.id, req.user.orgId ?? null, body);
  }

  @Put('contacts/:id')
  @ApiOperation({ summary: 'Update a contact' })
  updateContact(@Req() req: any, @Param('id') id: string, @Body() body: UpdateContactDto) {
    return this.crm.updateContact(req.user.id, id, body);
  }

  @Delete('contacts/:id')
  @ApiOperation({ summary: 'Soft-delete a contact' })
  deleteContact(@Req() req: any, @Param('id') id: string) {
    return this.crm.deleteContact(req.user.id, id);
  }

  // ── Deals ──

  @Get('deals')
  @ApiOperation({ summary: 'List CRM deals' })
  listDeals(
    @Req() req: any,
    @Query('stage') stage?: string,
    @Query('pipeline') pipeline?: string,
    @Query('contactId') contactId?: string,
    @Query('cursor') cursor?: string,
    @Query('take') take?: number,
  ) {
    return this.crm.listDeals(req.user.id, req.user.orgId ?? null, { stage, pipeline, contactId, cursor, take });
  }

  @Get('deals/:id')
  @ApiOperation({ summary: 'Get deal details' })
  getDeal(@Req() req: any, @Param('id') id: string) {
    return this.crm.getDeal(req.user.id, id);
  }

  @Post('deals')
  @ApiOperation({ summary: 'Create a deal' })
  createDeal(@Req() req: any, @Body() body: CreateDealDto) {
    return this.crm.createDeal(req.user.id, req.user.orgId ?? null, body);
  }

  @Put('deals/:id')
  @ApiOperation({ summary: 'Update a deal' })
  updateDeal(@Req() req: any, @Param('id') id: string, @Body() body: UpdateDealDto) {
    return this.crm.updateDeal(req.user.id, id, body);
  }

  // ── Activities ──

  @Get('activities')
  @ApiOperation({ summary: 'List CRM activities' })
  listActivities(
    @Req() req: any,
    @Query('contactId') contactId?: string,
    @Query('dealId') dealId?: string,
    @Query('type') type?: string,
  ) {
    return this.crm.listActivities(req.user.id, { contactId, dealId, type });
  }

  @Post('activities')
  @ApiOperation({ summary: 'Create an activity (note, call, task, etc.)' })
  createActivity(@Req() req: any, @Body() body: CreateActivityDto) {
    return this.crm.createActivity(req.user.id, body);
  }

  @Patch('activities/:id/complete')
  @ApiOperation({ summary: 'Mark an activity as complete' })
  completeActivity(@Req() req: any, @Param('id') id: string) {
    return this.crm.completeActivity(req.user.id, id);
  }

  // ── Tags & Segments ──

  @Get('tags')
  @ApiOperation({ summary: 'Get all tags and stage segments with counts' })
  getTagsAndSegments(@Req() req: any) {
    return this.crm.getTagsAndSegments(req.user.id);
  }

  // ── Follow-up Queue ──

  @Get('follow-ups')
  @ApiOperation({ summary: 'Overdue tasks and stale contacts needing follow-up' })
  getFollowUps(@Req() req: any) {
    return this.crm.getFollowUpQueue(req.user.id);
  }

  // ── Outreach Templates ──

  @Get('templates')
  @ApiOperation({ summary: 'Get outreach message templates' })
  getTemplates() {
    return this.crm.getOutreachTemplates();
  }
}
