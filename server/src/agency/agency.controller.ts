import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AgencyService } from './agency.service';

@ApiTags('agency')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('agency')
export class AgencyController {
  constructor(private readonly agencyService: AgencyService) {}

  @Get('dashboard')
  @ApiOperation({ summary: 'Get aggregate dashboard metrics for agency' })
  getDashboard(@Req() req: any) {
    return this.agencyService.getDashboard(req.user.id);
  }

  @Get('clients')
  @ApiOperation({ summary: 'Get list of brand clients' })
  getClients(@Req() req: any) {
    return this.agencyService.getClients(req.user.id);
  }

  @Get('roster')
  @ApiOperation({ summary: 'Get managed creator roster' })
  getRoster(@Req() req: any) {
    return this.agencyService.getRoster(req.user.id);
  }

  @Get('billing')
  @ApiOperation({ summary: 'Get consolidated billing and invoices' })
  getBilling(@Req() req: any) {
    return this.agencyService.getBilling(req.user.id);
  }
}
