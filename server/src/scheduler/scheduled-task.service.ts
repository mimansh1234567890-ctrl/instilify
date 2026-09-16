import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, ScheduledTaskStatus } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';
import { ERROR_REPORTER, type ErrorReporter } from '../observability/error-reporter.interface';
import type { TaskKind } from './task-registry';

/**
 * Durable work, in Postgres.
 *
 * There was no scheduler anywhere in this server, and a dozen product failures
 * were symptoms of that one absence: offers that never expired, milestones that
 * never became overdue, work sitting unreviewed with nobody nudged. Anything
 * that needed to happen when nobody was looking at a page simply did not.
 *
 * Postgres rather than a job framework, deliberately. Redis here is a cache with
 * no persistence guarantee, and a second store would mean two sources of truth
 * for job state — which is exactly the discipline this codebase has spent its
 * time removing everywhere else. `FOR UPDATE SKIP LOCKED` gives multi-instance
 * safety with no coordinator, and `idempotencyKey` reuses the pattern
 * `LedgerPosting` already proves for money.
 */

/** How long a claimed task may sit before another worker may take it back. */
const STALE_LOCK_MS = 5 * 60 * 1000;

/** Bounded. A task that has failed five times is not going to succeed on six. */
const MAX_ATTEMPTS = 5;

/** Backoff per attempt, in minutes. The last value repeats. */
const BACKOFF_MINUTES = [1, 5, 15, 60];

@Injectable()
export class ScheduledTaskService {
  private readonly log = new Logger(ScheduledTaskService.name);

  constructor(
    private prisma: PrismaService,
    @Inject(ERROR_REPORTER) private reporter: ErrorReporter,
  ) {}

  /**
   * Schedules work, or does nothing if it is already scheduled.
   *
   * The key must be derived from what the task is *about* — `offer-expiry:{id}`
   * — never random. Two code paths deciding the same thing needs doing must
   * produce one task, and a retry of the scheduling request must not produce a
   * second.
   */
  async schedule(params: {
    kind: TaskKind;
    idempotencyKey: string;
    runAt: Date;
    payload?: Prisma.InputJsonValue;
    /**
     * Whether losing this one is survivable.
     *
     * Two kinds of caller reach this method and the right answer differs. A
     * domain action scheduling a one-off — an offer's expiry — is the case the
     * swallow below was written for: the offer is still a valid offer if its
     * expiry job could not be written, and failing the request would be worse
     * than losing the job.
     *
     * A nightly job re-queueing tomorrow's run is the opposite. There is no
     * cron here; the chain is the only thing that creates the next link while
     * the process is up. A swallowed failure there does not lose one run — it
     * stops that job until someone restarts the server, because `seedDaily` at
     * boot is the only other thing that seeds one. The sweep that watches the
     * money is one of those jobs, and on a server that stays up for weeks that
     * is weeks of nobody checking the books. The only trace would be one line
     * on stdout, which the observability module warns is lost on restart —
     * meaning the evidence disappears at the same moment the problem does.
     *
     * So the chained callers pass `required` and get an exception, which the
     * task machinery retries with backoff. Scheduling happens before the work,
     * so a retry re-queues and then works: it does not repeat anything.
     */
    required?: boolean;
  }) {
    try {
      return await this.prisma.scheduledTask.create({
        data: {
          kind: params.kind,
          idempotencyKey: params.idempotencyKey,
          runAt: params.runAt,
          payload: params.payload ?? {},
        },
      });
    } catch (err) {
      if (this.isDuplicate(err)) {
        // Already scheduled. That is the point of the key.
        return null;
      }

      if (params.required) {
        this.reporter.captureMessage(`Could not queue the next ${params.kind}`, {
          extra: {
            kind: params.kind,
            idempotencyKey: params.idempotencyKey,
            runAt: params.runAt.toISOString(),
            error: String(err),
            why: 'This job re-queues itself; until the next restart nothing else will.',
          },
        });
        throw err;
      }

      this.log.error(`Could not schedule ${params.kind}: ${String(err)}`);
      return null;
    }
  }

  /**
   * Claims a batch of due work for this worker, and nobody else.
   *
   * `FOR UPDATE SKIP LOCKED` is the whole mechanism: rows another transaction
   * holds are stepped over rather than waited on, so two workers polling at the
   * same instant take disjoint sets without any coordination between them.
   *
   * Stale locks are swept back in by the `lockedAt` clause — a worker killed
   * mid-task leaves a RUNNING row that would otherwise sit there forever.
   */
  async claim(workerId: string, limit = 20) {
    const staleBefore = new Date(Date.now() - STALE_LOCK_MS);

    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "ScheduledTask"
        WHERE ("status" = 'PENDING' AND "runAt" <= NOW())
           OR ("status" = 'RUNNING' AND "lockedAt" < ${staleBefore})
        ORDER BY "runAt" ASC
        FOR UPDATE SKIP LOCKED
        LIMIT ${limit}
      `;
      if (rows.length === 0) return [];

      const ids = rows.map((r) => r.id);
      await tx.scheduledTask.updateMany({
        where: { id: { in: ids } },
        data: {
          status: ScheduledTaskStatus.RUNNING,
          lockedAt: new Date(),
          lockedBy: workerId,
          attempts: { increment: 1 },
        },
      });

      return tx.scheduledTask.findMany({ where: { id: { in: ids } } });
    });
  }

  async complete(id: string) {
    await this.prisma.scheduledTask.update({
      where: { id },
      data: {
        status: ScheduledTaskStatus.DONE,
        completedAt: new Date(),
        lockedAt: null,
        lockedBy: null,
        lastError: null,
      },
    });
  }

  /**
   * Records a failure and decides whether to try again.
   *
   * `permanent` is for a task that cannot ever succeed — a malformed payload, a
   * kind nobody registered. Retrying those forever burns a worker slot and
   * hides the real failures, so they go straight to DEAD where an operator can
   * see them.
   */
  async fail(id: string, attempts: number, error: string, permanent = false) {
    if (permanent || attempts >= MAX_ATTEMPTS) {
      const dead = await this.prisma.scheduledTask.update({
        where: { id },
        data: {
          status: ScheduledTaskStatus.DEAD,
          lastError: error.slice(0, 1000),
          lockedAt: null,
          lockedBy: null,
        },
      });
      /*
       * Reported, not just logged.
       *
       * DEAD is the end of the line: every retry is spent and nothing will run
       * this again. For a chained nightly job it also means that whole chain
       * has stopped. A `log.error` reaches a container's stdout, which the
       * observability module's own warning says is lost on restart — so the
       * strongest signal the scheduler can produce was the one nobody received.
       */
      this.reporter.captureMessage(`Scheduled task ${dead.kind} is DEAD`, {
        extra: { taskId: id, kind: dead.kind, attempts, error: error.slice(0, 1000) },
      });
      this.log.error(`Task ${id} is DEAD after ${attempts} attempt(s): ${error}`);
      return;
    }

    const minutes = BACKOFF_MINUTES[Math.min(attempts - 1, BACKOFF_MINUTES.length - 1)];
    await this.prisma.scheduledTask.update({
      where: { id },
      data: {
        status: ScheduledTaskStatus.PENDING,
        runAt: new Date(Date.now() + minutes * 60_000),
        lastError: error.slice(0, 1000),
        lockedAt: null,
        lockedBy: null,
      },
    });
  }

  /** What operations needs to see: what is stuck, and why. */
  async stats() {
    const grouped = await this.prisma.scheduledTask.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    const dead = await this.prisma.scheduledTask.findMany({
      where: { status: ScheduledTaskStatus.DEAD },
      select: { id: true, kind: true, attempts: true, lastError: true, runAt: true },
      orderBy: { runAt: 'desc' },
      take: 20,
    });
    return {
      counts: Object.fromEntries(grouped.map((g) => [g.status, g._count._all])),
      dead,
    };
  }

  private isDuplicate(err: unknown): boolean {
    return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
  }
}

/**
 * Reminders land during waking hours.
 *
 * The database is UTC and stays UTC — that is the canonical clock and nothing
 * here changes it. But a deadline reminder computed in UTC lands at 3am IST
 * about a third of the time, and a product that wakes people up at 3am is a
 * product whose notifications get turned off. So the *delivery* time is nudged
 * into IST daylight while the stored instant remains UTC.
 */
export function withinISTBusinessHours(at: Date): Date {
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const ist = new Date(at.getTime() + IST_OFFSET_MS);
  const hour = ist.getUTCHours();

  if (hour >= 9 && hour < 21) return at;

  const target = new Date(ist);
  if (hour >= 21) {
    // Tonight — send tomorrow morning.
    target.setUTCDate(target.getUTCDate() + 1);
  }
  target.setUTCHours(9, 0, 0, 0);
  return new Date(target.getTime() - IST_OFFSET_MS);
}
