import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { PrismaService } from '../common/prisma.service';
import { clampTake } from '../common/pagination';

@ApiTags('audit-logs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('audit-logs')
export class AuditController {
  constructor(private prisma: PrismaService) {}

  @Get()
  @ApiOperation({
    summary: 'What you did on this account, newest first',
    description:
      'Scoped to the caller as the actor. Cursor-paginated; pass the last id as `cursor`.',
  })
  async getAuditLogs(
    @Req() req: any,
    @Query('cursor') cursor?: string,
    @Query('take') take?: number,
  ) {
    /**
     * This returned a hardcoded `{ logs: [] }` while AuditService wrote to the
     * table from sixty-three places and the model carried
     * `@@index([userId, createdAt(sort: Desc)])` — an index that exists for
     * exactly this query and had no reader.
     *
     * Scoped to `userId`, which is the *actor*. A brand approving a milestone
     * writes a row against the brand, so it belongs in the brand's timeline and
     * not the creator's; anything wider would put one account's actions in
     * another's history. There is deliberately no way to ask for someone else's.
     *
     * `changes` is returned because it is what makes the entry mean anything —
     * a status moving from SUBMITTED to APPROVED — and because every row here
     * is the caller's own action on their own resource. `ipAddress` and
     * `userAgent` are not: they are recorded for forensics, not for display.
     */
    const limit = clampTake(take);
    const rows = await this.prisma.auditLog.findMany({
      where: { userId: req.user.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      select: {
        id: true,
        action: true,
        resourceType: true,
        resourceId: true,
        changes: true,
        createdAt: true,
      },
    });

    // One extra was fetched purely to answer "is there another page".
    const hasMore = rows.length > limit;
    const logs = hasMore ? rows.slice(0, limit) : rows;

    return { logs, nextCursor: hasMore ? logs[logs.length - 1].id : null };
  }
}
