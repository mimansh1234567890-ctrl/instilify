import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * The pool size Prisma would otherwise choose for itself.
 *
 * Prisma's default is `num_cpus * 2 + 1`, computed per process. That is a
 * sensible number for one server and a trap for several: four instances on
 * eight-core machines ask Postgres for 68 connections between them, and the
 * default `max_connections` is 100. The failure is not gradual — the pool that
 * loses the race gets connection refusals under exactly the load that caused
 * them, and the application looks healthy right up until it does not.
 *
 * So the limit is stated rather than inherited, and it is per instance:
 * multiply by the instance count and keep the total comfortably under the
 * database's `max_connections`, leaving headroom for migrations and psql.
 */
const DEFAULT_CONNECTION_LIMIT = 10;

/**
 * How long a query waits for a free connection before giving up.
 *
 * Prisma's default is 10 seconds. Under saturation that turns one slow query
 * into a queue of requests all holding their own timeouts, and the symptom
 * reaches the user as a stall rather than an error. Failing sooner is more
 * honest and recovers faster.
 */
const DEFAULT_POOL_TIMEOUT_SECONDS = 10;

/**
 * Adds pool settings to the connection URL without overriding an explicit one.
 *
 * If an operator has already tuned `connection_limit` in `DATABASE_URL` — or is
 * running PgBouncer, where Prisma's own pooling should be small and the proxy
 * does the work — their value wins. This only fills the gap where nothing was
 * said, which is the case that silently inherits the per-CPU default.
 */
export function withPoolSettings(
  url: string,
  env: { connectionLimit?: string; poolTimeout?: string } = {},
): string {
  // A malformed URL is the database's problem to report, not this function's:
  // rewriting it here would replace a clear connection error with a confusing
  // parse error at boot.
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }

  if (!parsed.searchParams.has('connection_limit')) {
    const limit = Number(env.connectionLimit);
    parsed.searchParams.set(
      'connection_limit',
      String(Number.isInteger(limit) && limit > 0 ? limit : DEFAULT_CONNECTION_LIMIT),
    );
  }

  if (!parsed.searchParams.has('pool_timeout')) {
    const timeout = Number(env.poolTimeout);
    parsed.searchParams.set(
      'pool_timeout',
      String(Number.isInteger(timeout) && timeout >= 0 ? timeout : DEFAULT_POOL_TIMEOUT_SECONDS),
    );
  }

  return parsed.toString();
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const url = process.env.DATABASE_URL;
    super(
      url
        ? {
            datasources: {
              db: {
                url: withPoolSettings(url, {
                  connectionLimit: process.env.DATABASE_CONNECTION_LIMIT,
                  poolTimeout: process.env.DATABASE_POOL_TIMEOUT,
                }),
              },
            },
          }
        : {},
    );
  }

  async onModuleInit() {
    await this.$connect();
    console.log('✅ PostgreSQL connected');
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}

export const POOL_DEFAULTS = {
  DEFAULT_CONNECTION_LIMIT,
  DEFAULT_POOL_TIMEOUT_SECONDS,
};
