import { createHmac } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';
import { PrismaService } from '../src/common/prisma.service';

assertTestDatabase();

/**
 * The loop, end to end: a store, a code, an order, a commission, a refund.
 *
 * Everything downstream of "a sale happened" was already built and tested —
 * commission terms, per-creator rates, promo codes with limits, a pool ceiling
 * that cannot be raced past, accrual states, clawback, settlement. The only ways
 * in required the brand to write and operate backend code, so the engine was
 * reachable in principle and unused in practice.
 *
 * These drive the real HTTP route with real HMAC signatures over real bytes.
 * There is no Shopify store to test against and there will not be one until a
 * public origin exists, so what is proved here is the boundary: the signature,
 * the deduplication, the attribution and the money. Nothing in this file may be
 * read as the provider having been verified.
 */
describe('a sale arriving from a store (e2e)', () => {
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

  const register = async (email: string, role: 'BRAND' | 'CREATOR') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role }).expect(201);
    return res.body.accessToken as string;
  };

  const idOf = (token: string) =>
    JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sub as string;

  const SECRET = 'shpss_a_store_signing_key_for_tests';

  /** A funded affiliate campaign, a creator's code, and a connected store. */
  async function setUp(opts: { bps?: number; pool?: bigint } = {}) {
    const seed = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const brand = await register(`cm-brand-${seed}@test.local`, 'BRAND');
    const creator = await register(`cm-creator-${seed}@test.local`, 'CREATOR');

    const campaign = await prisma.campaign.create({
      data: {
        brandId: idOf(brand), title: 'Shop launch', description: 'Drive sales',
        budgetTotal: 1_000_000n, type: 'AFFILIATE', status: 'ACTIVE',
      },
    });

    await http.post(`/affiliate/campaigns/${campaign.id}/terms`).set(auth(brand))
      .send({ commissionBps: opts.bps ?? 1000, attributionWindowDays: 30, holdDays: 14 })
      .expect(201);
    await prisma.affiliateTerms.update({
      where: { campaignId: campaign.id },
      data: { committedPoolMinor: opts.pool ?? 1_000_000n },
    });

    const code = (await http.post(`/affiliate/campaigns/${campaign.id}/codes`).set(auth(brand))
      .send({ creatorId: idOf(creator) }).expect(201)).body.code as string;

    const domain = `store-${seed.replace(/[^a-z0-9]/gi, '')}.myshopify.com`;
    await http.post('/commerce/shops').set(auth(brand))
      .send({ domain, secret: SECRET }).expect(201);

    return { brand, creator, creatorId: idOf(creator), campaign, code, domain };
  }

  /** A signed delivery, over the real bytes. */
  const deliver = (
    domain: string,
    topic: string,
    body: unknown,
    over: { secret?: string; webhookId?: string; signature?: string } = {},
  ) => {
    const raw = JSON.stringify(body);
    const signature = over.signature
      ?? createHmac('sha256', over.secret ?? SECRET).update(Buffer.from(raw)).digest('base64');
    return http.post('/commerce/shopify/webhook')
      .set('content-type', 'application/json')
      .set('x-shopify-shop-domain', domain)
      .set('x-shopify-topic', topic)
      .set('x-shopify-webhook-id', over.webhookId ?? `wh-${Math.random().toString(36).slice(2)}`)
      .set('x-shopify-hmac-sha256', signature)
      .send(raw);
  };

  const order = (id: string, subtotal: string, codes: string[], extra: object = {}) => ({
    id,
    currency: 'INR',
    current_subtotal_price: subtotal,
    total_price: '99999.00',      // deliberately different: shipping and tax must not count
    discount_codes: codes.map((code) => ({ code, amount: '0.00' })),
    processed_at: new Date().toISOString(),
    // The parts we must never store.
    email: 'buyer@example.com',
    customer: { id: 1, email: 'buyer@example.com', first_name: 'A' },
    shipping_address: { address1: '1 Test Road', city: 'Mumbai' },
    line_items: [{ id: 1, title: 'A product', quantity: 1 }],
    ...extra,
  });

  const accrualsFor = (creatorId: string) =>
    prisma.commissionAccrual.findMany({ where: { creatorId } });

  // ── The happy path ─────────────────────────────────────────────────

  it('turns a paid order into a commission, on the subtotal and not the total', async () => {
    const { creatorId, code, domain } = await setUp({ bps: 1000 });

    const res = await deliver(domain, 'orders/paid', order('1001', '5000.00', [code]));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'processed' });

    const conversions = await prisma.conversion.findMany({ where: { externalId: '1001' } });
    expect(conversions).toHaveLength(1);
    // ₹5,000 subtotal, not the ₹99,999 total that carries shipping and tax.
    expect(conversions[0].revenuePaise).toBe(500_000n);

    const accruals = await accrualsFor(creatorId);
    expect(accruals).toHaveLength(1);
    expect(accruals[0].commissionMinor).toBe(50_000n);   // 10% of ₹5,000
    expect(accruals[0].saleRevenueMinor).toBe(500_000n);
  });

  it('stores the order and none of the customer', async () => {
    const { domain, code } = await setUp();
    await deliver(domain, 'orders/paid', order('1002', '1000.00', [code])).expect(201);

    const conversion = await prisma.conversion.findFirstOrThrow({ where: { externalId: '1002' } });
    // BigInt does not serialise, and the row is full of paise.
    const written = JSON.stringify(conversion, (_k, v) => (typeof v === 'bigint' ? String(v) : v));
    for (const leaked of ['buyer@example.com', 'Test Road', 'Mumbai', 'A product']) {
      expect(written).not.toContain(leaked);
    }
  });

  // ── Idempotency ────────────────────────────────────────────────────

  it('pays once when the same delivery arrives twenty times', async () => {
    const { creatorId, code, domain } = await setUp();
    const body = order('1003', '2000.00', [code]);
    const webhookId = 'wh-repeated';

    for (let i = 0; i < 20; i++) {
      const res = await deliver(domain, 'orders/paid', body, { webhookId });
      expect(res.status).toBe(201);
    }

    expect(await prisma.conversion.count({ where: { externalId: '1003' } })).toBe(1);
    expect(await accrualsFor(creatorId)).toHaveLength(1);
  });

  it('pays once when the same order arrives under different delivery ids', async () => {
    // Shopify can redeliver the same merchant action on a new webhook id. The
    // second line of defence is `externalId` inside the engine.
    const { creatorId, code, domain } = await setUp();
    const body = order('1004', '2000.00', [code]);

    await deliver(domain, 'orders/paid', body, { webhookId: 'wh-a' }).expect(201);
    await deliver(domain, 'orders/paid', body, { webhookId: 'wh-b' }).expect(201);

    expect(await prisma.conversion.count({ where: { externalId: '1004' } })).toBe(1);
    expect(await accrualsFor(creatorId)).toHaveLength(1);
  });

  it('pays once when twenty deliveries arrive at the same moment', async () => {
    const { creatorId, code, domain } = await setUp();
    const body = order('1005', '2000.00', [code]);

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        deliver(domain, 'orders/paid', body, { webhookId: `wh-race-${i}` }),
      ),
    );
    for (const r of results) expect(r.status).toBeLessThan(500);

    expect(await prisma.conversion.count({ where: { externalId: '1005' } })).toBe(1);
    expect(await accrualsFor(creatorId)).toHaveLength(1);
  });

  // ── What must not be accepted ──────────────────────────────────────

  it('refuses a forged signature and writes nothing', async () => {
    const { code, domain } = await setUp();
    const res = await deliver(domain, 'orders/paid', order('1006', '2000.00', [code]), {
      secret: 'not-the-stores-key',
    });

    expect(res.status).toBe(401);
    expect(await prisma.conversion.count({ where: { externalId: '1006' } })).toBe(0);
    expect(await prisma.webhookEvent.count({ where: { provider: 'shopify' } })).toBe(0);
  });

  it('answers an unknown store exactly as it answers a bad signature', async () => {
    const { code } = await setUp();
    const res = await deliver('someone-elses-store.myshopify.com', 'orders/paid',
      order('1007', '2000.00', [code]));

    expect(res.status).toBe(401);
    expect(await prisma.conversion.count({ where: { externalId: '1007' } })).toBe(0);
  });

  it('stops attributing once the store is disconnected', async () => {
    const { brand, code, domain } = await setUp();
    const shops = await http.get('/commerce/shops').set(auth(brand)).expect(200);
    await http.delete(`/commerce/shops/${shops.body[0].id}`).set(auth(brand)).expect(200);

    const res = await deliver(domain, 'orders/paid', order('1008', '2000.00', [code]));
    expect(res.status).toBe(401);
    expect(await prisma.conversion.count({ where: { externalId: '1008' } })).toBe(0);
  });

  it('will not let a second brand claim a store somebody else connected', async () => {
    const { domain } = await setUp();
    const other = await register(`cm-thief-${Date.now()}@test.local`, 'BRAND');

    await http.post('/commerce/shops').set(auth(other))
      .send({ domain, secret: 'a-different-key' }).expect(409);
  });

  it('never returns the signing secret', async () => {
    const { brand } = await setUp();
    const res = await http.get('/commerce/shops').set(auth(brand)).expect(200);
    expect(JSON.stringify(res.body)).not.toContain(SECRET);
    expect(JSON.stringify(res.body)).not.toContain('secretEnc');
  });

  // ── Attribution edges ──────────────────────────────────────────────

  it('ignores an order that carries no code of ours', async () => {
    const { creatorId, domain } = await setUp();
    const res = await deliver(domain, 'orders/paid', order('1009', '2000.00', ['SOMEONEELSE']));

    expect(res.body).toMatchObject({ status: 'unattributed' });
    expect(await accrualsFor(creatorId)).toHaveLength(0);
  });

  it('credits nobody when two of our codes are on one order', async () => {
    const a = await setUp();
    // A second creator's code on the same campaign.
    const second = await register(`cm-c2-${Date.now()}@test.local`, 'CREATOR');
    const codeB = (await http.post(`/affiliate/campaigns/${a.campaign.id}/codes`).set(auth(a.brand))
      .send({ creatorId: idOf(second) }).expect(201)).body.code as string;

    const res = await deliver(a.domain, 'orders/paid', order('1010', '2000.00', [a.code, codeB]));

    expect(res.body).toMatchObject({ status: 'ambiguous' });
    expect(await prisma.conversion.count({ where: { externalId: '1010' } })).toBe(0);
    expect(await accrualsFor(a.creatorId)).toHaveLength(0);
    expect(await accrualsFor(idOf(second))).toHaveLength(0);
  });

  it('leaves a foreign-currency order alone rather than inventing a rate', async () => {
    const { creatorId, code, domain } = await setUp();
    const res = await deliver(domain, 'orders/paid',
      order('1011', '2000.00', [code], { currency: 'USD' }));

    expect(res.body).toMatchObject({ status: 'ignored' });
    expect(await accrualsFor(creatorId)).toHaveLength(0);
  });

  // ── Refunds ────────────────────────────────────────────────────────

  it('reverses the commission when the order is refunded in full', async () => {
    const { creatorId, code, domain } = await setUp();
    await deliver(domain, 'orders/paid', order('1012', '2000.00', [code])).expect(201);

    const res = await deliver(domain, 'refunds/create', {
      id: 9001, order_id: '1012',
      transactions: [{ id: 1, amount: '2000.00', kind: 'refund' }],
    });
    expect(res.body).toMatchObject({ status: 'processed' });

    const accruals = await accrualsFor(creatorId);
    expect(accruals).toHaveLength(1);
    expect(accruals[0].status).toBe('CLAWED_BACK');
  });

  it('leaves a partial refund for a person rather than guessing a proportion', async () => {
    const { creatorId, code, domain } = await setUp();
    await deliver(domain, 'orders/paid', order('1013', '2000.00', [code])).expect(201);

    const res = await deliver(domain, 'refunds/create', {
      id: 9002, order_id: '1013',
      transactions: [{ id: 1, amount: '500.00', kind: 'refund' }],
    });
    expect(res.body).toMatchObject({ status: 'ambiguous' });

    const accruals = await accrualsFor(creatorId);
    expect(accruals[0].status).not.toBe('CLAWED_BACK');
  });

  it('records a refund for an order it never saw, without failing', async () => {
    const { domain } = await setUp();
    const res = await deliver(domain, 'refunds/create', {
      id: 9003, order_id: 'never-seen',
      transactions: [{ id: 1, amount: '100.00', kind: 'refund' }],
    });
    expect(res.body).toMatchObject({ status: 'unattributed' });
  });

  it('ignores a topic it does not subscribe to', async () => {
    const { domain } = await setUp();
    const res = await deliver(domain, 'products/update', { id: 5 });
    expect(res.body).toMatchObject({ status: 'unsupported' });
  });
});
