import { BadRequestException, Body, Controller, Delete, Get, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsIn, IsString } from 'class-validator';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TeamsService } from './teams.service';

import { Roles } from '../auth/roles.decorator';
import { UserRole } from '@prisma/client';
import { RolesGuard } from '../auth/roles.guard';

class InviteMemberDto {
  @IsEmail() email!: string;
  @IsString() @IsIn(['owner', 'admin', 'manager', 'member', 'viewer']) role!: string;
}

class UpdateRoleDto {
  @IsString() @IsIn(['owner', 'admin', 'manager', 'member', 'viewer']) role!: string;
}

/**
 * AGENCY is deliberately absent — see the note on `OrganizationsController`,
 * whose gate this one has to agree with.
 */
@ApiTags('teams')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.BRAND)
@Controller('teams')
export class TeamsController {
  constructor(private teams: TeamsService) {}

  @Get()
  @ApiOperation({ summary: 'List organization members' })
  list(@Req() req: any) {
    if (!req.user.orgId) throw new BadRequestException('Organization required');
    return this.teams.listMembers(req.user.orgId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a specific organization member' })
  get(@Req() req: any, @Param('id') id: string) {
    if (!req.user.orgId) throw new BadRequestException('Organization required');
    return this.teams.getMember(req.user.orgId, id);
  }

  @Post('invite')
  @ApiOperation({ summary: 'Invite a user to the organization' })
  invite(@Req() req: any, @Body() body: InviteMemberDto) {
    if (!req.user.orgId) throw new BadRequestException('Organization required');
    return this.teams.inviteMember(req.user.orgId, body.email, body.role, req.user.id);
  }

  @Put(':id/role')
  @ApiOperation({ summary: 'Update a member\'s role' })
  updateRole(@Req() req: any, @Param('id') id: string, @Body() body: UpdateRoleDto) {
    if (!req.user.orgId) throw new BadRequestException('Organization required');
    return this.teams.updateRole(req.user.orgId, id, body.role, req.user.id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove a member from the organization' })
  remove(@Req() req: any, @Param('id') id: string) {
    if (!req.user.orgId) throw new BadRequestException('Organization required');
    return this.teams.removeMember(req.user.orgId, id, req.user.id);
  }
}
