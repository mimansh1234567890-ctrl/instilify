import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ACTIONS, AutomationDraft, AutomationsService, TRIGGERS } from './automations.service';

@ApiTags('automations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('automations')
export class AutomationsController {
  constructor(private automations: AutomationsService) {}

  /**
   * What a rule may listen for and do.
   *
   * Served rather than hard-coded in the client, so the two cannot drift into
   * offering something the server will refuse.
   */
  @Get('vocabulary')
  @ApiOperation({ summary: 'The triggers and actions a rule may use' })
  vocabulary() {
    return { triggers: TRIGGERS, actions: ACTIONS };
  }

  @Get()
  @ApiOperation({ summary: 'Your automations' })
  list(@Req() req: any) {
    return this.automations.list(req.user.id);
  }

  @Get(':id')
  list_one(@Req() req: any, @Param('id') id: string) {
    return this.automations.get(req.user.id, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a rule' })
  create(@Req() req: any, @Body() body: AutomationDraft) {
    return this.automations.create(req.user.id, body);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Change a rule, or turn it off' })
  update(@Req() req: any, @Param('id') id: string, @Body() body: Partial<AutomationDraft>) {
    return this.automations.update(req.user.id, id, body);
  }

  @Delete(':id')
  remove(@Req() req: any, @Param('id') id: string) {
    return this.automations.remove(req.user.id, id);
  }
}
