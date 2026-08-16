import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TrustService } from './trust.service';

/**
 * The other half of trust.
 *
 * A creator deciding whether to lock up two weeks of their life had a campaign
 * title to go on. This is the brand's record, built from what the system wrote
 * while money moved.
 *
 * Behind auth rather than fully public: the profile carries deal counts and
 * payment behaviour, which is exactly what a competitor would scrape. A signed-
 * in creator considering an offer is the audience.
 */
@ApiTags('trust')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class TrustController {
  constructor(private trust: TrustService) {}

  @Get('brands/:id/trust')
  @ApiOperation({
    summary: "A brand's record, from settled deals",
    description:
      'Every figure is derived from records written while money moved. Metrics below their sample threshold report that they are not known rather than defaulting to a favourable value.',
  })
  brandProfile(@Param('id') id: string) {
    return this.trust.brandProfile(id);
  }
}
