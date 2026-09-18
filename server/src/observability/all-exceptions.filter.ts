import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Inject,
  type ExceptionFilter,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';

import { ERROR_REPORTER, type ErrorReporter } from './error-reporter.interface';
import { ProviderNotConfiguredError } from '../payments/payment-provider.interface';

/**
 * The last thing that runs before a client sees a failure.
 *
 * There was no filter at all, so an unexpected throw produced a bare 500 that
 * nothing recorded, and a Prisma error surfaced its own message — which names
 * tables and columns, and tells an attacker the shape of the database.
 *
 * Two rules:
 *   - Expected failures keep their status and their message. A user who typed
 *     a bad email should be told that.
 *   - Unexpected failures return a generic message and a request id, and the
 *     real one goes to the error reporter. The id is what turns "it broke" into
 *     a searchable report.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(@Inject(ERROR_REPORTER) private reporter: ErrorReporter) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { requestId?: string; user?: { id?: string } }>();
    const requestId = req.requestId;

    const { status, body, report } = this.translate(exception);

    if (report) {
      this.reporter.captureException(exception, {
        requestId,
        userId: req.user?.id,
        method: req.method,
        path: req.originalUrl,
      });
    }

    res.status(status).json({
      ...body,
      statusCode: status,
      // Echoed so a user can quote it in a support message and it can be found
      // in the logs and in Sentry without guessing at timestamps.
      requestId,
    });
  }

  private translate(exception: unknown): {
    status: number;
    body: Record<string, unknown>;
    report: boolean;
  } {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      return {
        status,
        body: typeof response === 'string' ? { message: response } : (response as Record<string, unknown>),
        // 4xx is the client's problem and would drown out real faults; only
        // server-side failures are worth reporting.
        report: status >= 500,
      };
    }

    // A provider with no credentials is a deployment state, not a crash. It
    // was a 500 reported to error monitoring, so an unconfigured sandbox
    // manufactured server-fault alerts and told the caller nothing. 503
    // describes it honestly and invites a retry once configured. Deliberately
    // narrow: only this error type, so a genuine provider failure still
    // surfaces as the 500 it is.
    if (exception instanceof ProviderNotConfiguredError) {
      return {
        status: HttpStatus.SERVICE_UNAVAILABLE,
        body: { message: 'This payment provider is not configured on this server' },
        report: false,
      };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      /*
       * The same rule as the `HttpException` branch above, which this one used
       * to ignore.
       *
       * It reported every known Prisma error, so a duplicate email on sign-up
       * and a row that simply was not there both arrived in error monitoring as
       * exceptions — exactly the "drown out real faults" the comment twenty
       * lines up warns about. A monitor full of 409s is a monitor nobody reads.
       *
       * An unreachable database is still reported: it translates to 503, and a
       * code nobody has mapped still translates to 500.
       */
      const translated = this.translatePrisma(exception);
      return { ...translated, report: translated.status >= 500 };
    }

    if (exception instanceof Prisma.PrismaClientValidationError) {
      // A malformed query is our bug, not the caller's, so it is reported —
      // but the message names our schema, so it is not returned.
      return { status: HttpStatus.BAD_REQUEST, body: { message: 'Invalid request' }, report: true };
    }

    // body-parser errors (PayloadTooLargeError, entity.parse.failed, unsupported
    // charset, …) are thrown before any controller and are plain Errors, not
    // HttpExceptions — so they fell through to the 500 below and, worse, were
    // reported to error monitoring as server faults. They carry a numeric
    // status and an `expose` flag saying the message is safe to show. A client
    // sending an 8 MB body is a 413, not a page for an on-call engineer.
    const parserError = this.translateBodyParser(exception);
    if (parserError) return parserError;

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      body: { message: 'Something went wrong on our end' },
      report: true,
    };
  }

  /**
   * Errors thrown by Express's body parser, keyed off the numeric status they
   * already carry. Returns null for anything that is not one of them, so the
   * caller falls through to the generic 500.
   */
  private translateBodyParser(exception: unknown): {
    status: number;
    body: Record<string, unknown>;
    report: boolean;
  } | null {
    if (typeof exception !== 'object' || exception === null) return null;
    const e = exception as { status?: number; statusCode?: number; type?: string; expose?: boolean };
    const status = e.status ?? e.statusCode;
    // Only trust body-parser's own signal that this is a safe, client-facing
    // 4xx: `expose === true` and a status it set itself.
    if (typeof status !== 'number' || status < 400 || status >= 500 || e.expose !== true) {
      return null;
    }
    const messages: Record<number, string> = {
      [HttpStatus.PAYLOAD_TOO_LARGE]: 'Request body is too large',
      [HttpStatus.BAD_REQUEST]: 'Request body could not be read',
      [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: 'Unsupported content type',
    };
    return {
      status,
      body: { message: messages[status] ?? 'Invalid request' },
      report: false,
    };
  }

  /**
   * Prisma codes that mean something a caller can act on.
   *
   * The messages are deliberately generic. Prisma's own text includes the
   * constraint and column names, which is a free map of the schema.
   */
  private translatePrisma(e: Prisma.PrismaClientKnownRequestError) {
    switch (e.code) {
      case 'P2002':
        return { status: HttpStatus.CONFLICT, body: { message: 'That already exists' } };
      case 'P2025':
        return { status: HttpStatus.NOT_FOUND, body: { message: 'Not found' } };
      case 'P2003':
        return { status: HttpStatus.BAD_REQUEST, body: { message: 'Referenced record does not exist' } };
      case 'P1001':
      case 'P1002':
        // The database is unreachable. 503 rather than 500 so a load balancer
        // treats it as this instance being unwell.
        return { status: HttpStatus.SERVICE_UNAVAILABLE, body: { message: 'Service temporarily unavailable' } };
      default:
        return { status: HttpStatus.INTERNAL_SERVER_ERROR, body: { message: 'Something went wrong on our end' } };
    }
  }
}
