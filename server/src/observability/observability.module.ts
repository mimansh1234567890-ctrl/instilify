import { Global, Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';

import { BigIntSerializerInterceptor } from '../common/bigint-serializer.interceptor';
import { AllExceptionsFilter } from './all-exceptions.filter';
import { ConsoleErrorReporter } from './console.reporter';
import { ERROR_REPORTER } from './error-reporter.interface';
import { MetricsController } from './metrics.controller';
import { MetricsInterceptor } from './metrics.interceptor';
import { MetricsService } from './metrics.service';
import { SentryErrorReporter } from './sentry.reporter';

/**
 * Knowing what the server is doing: errors reported, requests measured.
 *
 * Global so any service can inject the reporter, and so the filter and
 * interceptor apply everywhere rather than being remembered per controller.
 */
@Global()
@Module({
  imports: [ConfigModule],
  controllers: [MetricsController],
  providers: [
    MetricsService,
    ConsoleErrorReporter,
    SentryErrorReporter,
    {
      provide: ERROR_REPORTER,
      inject: [ConfigService, ConsoleErrorReporter, SentryErrorReporter],
      useFactory: (config: ConfigService, console: ConsoleErrorReporter, sentry: SentryErrorReporter) => {
        if (sentry.isConfigured()) return sentry;
        if (config.get('NODE_ENV') === 'production') {
          new Logger('Observability').warn(
            'SENTRY_DSN is not set — errors will only be written to this container’s logs, which are lost when it restarts.',
          );
        }
        return console;
      },
    },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: MetricsInterceptor },
    // After the metrics interceptor, so it is the last thing to touch the
    // response before serialization.
    { provide: APP_INTERCEPTOR, useClass: BigIntSerializerInterceptor },
  ],
  exports: [ERROR_REPORTER, MetricsService],
})
export class ObservabilityModule {}
