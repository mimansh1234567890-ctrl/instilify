import {
  BadRequestException, Body, Controller, ForbiddenException, Get, Patch, Post, Req, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, IsUrl, Length } from 'class-validator';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { UserRole } from '@prisma/client';
import { canManageMembers } from './org-roles';
import { OrganizationsService } from './organizations.service';

class CreateOrgDto {
  @IsString() @Length(2, 80) name!: string;
  @IsOptional() @IsString() @Length(1, 60) industry?: string;
  @IsOptional() @IsUrl() website?: string;
}

class UpdateOrgDto {
  @IsOptional() @IsString() @Length(2, 80) name?: string;
  @IsOptional() @IsString() @Length(1, 60) industry?: string;
  @IsOptional() @IsUrl() website?: string;
  @IsOptional() @IsString() @Length(1, 30) size?: string;
}

/**
 * The organisation an agency or brand team works inside.
 *
 * Open to BRAND as well as AGENCY, matching TeamsController: a brand with two
 * people is the same shape as a small agency, and the product makes no other
 * distinction between them. Creators are excluded because the gate has to agree
 * with the one on team management — otherwise somebody creates an organisation
 * and then cannot administer it.
 */
@ApiTags('organizations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.BRAND, UserRole.AGENCY)
@Controller('organizations')
export class OrganizationsController {
  constructor(private orgs: OrganizationsService) {}

  @Post()
  @ApiOperation({
    summary: 'Create an organisation',
    description: 'You become its owner. Refused if you already belong to one.',
  })
  create(@Req() req: any, @Body() body: CreateOrgDto) {
    return this.orgs.create(req.user.id, body);
  }

  @Get('current')
  @ApiOperation({ summary: 'The organisation you belong to, and your role in it' })
  current(@Req() req: any) {
    if (!req.user.orgId) throw new BadRequestException('You do not belong to an organisation');
    return this.orgs.current(req.user.id, req.user.orgId);
  }

  @Patch('current')
  @ApiOperation({ summary: "Change the organisation's details" })
  async update(@Req() req: any, @Body() body: UpdateOrgDto) {
    if (!req.user.orgId) throw new BadRequestException('You do not belong to an organisation');

    // Read rather than inferred from the account role: belonging to an
    // organisation says nothing about being allowed to rename it.
    const { yourRole } = await this.orgs.current(req.user.id, req.user.orgId);
    if (!yourRole || !canManageMembers(yourRole)) {
      throw new ForbiddenException('Your role does not allow you to change the organisation');
    }

    return this.orgs.update(req.user.orgId, body);
  }
}
