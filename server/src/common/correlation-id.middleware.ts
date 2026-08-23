import { Injectable, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Request, Response, NextFunction } from 'express';

/**
 * Stamps every request with a unique correlation id.
 *
 * If the client (or an upstream proxy) sends `x-request-id`, that value is
 * kept — so a single id follows a request from the edge through every hop.
 * Otherwise a UUID v4 is generated here.
 *
 * The id is placed on:
 *   - The request object, so handlers and interceptors can read it.
 *   - The response header, so the client and any proxy in between can
 *     correlate its own logs with the server's.
 *
 * Without this, tracing a 500 seen by one user through the server logs
 * requires matching timestamps by hand — and under concurrency, that is
 * not possible at all.
 */
@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const id =
      (req.headers['x-request-id'] as string)?.trim() || randomUUID();
    // Make it available to everything downstream.
    (req as any).correlationId = id;
    res.setHeader('x-request-id', id);
    next();
  }
}
