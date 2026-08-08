import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';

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

    const healthy = Object.values(checks).every((c) => c === 'ok');
    if (!healthy) {
      // 503 so the load balancer stops sending traffic here, rather than a
      // 200 with a sad payload that nothing reads.
      throw new ServiceUnavailableException({ status: 'degraded', checks });
    }
    return { status: 'ok', checks };
  }
}
