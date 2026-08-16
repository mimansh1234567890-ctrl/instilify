import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Length, Min } from 'class-validator';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { CancellationsService } from './cancellations.service';

/** Actor context, exactly as contracts and disputes record it. */
const actor = (req: any) => ({
  ipAddress: req.ip ?? null,
  userAgent: req.headers?.['user-agent'] ?? null,
});

class ProposeDto {
  @IsString() @Length(3, 1000) reason: string;
  /**
   * Optional, and checked rather than used.
   *
   * The split follows from what has already been released, which is a fact
   * neither party asserts. Sending a figure that disagrees is refused rather
   * than normalised, because a client that has drifted should be told.
   */
  @IsOptional() @IsInt() @Min(0) proposedRelease?: number;
  @IsOptional() @IsInt() @Min(0) proposedRefund?: number;
}

/**
 * Ending a funded deal by agreement.
 *
 * There is deliberately no `execute` route. Acceptance *is* execution: a
 * separate step would be a window in which the terms could change between what
 * was agreed and what was paid.
 */
@ApiTags('cancellations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class CancellationsController {
  constructor(private cancellations: CancellationsService) {}

  @Get('escrows/:escrowId/cancellations')
  forEscrow(@Param('escrowId') escrowId: string, @Req() req: any) {
    return this.cancellations.forEscrow(escrowId, req.user.id);
  }

  @Post('escrows/:escrowId/cancellations')
  @ApiOperation({
    summary: 'Propose ending this deal',
    description: 'Moves no money. Both parties must agree; one party alone is a dispute.',
  })
  propose(@Param('escrowId') escrowId: string, @Req() req: any, @Body() body: ProposeDto) {
    return this.cancellations.propose(escrowId, req.user.id, body, actor(req));
  }

  @Post('cancellations/:id/accept')
  @ApiOperation({
    summary: 'Agree, and settle the deal',
    description:
      'The refund is requested from the provider and posted to the ledger only when the provider confirms it.',
  })
  accept(@Param('id') id: string, @Req() req: any) {
    return this.cancellations.accept(id, req.user.id, actor(req));
  }

  @Post('cancellations/:id/reject')
  reject(@Param('id') id: string, @Req() req: any) {
    return this.cancellations.reject(id, req.user.id, actor(req));
  }

  @Post('cancellations/:id/withdraw')
  withdraw(@Param('id') id: string, @Req() req: any) {
    return this.cancellations.withdraw(id, req.user.id, actor(req));
  }
}
