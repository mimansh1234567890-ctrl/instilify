import { CallHandler, ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';

import { MetricsService } from './metrics.service';

/**
 * Times every request and records how it ended.
 *
 * Both the success and the failure path are recorded — measuring only
 * successes hides exactly the requests worth knowing about.
 */
@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(private metrics: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const http = context.switchToHttp();
    const req = http.getRequest<Request & { route?: { path?: string } }>();
    const res = http.getResponse<Response>();
    const done = this.metrics.httpDuration.startTimer();

    const record = (status: number) => {
      // The route *template* — `/api/uploads/:id/url`, never
      // `/api/uploads/9f3.../url`. A raw URL as a label is one series per file
      // and the fastest way to bring down a metrics backend.
      const route = req.route?.path ?? 'unmatched';
      const labels = { method: req.method, route };
      done(labels);
      this.metrics.httpRequests.inc({ ...labels, status: String(status) });
    };

    return next.handle().pipe(
      tap({
        next: () => record(res.statusCode),
        // On a thrown exception the response has not been written yet, so
        // res.statusCode is still 200. The filter decides the real status,
        // and an HttpException carries it.
        error: (err: { status?: number; getStatus?: () => number }) =>
          record(err?.getStatus?.() ?? err?.status ?? 500),
      }),
    );
  }
}
