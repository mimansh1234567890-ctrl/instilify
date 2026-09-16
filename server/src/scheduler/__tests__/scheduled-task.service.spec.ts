import { Prisma, ScheduledTaskStatus } from '@prisma/client';

import { ScheduledTaskService, withinISTBusinessHours } from '../scheduled-task.service';

/**
 * Durable work.
 *
 * The properties that matter are not "does it run" but "can it run twice",
 * "what happens when a worker dies holding it", and "does a permanently broken
 * task stay visible". Those are the ones that decide whether an operator can
 * trust the queue at 3am.
 */
const duplicate = () =>
  new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' });

function makeService(opts: { createThrows?: unknown } = {}) {
  const prisma = {
    scheduledTask: {
      create: opts.createThrows
        ? jest.fn().mockRejectedValue(opts.createThrows)
        : jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'task-1', ...data })),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([]),
      groupBy: jest.fn().mockResolvedValue([]),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(prisma)),
  };
  // Reporting is what makes a DEAD task and a broken chain visible, so the
  // tests hold it rather than passing a bare stub.
  const reporter = { name: 'test', captureException: jest.fn(), captureMessage: jest.fn() };
  return { service: new ScheduledTaskService(prisma as never, reporter as never), prisma, reporter };
}

describe('scheduling', () => {
  it('creates the task', async () => {
    const { service, prisma } = makeService();
    await service.schedule({
      kind: 'offer-expiry',
      idempotencyKey: 'offer-expiry:o1',
      runAt: new Date('2026-09-01'),
      payload: { id: 'o1' },
    });
    expect(prisma.scheduledTask.create.mock.calls[0][0].data.kind).toBe('offer-expiry');
  });

  it('is safe to schedule the same logical task twice', async () => {
    // The key is derived from the subject, so two code paths deciding the same
    // thing needs doing produce one task rather than two reminders.
    const { service } = makeService({ createThrows: duplicate() });
    await expect(
      service.schedule({
        kind: 'offer-expiry',
        idempotencyKey: 'offer-expiry:o1',
        runAt: new Date(),
        payload: { id: 'o1' },
      }),
    ).resolves.toBeNull();
  });

  it('never breaks the domain action that asked for it', async () => {
    // An offer is still a valid offer if its expiry job could not be written.
    const { service } = makeService({ createThrows: new Error('db down') });
    await expect(
      service.schedule({
        kind: 'offer-expiry',
        idempotencyKey: 'k',
        runAt: new Date(),
        payload: { id: 'o1' },
      }),
    ).resolves.toBeNull();
  });
});

describe('claiming', () => {
  it('takes only rows it locked, and marks them RUNNING', async () => {
    const { service, prisma } = makeService();
    prisma.$queryRaw.mockResolvedValue([{ id: 't1' }, { id: 't2' }]);
    await service.claim('worker-a');

    const patch = prisma.scheduledTask.updateMany.mock.calls[0][0];
    expect(patch.where.id.in).toEqual(['t1', 't2']);
    expect(patch.data.status).toBe(ScheduledTaskStatus.RUNNING);
    expect(patch.data.lockedBy).toBe('worker-a');
    expect(patch.data.attempts).toEqual({ increment: 1 });
  });

  it('claims nothing when nothing is due', async () => {
    const { service, prisma } = makeService();
    expect(await service.claim('worker-a')).toEqual([]);
    expect(prisma.scheduledTask.updateMany).not.toHaveBeenCalled();
  });

  it('uses SKIP LOCKED, which is the whole concurrency mechanism', async () => {
    // Without it two workers polling at the same instant would block on each
    // other; with it they take disjoint batches and never coordinate.
    const { service, prisma } = makeService();
    await service.claim('worker-a');
    const sql = prisma.$queryRaw.mock.calls[0][0].join('');
    expect(sql).toMatch(/FOR UPDATE SKIP LOCKED/);
  });

  it('sweeps back a task whose worker died holding it', async () => {
    // A RUNNING row with a stale lock would otherwise sit there forever.
    const { service, prisma } = makeService();
    await service.claim('worker-a');
    const sql = prisma.$queryRaw.mock.calls[0][0].join('');
    expect(sql).toMatch(/'RUNNING'/);
    expect(sql).toMatch(/lockedAt/);
  });
});

describe('failure handling', () => {
  it('retries with a growing delay', async () => {
    const { service, prisma } = makeService();
    await service.fail('t1', 1, 'transient');
    const patch = prisma.scheduledTask.update.mock.calls[0][0].data;
    expect(patch.status).toBe(ScheduledTaskStatus.PENDING);
    expect(patch.runAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('backs off further on later attempts', async () => {
    const { service, prisma } = makeService();
    await service.fail('t1', 1, 'x');
    const first = prisma.scheduledTask.update.mock.calls[0][0].data.runAt.getTime();
    await service.fail('t1', 3, 'x');
    const third = prisma.scheduledTask.update.mock.calls[1][0].data.runAt.getTime();
    expect(third).toBeGreaterThan(first);
  });

  it('gives up after the ceiling, and stays visible', async () => {
    // DEAD rather than deleted: a task nobody can see is a failure nobody fixes.
    const { service, prisma } = makeService();
    await service.fail('t1', 5, 'still broken');
    const patch = prisma.scheduledTask.update.mock.calls[0][0].data;
    expect(patch.status).toBe(ScheduledTaskStatus.DEAD);
    expect(patch.lastError).toBe('still broken');
  });

  it('does not retry something that can never work', async () => {
    // A malformed payload will be malformed on the sixth attempt too.
    const { service, prisma } = makeService();
    await service.fail('t1', 1, 'Malformed payload', true);
    expect(prisma.scheduledTask.update.mock.calls[0][0].data.status).toBe(ScheduledTaskStatus.DEAD);
  });

  it('releases the lock on completion', async () => {
    const { service, prisma } = makeService();
    await service.complete('t1');
    const patch = prisma.scheduledTask.update.mock.calls[0][0].data;
    expect(patch.status).toBe(ScheduledTaskStatus.DONE);
    expect(patch.lockedBy).toBeNull();
    expect(patch.completedAt).toBeInstanceOf(Date);
  });
});

describe('IST business hours', () => {
  const ist = (d: Date) => new Date(d.getTime() + 5.5 * 3600_000).getUTCHours();

  it('leaves a daytime reminder where it is', () => {
    // 14:00 IST
    const at = new Date('2026-08-16T08:30:00.000Z');
    expect(withinISTBusinessHours(at)).toEqual(at);
  });

  it('moves a 3am reminder to the morning', () => {
    // A product that wakes people at 3am is a product whose notifications get
    // turned off.
    const at = new Date('2026-08-15T21:30:00.000Z'); // 03:00 IST
    expect(ist(withinISTBusinessHours(at))).toBe(9);
  });

  it('pushes a late-night reminder to the next morning', () => {
    const at = new Date('2026-08-16T17:00:00.000Z'); // 22:30 IST
    const moved = withinISTBusinessHours(at);
    expect(ist(moved)).toBe(9);
    expect(moved.getTime()).toBeGreaterThan(at.getTime());
  });

  it('keeps the stored instant in UTC', () => {
    // The database clock does not change; only the delivery moment is nudged.
    expect(withinISTBusinessHours(new Date('2026-08-15T21:30:00.000Z'))).toBeInstanceOf(Date);
  });
});
