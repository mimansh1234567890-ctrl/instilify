import { Prisma } from '@prisma/client';

import { ScheduledTaskService } from '../scheduled-task.service';
import { TaskHandlersService } from '../task-handlers.service';

/**
 * There is no cron behind any of this.
 *
 * A nightly job queues tomorrow's run before doing today's work, and that is
 * the only thing in the system that creates the next link. `schedule` caught
 * every write failure, logged it, and returned null — which is right for the
 * caller it was written for, a domain action scheduling a one-off: an offer is
 * still a valid offer if its expiry job could not be written.
 *
 * For the chained callers it was quietly wrong. One transient failure to write
 * tomorrow's row stopped that job until somebody restarted the server, since
 * `seedDaily` at boot is the only other thing that seeds one — and the nightly
 * sweep of the money invariants is one of those jobs, so on a server that stays
 * up that is weeks of nobody checking the books. The only trace was a
 * `log.error` on stdout, which the observability module warns in as many words
 * is lost when the container restarts: the evidence vanished at the same moment
 * the problem did.
 *
 * Same method, two kinds of caller, opposite correct behaviour. `required` is
 * how a caller says which it is.
 */

const failToWrite = () => {
  const err: any = new Error('connection terminated');
  err.code = 'P1001';
  return err;
};

function taskService(opts: { createFails?: boolean; duplicate?: boolean } = {}) {
  // The real class, because `isDuplicate` narrows on it — a plain object with a
  // `code` would take the failure branch and the test would prove nothing.
  const duplicate = new Prisma.PrismaClientKnownRequestError('dup', {
    code: 'P2002',
    clientVersion: 'x',
  });

  const prisma: any = {
    scheduledTask: {
      create: jest.fn(async () => {
        if (opts.duplicate) throw duplicate;
        if (opts.createFails) throw failToWrite();
        return { id: 'task-1' };
      }),
      update: jest.fn(async () => ({ id: 'task-1', kind: 'integrity-sweep' })),
    },
  };
  const reporter = { name: 'test', captureException: jest.fn(), captureMessage: jest.fn() };
  return { service: new ScheduledTaskService(prisma, reporter as never), prisma, reporter };
}

const params = (required?: boolean) => ({
  kind: 'integrity-sweep' as const,
  idempotencyKey: 'integrity-sweep:2026-09-17',
  runAt: new Date('2026-09-17T20:00:00Z'),
  ...(required === undefined ? {} : { required }),
});

describe('scheduling a one-off', () => {
  it('still swallows a write failure — the domain action must not fail with it', async () => {
    const { service } = taskService({ createFails: true });
    await expect(service.schedule(params())).resolves.toBeNull();
  });
});

describe('re-queueing a chained job', () => {
  it('THROWS when the next run could not be written, so the retry can try again', async () => {
    const { service } = taskService({ createFails: true });
    await expect(service.schedule(params(true))).rejects.toThrow('connection terminated');
  });

  it('reports it, because nothing else creates that run until a restart', async () => {
    const { service, reporter } = taskService({ createFails: true });

    await expect(service.schedule(params(true))).rejects.toThrow();

    const [message, context] = reporter.captureMessage.mock.calls[0];
    expect(message).toContain('integrity-sweep');
    expect(context.extra.why).toMatch(/until the next restart nothing else will/i);
  });

  it('treats an already-scheduled run as success, not as a failure to report', async () => {
    const { service, reporter } = taskService({ duplicate: true });

    // The idempotency key doing its job. A retry of the same day must not look
    // like the chain breaking.
    await expect(service.schedule(params(true))).resolves.toBeNull();
    expect(reporter.captureMessage).not.toHaveBeenCalled();
  });
});

describe('a task that has run out of retries', () => {
  it('REPORTS, rather than writing the strongest signal it has to stdout', async () => {
    const { service, reporter } = taskService();

    await service.fail('task-1', 5, 'it kept failing');

    const [message, context] = reporter.captureMessage.mock.calls[0];
    expect(message).toMatch(/DEAD/);
    expect(context.extra).toMatchObject({ taskId: 'task-1', kind: 'integrity-sweep', attempts: 5 });
  });

  it('names the job, so a reader can tell a stalled sweep from a stalled email', async () => {
    const { service, reporter } = taskService();
    await service.fail('task-1', 5, 'it kept failing');
    expect(reporter.captureMessage.mock.calls[0][0]).toContain('integrity-sweep');
  });
});

// ── The nightly sweep's own findings ───────────────────────────────────────

function handlers(check: unknown) {
  const reporter = { name: 'test', captureException: jest.fn(), captureMessage: jest.fn() };
  const tasks = { schedule: jest.fn().mockResolvedValue(undefined) };
  const audit = { record: jest.fn(), recordIn: jest.fn() };
  const integrity = { check: jest.fn().mockResolvedValue(check) };
  const stub = () => ({}) as never;

  const service = new TaskHandlersService(
    stub(), audit as never, stub(), stub(), stub(), stub(), stub(),
    stub(), stub(), stub(), stub(), stub(),
    integrity as never, stub(), reporter as never, tasks as never,
  );
  return { service, reporter, tasks };
}

const healthy = {
  healthy: true,
  checkedAt: '2026-09-16T20:00:00.000Z',
  global: { balanced: true, difference: '0' },
  counts: { critical: 0, warning: 0 },
  violations: [],
};

describe('the nightly integrity sweep', () => {
  it('REPORTS CRITICAL VIOLATIONS — the comment said this should page somebody, and it could not', async () => {
    const { service, reporter } = handlers({
      ...healthy,
      healthy: false,
      counts: { critical: 2, warning: 1 },
      violations: [
        { invariant: 'global-double-entry', severity: 'CRITICAL' },
        { invariant: 'escrow-held-negative', severity: 'CRITICAL' },
        { invariant: 'wallet-cache-drift', severity: 'WARNING' },
      ],
    });

    await (service as any).integritySweep();

    const [message, context] = reporter.captureMessage.mock.calls[0];
    expect(message).toContain('2 critical');
    expect(context.extra.invariants).toEqual(['global-double-entry', 'escrow-held-negative']);
  });

  it('keeps the amounts out of it — a report is not a second copy of the books', async () => {
    const { service, reporter } = handlers({
      ...healthy,
      healthy: false,
      counts: { critical: 1, warning: 0 },
      violations: [
        {
          invariant: 'escrow-held-negative',
          severity: 'CRITICAL',
          resourceId: 'esc-1',
          expected: '0',
          actual: '-450000',
          detail: 'held is negative',
        },
      ],
    });

    await (service as any).integritySweep();

    const sent = JSON.stringify(reporter.captureMessage.mock.calls[0][1]);
    expect(sent).not.toContain('450000');
    expect(sent).not.toContain('esc-1');
  });

  it('reports a ledger that does not balance even when no invariant named it', async () => {
    const { service, reporter } = handlers({
      ...healthy,
      global: { balanced: false, difference: '-1' },
    });

    await (service as any).integritySweep();
    expect(reporter.captureMessage.mock.calls[0][0]).toMatch(/does not balance/i);
  });

  it('says nothing on a clean sweep — an alert that fires nightly is ignored by the second week', async () => {
    const { service, reporter } = handlers(healthy);

    await (service as any).integritySweep();
    expect(reporter.captureMessage).not.toHaveBeenCalled();
  });

  it('queues tomorrow before it works, and marks that run as one nothing else will create', async () => {
    const { service, tasks } = handlers(healthy);

    await (service as any).daily('integrity-sweep', '2026-09-16', async () => 0);

    const queued = tasks.schedule.mock.calls[0][0];
    expect(queued.required).toBe(true);
    expect(queued.payload).toEqual({ id: '2026-09-17' });
  });
});
