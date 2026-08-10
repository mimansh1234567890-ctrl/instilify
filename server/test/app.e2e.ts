import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/prisma.service';
import { PAYMENT_PROVIDER, type PaymentProvider } from '../src/payments/payment-provider.interface';

/**
 * A deterministic stand-in for the payment provider.
 *
 * This is not faking that payments work — it is standing in for the boundary a
 * real sandbox would occupy, so the deal loop's own logic (escrow rows,
 * ledger postings, releases) can be exercised end to end without live Stripe
 * keys. It returns a stable reference and never claims a charge succeeded; the
 * test applies the funding webhook's effect itself, exactly as the real
 * handler would once a real provider confirmed.
 */
const stubProvider: PaymentProvider = {
  name: 'e2e-stub',
  isConfigured: () => true,
  async createIntent({ idempotencyKey }) {
    return { providerRef: `pi_e2e_${idempotencyKey}`, clientSecret: `cs_e2e_${idempotencyKey}`, status: 'processing' };
  },
  async createTransfer({ idempotencyKey }) {
    return { providerRef: `tr_e2e_${idempotencyKey}`, status: 'pending' };
  },
  async refund({ idempotencyKey }) {
    return { providerRef: `re_e2e_${idempotencyKey}` };
  },
  verifyWebhook() {
    throw new Error('e2e stub does not verify webhooks; apply effects directly in the test');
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
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PAYMENT_PROVIDER)
    .useValue(stubProvider)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useBodyParser('json', { limit: '1mb' });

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
