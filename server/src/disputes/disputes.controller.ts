import { Body, Controller, Get, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { DisputeStatus, Prisma } from '@prisma/client';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Length, Min } from 'class-validator';
import type { Request, Response } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { sendDocument } from '../common/document-page';
import { DisputePackService } from './dispute-pack.service';
import { DisputesService } from './disputes.service';

/**
 * Proper DTOs so the global ValidationPipe can do its job. The previous
 * inline types were invisible to `class-validator` — status, reason and
 * amounts passed through unvalidated.
 */
class FileDisputeDto {
  @IsString() @IsNotEmpty() escrowId: string;
  @IsString() @Length(3, 2000) reason: string;
  @IsOptional() evidence?: Prisma.InputJsonValue;
}

class TransitionDisputeDto {
  @IsEnum(DisputeStatus) status: DisputeStatus;
}

class ResolveDisputeDto {
  /** Paise returned to the brand. Refunded through the payment provider. */
  @IsInt() @Min(0) amountBrand: number;
  /** Paise credited to the creator's available balance. */
  @IsInt() @Min(0) amountCreator: number;
  @IsString() @Length(3, 2000) resolution: string;
}

function actor(req: Request) {
  return {
    ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() ?? req.ip ?? null,
    userAgent: (req.headers['user-agent'] as string) ?? null,
  };
}

/** The caller, as the service wants it. Role decides staff powers. */
function caller(req: any) {
  return { id: req.user.id, role: req.user.role };
}

@ApiTags('disputes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('disputes')
export class DisputesController {
  constructor(
    private disputes: DisputesService,
    private packs: DisputePackService,
  ) {}

  /**
   * A link either party can hand to an arbitrator.
   *
   * Both sides may ask. A pack only the filer could produce would be a document
   * the other side had no way to put in front of anybody, which is the
   * imbalance this exists to remove.
   */
  @Post(':id/pack')
  @ApiOperation({
    summary: 'A shareable link to the whole record of this deal',
    description:
      'Signed and time-limited, so it can be forwarded to somebody with no Instilify account. It states the record and takes no side.',
  })
  packLink(@Param('id') id: string, @Req() req: any) {
    return this.packs.linkFor(id, req.user.id);
  }

  @Get()
  findAll(
    @Req() req: any,
    @Query('status') status?: DisputeStatus,
    @Query('cursor') cursor?: string,
    @Query('take') take?: number,
  ) {
    return this.disputes.findAll(caller(req), status, cursor, take);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Req() req: any) {
    return this.disputes.findById(id, caller(req));
  }

  @Get(':id/history')
  history(@Param('id') id: string, @Req() req: any) {
    return this.disputes.history(id, caller(req));
  }

  @Post()
  @ApiOperation({ summary: 'Dispute an escrow you are party to. This holds it shut.' })
  file(@Req() req: any, @Body() body: FileDisputeDto) {
    return this.disputes.file(req.user.id, body, actor(req));
  }

  // Review, escalation and withdrawal. No role decorator: who may do what
  // depends on the target state and on who filed it, so the service decides
  // rather than the route.
  @Post(':id/status')
  @ApiOperation({ summary: 'Review, escalate, or withdraw' })
  transition(@Param('id') id: string, @Req() req: any, @Body() body: TransitionDisputeDto) {
    return this.disputes.transition(id, caller(req), body.status, actor(req));
  }

  @Post(':id/resolve')
  @ApiOperation({
    summary: 'Staff award the escrowed money',
    description:
      'The award must add up to exactly what is still held. The creator share is credited immediately; the brand share is refunded through the payment provider and lands when the provider confirms it.',
  })
  resolve(@Param('id') id: string, @Req() req: any, @Body() body: ResolveDisputeDto) {
    return this.disputes.resolve(id, caller(req), body, actor(req));
  }
}

/**
 * The pack itself, opened by whoever was sent the link.
 *
 * A separate controller because it must not carry the class-level guard above:
 * the reader is an arbitrator, a lawyer or a mutual acquaintance with no
 * Instilify account, and requiring one would defeat the document. The signature
 * is what authorises it, and it expires.
 */
@ApiTags('disputes')
@Controller()
export class DisputePackController {
  constructor(private packs: DisputePackService) {}

  @Get('disputes/:id/pack')
  @ApiExcludeEndpoint()
  async pack(
    @Param('id') id: string,
    @Query('expires') expires: string,
    @Query('signature') signature: string,
    @Res() res: Response,
  ) {
    const html = await this.packs.render(id, expires, signature);
    // Never cached: the record changes as the dispute does, and a shared cache
    // would keep serving a version of it that has moved on.
    res.set('Cache-Control', 'no-store');
    sendDocument(res, html);
  }
}
