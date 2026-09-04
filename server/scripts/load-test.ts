#!/usr/bin/env node
/**
 * Instilify Load Test Suite
 * 
 * Runs sequential and concurrent HTTP requests against the API to measure
 * response times, throughput, and error rates under load.
 * 
 * Usage:
 *   ts-node scripts/load-test.ts [base-url]
 *
 * ── The default was wrong, so this had never run ───────────────────────
 *
 * It read `http://localhost:8080/api`, and `main.ts` listens on `PORT`,
 * default 3001. Nothing was on 8080, so every request in every benchmark
 * failed with a connection error and the script reported latencies for
 * failures. The web dashboard's API base had the same mistake, in the same
 * two halves.
 *
 * The default now matches the server. Pass a base URL to point it elsewhere —
 * and read it twice before you do, because this is a tool that generates
 * traffic and registers accounts.
 */

const BASE_URL = process.argv[2] || 'http://localhost:3001/api';

interface Result {
  endpoint: string;
  method: string;
  status: number;
  latencyMs: number;
  error?: string;
}

const results: Result[] = [];

async function request(method: string, path: string, body?: object): Promise<Result> {
  const url = `${BASE_URL}${path}`;
  const start = performance.now();
  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const latencyMs = Math.round(performance.now() - start);
    return { endpoint: `${method} ${path}`, method, status: res.status, latencyMs };
  } catch (err: unknown) {
    const latencyMs = Math.round(performance.now() - start);
    return { endpoint: `${method} ${path}`, method, status: 0, latencyMs, error: (err as Error).message };
  }
}

async function sequentialBenchmark() {
  console.log('\n═══════════════════════════════════════════');
  console.log('  SEQUENTIAL BENCHMARK (Single Requests)');
  console.log('═══════════════════════════════════════════\n');

  /*
   * Two of these did not exist. `/health` is `/health/live` — there is no bare
   * one — and `/discover` is a prefix with no route on it; the creator search
   * is `/discover/creators`. Both answered 404 in a column headed by a status
   * emoji that treats anything under 500 as fine, so the run looked healthy
   * while measuring the latency of a missing route.
   */
  const endpoints = [
    { method: 'GET', path: '/health/live' },
    { method: 'GET', path: '/health/ready' },
    { method: 'POST', path: '/auth/login', body: { email: 'test@instilify.com', password: 'wrong' } },
    { method: 'GET', path: '/campaigns' },
    { method: 'GET', path: '/discover/creators' },
  ];

  for (const ep of endpoints) {
    const r = await request(ep.method, ep.path, ep.body);
    results.push(r);
    const statusEmoji = r.status >= 200 && r.status < 400 ? '✅' : r.status === 401 ? '🔒' : '❌';
    console.log(`  ${statusEmoji} ${r.endpoint.padEnd(35)} ${String(r.status).padEnd(6)} ${r.latencyMs}ms`);
  }
}

async function concurrentBenchmark(concurrency: number) {
  console.log(`\n═══════════════════════════════════════════`);
  console.log(`  CONCURRENT BENCHMARK (${concurrency}x parallel)`);
  console.log(`═══════════════════════════════════════════\n`);

  const start = performance.now();
  const promises = Array.from({ length: concurrency }, () => request('GET', '/health/live'));
  const batchResults = await Promise.all(promises);
  const totalMs = Math.round(performance.now() - start);

  results.push(...batchResults);

  const successes = batchResults.filter(r => r.status === 200).length;
  const failures = batchResults.length - successes;
  const avgLatency = Math.round(batchResults.reduce((s, r) => s + r.latencyMs, 0) / batchResults.length);
  const p99 = batchResults.map(r => r.latencyMs).sort((a, b) => a - b)[Math.floor(batchResults.length * 0.99)];

  console.log(`  Requests:   ${concurrency}`);
  console.log(`  Successes:  ${successes}`);
  console.log(`  Failures:   ${failures}`);
  console.log(`  Total Time: ${totalMs}ms`);
  console.log(`  Avg Latency: ${avgLatency}ms`);
  console.log(`  P99 Latency: ${p99}ms`);
  console.log(`  Throughput:  ${Math.round((concurrency / totalMs) * 1000)} req/s`);
}

/**
 * Whether an account can be ground down by guessing.
 *
 * ── What this used to measure ──────────────────────────────────────────
 *
 * Thirty attempts against thirty different addresses, counting 429s. Both
 * halves were wrong. Per-account lockout triggers on repeated failures against
 * *one* account, so one attempt each against thirty could never fire it. And
 * the lockout answers 401, deliberately — 429 would tell an attacker they had
 * found a real account worth locking, which is the enumeration leak the whole
 * path exists to avoid.
 *
 * So it reported "Not triggered" against a defence that was working, which is
 * worse than not testing it: an operator reading that output would go looking
 * for a bug that is not there, or ship believing they have no protection.
 *
 * What is observable is the outcome: after enough wrong guesses, the *correct*
 * password stops working too.
 */
async function loginStressTest() {
  console.log(`\n═══════════════════════════════════════════`);
  console.log(`  LOGIN LOCKOUT CHECK`);
  console.log(`═══════════════════════════════════════════\n`);

  const email = `loadtest-${Date.now()}@instilify.invalid`;
  const password = 'password123';

  const registered = await request('POST', '/auth/register', {
    name: 'load', email, password, role: 'CREATOR',
  });
  results.push(registered);

  if (registered.status !== 201) {
    console.log(`  Could not create an account (${registered.status}) — skipping.`);
    console.log(`  This check needs a writable database, not just a reachable API.`);
    return;
  }

  const attempts = 12; // The threshold is ten; two past it.
  let refused = 0;
  for (let i = 0; i < attempts; i++) {
    const r = await request('POST', '/auth/login', { email, password: 'wrong-password' });
    results.push(r);
    if (r.status === 401) refused++;
  }

  // The assertion: the right password, on a locked account.
  const afterLock = await request('POST', '/auth/login', { email, password });
  results.push(afterLock);
  const lockedOut = afterLock.status === 401;

  console.log(`  Wrong-password attempts: ${attempts} (refused: ${refused})`);
  console.log(`  Correct password afterwards: ${afterLock.status}`);
  console.log(`  Per-account lockout: ${lockedOut ? '✅ holding' : '❌ NOT holding — the account is still reachable by guessing'}`);
  if (lockedOut) {
    console.log(`  Answers 401, not 429, so a locked account is indistinguishable from a wrong password.`);
  }
}

function printSummary() {
  console.log('\n═══════════════════════════════════════════');
  console.log('  SUMMARY');
  console.log('═══════════════════════════════════════════\n');

  /*
   * A 404 is not a success.
   *
   * `status < 500` counted one as though it were, so a run whose concurrent
   * benchmark scored 0 successes out of 200 still printed "Successful: 269,
   * Server Errors: 0" — which is the line an operator reads and believes.
   * Refusals (401/403) are expected here and counted apart, because half these
   * endpoints are meant to refuse an unauthenticated caller.
   */
  const total = results.length;
  const ok = results.filter(r => r.status >= 200 && r.status < 300).length;
  const refused = results.filter(r => r.status === 401 || r.status === 403).length;
  const notFound = results.filter(r => r.status === 404).length;
  const errors = results.filter(r => r.status === 0 || r.status >= 500).length;
  const other = total - ok - refused - notFound - errors;
  const latencies = results.map(r => r.latencyMs).sort((a, b) => a - b);
  const at = (q: number) => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * q))];

  console.log(`  Total Requests:  ${total}`);
  console.log(`  2xx:             ${ok}`);
  console.log(`  Refused (401/3): ${refused}  — expected on the guarded routes`);
  console.log(`  Not found (404): ${notFound}${notFound > 0 ? '  ← a route this script asks for does not exist' : ''}`);
  console.log(`  Other 4xx:       ${other}`);
  console.log(`  Server Errors:   ${errors}`);
  console.log(`  Latency p50:     ${at(0.5)}ms`);
  console.log(`  Latency p95:     ${at(0.95)}ms`);
  console.log(`  Latency p99:     ${at(0.99)}ms`);
  console.log(`  Max:             ${latencies[latencies.length - 1]}ms`);
  console.log('');
}

async function main() {
  console.log(`\n🚀 Instilify Load Test — Target: ${BASE_URL}\n`);

  await sequentialBenchmark();
  await concurrentBenchmark(50);
  await concurrentBenchmark(200);
  await loginStressTest();
  printSummary();
}

main().catch(console.error);
