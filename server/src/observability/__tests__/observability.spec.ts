import { BadRequestException, ForbiddenException, HttpStatus, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { AllExceptionsFilter } from '../all-exceptions.filter';
import { ProviderNotConfiguredError } from '../../payments/payment-provider.interface';
import { redact } from '../error-reporter.interface';
import { MetricsController } from '../metrics.controller';
import { MetricsService } from '../metrics.service';

/**
 * What a client is told when something breaks, and what is kept back.
 */

function makeHost(req: Record<string, unknown> = {}) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis(), setHeader: jest.fn(), send: jest.fn() };
  const request = { method: 'POST', originalUrl: '/api/wallet/payout', requestId: 'req-1', ...req };
  return {
    host: { switchToHttp: () => ({ getResponse: () => res, getRequest: () => request }) },
    res,
  };
}

function makeFilter() {
  const reporter = { name: 'test', captureException: jest.fn(), captureMessage: jest.fn() };
  return { filter: new AllExceptionsFilter(reporter as never), reporter };
}

const body = (res: { json: jest.Mock }) => res.json.mock.calls[0][0];

describe('AllExceptionsFilter', () => {
  it('keeps the status and message of an expected failure', () => {
    const { filter } = makeFilter();
    const { host, res } = makeHost();
    filter.catch(new BadRequestException('Insufficient balance'), host as never);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(body(res).message).toBe('Insufficient balance');
  });

  it('does not report 4xx, which is the caller’s problem', () => {
    const { filter, reporter } = makeFilter();
    const { host } = makeHost();
    filter.catch(new NotFoundException('No such campaign'), host as never);
    expect(reporter.captureException).not.toHaveBeenCalled();
  });

  it('reports an unexpected throw and tells the client nothing about it', () => {
    const { filter, reporter } = makeFilter();
    const { host, res } = makeHost();
    filter.catch(new Error('connect ECONNREFUSED 10.0.0.4:5432'), host as never);

    expect(res.status).toHaveBeenCalledWith(500);
    // The internal address stays internal.
    expect(body(res).message).toBe('Something went wrong on our end');
    expect(JSON.stringify(body(res))).not.toContain('10.0.0.4');
    expect(reporter.captureException).toHaveBeenCalled();
  });

  it('returns the request id so a user can quote it', () => {
    const { filter } = makeFilter();
    const { host, res } = makeHost();
    filter.catch(new Error('boom'), host as never);
    expect(body(res).requestId).toBe('req-1');
    expect(body(res).statusCode).toBe(500);
  });

  it('passes the request id and user to the reporter', () => {
    const { filter, reporter } = makeFilter();
    const { host } = makeHost({ user: { id: 'user-9' } });
    filter.catch(new Error('boom'), host as never);
    expect(reporter.captureException.mock.calls[0][1]).toMatchObject({
      requestId: 'req-1',
      userId: 'user-9',
      method: 'POST',
      path: '/api/wallet/payout',
    });
  });

  it('maps an oversized body to 413 and does not report it as a server fault', () => {
    // body-parser throws a plain Error with a numeric status and expose flag,
    // before any controller. It used to fall through to the 500 branch and be
    // sent to error monitoring — so any client posting a large body could
    // manufacture server-fault alerts.
    const { filter, reporter } = makeFilter();
    const { host, res } = makeHost();
    const e = Object.assign(new Error('request entity too large'), {
      status: 413,
      statusCode: 413,
      type: 'entity.too.large',
      expose: true,
    });
    filter.catch(e, host as never);

    expect(res.status).toHaveBeenCalledWith(413);
    expect(body(res).message).toBe('Request body is too large');
    expect(reporter.captureException).not.toHaveBeenCalled();
  });

  it('does not treat an internal Error with a stray status as a client error', () => {
    // Only body-parser errors set expose:true. A random thrown object with a
    // status but no expose must still be a reported 500, or an attacker could
    // dress a server fault up as a 4xx to dodge alerting.
    const { filter, reporter } = makeFilter();
    const { host, res } = makeHost();
    const e = Object.assign(new Error('boom'), { status: 400 });
    filter.catch(e, host as never);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(reporter.captureException).toHaveBeenCalled();
  });

  it('answers 503 for an unconfigured provider, and does not page anyone', () => {
    // RT-P2-2: this was a 500 reported as a server fault, so an unconfigured
    // sandbox manufactured alerts and told the caller nothing useful.
    const { filter, reporter } = makeFilter();
    const { host, res } = makeHost();
    filter.catch(new ProviderNotConfiguredError('cashfree'), host as never);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(body(res).message).toMatch(/not configured/i);
    expect(reporter.captureException).not.toHaveBeenCalled();
  });

  it('still reports a genuine provider failure as a 500', () => {
    // The mapping is deliberately narrow — only the configuration case.
    const { filter, reporter } = makeFilter();
    const { host, res } = makeHost();
    filter.catch(new Error('cashfree returned 502'), host as never);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(reporter.captureException).toHaveBeenCalled();
  });

  it('turns a unique-constraint violation into a 409 without naming the column', () => {
    const { filter } = makeFilter();
    const { host, res } = makeHost();
    const e = new Prisma.PrismaClientKnownRequestError('Unique constraint failed on the fields: (`email`)', {
      code: 'P2002',
      clientVersion: '6.19.3',
    });
    filter.catch(e, host as never);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    // Prisma's own message names the table and column, which maps the schema.
    expect(JSON.stringify(body(res))).not.toContain('email');
  });

  /**
   * The same rule the `HttpException` branch states, applied to the branch
   * beside it.
   *
   * `translatePrisma` returned `report: true` for every known Prisma error —
   * so a duplicate email on sign-up and a row that simply was not there were
   * both sent to error monitoring as exceptions. The comment twenty lines
   * above says why that is wrong: "4xx is the client's problem and would drown
   * out real faults". A monitor full of 409s is a monitor nobody reads.
   */
  const prismaError = (code: string) =>
    new Prisma.PrismaClientKnownRequestError('x', { code, clientVersion: '6.19.3' });

  it('does not report a Prisma conflict, which is the caller’s problem too', () => {
    const { filter, reporter } = makeFilter();
    const { host, res } = makeHost();
    filter.catch(prismaError('P2002'), host as never);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    expect(reporter.captureException).not.toHaveBeenCalled();
  });

  it('does not report a Prisma not-found', () => {
    const { filter, reporter } = makeFilter();
    const { host, res } = makeHost();
    filter.catch(prismaError('P2025'), host as never);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(reporter.captureException).not.toHaveBeenCalled();
  });

  it('does not report a bad foreign key', () => {
    const { filter, reporter } = makeFilter();
    const { host } = makeHost();
    filter.catch(prismaError('P2003'), host as never);
    expect(reporter.captureException).not.toHaveBeenCalled();
  });

  it('still reports a Prisma error nobody has mapped, because that is ours', () => {
    const { filter, reporter } = makeFilter();
    const { host, res } = makeHost();
    filter.catch(prismaError('P2037'), host as never);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(reporter.captureException).toHaveBeenCalled();
  });

  it('still reports an unreachable database, which is not the caller’s doing', () => {
    const { filter, reporter } = makeFilter();
    const { host } = makeHost();
    filter.catch(prismaError('P1001'), host as never);
    expect(reporter.captureException).toHaveBeenCalled();
  });

  it('reports an unreachable database as 503, not 500', () => {
    const { filter } = makeFilter();
    const { host, res } = makeHost();
    const e = new Prisma.PrismaClientKnownRequestError('Can’t reach database server', {
      code: 'P1001',
      clientVersion: '6.19.3',
    });
    filter.catch(e, host as never);
    // 503 tells a load balancer this instance is unwell; 500 does not.
    expect(res.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
  });
});

describe('redact', () => {
  it('removes credentials before anything is sent off the machine', () => {
    const out = redact({
      email: 'a@b.com',
      password: 'hunter2',
      nested: { refreshToken: 'rt_live_123', keep: 'yes' },
    }) as Record<string, any>;

    expect(out.email).toBe('a@b.com');
    expect(out.password).toBe('[redacted]');
    expect(out.nested.refreshToken).toBe('[redacted]');
    expect(out.nested.keep).toBe('yes');
  });

  it('drops the value whole rather than truncating it', () => {
    const out = redact({ accessToken: 'eyJhbGciOi.longtoken' }) as Record<string, string>;
    // Half a token is still half a token.
    expect(out.accessToken).not.toContain('eyJ');
  });

  it('survives cycles and deep nesting without hanging', () => {
    const a: Record<string, unknown> = { name: 'x' };
    a.self = a;
    expect(() => redact(a)).not.toThrow();
  });
});

describe('MetricsController', () => {
  const res = () => ({ setHeader: jest.fn(), send: jest.fn() });
  const controller = (env: Record<string, string>) =>
    new MetricsController(new MetricsService(), { get: (k: string, d?: unknown) => env[k] ?? d } as never);

  it('refuses to publish metrics in production without a token', async () => {
    // Failing closed matters: forgetting the token would otherwise expose
    // request volumes and route names to anyone.
    await expect(controller({ NODE_ENV: 'production' }).scrape(undefined, res() as never)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('rejects a wrong token', async () => {
    await expect(
      controller({ METRICS_TOKEN: 'secret-token' }).scrape('Bearer wrong-token', res() as never),
    ).rejects.toThrow(ForbiddenException);
  });

  it('serves the scrape with the right token', async () => {
    const r = res();
    await controller({ METRICS_TOKEN: 'secret-token' }).scrape('Bearer secret-token', r as never);
    expect(r.send).toHaveBeenCalled();
    expect(r.send.mock.calls[0][0]).toContain('http_requests_total');
  });

  it('works without a token on a development server', async () => {
    const r = res();
    await controller({ NODE_ENV: 'development' }).scrape(undefined, r as never);
    expect(r.send).toHaveBeenCalled();
  });
});
