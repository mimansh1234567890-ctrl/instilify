import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';
import { PrismaService } from '../src/common/prisma.service';

assertTestDatabase();

/**
 * Paging by offset needs a unique sort, exactly as paging by cursor does.
 *
 * `cursor-pagination-is-stable.spec.ts` guards the cursor queries and says why:
 * without a unique key the page boundary is not a place. The same is true of
 * `skip`/`take`, and those queries were never checked — three of them ordered
 * by `createdAt` alone.
 *
 * `createdAt` sounds unique and is not, for a reason specific to Postgres:
 * `now()` returns the **transaction's** start time, so every row written in one
 * transaction carries the identical timestamp. An escrow release writes several
 * `Transaction` rows at once, and a notification fan-out writes many. Those are
 * not rare ties — they are the normal case for exactly the rows these lists
 * page through.
 *
 * With ties and no tiebreaker, Postgres may order them differently between two
 * queries, so a row can appear on page one and page two, or on neither.
 *
 * ── What these tests are, honestly ─────────────────────────────────────
 *
 * They pin a property; they do not reproduce a failure. Postgres is *free* to
 * return tied rows in a different order between two queries — a different plan,
 * a parallel scan, a vacuum moving a tuple — but on a small table with a stable
 * plan it happens to be consistent, so these passed before the tiebreaker went
 * in as well as after. The teeth are in `cursor-pagination-is-stable.spec.ts`,
 * which reads the source and fails if a paginated query loses its unique sort.
 *
 * They are still worth having: they state what the pages are supposed to do, in
 * terms of the HTTP surface, against exactly the tie that the transaction
 * timestamp creates.
 */
describe('offset pagination (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
  });

  afterAll(async () => await closeE2E(app));
  beforeEach(async () => await resetDb(app));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  const register = async (email: string) => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role: 'CREATOR' })
      .expect(201);
    const token = res.body.accessToken as string;
    const me = await http.get('/users/me').set(auth(token)).expect(200);
    return { token, id: me.body.id as string };
  };

  /** Rows that share one timestamp, the way one transaction writes them. */
  async function tiedTransactions(userId: string, count: number) {
    // Wallets are created lazily, so the fixture makes one if the account has
    // not yet done anything that would.
    const wallet =
      (await prisma.wallet.findFirst({ where: { userId } })) ??
      (await prisma.wallet.create({ data: { userId } }));
    const sameInstant = new Date('2026-09-19T10:00:00.000Z');

    await prisma.transaction.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        userId,
        walletId: wallet.id,
        type: 'ESCROW_RELEASE' as const,
        status: 'COMPLETED' as const,
        amount: BigInt(100 + i),
        netAmount: BigInt(100 + i),
        description: `tied ${i}`,
        createdAt: sameInstant,
      })),
    });
  }

  it('walks every transaction exactly once when they all share a timestamp', async () => {
    const user = await register(`offset-tied-${Date.now()}@instilify.com`);
    // The route fixes the page size at 20 and takes only `page`, so the fixture
    // has to be big enough to need a second one.
    const PAGE_SIZE = 20;
    const TOTAL = 45;
    await tiedTransactions(user.id, TOTAL);

    const seen: string[] = [];
    for (let page = 1; page <= Math.ceil(TOTAL / PAGE_SIZE); page++) {
      const res = await http
        .get(`/wallet/transactions?page=${page}`)
        .set(auth(user.token))
        .expect(200);
      seen.push(...res.body.transactions.map((t: { id: string }) => t.id));
    }

    // The two failures a tie produces: a row on two pages, or on none.
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toHaveLength(TOTAL);
  });

  it('returns the same page twice in a row, which a tie does not guarantee', async () => {
    const user = await register(`offset-repeat-${Date.now()}@instilify.com`);
    await tiedTransactions(user.id, 45);

    const read = async () =>
      (await http.get('/wallet/transactions?page=2').set(auth(user.token)).expect(200))
        .body.transactions.map((t: { id: string }) => t.id);

    // A page is a place. Asking for it twice has to answer the same thing.
    expect(await read()).toEqual(await read());
  });

  it('pages notifications without losing one either', async () => {
    const user = await register(`offset-notif-${Date.now()}@instilify.com`);
    const sameInstant = new Date('2026-09-19T11:00:00.000Z');
    // 30 per page here, so 70 needs three.
    const PAGE_SIZE = 30;
    const TOTAL = 70;

    await prisma.notification.createMany({
      data: Array.from({ length: TOTAL }, (_, i) => ({
        userId: user.id,
        type: 'SYSTEM' as const,
        title: `tied ${i}`,
        body: 'x',
        createdAt: sameInstant,
      })),
    });

    const seen: string[] = [];
    for (let page = 1; page <= Math.ceil(TOTAL / PAGE_SIZE); page++) {
      const res = await http
        .get(`/notifications?page=${page}`)
        .set(auth(user.token))
        .expect(200);
      const rows = res.body.notifications ?? res.body.items ?? res.body;
      seen.push(...(rows as { id: string }[]).map((n) => n.id));
    }

    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toHaveLength(TOTAL);
  });
});
