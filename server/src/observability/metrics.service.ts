import { Injectable } from '@nestjs/common';
import { Counter, Histogram, Registry, collectDefaultMetrics } from 'prom-client';

/**
 * Numbers about the running process, in Prometheus format.
 *
 * Nothing measured anything, so questions like "is checkout slower than last
 * week" or "how often do payouts fail" had no answer except reading logs.
 *
 * Deliberately few metrics. Each one is a series per label combination, and an
 * unbounded label — a user id, a file id, a raw URL — multiplies into
 * thousands of series and takes the metrics backend down with it. Routes are
 * therefore recorded as their path *template*, not the requested URL.
 */
@Injectable()
export class MetricsService {
  readonly registry = new Registry();

  readonly httpRequests = new Counter({
    name: 'http_requests_total',
    help: 'HTTP requests, by method, route template and status',
    labelNames: ['method', 'route', 'status'] as const,
    registers: [this.registry],
  });

  readonly httpDuration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'How long requests take',
    labelNames: ['method', 'route'] as const,
    // Buckets chosen around what matters here: sub-100ms is fine, past two
    // seconds a user has already noticed.
    buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10],
    registers: [this.registry],
  });

  /**
   * Money movement, counted separately.
   *
   * A rise in failed postings is the alert worth waking up for, and it is
   * invisible in HTTP status codes — a refused payout is a well-handled 400.
   */
  readonly ledgerPostings = new Counter({
    name: 'ledger_postings_total',
    help: 'Ledger postings, by kind and outcome',
    labelNames: ['kind', 'outcome'] as const,
    registers: [this.registry],
  });

  readonly webhooksReceived = new Counter({
    name: 'webhooks_received_total',
    help: 'Provider webhooks, by provider, type and outcome',
    labelNames: ['provider', 'type', 'outcome'] as const,
    registers: [this.registry],
  });

  constructor() {
    // Event loop lag, heap, GC, handles — the things that explain a slow
    // server when every individual query looks fast.
    collectDefaultMetrics({ register: this.registry, prefix: 'instilify_' });
  }

  scrape(): Promise<string> {
    return this.registry.metrics();
  }
}
