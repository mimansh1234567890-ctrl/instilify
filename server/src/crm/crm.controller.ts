import { Body, Controller, Delete, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { IsArray, IsOptional, IsString, Length } from 'class-validator';
import type { Request } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { SavedCreatorsService } from './saved-creators.service';

class SaveCreatorDto {
  @IsOptional() @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) tags?: string[];
}

function actor(req: Request) {
  return {
    ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() ?? req.ip ?? null,
    userAgent: (req.headers['user-agent'] as string) ?? null,
  };
}

/** The brand's own list of creators worth working with again. */
@ApiTags('saved creators')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.BRAND)
@Controller('saved-creators')
export class CrmController {
  constructor(private saved: SavedCreatorsService) {}

  @Get()
  @ApiOperation({ summary: 'Creators this brand has saved, with what they did together' })
  list(
    @Req() req: any,
    @Query('tag') tag?: string,
    @Query('cursor') cursor?: string,
    @Query('take') take?: number,
  ) {
    return this.saved.list(req.user.id, tag, cursor, take);
  }

  @Post(':creatorId')
  @ApiOperation({
    summary: 'Save a creator',
    description: 'Idempotent — saving twice updates the note rather than duplicating the row.',
  })
  save(@Param('creatorId') creatorId: string, @Req() req: any, @Body() body: SaveCreatorDto) {
    return this.saved.save(req.user.id, creatorId, body, actor(req));
  }

  @Delete(':creatorId')
  @ApiOperation({ summary: 'Remove a saved creator' })
  remove(@Param('creatorId') creatorId: string, @Req() req: any) {
    return this.saved.remove(req.user.id, creatorId, actor(req));
  }

  @Get(':creatorId/rebook')
  @ApiOperation({
    summary: 'What you did together last time',
    description:
      'Previous terms are returned for reference only. Rebooking opens a fresh negotiation; nothing is reapplied automatically.',
  })
  rebook(@Param('creatorId') creatorId: string, @Req() req: any) {
    return this.saved.rebookContext(req.user.id, creatorId);
  }
}
