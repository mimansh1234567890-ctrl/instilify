import { Injectable, Logger } from '@nestjs/common';

import type { ErrorContext, ErrorReporter } from './error-reporter.interface';
import { redact } from './error-reporter.interface';

/**
 * The development reporter: prints, and nothing leaves the machine.
 *
 * This is the real fallback, not a stub — a server without a Sentry DSN still
 * needs its errors somewhere a developer will see them, with the same context
 * production gets so the two read alike.
 */
@Injectable()
export class ConsoleErrorReporter implements ErrorReporter {
  readonly name = 'console';
  private readonly log = new Logger('Errors');

  captureException(error: unknown, context: ErrorContext = {}) {
    const err = error instanceof Error ? error : new Error(String(error));
    this.log.error(`${err.message} ${this.describe(context)}`, err.stack);
  }

  captureMessage(message: string, context: ErrorContext = {}) {
    this.log.warn(`${message} ${this.describe(context)}`);
  }

  private describe(context: ErrorContext): string {
    const { requestId, userId, method, path, extra } = context;
    const parts = [
      method && path && `${method} ${path}`,
      requestId && `id=${requestId}`,
      userId && `user=${userId}`,
      extra && Object.keys(extra).length && JSON.stringify(redact(extra)),
    ].filter(Boolean);
    return parts.length ? `(${parts.join(' ')})` : '';
  }
}
