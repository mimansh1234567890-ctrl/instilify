import { Injectable, Logger, type NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Gives every request an id and logs how it went.
 *
 * Without one, a user reporting "my payout failed at about 4pm" leaves you
 * grepping timestamps across interleaved requests. With one, the id comes back
 * in the response header, and every line for that request shares it.
 *
 * An inbound `x-request-id` is honoured so a trace survives a proxy or a
 * client that already generated one.
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  private readonly log = new Logger('HTTP');

  use(req: Request, res: Response, next: NextFunction) {
    const requestId = (req.headers['x-request-id'] as string) || randomUUID();
    (req as Request & { requestId: string }).requestId = requestId;
    res.setHeader('x-request-id', requestId);

    const started = Date.now();

    res.on('finish', () => {
      const ms = Date.now() - started;
      const { method, originalUrl } = req;
      const status = res.statusCode;

      // Health checks would otherwise dominate the log — an orchestrator hits
      // them every few seconds forever.
      if (originalUrl.startsWith('/api/health')) return;

      const line = `${method} ${originalUrl} ${status} ${ms}ms id=${requestId}`;

      // Server faults are the ones worth waking up for; client errors are
      // usually the client's problem and belong at warn.
      if (status >= 500) this.log.error(line);
      else if (status >= 400) this.log.warn(line);
      else this.log.log(line);
    });

    next();
  }
}
