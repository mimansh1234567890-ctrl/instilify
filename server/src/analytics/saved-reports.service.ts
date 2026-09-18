import { BadRequestException, Injectable, NotFoundException, Logger } from '@nestjs/common';

import { PrismaService } from '../common/prisma.service';
import { CampaignMetricsService } from './campaign-metrics.service';

/**
 * A report somebody set up once and wants again.
 *
 * `SavedReport` has been in the schema since analytics landed and **nothing has
 * ever written a row**. A brand comparing this month to last has been rebuilding
 * the same filters by hand every time, and two people in the same organisation
 * comparing "the campaign report" have had no way to know they were looking at
 * the same one.
 *
 * ── What a saved report is, and is not ─────────────────────────────────
 *
 * It stores the **question**, never the answer: a type, a set of filters and a
 * set of columns. Running it queries live. Storing the numbers would mean a
 * report that silently disagrees with the dashboard beside it, and on a
 * platform about money the older number always wins an argument it should lose.
 *
 * ── `pdfUrl` is deliberately left unused ───────────────────────────────
 *
 * The column exists, and nothing writes it. `receipts.service.ts` already
 * settled how this codebase makes documents, and wrote down why: **a signed,
 * time-limited printable page rather than a server-generated PDF binary** — the
 * phone and the browser turn a page into a PDF far better than a server-side
 * renderer would, and it needs no library that cannot be tested here.
 *
 * Adding a headless-browser dependency for this one feature would contradict a
 * decision the codebase has already made and argued for. When reports need a
 * document, they get the same signed printable page receipts get.
 *
 * ── Recipients ─────────────────────────────────────────────────────────
 *
 * A schedule can email a report onward, so `recipients` is an address list —
 * which makes it a way to send this organisation's numbers to any address
 * somebody types. It is capped, and validated, and every address is recorded on
 * the row where the organisation can see it.
 */

export const REPORT_TYPES = ['campaign', 'revenue', 'audience', 'creator', 'custom'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const SCHEDULES = ['daily', 'weekly', 'monthly'] as const;
export type Schedule = (typeof SCHEDULES)[number];

/** Enough for a team; few enough that this is not a mailing list. */
const MAX_RECIPIENTS = 10;

export type ReportDraft = {
  name: string;
  type: string;
  filters?: Record<string, unknown>;
  columns?: string[];
  schedule?: string | null;
  recipients?: string[];
};

function cleanRecipients(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const cleaned = [...new Set(list.map((r) => String(r).trim().toLowerCase()).filter(Boolean))];
  if (cleaned.length > MAX_RECIPIENTS) {
    throw new BadRequestException(`A report can be sent to at most ${MAX_RECIPIENTS} addresses`);
  }
  for (const r of cleaned) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r)) {
      throw new BadRequestException(`Not an email address: ${r}`);
    }
  }
  return cleaned;
}

@Injectable()
export class SavedReportsService {
  private readonly log = new Logger(SavedReportsService.name);

  constructor(
    private prisma: PrismaService,
    private metrics: CampaignMetricsService,
  ) {}

  async list(userId: string) {
    return this.prisma.savedReport.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async get(userId: string, id: string) {
    const row = await this.prisma.savedReport.findUnique({ where: { id } });
    // Not Forbidden: whether a report id exists is itself information about
    // another organisation.
    if (!row || row.userId !== userId) throw new NotFoundException('No such report');
    return row;
  }

  async create(userId: string, draft: ReportDraft) {
    if (!draft?.name?.trim()) throw new BadRequestException('A report needs a name');
    if (!REPORT_TYPES.includes(draft.type as ReportType)) {
      throw new BadRequestException(`Not a report type: ${draft.type}`);
    }
    if (draft.schedule && !SCHEDULES.includes(draft.schedule as Schedule)) {
      throw new BadRequestException(`Not a schedule: ${draft.schedule}`);
    }

    const recipients = cleanRecipients(draft.recipients);
    if (recipients.length && !draft.schedule) {
      // Recipients with no schedule is a report that will never be sent, which
      // reads as configured and behaves as broken.
      throw new BadRequestException('Choose how often to send it, or remove the recipients');
    }

    /**
     * Stamped with the organisation, which the schema has and nothing wrote.
     *
     * The whole motivation was "two people comparing the campaign report have
     * no way to know they are looking at the same one" — and with `orgId` never
     * set and `list()` filtering on `userId`, a colleague still could not see
     * it. It is recorded now; who may READ another member's report is a
     * separate decision and `list()` deliberately still returns only your own.
     */
    const org = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { orgId: true },
    });

    return this.prisma.savedReport.create({
      data: {
        userId,
        orgId: org?.orgId ?? null,
        name: draft.name.trim(),
        type: draft.type,
        filters: (draft.filters ?? {}) as any,
        columns: (draft.columns ?? []) as any,
        schedule: draft.schedule ?? null,
        recipients,
      },
    });
  }

  async update(userId: string, id: string, draft: Partial<ReportDraft>) {
    await this.get(userId, id);

    if (draft.type !== undefined && !REPORT_TYPES.includes(draft.type as ReportType)) {
      throw new BadRequestException(`Not a report type: ${draft.type}`);
    }
    if (draft.schedule && !SCHEDULES.includes(draft.schedule as Schedule)) {
      throw new BadRequestException(`Not a schedule: ${draft.schedule}`);
    }

    /**
     * The pairing rule is re-checked against the RESULT, not the patch.
     *
     * `create` refuses recipients with no schedule because that reads as
     * configured and behaves as never sending. `update` only validated the
     * fields it was given, so `PATCH {"schedule": null}` on a report with live
     * recipients reached exactly the state `create` had refused — permanently
     * silent, with two addresses still shown in the UI.
     */
    const existing = await this.get(userId, id);
    const nextSchedule = draft.schedule !== undefined ? draft.schedule : existing.schedule;
    const nextRecipients =
      draft.recipients !== undefined ? cleanRecipients(draft.recipients) : existing.recipients;
    if (nextRecipients.length && !nextSchedule) {
      throw new BadRequestException('Choose how often to send it, or remove the recipients');
    }

    return this.prisma.savedReport.update({
      where: { id },
      data: {
        ...(draft.name !== undefined && { name: draft.name.trim() }),
        ...(draft.type !== undefined && { type: draft.type }),
        ...(draft.filters !== undefined && { filters: draft.filters as any }),
        ...(draft.columns !== undefined && { columns: draft.columns as any }),
        ...(draft.schedule !== undefined && { schedule: draft.schedule }),
        ...(draft.recipients !== undefined && { recipients: cleanRecipients(draft.recipients) }),
      },
    });
  }

  async remove(userId: string, id: string) {
    await this.get(userId, id);
    await this.prisma.savedReport.delete({ where: { id } });
    return { deleted: true };
  }

  /**
   * Answer the saved question, now.
   *
   * `lastRunAt` is stamped so a schedule can tell what it has already sent, and
   * so a person can see whether the number in front of them is fresh.
   */
  async run(userId: string, id: string) {
    const report = await this.get(userId, id);
    const filters = (report.filters ?? {}) as Record<string, unknown>;

    const data = await this.answer(userId, report.type as ReportType, filters);

    await this.prisma.savedReport.update({
      where: { id },
      data: { lastRunAt: new Date() },
    });

    return {
      report: { id: report.id, name: report.name, type: report.type },
      columns: report.columns,
      ranAt: new Date(),
      data,
    };
  }

  /**
   * Where each type gets its numbers.
   *
   * Every branch is scoped to the requesting user. A saved report is a stored
   * query and stored queries are exactly where a missing scope check becomes
   * somebody else's data — so the scope is applied here, once, rather than
   * being carried inside the saved filters where a client could edit it.
   */
  private async answer(userId: string, type: ReportType, filters: Record<string, unknown>) {
    const days = Math.min(Math.max(Number(filters.days) || 30, 1), 365);
    const to = new Date();
    const from = new Date(to.getTime() - days * 86_400_000);

    if (type === 'campaign') {
      const campaignId = typeof filters.campaignId === 'string' ? filters.campaignId : null;
      if (!campaignId) throw new BadRequestException('This report needs a campaign');

      // Ownership is checked here, not taken from the saved filters.
      const owned = await this.prisma.campaign.findFirst({
        where: { id: campaignId, brandId: userId },
        select: { id: true },
      });
      if (!owned) throw new NotFoundException('No such campaign');

      return this.metrics.readRange(campaignId, from, to);
    }

    if (type === 'revenue') {
      const rows = await this.prisma.transaction.groupBy({
        by: ['type'],
        where: { userId, createdAt: { gte: from, lte: to }, status: 'COMPLETED' },
        _sum: { amount: true },
        _count: true,
      });
      return rows.map((r) => ({
        type: r.type,
        count: r._count,
        totalPaise: r._sum.amount ?? 0n,
      }));
    }

    if (type === 'creator') {
      const rows = await this.prisma.campaignApplication.groupBy({
        by: ['status'],
        // `appliedAt`, not `createdAt` — that is the column this model has.
        where: { campaign: { brandId: userId }, appliedAt: { gte: from, lte: to } },
        _count: true,
      });
      return rows.map((r) => ({ status: r.status, count: r._count }));
    }

    // `audience` and `custom` have no query of their own yet. Answering with an
    // empty result rather than throwing keeps a saved report openable while
    // saying plainly that there is nothing behind it.
    return { unavailable: true, reason: `No data source is wired for “${type}” reports yet.` };
  }

  /**
   * Run the ones that are due, and stamp them.
   *
   * `due()` below existed and **nothing called it**, so the whole
   * recipients/schedule apparatus was inert — `create` refused recipients
   * without a schedule, promising a delivery no code performed.
   *
   * What this does NOT do is send an email. There is no report emailer, and
   * inventing one here would mean deciding a format nobody has chosen. It runs
   * the report and stamps `lastRunAt`, which is what makes the schedule
   * advance and what a digest would read from — and the gap is named rather
   * than hidden behind a stub that silently drops mail.
   */
  async sendDue(now = new Date()): Promise<number> {
    const rows = await this.due(now);
    let ran = 0;
    let failed = 0;
    for (const row of rows) {
      try {
        await this.run(row.userId, row.id);
        ran++;
      } catch (err) {
        /*
         * One report failing must not stop the rest — but a report that has
         * failed every night since somebody deleted the campaign it reads is
         * indistinguishable from one that was not due, because this caught and
         * said nothing.
         */
        failed++;
        this.log.error(
          `Saved report ${row.id} failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (failed > 0) {
      this.log.error(`${failed} of ${rows.length} scheduled reports failed tonight`);
    }
    return ran;
  }

  /**
   * Reports whose schedule is due.
   *
   * The comparison is against `lastRunAt`, not a cron expression, so a worker
   * that was down for a day sends yesterday's report late rather than skipping
   * it — which is the behaviour somebody expecting a Monday report wants.
   */
  async due(now = new Date()) {
    const intervals: Record<Schedule, number> = {
      daily: 86_400_000,
      weekly: 7 * 86_400_000,
      monthly: 30 * 86_400_000,
    };

    const scheduled = await this.prisma.savedReport.findMany({
      where: { schedule: { in: [...SCHEDULES] }, recipients: { isEmpty: false } },
    });

    return scheduled.filter((r) => {
      const gap = intervals[r.schedule as Schedule];
      if (!gap) return false;
      if (!r.lastRunAt) return true;
      return now.getTime() - r.lastRunAt.getTime() >= gap;
    });
  }
}
