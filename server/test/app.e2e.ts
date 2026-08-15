import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app-setup';
import { PrismaService } from '../src/common/prisma.service';
import { PAYMENT_PROVIDER } from '../src/payments/payment-provider.interface';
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
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PAYMENT_PROVIDER)
    .useValue(mockProvider)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });

  // The same configuration main.ts applies, so the e2e app validates requests
  // exactly as the shipped one does — including the prototype-pollution guard
  // and the body limit.
  configureApp(app);

  await app.init();
  return app;
}

/**
 * Empties every table between suites so one cannot see another's rows.
 *
 * TRUNCATE ... CASCADE in a single statement, ordered by nothing because
 * CASCADE handles the foreign keys. `_prisma_migrations` is left alone — the
 * schema stays; only the data goes.
 */
export async function resetDb(app: NestExpressApplication): Promise<void> {
  const prisma = app.get(PrismaService);
  const rows = await prisma.$queryRawUnsafe<{ tablename: string }[]>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`,
  );
  const list = rows.map((r) => `"${r.tablename}"`).join(', ');
  if (list) {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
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
