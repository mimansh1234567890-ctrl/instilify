import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app-setup';
import { PrismaService } from '../src/common/prisma.service';
import { PAYMENT_PROVIDER } from '../src/payments/payment-provider.interface';
import { CashfreePayoutsService } from '../src/wallet/cashfree-payouts.service';
import { MockPaymentProvider } from './payment-provider.mock';
import { captureRequests, flush, note, timed } from './forensics';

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
export async function bootE2E(): Promise<NestExpressApplication> {
  // TEMPORARY forensics — buffered in memory, flushed once in closeE2E.
  captureRequests(require('supertest'));
  return timed('bootE2E', () => bootE2EInner());
}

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
export async function resetDb(app: NestExpressApplication): Promise<void> {
  // TEMPORARY forensics.
  return timed('resetDb', () => resetDbInner(app));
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

  /**
   * TEMPORARY — where the missing seconds go.
   *
   * The reset has been observed taking 11s while postgres sat idle with no
   * blocking pids, so the client-side duration alone cannot say whether the
   * time is spent in SQL, in the prisma engine, or waiting to be scheduled.
   * Asking the server for `clock_timestamp()` on both sides of the work inside
   * the same transaction gives the SQL figure directly; the difference against
   * the monotonic client clock is everything else.
   */
  const probeAt = process.hrtime.bigint();
  const dirty = await prisma.$queryRawUnsafe<{ t: string }[]>(probe);
  const probeMs = Number(process.hrtime.bigint() - probeAt) / 1e6;
  if (probeMs > 250) note('reset', `probe ${probeMs.toFixed(0)}ms over ${tableNames.length} tables`);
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
  const txAt = process.hrtime.bigint();
  const results = (await prisma.$transaction([
    prisma.$queryRawUnsafe<{ ts: Date }[]>(`SELECT clock_timestamp() AS ts`),
    prisma.$executeRawUnsafe(`SET LOCAL lock_timeout = '5s'`),
    prisma.$executeRawUnsafe(
      `TRUNCATE TABLE ${dirty.map((r) => `"${r.t}"`).join(', ')} CASCADE`,
    ),
    prisma.$queryRawUnsafe<{ ts: Date }[]>(`SELECT clock_timestamp() AS ts`),
  ])) as unknown[];
  const clientMs = Number(process.hrtime.bigint() - txAt) / 1e6;

  const first = (results[0] as { ts: Date }[])?.[0]?.ts;
  const last = (results[3] as { ts: Date }[])?.[0]?.ts;
  const serverMs =
    first && last ? new Date(last).getTime() - new Date(first).getTime() : NaN;

  if (clientMs > 250) {
    // `clock_timestamp()` advances during a transaction, unlike `now()`, so
    // this is real elapsed time on the server rather than the transaction
    // start repeated twice.
    note(
      'reset',
      `truncate ${dirty.length} tables | client ${clientMs.toFixed(0)}ms | ` +
        `server ${Number.isNaN(serverMs) ? '?' : serverMs}ms | ` +
        `unaccounted ${Number.isNaN(serverMs) ? '?' : (clientMs - serverMs).toFixed(0)}ms`,
    );
  }
}

/**
 * Closes the application at the end of a suite.
 *
 * `agreement-access` already imported this and it did not exist — the build
 * never said so, because `tsconfig.json` includes only `src/**` and the `test/`
 * directory is compiled by ts-jest at run time rather than typechecked. So an
 * `afterAll` was calling `undefined`, which leaves the listener and the Prisma
 * connection alive into whatever suite runs next.
 *
 * TEMPORARY forensics ride along here on purpose: `flush` is the only I/O the
 * harness does, and it happens after the last assertion rather than inside a
 * timing-sensitive hook.
 */
export async function closeE2E(app: NestExpressApplication | undefined): Promise<void> {
  if (!app) return;
  await timed('app.close', () => app.close());
  flush(String(expect.getState()?.testPath ?? 'suite').split('/').pop()!);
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
