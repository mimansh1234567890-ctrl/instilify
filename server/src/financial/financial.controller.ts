import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { FinancialService } from './financial.service';

@ApiTags('financial centre')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('financial')
export class FinancialController {
  constructor(private financial: FinancialService) {}

  @Get()
  @ApiOperation({
    summary: 'Everything about your money, in one place',
    description:
      'A read model over the ledger — it owns no financial state of its own. Shape depends on your role.',
  })
  overview(@Req() req: any) {
    return this.financial.overview(req.user.id);
  }
}
