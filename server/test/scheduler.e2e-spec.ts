import type { NestExpressApplication } from '@nestjs/platform-express';

import { PrismaService } from '../src/common/prisma.service';
import { ScheduledTaskService } from '../src/scheduler/scheduled-task.service';
import { assertTestDatabase, bootE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * The locking, against a real Postgres.
 *
 * `FOR UPDATE SKIP LOCKED` is the entire concurrency mechanism and it cannot be
 * tested with a mocked client — the whole question is what two transactions do
 * to each other, which only the database can answer. Everything else about the
 * scheduler is unit-tested; this file exists for the one property that is not
 * a property of the code.
 */
describe('scheduler locking (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let tasks: ScheduledTaskService;

  beforeAll(async () => {
    app = await bootE2E();
    prisma = app.get(PrismaService);
    tasks = app.get(ScheduledTaskService);
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await resetDb(app);
  });

  /**
   * A task that is due, by a margin wider than the two clocks disagree.
   *
   * `claim` asks Postgres `"runAt" <= NOW()`, and this sets `runAt` from the
   * Node process — two clocks, and in Docker on a machine that has slept they
   * drift. Measured at 807ms here, in the direction that happened to be
   * harmless; a second of drift the other way makes a task scheduled "one
   * second ago" not yet due, and every test in this file then claims nothing.
   *
   * That is exactly what was happening: the suite passed alone and failed six
   * ways in a full run, with no timeouts and no assertion about time anywhere
   * in it. A minute is not a slower test — nothing waits for it — it is a
   * margin that does not depend on two clocks agreeing to within a second.
   */
  const due = (key: string) =>
    tasks.schedule({
      kind: 'offer-expiry',
      idempotencyKey: key,
      runAt: new Date(Date.now() - 60_000),
      payload: { id: 'o1' },
    });

  it('gives a due task to exactly one of two workers racing for it', async () => {
    await due('race:1');

    const [a, b] = await Promise.all([tasks.claim('worker-a'), tasks.claim('worker-b')]);
    const claimed = [...a, ...b];

    expect(claimed).toHaveLength(1);
    const row = await prisma.scheduledTask.findFirst();
    expect(row?.status).toBe('RUNNING');
    expect(['worker-a', 'worker-b']).toContain(row?.lockedBy);
  });

  it('splits a batch between workers rather than duplicating it', async () => {
    for (let i = 0; i < 6; i++) await due(`split:${i}`);

    const [a, b] = await Promise.all([tasks.claim('worker-a', 10), tasks.claim('worker-b', 10)]);
    const ids = [...a, ...b].map((t) => t.id);

    expect(ids).toHaveLength(6);
    expect(new Set(ids).size).toBe(6);
  });

  it('does not claim work that is not due yet', async () => {
    await tasks.schedule({
      kind: 'offer-expiry',
      idempotencyKey: 'future:1',
      runAt: new Date(Date.now() + 3_600_000),
      payload: { id: 'o1' },
    });
    expect(await tasks.claim('worker-a')).toEqual([]);
  });

  it('never schedules the same logical task twice', async () => {
    // The key is derived from the subject, so two code paths deciding the same
    // thing needs doing produce one task.
    expect(await due('same:key')).not.toBeNull();
    expect(await due('same:key')).toBeNull();
    expect(await prisma.scheduledTask.count()).toBe(1);
  });

  it('recovers a task whose worker died holding it', async () => {
    await due('stale:1');
    const [claimed] = await tasks.claim('worker-a');

    // Nobody released it, and the lock is now older than the threshold.
    await prisma.scheduledTask.update({
      where: { id: claimed.id },
      data: { lockedAt: new Date(Date.now() - 10 * 60 * 1000) },
    });

    const recovered = await tasks.claim('worker-b');
    expect(recovered.map((t) => t.id)).toEqual([claimed.id]);
    expect(recovered[0].lockedBy).toBe('worker-b');
    // The attempt count carries, so a task that keeps killing workers still
    // reaches DEAD rather than looping forever.
    expect(recovered[0].attempts).toBe(2);
  });

  it('does not re-run a completed task', async () => {
    await due('done:1');
    const [claimed] = await tasks.claim('worker-a');
    await tasks.complete(claimed.id);
    expect(await tasks.claim('worker-a')).toEqual([]);
  });

  it('puts a failed task back with a later runAt', async () => {
    await due('retry:1');
    const [claimed] = await tasks.claim('worker-a');
    await tasks.fail(claimed.id, claimed.attempts, 'transient');

    const row = await prisma.scheduledTask.findUnique({ where: { id: claimed.id } });
    expect(row?.status).toBe('PENDING');
    expect(row?.runAt.getTime()).toBeGreaterThan(Date.now());
    expect(row?.lockedBy).toBeNull();
    // Not due again yet, so it is not immediately reclaimed in a tight loop.
    expect(await tasks.claim('worker-a')).toEqual([]);
  });

  it('leaves a dead task visible to operations', async () => {
    await due('dead:1');
    const [claimed] = await tasks.claim('worker-a');
    await tasks.fail(claimed.id, 5, 'still broken');

    const stats = await tasks.stats();
    expect(stats.counts.DEAD).toBe(1);
    expect(stats.dead[0].lastError).toBe('still broken');
    // And never picked up again.
    expect(await tasks.claim('worker-a')).toEqual([]);
  });
});
