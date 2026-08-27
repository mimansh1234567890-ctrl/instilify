import { ServiceUnavailableException } from '@nestjs/common';

import { HealthController } from '../health.controller';

/**
 * Connecting to Postgres is not the same as being migrated.
 *
 * A server whose schema is behind connects perfectly well and then fails on
 * the first query that touches the missing table. That is not hypothetical:
 * the `privacy_preferences` migration was committed and never applied on a
 * database in this project, so every creator search answered 500 while
 * readiness reported "ok" and a load balancer would have kept sending traffic
 * straight at it.
 *
 * `prisma migrate deploy` writes a row per applied migration into
 * `_prisma_migrations`, with `finished_at` set when it completes. Three states
 * matter and they are not the same: applied, never ran, and started but did
 * not finish — the last being the worst, because the schema is then in an
 * unknown half-state.
 */
describe('readiness and a schema that is behind', () => {
  /** A controller wired to a Prisma whose migration table says what we want. */
  const controllerWith = (rows: { finished_at: Date | null }[] | Error, expected = '20260823111534_privacy_preferences') => {
    const prisma = {
      $queryRaw: (strings: TemplateStringsArray) => {
        // The readiness probe issues two raw queries: the liveness SELECT 1 and
        // the migration lookup. Only the second mentions the migrations table.
        const sql = strings.join('');
        if (!sql.includes('_prisma_migrations')) return Promise.resolve([{ '?column?': 1 }]);
        return rows instanceof Error ? Promise.reject(rows) : Promise.resolve(rows);
      },
    };
    const redis = { status: 'ready', ping: () => Promise.resolve('PONG') };
    const c = new HealthController(prisma as never, redis as never);
    // The real value is read from disk at construction; pin it so the test does
    // not depend on which migration happens to be newest today.
    Object.defineProperty(c, 'expectedMigration', { value: expected, writable: false });
    return c;
  };

  it('serves traffic when the newest migration has been applied', async () => {
    const res = await controllerWith([{ finished_at: new Date() }]).ready();
    expect(res.checks.migrations).toBe('ok');
    expect(res.status).toBe('ok');
  });

  it('refuses traffic when the migration never ran', async () => {
    await expect(controllerWith([]).ready()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('refuses traffic when a migration started and did not finish', async () => {
    await expect(controllerWith([{ finished_at: null }]).ready()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('refuses traffic when the migrations table is not there at all', async () => {
    await expect(
      controllerWith(new Error('relation "_prisma_migrations" does not exist')).ready(),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('does not fail readiness when this build ships no migrations folder', async () => {
    // Null means "a deployment shape we cannot check", which is not a fault.
    const res = await controllerWith([], null as unknown as string).ready();
    expect(res.checks.migrations).toBeUndefined();
    expect(res.status).toBe('ok');
  });
});
