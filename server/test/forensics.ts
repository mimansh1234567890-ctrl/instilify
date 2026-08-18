import { appendFileSync } from 'fs';

/**
 * TEMPORARY — lossless capture for the remaining e2e flake.
 *
 * ── Why this exists in this shape ──────────────────────────────────────
 *
 * A run failed on clean code with ten failing tests and the only surviving
 * record was the count, because the runner greped `^Tests:` from a pipe. A
 * failed run with complete evidence is worth more than ten green ones without
 * it, so this records what a failure would need: which hook, which request,
 * which URL, which status, which body.
 *
 * ── Why it buffers ─────────────────────────────────────────────────────
 *
 * An earlier attempt wrote to stdout from inside `beforeEach`, and the failure
 * stopped reproducing for five consecutive runs — synchronous writes in a
 * timing-sensitive hook changed the scheduling enough to hide the bug. So
 * nothing here touches the event loop during a hook: entries go into an array,
 * and the whole buffer is flushed once, in `afterAll`, after the last
 * assertion has run.
 *
 * Nothing in this file is imported by application code.
 */

type Entry = { t: number; kind: string; detail: string };

const started = Date.now();
const buffer: Entry[] = [];

/** In-memory only. No I/O, no formatting, no allocation beyond the row. */
export function note(kind: string, detail: string): void {
  buffer.push({ t: Date.now() - started, kind, detail });
}

/**
 * Patches supertest once so every request is recorded without a single call
 * site changing. `end` is its only exit point.
 */
export function captureRequests(request: any): void {
  const proto = request?.Test?.prototype;
  if (!proto || proto.__forensicsPatched) return;

  const originalEnd = proto.end;
  proto.end = function patched(this: any, cb: any) {
    const at = Date.now();
    return originalEnd.call(this, (err: any, res: any) => {
      const ms = Date.now() - at;
      // Only non-2xx and slow calls: recording every request would make the
      // buffer useless and the allocation noticeable.
      if (!res || res.status >= 400) {
        note(
          'http',
          `${this.method ?? '?'} ${this.url ?? this.path ?? '?'} → ${res?.status ?? 'no-response'} ` +
            `${ms}ms ${JSON.stringify(res?.body ?? {}).slice(0, 300)}` +
            `${err ? ` err=${String(err).slice(0, 200)}` : ''}`,
        );
      } else if (ms > 5000) {
        note('slow-http', `${this.method ?? '?'} ${this.url ?? '?'} → ${res.status} ${ms}ms`);
      }
      if (cb) cb(err, res);
    });
  };
  proto.__forensicsPatched = true;
}

/**
 * Times a hook, and if it overruns, records what the process is waiting on.
 *
 * The CPU profile of a healthy run is 92.9% idle, so the remaining stalls are a
 * wait rather than a computation, and postgres was observed unblocked
 * throughout one. That leaves the question of which handle is outstanding,
 * which is exactly what `getActiveResourcesInfo` answers. The watchdog is a
 * timer, which is only reliable because the loop is no longer saturated -- it
 * would have been useless before the hashing fix.
 */
export async function timed<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const at = Date.now();
  let fired = 0;
  const watchdog = setInterval(() => {
    // Bounded: jest starts the next beforeEach after a hook timeout while the
    // previous call is still pending, so an unbounded watchdog reports mostly
    // its own accumulated timers.
    if (++fired > 3) { clearInterval(watchdog); return; }
    const counts = new Map<string, number>();
    for (const r of (process as any).getActiveResourcesInfo?.() ?? []) {
      counts.set(r, (counts.get(r) ?? 0) + 1);
    }
    const summary = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k}=${v}`)
      .join(' ');
    const rssMb = Math.round(process.memoryUsage().rss / 1048576);
    const cpu = process.cpuUsage();
    const cpuS = ((cpu.user + cpu.system) / 1e6).toFixed(0);
    note(
      'stall',
      `${label} still pending after ${Date.now() - at}ms | ${summary} | ` +
        `rss=${rssMb}MB cpu=${cpuS}s`,
    );
  }, 8000);
  if (typeof watchdog.unref === 'function') watchdog.unref();

  try {
    const out = await fn();
    note('hook', `${label} ok ${Date.now() - at}ms`);
    return out;
  } catch (err) {
    note('hook', `${label} THREW ${Date.now() - at}ms ${String(err).slice(0, 300)}`);
    throw err;
  } finally {
    clearInterval(watchdog);
  }
}

/**
 * Written once, at the very end of a suite.
 *
 * Appends rather than truncates, so several suites in one jest process each add
 * their own section to the same artefact.
 */
export function flush(suite: string): void {
  if (buffer.length === 0) return;
  const lines = buffer.map((e) => `[${(e.t / 1000).toFixed(1)}s] ${e.kind}: ${e.detail}`);
  try {
    appendFileSync(
      process.env.FORENSICS_FILE ?? '/tmp/instilify-forensics/harness.log',
      `\n===== ${suite} =====\n${lines.join('\n')}\n`,
    );
  } catch {
    // A diagnostic that breaks the run it is diagnosing is worse than none.
  }
  buffer.length = 0;
}
