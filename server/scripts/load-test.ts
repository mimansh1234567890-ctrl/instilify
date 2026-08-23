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
 * Default base URL: http://localhost:8080/api
 */

const BASE_URL = process.argv[2] || 'http://localhost:8080/api';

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

  const endpoints = [
    { method: 'GET', path: '/health' },
    { method: 'GET', path: '/health/ready' },
    { method: 'POST', path: '/auth/login', body: { email: 'test@instilify.com', password: 'wrong' } },
    { method: 'GET', path: '/campaigns' },
    { method: 'GET', path: '/discover' },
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
  const promises = Array.from({ length: concurrency }, () => request('GET', '/health'));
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

async function loginStressTest() {
  console.log(`\n═══════════════════════════════════════════`);
  console.log(`  LOGIN STRESS TEST (Rate Limit Check)`);
  console.log(`═══════════════════════════════════════════\n`);

  const attempts = 30;
  let rateLimited = 0;

  for (let i = 0; i < attempts; i++) {
    const r = await request('POST', '/auth/login', {
      email: `stress${i}@test.com`,
      password: 'wrongpassword',
    });
    results.push(r);
    if (r.status === 429) rateLimited++;
  }

  console.log(`  Total Attempts: ${attempts}`);
  console.log(`  Rate Limited (429): ${rateLimited}`);
  console.log(`  Rate Limiter Working: ${rateLimited > 0 ? '✅ YES' : '⚠️  Not triggered (increase attempts or lower limit)'}`);
}

function printSummary() {
  console.log('\n═══════════════════════════════════════════');
  console.log('  SUMMARY');
  console.log('═══════════════════════════════════════════\n');

  const total = results.length;
  const successes = results.filter(r => r.status >= 200 && r.status < 500).length;
  const errors = results.filter(r => r.status === 0 || r.status >= 500).length;
  const avgLatency = Math.round(results.reduce((s, r) => s + r.latencyMs, 0) / total);
  const maxLatency = Math.max(...results.map(r => r.latencyMs));

  console.log(`  Total Requests:  ${total}`);
  console.log(`  Successful:      ${successes}`);
  console.log(`  Server Errors:   ${errors}`);
  console.log(`  Avg Latency:     ${avgLatency}ms`);
  console.log(`  Max Latency:     ${maxLatency}ms`);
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
