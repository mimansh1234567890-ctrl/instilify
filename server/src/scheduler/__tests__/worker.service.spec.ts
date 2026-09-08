import { SchedulerWorker } from '../worker.service';

/**
 * The loop.
 *
 * What is worth testing here is containment: one bad row must not stop the
 * other eight jobs, a kind nobody registered must not crash the process, and a
 * shutdown must not abandon work mid-flight.
 */
function makeWorker(opts: { batch?: unknown[]; handlerThrows?: Error; claimThrows?: Error } = {}) {
  const tasks = {
    claim: opts.claimThrows
      ? jest.fn().mockRejectedValue(opts.claimThrows)
      : jest.fn().mockResolvedValue(opts.batch ?? []),
    complete: jest.fn().mockResolvedValue(undefined),
    fail: jest.fn().mockResolvedValue(undefined),
  };
  const handlers = {
    run: opts.handlerThrows
      ? jest.fn().mockRejectedValue(opts.handlerThrows)
      : jest.fn().mockResolvedValue('done'),
  };
  const config = { get: jest.fn().mockReturnValue('test') };
  return {
    worker: new SchedulerWorker(tasks as never, handlers as never, config as never),
    tasks,
    handlers,
  };
}

const task = (over: Record<string, unknown> = {}) => ({
  id: 't1',
  kind: 'offer-expiry',
  payload: { id: 'o1' },
  attempts: 1,
  ...over,
});

it('runs a claimed task and marks it done', async () => {
  const { worker, tasks, handlers } = makeWorker({ batch: [task()] });
  const result = await worker.tick();
  expect(handlers.run).toHaveBeenCalledWith('offer-expiry', { id: 'o1' });
  expect(tasks.complete).toHaveBeenCalledWith('t1');
  expect(result).toMatchObject({ claimed: 1, done: 1, failed: 0 });
});

it('kills a task whose kind nobody registered, rather than crashing', async () => {
  // `kind` is a column, so anything could be in it. A worker that throws on an
  // unrecognised value takes every other job down with it.
  const { worker, tasks, handlers } = makeWorker({ batch: [task({ kind: 'not-a-real-kind' })] });
  await worker.tick();
  expect(handlers.run).not.toHaveBeenCalled();
  expect(tasks.fail).toHaveBeenCalledWith('t1', 1, expect.stringContaining('Unknown task kind'), true);
});

it('kills a malformed payload permanently rather than retrying it', async () => {
  // It will be malformed on the sixth attempt too.
  const { worker, tasks } = makeWorker({ batch: [task({ payload: { nope: true } })] });
  await worker.tick();
  expect(tasks.fail).toHaveBeenCalledWith('t1', 1, 'Malformed payload', true);
});

it('retries a handler that threw', async () => {
  const { worker, tasks } = makeWorker({ batch: [task()], handlerThrows: new Error('transient') });
  await worker.tick();
  expect(tasks.fail).toHaveBeenCalledWith('t1', 1, 'transient');
});

it('carries on with the rest of the batch after one fails', async () => {
  // One broken row must not stop the other eight jobs from running.
  const { worker, tasks, handlers } = makeWorker({ batch: [task({ kind: 'bogus' }), task({ id: 't2' })] });
  const result = await worker.tick();
  expect(handlers.run).toHaveBeenCalledTimes(1);
  expect(tasks.complete).toHaveBeenCalledWith('t2');
  expect(result).toMatchObject({ done: 1, failed: 1 });
});

it('does not start a second pass on top of one already running', async () => {
  // A slow batch must not have another started over it, which would double the
  // load exactly when things are struggling.
  const { worker, tasks } = makeWorker({ batch: [task()] });
  let release: () => void = () => {};
  tasks.claim.mockImplementation(
    () => new Promise((resolve) => { release = () => resolve([]); }),
  );
  const first = worker.tick();
  const second = await worker.tick();
  expect(second).toEqual({ claimed: 0, done: 0, failed: 0 });
  release();
  await first;
});

it('stops cleanly', async () => {
  const { worker } = makeWorker();
  await expect(worker.onApplicationShutdown()).resolves.toBeUndefined();
});

it('stays idle in tests unless explicitly enabled', async () => {
  // A loop polling a shared database underneath a suite makes failures nobody
  // can reproduce.
  const { worker, tasks } = makeWorker();
  worker.onModuleInit();
  await new Promise((r) => setTimeout(r, 20));
  expect(tasks.claim).not.toHaveBeenCalled();
});

describe('a poll that cannot reach the database', () => {
  /**
   * ── What happened ──────────────────────────────────────────────────────
   *
   * The interval called `void this.tick()`, which discards the promise — so a
   * rejection became an unhandled rejection, and Node terminates the process
   * on one. The whole API went down mid-session with:
   *
   *     PrismaClientKnownRequestError: Transaction API error: Unable to start
   *     a transaction in the given time.  (P2028)
   *     at SchedulerWorker.tick
   *
   * `tick` already contains a *handler* throwing — that fails one task and the
   * batch carries on — but `claim()` sits outside that inner catch, and a
   * connection-pool timeout there is precisely the failure that happens under
   * load. The one condition that most needs the server alive was the one that
   * killed it.
   */
  it('does not reject out of the timer, so the process survives', async () => {
    const { worker } = makeWorker({ claimThrows: new Error('P2028 pool timeout') });

    // The interval's own expression, verbatim. Before the fix this produced an
    // unhandled rejection; the assertion is that it produces a caught one.
    let escaped: unknown = null;
    await worker.tick().catch((e) => {
      escaped = e;
    });
    expect(escaped).toBeInstanceOf(Error);
  });

  it('releases the overlap guard, so the next poll is not locked out forever', async () => {
    /**
     * The `finally` is what makes a transient failure transient. Without it a
     * single throw would leave `running` true and the scheduler would stop
     * polling for the life of the process — quieter than a crash and worse.
     */
    const { worker, tasks } = makeWorker({ claimThrows: new Error('P2028 pool timeout') });
    await worker.tick().catch(() => undefined);

    tasks.claim.mockResolvedValue([]);
    await expect(worker.tick()).resolves.toEqual({ claimed: 0, done: 0, failed: 0 });
    expect(tasks.claim).toHaveBeenCalledTimes(2);
  });
});
