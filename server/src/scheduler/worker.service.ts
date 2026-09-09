import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';

import { ScheduledTaskService } from './scheduled-task.service';
import { TaskHandlersService } from './task-handlers.service';
import { DAILY_KINDS, key } from './task-registry';
import { isTaskKind, parsePayload } from './task-registry';

/**
 * The loop.
 *
 * One interval, one batch at a time, bounded. Not a queue consumer and not a
 * cron library: `claim()` does the concurrency work in Postgres, so this is
 * only responsible for asking, dispatching, and stopping cleanly.
 *
 * Started per application instance. Several instances is the expected case and
 * is safe — `FOR UPDATE SKIP LOCKED` means two workers polling at the same
 * instant take disjoint batches without talking to each other.
 */
@Injectable()
export class SchedulerWorker implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger(SchedulerWorker.name);
  /** Identifies this instance in `lockedBy`, so a stuck task is traceable. */
  private readonly workerId = `${process.pid}-${randomUUID().slice(0, 8)}`;

  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private stopping = false;

  constructor(
    private tasks: ScheduledTaskService,
    private handlers: TaskHandlersService,
    private config: ConfigService,
  ) {}

  onModuleInit() {
    /**
     * Off in tests unless asked for.
     *
     * A loop polling a shared database underneath a test suite makes failures
     * that cannot be reproduced. The e2e suite drives `tick()` directly instead,
     * which tests the same code without a timer racing the assertions.
     */
    if (this.config.get('NODE_ENV') === 'test' && this.config.get('SCHEDULER_ENABLED') !== 'true') {
      this.log.log('Scheduler idle (test environment)');
      return;
    }
    if (this.config.get('SCHEDULER_ENABLED') === 'false') {
      this.log.log('Scheduler disabled by configuration');
      return;
    }

    /**
     * Start the nightly chain.
     *
     * Each daily handler enqueues tomorrow's run as it finishes, so the chain
     * sustains itself — but something has to lay the first link. Without this,
     * `campaign-metrics-daily` and its three siblings simply never ran: the
     * handlers existed, the kinds were registered, and nothing anywhere called
     * `schedule` for them.
     *
     * Idempotent on the day, so every instance in a fleet doing this at boot
     * produces one task, and a restart does not produce a second.
     */
    void this.seedDaily().catch((err) =>
      this.log.warn(`Could not seed the nightly jobs: ${(err as Error).message}`),
    );

    const seconds = Number(this.config.get('SCHEDULER_INTERVAL_SECONDS') ?? 30);
    this.timer = setInterval(() => {
      // Never overlap: a slow batch must not have a second one started on top
      // of it, which would double the load exactly when things are struggling.
      if (this.running || this.stopping) return;
      /**
       * A rejected tick is logged, not thrown into the void.
       *
       * `void this.tick()` discarded the promise, so anything `tick` threw
       * became an unhandled rejection — and Node terminates the process on one.
       * The whole API went down because a background poll could not get a
       * database connection:
       *
       *     PrismaClientKnownRequestError: Transaction API error: Unable to
       *     start a transaction in the given time.  (P2028)
       *     at SchedulerWorker.tick (worker.service.ts:88)
       *
       * `tick` contains a *handler* throwing — that fails one task and the
       * batch carries on — but `claim()` sits outside that inner catch, and a
       * pool timeout there is exactly the failure that happens under load.
       * So the one condition that most needs the server alive was the one that
       * killed it, and it killed it from a timer nobody was awaiting.
       *
       * Transient by nature, so the next interval simply tries again; a
       * persistent failure shows up as one line every poll, which is what an
       * operator needs to see.
       */
      void this.tick().catch((err) => {
        this.log.error(`Scheduler poll failed: ${err instanceof Error ? err.message : String(err)}`);
      });
    }, seconds * 1000);
    // Do not hold the process open for the sake of the timer.
    this.timer.unref?.();
    this.log.log(`Scheduler polling every ${seconds}s as ${this.workerId}`);
  }

  async onApplicationShutdown() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    // Let a batch in flight finish rather than abandoning claimed tasks — they
    // would be recovered by the stale-lock sweep, but only minutes later.
    for (let i = 0; this.running && i < 100; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  /**
   * One pass. Public so tests drive it deterministically.
   *
   * A handler throwing is contained: it fails that task and the batch carries
   * on. One malformed row must not stop the other eight jobs from running.
   */
  async tick(limit = 20): Promise<{ claimed: number; done: number; failed: number }> {
    if (this.running) return { claimed: 0, done: 0, failed: 0 };
    this.running = true;
    let done = 0;
    let failed = 0;

    try {
      const batch = await this.tasks.claim(this.workerId, limit);

      for (const task of batch) {
        // Neither of these can ever succeed, so they do not get retries.
        if (!isTaskKind(task.kind)) {
          await this.tasks.fail(task.id, task.attempts, `Unknown task kind "${task.kind}"`, true);
          failed++;
          continue;
        }
        const payload = parsePayload(task.payload);
        if (!payload) {
          await this.tasks.fail(task.id, task.attempts, 'Malformed payload', true);
          failed++;
          continue;
        }

        try {
          await this.handlers.run(task.kind, payload);
          await this.tasks.complete(task.id);
          done++;
        } catch (err) {
          await this.tasks.fail(task.id, task.attempts, err instanceof Error ? err.message : String(err));
          failed++;
        }
      }

      return { claimed: batch.length, done, failed };
    } finally {
      this.running = false;
    }
  }

  /** One task per nightly kind for today, if it is not already there. */
  private async seedDaily(): Promise<void> {
    const today = new Date().toISOString().slice(0, 10);
    for (const kind of DAILY_KINDS) {
      await this.tasks.schedule({
        kind,
        payload: { id: today },
        idempotencyKey: key.daily(kind, today),
        // Now, not tonight: the first run should not wait a day to prove it works.
        runAt: new Date(),
      });
    }
  }
}
