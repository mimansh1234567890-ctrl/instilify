import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ReportReason, ReportStatus } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';
import { ESCROW_HOLDS_MONEY, mayBlock, mayReport, urgencyOf } from './block-rules';

/**
 * The statuses a staff member may move a report to.
 *
 * `OPEN` is absent on purpose: a report that has been picked up cannot be put
 * back to untouched, because the queue would then lose the fact that somebody
 * has already read it.
 */
export type ReportDecision = Extract<
  ReportStatus,
  'UPHELD' | 'DISMISSED' | 'REVIEWING'
>;

/**
 * Reporting somebody, and refusing to hear from them.
 *
 * ── What was missing ───────────────────────────────────────────────────
 *
 * A marketplace where strangers message each other about money had no way to
 * report anyone and no way to stop a conversation. The only escalation was a
 * `Dispute`, which is tied to an escrow — so the person with no deal, and the
 * person being harassed before a deal exists, had nothing at all.
 *
 * Staff could already suspend an account (`/ops/accounts/:id/suspend`). There
 * was simply no way for a report to reach them.
 */
@Injectable()
export class SafetyService {
  constructor(private prisma: PrismaService) {}

  private async assertUserExists(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, deletedAt: true },
    });
    if (!user || user.deletedAt) throw new NotFoundException('User not found');
  }

  // ── Reporting ───────────────────────────────────────────────────────

  async report(
    reporterId: string,
    subjectId: string,
    input: { reason: ReportReason; detail: string; conversationId?: string; campaignId?: string },
  ) {
    await this.assertUserExists(subjectId);

    /**
     * Counted and created under a lock on this reporter-and-subject pair.
     *
     * "One open report at a time" was a read followed by a create with nothing
     * in between, so it only held against a caller who waited for the answer.
     * The rate limiter allows 120 requests a minute; sent together they all
     * counted zero open reports and all wrote one, which turns the control that
     * exists to stop report-flooding into the thing that enables it — against
     * one named victim, straight into the moderation queue.
     *
     * An advisory lock rather than a unique index, because the rows this would
     * have to deduplicate are moderation records, and a migration should not be
     * deciding which complaint to delete. `pg_advisory_xact_lock` is held to the
     * end of the transaction and needs no row to exist yet, which is the whole
     * problem with locking a row here. A hash collision between two unrelated
     * pairs costs a moment of serialisation and nothing else.
     */
    const report = await this.prisma.$transaction(async (tx) => {
      // `$executeRaw`, not `$queryRaw`: the function returns `void`, and Prisma
      // cannot deserialize a void column — the query itself throws.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`abuse:${reporterId}:${subjectId}`}))`;

      const openAlready = await tx.abuseReport.count({
        where: {
          reporterId,
          subjectId,
          status: { in: [ReportStatus.OPEN, ReportStatus.REVIEWING] },
        },
      });

      const verdict = mayReport(reporterId, subjectId, openAlready > 0);
      if (!verdict.allowed) throw new BadRequestException(verdict.reason);

      return tx.abuseReport.create({
        data: {
          reporterId,
          subjectId,
          reason: input.reason,
          detail: input.detail,
          conversationId: input.conversationId ?? null,
          campaignId: input.campaignId ?? null,
        },
        select: { id: true, reason: true, status: true, createdAt: true },
      });
    });

    /**
     * What the reporter is told, and what they are not.
     *
     * No confirmation that the person was suspended, no promise of an outcome,
     * and nothing about what staff decide — a reporter learning the verdict
     * would tell them which reports work, and a reporter learning nothing at
     * all files again. So: it arrived, it is queued, that is the whole answer.
     */
    return {
      ...report,
      acknowledgement:
        'Thank you. This has gone to our team. We do not share what we decide about another account, but we read every report.',
    };
  }

  /** What this person has reported, so they can see it was not swallowed. */
  async myReports(reporterId: string) {
    return this.prisma.abuseReport.findMany({
      where: { reporterId },
      select: {
        id: true,
        reason: true,
        status: true,
        createdAt: true,
        // Deliberately not `resolution` — that is staff's note to staff, and
        // it discusses a third party's account.
        subject: { select: { id: true, name: true, handle: true, avatarUrl: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  // ── Blocking ────────────────────────────────────────────────────────

  async block(blockerId: string, blockedId: string, reason: string) {
    await this.assertUserExists(blockedId);

    /**
     * Counted rather than assumed: the rule is about money actually held, not
     * about whether a deal exists. A settled escrow between two people is
     * history, and history should not stop somebody protecting themselves.
     */
    const liveEscrows = await this.prisma.escrow.count({
      where: {
        status: { in: [...ESCROW_HOLDS_MONEY] },
        OR: [
          { brandId: blockerId, creatorId: blockedId },
          { brandId: blockedId, creatorId: blockerId },
        ],
      },
    });

    const verdict = mayBlock(blockerId, blockedId, liveEscrows);
    if (!verdict.allowed) throw new BadRequestException(verdict.reason);

    // Blocking twice is the same block, so this is idempotent rather than an
    // error somebody has to handle.
    return this.prisma.userBlock.upsert({
      where: { blockerId_blockedId: { blockerId, blockedId } },
      create: { blockerId, blockedId, reason },
      update: { reason },
      select: { id: true, blockedId: true, createdAt: true },
    });
  }

  async unblock(blockerId: string, blockedId: string) {
    const removed = await this.prisma.userBlock.deleteMany({
      where: { blockerId, blockedId },
    });
    // Unblocking somebody who was never blocked is the state they asked for,
    // not a failure.
    return { unblocked: removed.count > 0 };
  }

  async myBlocks(blockerId: string) {
    return this.prisma.userBlock.findMany({
      where: { blockerId },
      select: {
        id: true,
        reason: true,
        createdAt: true,
        blocked: { select: { id: true, name: true, handle: true, avatarUrl: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Whether a block exists in either direction between two people.
   *
   * The one method other modules call. `ChatService` uses it on both opening a
   * conversation and sending a message — the second matters more, because a
   * conversation opened before the block still exists afterwards.
   */
  async blockExistsBetween(a: string, b: string): Promise<boolean> {
    const row = await this.prisma.userBlock.findFirst({
      where: {
        OR: [
          { blockerId: a, blockedId: b },
          { blockerId: b, blockedId: a },
        ],
      },
      select: { id: true },
    });
    return row !== null;
  }

  // ── Staff ───────────────────────────────────────────────────────────

  /**
   * The queue, ordered by how much the wait costs.
   *
   * Sorted in this process rather than by the database because urgency is not
   * a column — it is derived from the reason and from what has already been
   * upheld against the subject, and storing it would mean a row whose urgency
   * is stale the moment a second report lands.
   */
  async queue(status?: ReportStatus, take = 50) {
    const reports = await this.prisma.abuseReport.findMany({
      where: status ? { status } : { status: { in: [ReportStatus.OPEN, ReportStatus.REVIEWING] } },
      select: {
        id: true, reason: true, detail: true, status: true, createdAt: true,
        conversationId: true, campaignId: true,
        reporter: { select: { id: true, name: true, handle: true } },
        subject: { select: { id: true, name: true, handle: true, suspendedAt: true } },
      },
      orderBy: { createdAt: 'asc' },
      take,
    });

    const subjectIds = [...new Set(reports.map((r) => r.subject.id))];
    const upheld = await this.prisma.abuseReport.groupBy({
      by: ['subjectId'],
      where: { subjectId: { in: subjectIds }, status: ReportStatus.UPHELD },
      _count: { _all: true },
    });
    const priorBySubject = new Map(upheld.map((u) => [u.subjectId, u._count._all]));

    const rank = { urgent: 0, elevated: 1, normal: 2 } as const;
    return reports
      .map((r) => ({
        ...r,
        priorUpheld: priorBySubject.get(r.subject.id) ?? 0,
        urgency: urgencyOf(r.reason, priorBySubject.get(r.subject.id) ?? 0),
      }))
      .sort(
        (a, b) =>
          rank[a.urgency] - rank[b.urgency] ||
          a.createdAt.getTime() - b.createdAt.getTime(),
      );
  }

  /**
   * A staff decision on one report.
   *
   * Recording the verdict is all this does. Suspending the account is a
   * separate, already-existing action with its own audit trail and its own
   * authority level — folding it in here would mean one click doing two things
   * of very different weight.
   */
  async decide(
    reportId: string,
    reviewerId: string,
    status: ReportDecision,
    resolution: string,
  ) {
    const report = await this.prisma.abuseReport.findUnique({
      where: { id: reportId },
      select: { id: true, status: true },
    });
    if (!report) throw new NotFoundException('Report not found');

    if (report.status === ReportStatus.UPHELD || report.status === ReportStatus.DISMISSED) {
      throw new ForbiddenException('This report has already been decided.');
    }

    return this.prisma.abuseReport.update({
      where: { id: reportId },
      data: {
        status,
        resolution,
        // REVIEWING is picking it up, not deciding it, so it does not stamp a
        // reviewer — otherwise the queue would show every glanced-at report as
        // handled by whoever opened it first.
        ...(status === ReportStatus.REVIEWING
          ? {}
          : { reviewedById: reviewerId, reviewedAt: new Date() }),
      },
      select: { id: true, status: true, reviewedAt: true },
    });
  }
}
