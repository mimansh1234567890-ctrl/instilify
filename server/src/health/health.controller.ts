import { Controller, Get, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { existsSync, readdirSync } from 'fs';
import { join } from 'path';

import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';

/**
 * Liveness and readiness, kept separate on purpose.
 *
 * An orchestrator uses them differently: failing liveness gets the container
 * restarted, failing readiness only takes it out of the load balancer. If the
 * database is briefly unreachable, restarting the process does not help and
 * makes the outage worse — so liveness must not touch dependencies.
 *
 * Before this there was no health endpoint at all, which meant nothing could
 * tell whether the server was alive, and a deploy could route traffic at a
 * process still connecting to Postgres.
 */
/**
 * The newest migration this build ships, or null if they are not on disk.
 *
 * Read once. `readdirSync` per health check, several times a second across
 * every replica, would be a strange thing to do to a filesystem.
 */
function newestLocalMigration(): string | null {
  for (const dir of [
    join(process.cwd(), 'prisma', 'migrations'),
    join(__dirname, '..', '..', 'prisma', 'migrations'),
  ]) {
    if (!existsSync(dir)) continue;
    const names = readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    if (names.length) return names[names.length - 1];
  }
  return null;
}

/** Rejects if the promise has not settled in time. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);
}

@ApiTags('health')
// The throttler is global, and an orchestrator polls these every few seconds
// across every replica — it would rate-limit its own health checks and start
// restarting healthy containers.
@SkipThrottle()
@Controller('health')
export class HealthController {
  private readonly log = new Logger('Health');

  /**
   * Resolved at construction, not per request.
   *
   * Null means the migrations folder is not in this build, which is a
   * deployment shape we cannot check rather than a fault — readiness must not
   * fail because of it, so that case is reported as 'unknown' and does not
   * count against health.
   */
  private readonly expectedMigration = newestLocalMigration();

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
  ) {}

  /** Is the process up? Deliberately checks nothing else. */
  @Get('live')
  live() {
    return { status: 'ok', uptime: Math.round(process.uptime()) };
  }

  /** Can it actually serve traffic — are its dependencies reachable? */
  @Get('ready')
  async ready() {
    const checks: Record<string, 'ok' | 'down'> = {};

    try {
      // Bounded too: a hung connection should read as down, not hold the
      // health check open until the load balancer times out.
      await withTimeout(this.prisma.$queryRaw`SELECT 1`, 1000);
      checks.database = 'ok';
    } catch {
      checks.database = 'down';
    }

    try {
      // ioredis queues commands while disconnected and resolves them on
      // reconnect, so a bare ping() never rejects and reported a healthy Redis
      // that was not running. The status check catches a known-down socket and
      // the timeout catches one that is hanging.
      if (this.redis.status !== 'ready') throw new Error('redis not ready');
      await withTimeout(this.redis.ping(), 1000);
      checks.redis = 'ok';
    } catch {
      checks.redis = 'down';
    }

    /**
     * Connecting is not the same as being migrated.
     *
     * A server whose schema is behind connects perfectly well and then fails
     * on the first query that touches the missing table. That happened here:
     * the `privacy_preferences` migration was committed and simply never
     * applied, so every creator search answered 500 while this probe would
     * have said "ok" and the load balancer would have kept sending traffic.
     *
     * `prisma migrate deploy` records each applied migration in
     * `_prisma_migrations`, so the newest one this build ships has to be
     * present and finished. A row with `finished_at` still null is a migration
     * that started and did not complete, which is worse than one that never
     * ran and must also fail.
     */
    if (this.expectedMigration) {
      try {
        const rows = await withTimeout(
          this.prisma.$queryRaw<{ finished_at: Date | null }[]>`
            SELECT finished_at FROM "_prisma_migrations"
            WHERE migration_name = ${this.expectedMigration}
          `,
          1000,
        );
        const applied = rows.length > 0 && rows[0].finished_at !== null;
        checks.migrations = applied ? 'ok' : 'down';
        if (!applied) {
          this.log.error(
            `Schema is behind: migration ${this.expectedMigration} is not applied. ` +
              'Run `prisma migrate deploy` before routing traffic here.',
          );
        }
      } catch {
        // The table is missing on a database nothing has ever migrated, and a
        // timeout is already reported by the database check above.
        checks.migrations = 'down';
      }
    }

    const healthy = Object.values(checks).every((c) => c === 'ok');
    if (!healthy) {
      // 503 so the load balancer stops sending traffic here, rather than a
      // 200 with a sad payload that nothing reads.
      throw new ServiceUnavailableException({ status: 'degraded', checks });
    }
    return { status: 'ok', checks };
  }
}
