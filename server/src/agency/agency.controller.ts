import { BadRequestException, Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AgencyService } from './agency.service';

/**
 * Scoped to the organisation, not the person.
 *
 * These used to be scoped to `req.user.id`, which read plausibly and meant
 * nothing: the service ignored the argument and returned the same fabricated
 * figures to everyone. An agency is a group, so the organisation is the only
 * unit these questions have an answer for.
 */
@ApiTags('agency')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('agency')
export class AgencyController {
  constructor(private readonly agencyService: AgencyService) {}

  /**
   * Refuses rather than falling back to a personal view.
   *
   * Answering with the caller's own campaigns would put a number on a screen
   * labelled "agency", which is the failure this whole change is undoing.
   */
  private orgOf(req: any): string {
    if (!req.user.orgId) {
      throw new BadRequestException(
        'You do not belong to an organisation. Create one to use the agency views.',
      );
    }
    return req.user.orgId;
  }

  @Get('dashboard')
  @ApiOperation({ summary: "Totals across this organisation's campaigns" })
  getDashboard(@Req() req: any) {
    return this.agencyService.getDashboard(this.orgOf(req));
  }

  @Get('clients')
  @ApiOperation({ summary: 'The brands this organisation runs campaigns for' })
  getClients(@Req() req: any) {
    return this.agencyService.getClients(this.orgOf(req));
  }

  @Get('roster')
  @ApiOperation({ summary: 'The creators this organisation represents' })
  getRoster(@Req() req: any) {
    return this.agencyService.getRoster(this.orgOf(req));
  }

  @Get('billing')
  @ApiOperation({ summary: 'Invoices raised or received by members' })
  getBilling(@Req() req: any) {
    return this.agencyService.getBilling(this.orgOf(req));
  }
}
