import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';
import { ERROR_REPORTER, type ErrorReporter } from '../observability/error-reporter.interface';

/**
 * Who did what, and when.
 *
 * The `AuditLog` model existed with nothing writing to it. That is worse than
 * having no audit trail, because the empty table reads like one.
 *
 * Two ways to write, and the choice matters:
 *
 *   - `recordIn(tx, …)` writes inside the caller's transaction, so the record
 *     and the change it describes either both happen or neither does. Use it
 *     for anything a party might later rely on — accepting a contract,
 *     resolving a dispute, moving money.
 *   - `record(…)` is best-effort and never throws into the caller. Use it for
 *     things where losing the line is better than failing the operation, like
 *     a login.
 */
export type AuditEntry = {
  userId?: string | null;
  /** Dotted and past-tense: `contract.accepted`, not `acceptContract`. */
  action: string;
  resourceType: string;
  resourceId?: string;
  /** `{ before, after }` — enough to answer "what actually changed". */
  changes?: Prisma.InputJsonValue;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Prisma.InputJsonValue;
};

@Injectable()
export class AuditService {
  constructor(
    private prisma: PrismaService,
    @Inject(ERROR_REPORTER) private reporter: ErrorReporter,
  ) {}

  /** Atomic with the caller's change. Throws, deliberately, if it cannot write. */
  recordIn(tx: Prisma.TransactionClient, entry: AuditEntry) {
    return tx.auditLog.create({ data: this.toRow(entry) });
  }

  /**
   * Best-effort.
   *
   * Swallows its own failure so an unavailable audit table cannot take down
   * the feature being audited — but reports it, because an audit trail that
   * quietly stops recording is the failure mode that matters.
   */
  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.prisma.auditLog.create({ data: this.toRow(entry) });
    } catch (err) {
      this.reporter.captureException(err, {
        userId: entry.userId ?? undefined,
        extra: { audit: entry.action, resourceId: entry.resourceId },
      });
    }
  }

  /** Everything recorded against one record, newest first. */
  history(resourceType: string, resourceId: string, take = 100) {
    return this.prisma.auditLog.findMany({
      where: { resourceType, resourceId },
      orderBy: { createdAt: 'desc' },
      take,
      include: { user: { select: { id: true, name: true, handle: true } } },
    });
  }

  private toRow(entry: AuditEntry) {
    return {
      userId: entry.userId ?? null,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      changes: entry.changes ?? {},
      ipAddress: entry.ipAddress ?? null,
      // Truncated: a user agent is attacker-controlled and unbounded.
      userAgent: entry.userAgent?.slice(0, 500) ?? null,
      metadata: entry.metadata ?? {},
    };
  }
}
