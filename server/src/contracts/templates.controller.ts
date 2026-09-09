import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ContractTemplatesService, TemplateDraft, TemplateVariable } from './templates.service';

/**
 * Templates are a brand-side tool.
 *
 * A creator never drafts the agreement — the contracts service takes the brand
 * from the session for exactly that reason — so there is nothing here for them
 * to reach, and the role guard says so rather than leaving it to a 404 later.
 *
 * **BRAND only, and deliberately not AGENCY.** The first version of this file
 * read `@Roles(UserRole.BRAND, UserRole.AGENCY)`, copied from the shape of
 * other brand routes, and `agency-grants-nothing.spec.ts` failed it — which is
 * exactly what that test exists for. An agency represents *creators*: its
 * counterparty is the creator and its revenue is a share of what the creator
 * earns, so handing it a brand's authority makes it the payer in a deal it is
 * supposed to be paid from. When agencies are built they reach brand-side
 * things through `Representation`, not through a role.
 */
@ApiTags('contracts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.BRAND)
@Controller('contracts/templates')
export class ContractTemplatesController {
  constructor(private templates: ContractTemplatesService) {}

  @Get()
  @ApiOperation({ summary: 'Your organisation’s templates, plus the platform defaults' })
  async list(@Req() req: any) {
    return this.templates.list(req.user.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One template, with the placeholders its body actually uses' })
  async get(@Req() req: any, @Param('id') id: string) {
    return this.templates.get(req.user.id, id);
  }

  @Post()
  @ApiOperation({ summary: 'Save a set of terms to reuse' })
  async create(@Req() req: any, @Body() body: TemplateDraft) {
    return this.templates.create(req.user.id, body);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Change a template your organisation owns' })
  async update(@Req() req: any, @Param('id') id: string, @Body() body: Partial<TemplateDraft>) {
    return this.templates.update(req.user.id, id, body);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove a template. Contracts drafted from it are untouched.' })
  async remove(@Req() req: any, @Param('id') id: string) {
    return this.templates.remove(req.user.id, id);
  }

  @Post(':id/render')
  @ApiOperation({ summary: 'Fill the placeholders in and get the contract body back' })
  async render(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: { values?: Record<string, string | number> },
  ) {
    return this.templates.render(req.user.id, id, body?.values ?? {});
  }
}

export type { TemplateVariable };
