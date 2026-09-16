import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../common/prisma.service';
import { ConfigKey, SystemConfigService } from '../operations/system-config.service';
import { ScheduledTaskService } from '../scheduler/scheduled-task.service';
import { STORAGE_PROVIDER, StorageProvider } from '../storage/storage.interface';

/**
 * A person asking for their own data, and getting it.
 *
 * ── Why this is not a nice-to-have ─────────────────────────────────────
 *
 * India's **Digital Personal Data Protection Act, 2023** gives a Data
 * Principal the right to a summary of the personal data being processed about
 * them. `DataExport` has been in the schema since the account module landed
 * and **nothing has ever written a row**, so the only way to answer such a
 * request has been for somebody to query the database by hand — which is both
 * slow and its own privacy problem.
 *
 * ── Why it runs on the scheduler and not in the request ────────────────
 *
 * The schema's own status field says so: `pending → processing → completed |
 * failed`. A creator with four years of transactions is not a response body,
 * and a request that builds one holds a connection open while it does. The row
 * is created immediately so the person can see it was accepted; the work
 * happens on the durable queue that already runs a dozen other jobs.
 *
 * ── The three rules that matter ────────────────────────────────────────
 *
 * 1. **You can only ever export your own data.** The user id comes from the
 *    session and is never read from the body.
 * 2. **The file expires.** Storage hands back a time-limited URL and the row
 *    carries its own `expiresAt`; a link that leaks stops working.
 * 3. **One at a time.** Without that, a loop of requests is a way to make the
 *    platform build unbounded files on somebody's behalf — including their own.
 */

/** What may be asked for. The schema's comment is the contract. */
export const EXPORT_TYPES = ['contacts', 'campaigns', 'transactions'] as const;
export type ExportType = (typeof EXPORT_TYPES)[number];

export function isExportType(v: string): v is ExportType {
  return (EXPORT_TYPES as readonly string[]).includes(v);
}

/** How long a finished export stays downloadable. */
const LIFETIME_HOURS = 48;

/**
 * One CSV cell.
 *
 * Quotes everything rather than deciding per value. A phone number, a name
 * with a comma, a note with a newline — each of those breaks a naive writer,
 * and the failure is silent: the file opens, the columns are shifted, and the
 * person reads wrong data about themselves. Doubling embedded quotes is the
 * RFC 4180 escape.
 *
 * The leading apostrophe on a value starting with `= + - @` is the spreadsheet
 * formula-injection guard: Excel and Sheets will otherwise execute
 * `=HYPERLINK(...)` in a cell that came from someone else's profile text.
 */
/** A plain decimal, positive or negative. Never a formula. */
const NUMERIC = /^-?\d+(\.\d+)?$/;

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  let s = String(value);
  /**
   * The guard skips anything that is simply a number.
   *
   * The character class includes `-`, and `ESCROW_FUND` amounts are stored
   * negative — so every outflow came out as `'-40000.00`, which Excel and
   * Sheets treat as forced text. The column would not sum, and the person
   * reading their own financial data got a total with every payment missing.
   *
   * `-40000.00` cannot be a formula; `-1+1` can, and still gets the prefix.
   */
  if (!NUMERIC.test(s) && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCsv(rows: Record<string, unknown>[], columns: string[]): string {
  const head = columns.map(csvCell).join(',');
  const body = rows.map((r) => columns.map((c) => csvCell(r[c])).join(',')).join('\n');
  // A trailing newline, so appending to the file later cannot join two rows.
  return rows.length ? `${head}\n${body}\n` : `${head}\n`;
}

/** Paise to rupees, as a decimal string. Never `Number(paise) / 100`. */
export function rupees(paise: bigint | number | null | undefined): string {
  if (paise === null || paise === undefined) return '0.00';
  const n = typeof paise === 'bigint' ? paise : BigInt(Math.trunc(paise));
  const neg = n < 0n;
  const abs = neg ? -n : n;
  return `${neg ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}

@Injectable()
export class DataExportService {
  constructor(
    private prisma: PrismaService,
    @Inject(STORAGE_PROVIDER) private storage: StorageProvider,
    private tasks: ScheduledTaskService,
    private config: SystemConfigService,
  ) {}

  /** Everything this person has asked for, newest first. */
  async list(userId: string) {
    const rows = await this.prisma.dataExport.findMany({
      where: { userId },
      orderBy: { requestedAt: 'desc' },
      take: 20,
    });
    return Promise.all(rows.map((r) => this.present(r)));
  }

  async get(userId: string, id: string) {
    const row = await this.prisma.dataExport.findUnique({ where: { id } });
    // Not Forbidden. Whether an export id exists is itself information.
    if (!row || row.userId !== userId) throw new NotFoundException('No such export');
    return this.present(row);
  }

  /**
   * Ask for an export. Returns immediately; the file is built on the queue.
   */
  async request(userId: string, type: string, filters: Record<string, unknown> = {}) {
    if (!isExportType(type)) {
      throw new BadRequestException(`Not something that can be exported: ${type}`);
    }

    const inFlight = await this.prisma.dataExport.findFirst({
      where: { userId, status: { in: ['pending', 'processing'] } },
    });
    if (inFlight) {
      throw new BadRequestException(
        'An export is already being prepared. It will appear here when it is ready.',
      );
    }

    /**
     * The daily budget an operator can actually set.
     *
     * `DAILY_EXPORT_LIMIT` existed in `SystemConfig` and nothing read it — a
     * setting an operator could change, get an audit record for, and change
     * nothing. One-in-flight alone lets somebody request hundreds a day.
     */
    const limit = Number(await this.config.get(ConfigKey.DAILY_EXPORT_LIMIT));
    const since = new Date(Date.now() - 86_400_000);
    const today = await this.prisma.dataExport.count({
      where: { userId, requestedAt: { gte: since } },
    });
    if (today >= limit) {
      throw new BadRequestException(`You can request ${limit} exports a day.`);
    }

    /**
     * The index decides it, not the two reads above.
     *
     * Both checks are a read followed by a create, outside any transaction, so
     * two requests arriving together both saw nothing in flight and both
     * counted the same number for today. The rate limiter is no help: 120
     * requests a minute is 120 simultaneous exports against a limit an operator
     * set to five, and an export reads an account's tables to build a file.
     *
     * `DataExport_one_in_flight_per_user` makes the second create fail, which
     * closes the daily count too — two creates cannot pass it together if only
     * one of them can land.
     */
    let row;
    try {
      row = await this.prisma.dataExport.create({
        data: { userId, type, status: 'pending', filters: filters as any },
      });
    } catch (err) {
      if ((err as { code?: string })?.code !== 'P2002') throw err;
      throw new BadRequestException(
        'An export is already being prepared. It will appear here when it is ready.',
      );
    }

    /* Queued, not built here. `idempotencyKey` is the row id, so a retried
       request cannot produce two files for the same export. */
    await this.tasks.schedule({
      kind: 'data-export',
      payload: { id: row.id },
      idempotencyKey: `data-export:${row.id}`,
      runAt: new Date(),
    });

    return row;
  }

  /**
   * Build the file. Called by the scheduler, never by a request.
   *
   * Marks `processing` first so a second worker taking the same row finds it
   * claimed, and records `failed` with the row intact rather than deleting it —
   * a person who asked for their data deserves to see that the attempt failed,
   * not silence.
   */
  async build(id: string): Promise<'built' | 'skipped'> {
    /**
     * Claimed conditionally, so two workers cannot both build the same export.
     *
     * A plain read-then-update let both see `pending` and both proceed. The
     * `updateMany` returns a count, and a zero means somebody else took it.
     */
    const claimed = await this.prisma.dataExport.updateMany({
      where: { id, status: 'pending' },
      data: { status: 'processing' },
    });
    if (claimed.count === 0) return 'skipped';

    const row = await this.prisma.dataExport.findUnique({ where: { id } });
    if (!row) return 'skipped';

    try {
      const { csv, rowCount } = await this.collect(row.userId, row.type as ExportType);
      const stored = await this.storage.put({
        body: Buffer.from(csv, 'utf8'),
        contentType: 'text/csv',
        key: `exports/${row.userId}/${row.id}.csv`,
      });

      await this.prisma.dataExport.update({
        where: { id },
        data: {
          status: 'completed',
          fileUrl: stored.key,
          rowCount,
          completedAt: new Date(),
          expiresAt: new Date(Date.now() + LIFETIME_HOURS * 3600 * 1000),
        },
      });
      return 'built';
    } catch (err) {
      /**
       * Back to `pending`, not `failed`.
       *
       * The worker retries by rethrowing — and `build` refuses anything that is
       * not `pending`, so writing `failed` here made the first transient error
       * permanent: the retry returned 'skipped', the worker marked it done, and
       * the idempotency key stopped it ever being queued again. The person had
       * to notice and ask a second time.
       *
       * The scheduler gives up after its own attempt limit and marks the task
       * DEAD, which is where a genuinely failed export belongs.
       */
      await this.prisma.dataExport.update({
        where: { id },
        data: { status: 'pending' },
      });
      throw err;
    }
  }

  /**
   * The rows themselves.
   *
   * Every query is filtered by the requesting user. There is no branch here
   * that can widen that, which is the property worth keeping when someone adds
   * a fourth export type later.
   */
  private async collect(userId: string, type: ExportType) {
    if (type === 'contacts') {
      const rows = await this.prisma.crmContact.findMany({
        where: { ownerId: userId },
        orderBy: { createdAt: 'asc' },
      });
      const mapped = rows.map((c) => ({
        name: c.name,
        email: c.email,
        phone: c.phone,
        company: c.company,
        stage: c.stage,
        source: c.source,
        tags: c.tags.join(' · '),
        created: c.createdAt.toISOString(),
      }));
      return {
        csv: toCsv(mapped, ['name', 'email', 'phone', 'company', 'stage', 'source', 'tags', 'created']),
        rowCount: mapped.length,
      };
    }

    if (type === 'campaigns') {
      const rows = await this.prisma.campaign.findMany({
        where: { brandId: userId },
        orderBy: { createdAt: 'asc' },
      });
      const mapped = rows.map((c) => ({
        title: c.title,
        status: c.status,
        type: c.type,
        // Rupees, with the unit in the header, because a bare number in a
        // spreadsheet gets read as rupees whatever we meant.
        budget_total_inr: rupees(c.budgetTotal),
        budget_spent_inr: rupees(c.budgetSpent),
        created: c.createdAt.toISOString(),
      }));
      return {
        csv: toCsv(mapped, [
          'title', 'status', 'type', 'budget_total_inr', 'budget_spent_inr', 'created',
        ]),
        rowCount: mapped.length,
      };
    }

    const rows = await this.prisma.transaction.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    const mapped = rows.map((t) => ({
      date: t.createdAt.toISOString(),
      type: t.type,
      status: t.status,
      amount_inr: rupees(t.amount),
      reference_type: t.referenceType ?? '',
      reference_id: t.referenceId ?? '',
    }));
    return {
      csv: toCsv(mapped, [
        'date', 'type', 'status', 'amount_inr', 'reference_type', 'reference_id',
      ]),
      rowCount: mapped.length,
    };
  }

  /**
   * What the client sees.
   *
   * The stored key never leaves the server. A signed URL is minted per read
   * and only while the export is still inside its lifetime, so an old row in
   * somebody's list cannot be turned back into a live download.
   */
  private async present(row: {
    id: string;
    type: string;
    status: string;
    rowCount: number;
    fileUrl: string | null;
    requestedAt: Date;
    completedAt: Date | null;
    expiresAt: Date | null;
  }) {
    const live =
      row.status === 'completed' &&
      row.fileUrl !== null &&
      row.expiresAt !== null &&
      row.expiresAt.getTime() > Date.now();

    return {
      id: row.id,
      type: row.type,
      status: live ? 'completed' : row.status === 'completed' ? 'expired' : row.status,
      rowCount: row.rowCount,
      requestedAt: row.requestedAt,
      completedAt: row.completedAt,
      expiresAt: row.expiresAt,
      downloadUrl: live ? await this.storage.signedUrl(row.fileUrl!, 300) : null,
    };
  }
}
