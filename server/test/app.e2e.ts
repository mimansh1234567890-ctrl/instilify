import { closeSync, openSync, readFileSync, readdirSync, unlinkSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app-setup';
import { PrismaService } from '../src/common/prisma.service';
import { PAYMENT_PROVIDER } from '../src/payments/payment-provider.interface';
import { CashfreePayoutsService } from '../src/wallet/cashfree-payouts.service';
import { MockPaymentProvider } from './payment-provider.mock';

/**
 * The provider stand-in, shared by every suite in a run.
 *
 * Exported so a test can read back the order the application asked for and
 * build a webhook from it — see payment-provider.mock.ts for why that
 * direction matters.
 */
export const mockProvider = new MockPaymentProvider();

/**
 * Beneficiary registration, which does not go through PAYMENT_PROVIDER.
 *
 * `CashfreePayoutsService` is injected into WalletService directly, so
 * overriding the provider left one live HTTP call to Cashfree in the middle of
 * the payout path — which is why nothing had ever tested past "connect a payout
 * account". Standing it in here rather than folding beneficiaries into the
 * PaymentProvider interface: one implementation does not justify an
 * abstraction, and the real question this unblocks is what happens *after* a
 * creator is connected.
 *
 * It returns an id and nothing else, exactly as the real one does — it never
 * held the bank details.
 */
const mockPayouts = {
  isConfigured: () => true,
  async createBeneficiary(userId: string) {
    return `bene_${userId}`;
  },
};

/**
 * Boots the whole application the way main.ts does — the same ValidationPipe,
 * the same body limit — so an e2e request goes through the real pipeline:
 * guards, pipes, the global exception filter (registered in
 * ObservabilityModule), the BigInt serializer, controllers, services, and a
 * real database.
 *
 * The global prefix is deliberately NOT set here, so tests address routes as
 * `/campaigns` rather than `/api/campaigns` — the prefix is a deployment
 * concern, and leaving it off keeps the specs readable.
 */
/**
 * Only one e2e run may hold the test database.
 *
 * Two runs against one database do not queue — they delete each other. Every
 * `resetDb` truncates every table, so a suite's fixtures vanish while it is
 * still using them, and what surfaces is never the real cause: a lookup
 * returning `undefined` for a row that was written a moment ago, or a
 * `beforeEach` that eats jest's whole thirty-second allowance because
 * TRUNCATE is waiting on ACCESS EXCLUSIVE. Both were chased as product bugs.
 * They were two faces of the same overlap.
 *
 * The lock is a file rather than `pg_advisory_lock` because Prisma pools
 * connections: a session-scoped lock can be taken on one connection and the
 * release attempted on another. `wx` either creates the file or fails, with
 * no window between the two.
 */
const DB_LOCK = join(tmpdir(), 'instilify-e2e-db.lock');

/** The database name, without the credentials the URL also carries. */
function databaseName(): string {
  const url = process.env.DATABASE_URL ?? '';
  return /\/([^/?]+)(?:\?|$)/.exec(url)?.[1] ?? '(unset)';
}

function processIsAlive(pid: number): boolean {
  try {
    // Signal 0 checks for the process without touching it.
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function claimDatabase(): void {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(DB_LOCK, 'wx');
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;

      const owner = Number(readFileSync(DB_LOCK, 'utf8').trim());
      // Suites within one run boot and close in turn; that is not a conflict.
      if (owner === process.pid) return;

      if (!Number.isFinite(owner) || !processIsAlive(owner)) {
        // A run that was killed leaves the file behind. Clearing it here is
        // what stops one interrupted run from blocking every later one.
        unlinkSync(DB_LOCK);
        continue;
      }

      throw new Error(
        // The database name only. DATABASE_URL carries the password, and an
        // error message is the last place it should end up.
        `Another e2e run (pid ${owner}) is using the ${databaseName()} database. ` +
          `Two runs share one database and truncate each other's fixtures, so this ` +
          `refuses rather than producing failures that look like product bugs. ` +
          `Wait for it, or remove ${DB_LOCK} if that process is gone.`,
      );
    }
  }
}

function releaseDatabase(): void {
  try {
    if (Number(readFileSync(DB_LOCK, 'utf8').trim()) === process.pid) unlinkSync(DB_LOCK);
  } catch {
    // Already gone, or never ours. Nothing to release either way.
  }
}

export async function bootE2E(): Promise<NestExpressApplication> {
  claimDatabase();
  try {
    return await bootE2EInner();
  } catch (err) {
    releaseDatabase();
    throw err;
  }
}

import { EmailService } from '../src/auth/email.service';

async function bootE2EInner(): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PAYMENT_PROVIDER)
    .useValue(mockProvider)
    .overrideProvider(CashfreePayoutsService)
    .useValue(mockPayouts)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });

  // The same configuration main.ts applies, so the e2e app validates requests
  // exactly as the shipped one does — including the prototype-pollution guard
  // and the body limit.
  configureApp(app);

  await app.init();

  await assertSchemaCurrent(app.get(PrismaService));

  /**
   * Listen once, here, rather than letting supertest do it per request.
   *
   * ── The mechanism this removes ─────────────────────────────────────
   *
   * `request(server)` decides whether to bind based on the server's address:
   *
   *     const addr = app.address();
   *     if (!addr) this._server = app.listen(0);      // supertest/lib/test.js:61
   *
   * and then, in `end()`:
   *
   *     if (server && server._handle) return server.close(…);   // :134
   *
   * `app.init()` wires the application without ever listening, so
   * `getHttpServer().address()` was null and **every request in the suite bound
   * a fresh ephemeral port and closed it again**. A forensic run recorded 31
   * distinct ports among the failing requests alone; a full run makes hundreds.
   *
   * That churn is a plausible single explanation for two separate intermittent
   * failures. It is CPU work with no database wait behind it — which is exactly
   * what an external observer measured during the 30-second hook timeouts
   * (process in state R at 50–97% CPU, `pg_stat_activity` showing one session
   * and nothing blocked). And rapid bind/close cycles leave sockets in
   * TIME_WAIT, which produces responses that never reached the application at
   * all — which is what a `401` with an empty body on the *public, unguarded*
   * `POST /auth/register` was.
   *
   * Binding once makes `address()` non-null, so supertest takes neither branch:
   * it reuses this listener and closes nothing. One listener per suite instead
   * of one per request.
   *
   * Nothing else changes. Same Express instance, same `configureApp`, same body
   * parser and therefore the same `rawBody` the webhook signature check
   * depends on, same guards, same routes. Only the transport binding moves.
   */
  await app.listen(0);
  return app;
}

/**
 * Empties every table between suites so one cannot see another's rows.
 *
 * TRUNCATE ... CASCADE in a single statement, ordered by nothing because
 * CASCADE handles the foreign keys. `_prisma_migrations` is left alone — the
 * schema stays; only the data goes.
 */
/**
 * The table list, read once per process rather than once per test.
 *
 * It cannot change while a suite runs — migrations are applied before jest
 * starts — so re-reading it before every test was 153 round trips buying
 * nothing.
 */
let tableNames: string[] | null = null;

/**
 * Empties the database between tests.
 *
 * ── Why this is not the obvious one-liner ──────────────────────────────
 *
 * It used to be `TRUNCATE TABLE <all 60 tables> RESTART IDENTITY CASCADE`, and
 * that was the direct cause of an intermittent suite failure that looked for a
 * while like a money bug. Measured on this database:
 *
 *     RESTART IDENTITY CASCADE   mean 2991ms   max 18160ms
 *     CASCADE, no RESTART        mean 1107ms   max  1561ms
 *     only the non-empty tables  mean   24ms   max    98ms
 *
 * At roughly three seconds a test across 153 tests, the reset alone accounted
 * for most of the run — and the 18-second tail was enough to blow jest's 30s
 * hook timeout under load. The failures moved between suites from run to run,
 * which is exactly what a shared fixture cost looks like and exactly what a
 * concurrency bug does not.
 *
 * `RESTART IDENTITY` was pure waste: every primary key in this schema is a
 * uuid, so there are no sequences to restart. It was most of the cost.
 *
 * The remaining trick is to touch only tables that actually have rows. The
 * tempting source for that is `pg_stat_user_tables.n_live_tup`, which is a
 * *statistics estimate* maintained by autovacuum — a stale zero would silently
 * leave rows behind and make tests pass or fail depending on when autovacuum
 * last ran. Trading a slow-but-correct reset for a fast-but-unsound one would
 * be the same class of mistake this whole exercise has been about. So the probe
 * below asks each table directly whether it has a row: one round trip, sixty
 * `EXISTS` checks against tiny tables, exact by construction.
 */
/**
 * What a release will actually accept for one milestone.
 *
 * Five e2e files carried `const MILESTONE_NET = 285_000` — 95% of a 300,000
 * milestone, correct while the platform fee was the only thing withheld at
 * funding. GST on the fee and the s.194-O deduction are snapshotted beside it
 * now, so every one of those releases began returning
 *
 *     400 {"message":"Only 17820 is left in this escrow"}
 *
 * while the arithmetic they were guarding was exactly right.
 *
 * `GET /wallet/escrow/:id/releasable` exists so a caller does not have to
 * reimplement the split — and it mirrors `releaseEscrow`, last-milestone sweep
 * included. Asking it is what the app does, so it is what these tests should
 * do: they are for the loop running and the books balancing, not for whatever
 * the fee policy happens to be this quarter.
 */
export async function releasableItems(
  http: { get: (url: string) => any },
  brandToken: string,
  escrowId: string,
): Promise<{ milestoneId: string; payable: string | number }[]> {
  const res = await http
    .get(`/wallet/escrow/${escrowId}/releasable`)
    .set({ Authorization: `Bearer ${brandToken}` })
    .expect(200);
  return (res.body?.items ?? []) as { milestoneId: string; payable: string | number }[];
}

export async function payableFor(
  http: { get: (url: string) => any },
  brandToken: string,
  escrowId: string,
  milestoneId: string,
): Promise<number> {
  const items = await releasableItems(http, brandToken, escrowId);
  const item = items.find((i) => i.milestoneId === milestoneId);
  if (!item) {
    throw new Error(
      `Nothing releasable for milestone ${milestoneId} on escrow ${escrowId}: ${JSON.stringify(items)}`,
    );
  }
  return Number(item.payable);
}

export async function resetDb(app: NestExpressApplication): Promise<void> {
  return resetDbInner(app);
}

async function resetDbInner(app: NestExpressApplication): Promise<void> {
  const prisma = app.get(PrismaService);

  if (!tableNames) {
    const rows = await prisma.$queryRawUnsafe<{ tablename: string }[]>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`,
    );
    tableNames = rows.map((r) => r.tablename);
  }
  if (tableNames.length === 0) return;

  const probe = tableNames
    .map((t) => `SELECT '${t}' AS t WHERE EXISTS (SELECT 1 FROM "${t}")`)
    .join(' UNION ALL ');

  const dirty = await prisma.$queryRawUnsafe<{ t: string }[]>(probe);
  if (dirty.length === 0) return;

  /**
   * A bounded wait, so a blocked reset says so instead of eating the budget.
   *
   * `TRUNCATE` needs ACCESS EXCLUSIVE on every table it touches, which means it
   * waits for any transaction still holding a row there. When that happened the
   * hook simply consumed jest's whole 30-second allowance and reported
   * "Exceeded timeout of 30000 ms for a hook" — a message that says nothing
   * about why, and which sent an investigation looking for a money bug that did
   * not exist.
   *
   * Five seconds is far beyond the ~800ms this normally takes, so exceeding it
   * means something is genuinely holding a lock. Postgres then names the
   * relation in the error, which is the difference between a mystery and a
   * bug report.
   *
   * `SET LOCAL` scopes it to this transaction, so nothing else inherits it.
   */
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`SET LOCAL lock_timeout = '5s'`),
    prisma.$executeRawUnsafe(
      `TRUNCATE TABLE ${dirty.map((r) => `"${r.t}"`).join(', ')} CASCADE`,
    ),
  ]);
}

/**
 * Closes the application at the end of a suite.
 *
 * `agreement-access` already imported this and it did not exist — the build
 * never said so, because `tsconfig.json` includes only `src/**` and the `test/`
 * directory is compiled by ts-jest at run time rather than typechecked. So an
 * `afterAll` was calling `undefined`, which leaves the listener and the Prisma
 * connection alive into whatever suite runs next.
 */
export async function closeE2E(app: NestExpressApplication | undefined): Promise<void> {
  try {
    if (app) await app.close();
  } finally {
    // Released even if the shutdown throws, or the next suite in this run
    // inherits a lock nothing will ever clear.
    releaseDatabase();
  }
}

/**
 * A guard so a run cannot happen against a schema older than the code.
 *
 * `instilify_e2e` is a separate database, and nothing applies migrations to it
 * on the way into a run — `migrate deploy` against `DATABASE_URL` updates the
 * development database and leaves this one exactly where it was. The failure
 * that produces is the worst kind: the suites still pass, because a test that
 * never exercises the new constraint cannot notice that it is missing, and the
 * ones that do fail turn into 500s with no obvious cause.
 *
 * Two partial unique indexes went in and this database did not have them; a
 * full 605-test run went green without ever touching either. So the run now
 * says so, once, with the command that fixes it.
 *
 * Checked after `init` rather than before, so it borrows the application's own
 * connection instead of opening a second one. Memoised: `maxWorkers` is 1, so
 * one process boots every suite and this costs one query per run.
 */
let schemaChecked = false;

export async function assertSchemaCurrent(prisma: PrismaService): Promise<void> {
  if (schemaChecked) return;
  schemaChecked = true;

  const onDisk = readdirSync(join(__dirname, '..', 'prisma', 'migrations'))
    .filter((d) => /^\d/.test(d));
  const applied = await prisma.$queryRawUnsafe<{ migration_name: string }[]>(
    'SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL',
  );
  const have = new Set(applied.map((r) => r.migration_name));
  const missing = onDisk.filter((m) => !have.has(m));

  if (missing.length > 0) {
    throw new Error(
      `The e2e database is behind the code by ${missing.length} migration(s):\n` +
        missing.map((m) => `  - ${m}`).join('\n') +
        '\n\nNothing applies migrations to instilify_e2e automatically. Run:\n' +
        "  DATABASE_URL='postgresql://instilify:instilify_dev_2026@localhost:5433/instilify_e2e?schema=public' \\\n" +
        '  DIRECT_DATABASE_URL="$DATABASE_URL" npx prisma migrate deploy',
    );
  }
}

/** A guard so a misconfigured run cannot truncate a real database. */
export function assertTestDatabase(): void {
  const url = process.env.DATABASE_URL ?? '';
  if (!/instilify_e2e/.test(url)) {
    throw new Error(
      `Refusing to run e2e against ${url || '(unset)'} — the database name must contain instilify_e2e`,
    );
  }
}
