import { Test } from '@nestjs/testing';

/**
 * The application can be constructed.
 *
 * ── What this is protecting ────────────────────────────────────────────
 *
 * `nest build` compiles, and 1850 unit specs passed, and the server still could
 * not start:
 *
 *     Nest can't resolve dependencies of the TaskHandlersService
 *     (..., ?, ...). Please make sure that the argument MagicLinkService
 *     at index [9] is available in the SchedulerModule module.
 *
 * `TaskHandlersService` had taken `MagicLinkService` since the nightly
 * magic-link purge landed; `SchedulerModule` imported nothing that provides it
 * and `AuthModule` kept it in `providers` without exporting it. Every unit spec
 * in this repository constructs its service by hand with mocks — which is the
 * right way to test behaviour and is exactly why not one of them noticed that
 * the module graph could not be assembled. All fifty e2e suites failed in
 * `beforeAll`, and the unit suite went on reporting green.
 *
 * So: one spec that asks Nest to do the thing production does. No database and
 * no network — `compile()` resolves providers and calls no `onModuleInit`, and
 * PrismaClient does not connect until it is queried. It is the cheapest
 * possible check for the most expensive possible failure.
 */

// Set before AppModule is imported: ConfigModule validates env at import time.
process.env.DATABASE_URL ??= 'postgresql://u:p@localhost:5433/unused?schema=public';
process.env.DIRECT_DATABASE_URL ??= process.env.DATABASE_URL;
process.env.REDIS_URL ??= 'redis://localhost:6380';
process.env.JWT_SECRET ??= 'module-graph-spec-secret-not-for-production';
process.env.NODE_ENV = 'test';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { AppModule } = require('../app.module');

describe('the application module graph', () => {
  it('resolves every provider it declares', async () => {
    /*
     * A missing provider throws here with the offending service, argument and
     * module named — the same message production would have died on, minutes
     * after a deploy instead of seconds after an edit.
     */
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    expect(moduleRef).toBeDefined();
    await moduleRef.close();
  }, 60_000);
});
