import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as Sentry from '@sentry/node';

import type { ErrorContext, ErrorReporter } from './error-reporter.interface';
import { redact } from './error-reporter.interface';

/**
 * Production error reporting.
 *
 * Only used when SENTRY_DSN is set — see `.env.example`. Nothing here is
 * required to run the server, which is deliberate: an observability
 * dependency that can stop a deploy is worse than no observability.
 */
@Injectable()
export class SentryErrorReporter implements ErrorReporter, OnModuleInit {
  readonly name = 'sentry';
  private readonly log = new Logger('Sentry');
  private ready = false;

  constructor(private config: ConfigService) {}

  isConfigured(): boolean {
    return !!this.config.get('SENTRY_DSN');
  }

  onModuleInit() {
    if (!this.isConfigured() || this.ready) return;

    Sentry.init({
      dsn: this.config.get<string>('SENTRY_DSN'),
      environment: this.config.get('NODE_ENV', 'development'),
      release: this.config.get<string>('APP_VERSION'),
      // Sampled, not everything: full tracing on every request is expensive
      // and mostly duplicates what the request log already says.
      tracesSampleRate: Number(this.config.get('SENTRY_TRACES_SAMPLE_RATE', '0.1')),
      // Sentry attaches request bodies and headers by default, and ours carry
      // passwords and bearer tokens. Off, and then redacted again below.
      sendDefaultPii: false,
      beforeSend: (event) => {
        if (event.request) {
          delete event.request.cookies;
          delete event.request.headers;
          if (event.request.data) event.request.data = redact(event.request.data);
        }
        return event;
      },
    });

    this.ready = true;
    this.log.log(`Error reporting enabled (${this.config.get('NODE_ENV', 'development')})`);
  }

  captureException(error: unknown, context: ErrorContext = {}) {
    Sentry.withScope((scope) => {
      this.apply(scope, context);
      Sentry.captureException(error);
    });
  }

  captureMessage(message: string, context: ErrorContext = {}) {
    Sentry.withScope((scope) => {
      this.apply(scope, context);
      Sentry.captureMessage(message, 'warning');
    });
  }

  private apply(scope: Sentry.Scope, context: ErrorContext) {
    // The id is a tag rather than extra data so reports can be searched by it
    // and matched against the HTTP log line for the same request.
    if (context.requestId) scope.setTag('request_id', context.requestId);
    if (context.method) scope.setTag('http.method', context.method);
    if (context.path) scope.setTag('http.path', context.path);
    // Id only. A name or email in a crash report is personal data we have no
    // reason to send anywhere.
    if (context.userId) scope.setUser({ id: context.userId });
    if (context.extra) scope.setExtras(redact(context.extra) as Record<string, unknown>);
  }
}
