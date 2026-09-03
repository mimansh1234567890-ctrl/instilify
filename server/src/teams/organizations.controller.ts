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
 * The organisation a brand team works inside.
 *
 * ── Why AGENCY is no longer listed here ────────────────────────────────
 *
 * It used to read `@Roles(UserRole.BRAND, UserRole.AGENCY)`, on the reasoning
 * that a brand with two people is the same shape as a small agency. That is
 * true of *teams* and false of agencies, and the difference matters: an agency
 * represents creators. Its counterparty is the creator, not the brand, and its
 * revenue is a share of what the creator earns. Granting it the brand's powers
 * describes the opposite business.
 *
 * `Representation` in the schema already encodes the real one — principal,
 * agent, scoped powers, the principal's consent, a term, and a revocation. That
 * is the model to build when agencies are built. Until then AGENCY grants
 * nothing anywhere, which is the honest state: nobody can hold the role
 * (`REGISTERABLE_ROLES` omits it and no endpoint writes `User.role`), so this
 * removes no access from anybody. What it removes is the trap — the day the
 * role becomes registerable, ten routes would have silently handed every agency
 * a brand's authority over campaigns, teams, budgets and payouts.
 *
 * Creators are excluded because the gate has to agree with the one on team
 * management — otherwise somebody creates an organisation and then cannot
 * administer it.
 */
@ApiTags('organizations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.BRAND)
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
