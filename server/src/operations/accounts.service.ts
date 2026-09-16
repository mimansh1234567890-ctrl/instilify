import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { NotificationType, Prisma, UserRole } from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../common/prisma.service';
import { clampTake } from '../common/pagination';

/**
 * Staff actions on an account, and platform-wide announcements.
 *
 * Everything here writes something a person will feel, so every method records
 * why. The reason is not decoration: the question six months later is never
 * "what happened" — the audit row answers that — it is "why did someone do
 * this", and nobody remembers.
 */
@Injectable()
export class AccountsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  /** Never send a password hash or a two-factor secret to an admin screen. */
  private readonly card = {
    id: true,
    name: true,
    handle: true,
    email: true,
    role: true,
    verified: true,
    verifiedAt: true,
    suspendedAt: true,
    suspendedReason: true,
    deletedAt: true,
    createdAt: true,
  } satisfies Prisma.UserSelect;

  async search(query: string | undefined, role: string | undefined, take = 30) {
    const q = (query ?? '').trim();
    const where: Prisma.UserWhereInput = {
      ...(q
        ? {
            OR: [
              { email: { contains: q, mode: 'insensitive' as const } },
              { name: { contains: q, mode: 'insensitive' as const } },
              { handle: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
      ...(role && role in UserRole ? { role: role as UserRole } : {}),
    };

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: this.card,
        orderBy: { createdAt: 'desc' },
        take: clampTake(take),
      }),
      this.prisma.user.count({ where }),
    ]);

    // `total` separately so the screen can say "30 of 151" rather than implying
    // the page is the whole platform.
    return { users, total, showing: users.length };
  }

  /**
   * Suspension takes effect on the next request, not on the next token.
   *
   * `jwt.strategy.ts` re-reads the user every time, so writing this row is the
   * whole of the enforcement. Nothing here needs to revoke a session.
   */
  async suspend(id: string, staffId: string, reason: string) {
    if (id === staffId) {
      // Not a safety rail against malice — staff can suspend each other. It
      // stops the specific accident of locking yourself out mid-incident.
      throw new BadRequestException('You cannot suspend your own account.');
    }

    const user = await this.prisma.user.findUnique({ where: { id }, select: this.card });
    if (!user || user.deletedAt) throw new NotFoundException('No such account.');
    if (user.suspendedAt) throw new BadRequestException('That account is already suspended.');

    const updated = await this.prisma.user.update({
      where: { id },
      data: { suspendedAt: new Date(), suspendedReason: reason, suspendedBy: staffId },
      select: this.card,
    });

    await this.audit.record({
      userId: staffId,
      action: 'ops.account_suspended',
      resourceType: 'user',
      resourceId: id,
      // The reason, not the account's contents: an audit log is not a place to
      // copy somebody's details.
      metadata: { reason, role: user.role },
    });

    return updated;
  }

  async unsuspend(id: string, staffId: string, reason: string) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: this.card });
    if (!user) throw new NotFoundException('No such account.');
    if (!user.suspendedAt) throw new BadRequestException('That account is not suspended.');

    const updated = await this.prisma.user.update({
      where: { id },
      data: { suspendedAt: null, suspendedReason: null, suspendedBy: null },
      select: this.card,
    });

    await this.audit.record({
      userId: staffId,
      action: 'ops.account_unsuspended',
      resourceType: 'user',
      resourceId: id,
      metadata: { reason, suspendedFor: user.suspendedReason ?? '' },
    });

    return updated;
  }

  /**
   * Verification says a human checked something. It does not say what.
   *
   * Recording who and when is the least that makes the badge mean anything —
   * a mark with no trace behind it is a claim the platform cannot stand behind
   * when somebody asks.
   */
  async setVerified(id: string, staffId: string, verified: boolean, reason: string) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: this.card });
    if (!user || user.deletedAt) throw new NotFoundException('No such account.');
    if (user.verified === verified) {
      throw new BadRequestException(verified ? 'Already verified.' : 'Not verified.');
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        verified,
        verifiedAt: verified ? new Date() : null,
        verifiedBy: verified ? staffId : null,
      },
      select: this.card,
    });

    await this.audit.record({
      userId: staffId,
      action: verified ? 'ops.account_verified' : 'ops.account_unverified',
      resourceType: 'user',
      resourceId: id,
      metadata: { reason, role: user.role },
    });

    return updated;
  }

  /**
   * An announcement to everyone, written as ordinary notifications.
   *
   * Deliberately not a new "broadcast" concept. A row per recipient means it
   * appears in the notification list people already read, counts toward the
   * badge they already see, and can be marked read one at a time — none of
   * which a separate banner model would get for free.
   *
   * Suspended and deleted accounts are skipped: neither can sign in to read it.
   */
  async announce(
    staffId: string,
    { title, body, role }: { title: string; body: string; role?: string },
  ) {
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      suspendedAt: null,
      ...(role && role in UserRole ? { role: role as UserRole } : {}),
    };

    const recipients = await this.prisma.user.findMany({ where, select: { id: true } });
    if (recipients.length === 0) {
      throw new BadRequestException('That would reach nobody.');
    }

    const created = await this.prisma.notification.createMany({
      data: recipients.map((r) => ({
        userId: r.id,
        type: NotificationType.SYSTEM,
        title,
        body,
        data: { announcement: true, by: staffId },
      })),
    });

    await this.audit.record({
      userId: staffId,
      action: 'ops.announcement_sent',
      resourceType: 'notification',
      resourceId: 'broadcast',
      metadata: { title, recipients: created.count, role: role ?? 'everyone' },
    });

    return { sent: created.count, title };
  }
}
