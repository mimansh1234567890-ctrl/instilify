import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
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
 * A connection that goes through a transaction-mode pooler.
 *
 * Supabase serves these on port 6543 (Supavisor); PgBouncer deployments
 * usually declare themselves in the URL. Both need Prisma to stop using
 * prepared statements, because the pooler may hand the next statement to a
 * different backend that has never seen the prepare — which surfaces as
 * intermittent "prepared statement already exists" under load rather than as a
 * failure at startup.
 */
function isPooled(parsed: URL): boolean {
  return parsed.port === '6543' || parsed.searchParams.get('pgbouncer') === 'true';
}

/**
 * Adds pool settings to the connection URL without overriding an explicit one.
 *
 * An operator who has already tuned `connection_limit` keeps their value. This
 * only fills the gap where nothing was said, which is the case that silently
 * inherits Prisma's per-CPU default.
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

  const pooled = isPooled(parsed);
  if (pooled) {
    // The pooler already does the pooling. Prisma keeping its own pool on top
    // multiplies connections against a proxy sized for the opposite.
    parsed.searchParams.set('pgbouncer', 'true');
  }

  if (!parsed.searchParams.has('connection_limit')) {
    const limit = Number(env.connectionLimit);
    const fallback = pooled ? 1 : DEFAULT_CONNECTION_LIMIT;
    parsed.searchParams.set(
      'connection_limit',
      String(Number.isInteger(limit) && limit > 0 ? limit : fallback),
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
  private readonly log = new Logger(PrismaService.name);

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
    this.log.log('PostgreSQL connected');
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}

export const POOL_DEFAULTS = {
  DEFAULT_CONNECTION_LIMIT,
  DEFAULT_POOL_TIMEOUT_SECONDS,
};
