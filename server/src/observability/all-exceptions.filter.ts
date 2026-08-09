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

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      return { ...this.translatePrisma(exception), report: true };
    }

    if (exception instanceof Prisma.PrismaClientValidationError) {
      // A malformed query is our bug, not the caller's, so it is reported —
      // but the message names our schema, so it is not returned.
      return { status: HttpStatus.BAD_REQUEST, body: { message: 'Invalid request' }, report: true };
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      body: { message: 'Something went wrong on our end' },
      report: true,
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
