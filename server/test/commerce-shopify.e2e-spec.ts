import { createHmac } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';
import { PrismaService } from '../src/common/prisma.service';
import { CommerceWebhooksService } from '../src/commerce/commerce-webhooks.service';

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

  /* The stored id is qualified by the store, because an order number is only
     unique inside the store that issued it. The merchant's own number is in
     metadata, and `shopId` is a column beside it. */
  const conversionsForOrder = (orderId: string) =>
    prisma.conversion.findMany({ where: { externalId: { endsWith: `:${orderId}` } } });

  // ── The happy path ─────────────────────────────────────────────────

  it('turns a paid order into a commission, on the subtotal and not the total', async () => {
    const { creatorId, code, domain } = await setUp({ bps: 1000 });

    const res = await deliver(domain, 'orders/paid', order('1001', '5000.00', [code]));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'processed' });

    const conversions = await conversionsForOrder('1001');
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

    const [conversion] = await conversionsForOrder('1002');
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

    expect(await conversionsForOrder('1003')).toHaveLength(1);
    expect(await accrualsFor(creatorId)).toHaveLength(1);
  });

  it('pays once when the same order arrives under different delivery ids', async () => {
    // Shopify can redeliver the same merchant action on a new webhook id. The
    // second line of defence is `externalId` inside the engine.
    const { creatorId, code, domain } = await setUp();
    const body = order('1004', '2000.00', [code]);

    await deliver(domain, 'orders/paid', body, { webhookId: 'wh-a' }).expect(201);
    await deliver(domain, 'orders/paid', body, { webhookId: 'wh-b' }).expect(201);

    expect(await conversionsForOrder('1004')).toHaveLength(1);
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

    expect(await conversionsForOrder('1005')).toHaveLength(1);
    expect(await accrualsFor(creatorId)).toHaveLength(1);
  });

  // ── What must not be accepted ──────────────────────────────────────

  it('refuses a forged signature and writes nothing', async () => {
    const { code, domain } = await setUp();
    const res = await deliver(domain, 'orders/paid', order('1006', '2000.00', [code]), {
      secret: 'not-the-stores-key',
    });

    expect(res.status).toBe(401);
    expect(await conversionsForOrder('1006')).toHaveLength(0);
    expect(await prisma.webhookEvent.count({ where: { provider: 'shopify' } })).toBe(0);
  });

  it('answers an unknown store exactly as it answers a bad signature', async () => {
    const { code } = await setUp();
    const res = await deliver('someone-elses-store.myshopify.com', 'orders/paid',
      order('1007', '2000.00', [code]));

    expect(res.status).toBe(401);
    expect(await conversionsForOrder('1007')).toHaveLength(0);
  });

  it('stops attributing once the store is disconnected', async () => {
    const { brand, code, domain } = await setUp();
    const shops = await http.get('/commerce/shops').set(auth(brand)).expect(200);
    await http.delete(`/commerce/shops/${shops.body[0].id}`).set(auth(brand)).expect(200);

    const res = await deliver(domain, 'orders/paid', order('1008', '2000.00', [code]));
    expect(res.status).toBe(401);
    expect(await conversionsForOrder('1008')).toHaveLength(0);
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
    expect(await conversionsForOrder('1010')).toHaveLength(0);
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
  // ── RED TEAM: cross-shop isolation ─────────────────────────────────

  it('does not let one store block another store by reusing a delivery id', async () => {
    const a = await setUp();
    const b = await setUp();

    // The same `X-Shopify-Webhook-Id` from two unrelated stores. Shopify does
    // not coordinate ids between merchants, so this is not exotic.
    const shared = 'wh-collision';

    const first = await deliver(a.domain, 'orders/paid', order('A-1', '1000.00', [a.code]), { webhookId: shared });
    const second = await deliver(b.domain, 'orders/paid', order('B-1', '1000.00', [b.code]), { webhookId: shared });

    expect(first.body).toMatchObject({ status: 'processed' });
    // If this reads `duplicate`, store B's sale was swallowed by store A's id.
    expect(second.body).toMatchObject({ status: 'processed' });

    expect(await accrualsFor(a.creatorId)).toHaveLength(1);
    expect(await accrualsFor(b.creatorId)).toHaveLength(1);
  });

  it('keeps two stores of the same brand from colliding on an order number', async () => {
    // One brand, two stores, and both number their orders from 1.
    const a = await setUp();
    const domainB = `second-${Date.now()}.myshopify.com`;
    await http.post('/commerce/shops').set(auth(a.brand))
      .send({ domain: domainB, secret: SECRET }).expect(201);

    await deliver(a.domain, 'orders/paid', order('1', '1000.00', [a.code]), { webhookId: 'wh-s1' }).expect(201);
    await deliver(domainB, 'orders/paid', order('1', '2000.00', [a.code]), { webhookId: 'wh-s2' }).expect(201);

    // Two genuinely different sales. Collapsing them costs the creator one.
    expect(await conversionsForOrder('1')).toHaveLength(2);
    expect(await accrualsFor(a.creatorId)).toHaveLength(2);
  });

  it('will not attribute a store’s order to another brand’s creator code', async () => {
    const a = await setUp();
    const b = await setUp();

    // Store A's order carrying store B's creator code.
    const res = await deliver(a.domain, 'orders/paid', order('A-2', '1000.00', [b.code]));

    expect(res.body).toMatchObject({ status: 'unattributed' });
    expect(await accrualsFor(b.creatorId)).toHaveLength(0);
    expect(await accrualsFor(a.creatorId)).toHaveLength(0);
  });

  // ── RED TEAM: one order, two attributions ──────────────────────────

  it('does not credit two creators for one order delivered twice with different codes', async () => {
    const a = await setUp();
    const second = await register(`cm-rival-${Date.now()}@test.local`, 'CREATOR');
    const codeB = (await http.post(`/affiliate/campaigns/${a.campaign.id}/codes`).set(auth(a.brand))
      .send({ creatorId: idOf(second) }).expect(201)).body.code as string;

    // The same order number, delivered twice, each time naming a different
    // code. The engine deduplicates by (promoCode, externalId), so a second
    // code opens a second deduplication scope for one economic sale.
    await deliver(a.domain, 'orders/paid', order('2001', '5000.00', [a.code]), { webhookId: 'wh-x1' }).expect(201);
    await deliver(a.domain, 'orders/paid', order('2001', '5000.00', [codeB]), { webhookId: 'wh-x2' }).expect(201);

    const conversions = await conversionsForOrder('2001');
    expect(conversions).toHaveLength(1);

    const credited =
      (await accrualsFor(a.creatorId)).length + (await accrualsFor(idOf(second))).length;
    expect(credited).toBe(1);
  });

  // ── RED TEAM: the pool ceiling, under load ─────────────────────────

  it('never commits more commission than the pool holds, however many arrive at once', async () => {
    // ₹1,000 of pool at 10%: each ₹5,000 order earns ₹500, so the pool covers
    // exactly two and no more.
    const s = await setUp({ bps: 1000, pool: 100_000n });

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        deliver(s.domain, 'orders/paid', order(`pool-${i}`, '5000.00', [s.code]), {
          webhookId: `wh-pool-${i}`,
        }),
      ),
    );
    for (const r of results) expect(r.status).toBeLessThan(500);

    const accruals = await accrualsFor(s.creatorId);
    const committed = accruals.reduce((n, a) => n + a.commissionMinor, 0n);

    // The invariant, after the race rather than during it.
    expect(committed).toBeLessThanOrEqual(100_000n);

    const terms = await prisma.affiliateTerms.findFirstOrThrow({ where: { campaignId: s.campaign.id } });
    expect(terms.accruedMinor).toBeLessThanOrEqual(terms.committedPoolMinor);
    expect(terms.accruedMinor).toBe(committed);
  });

  // ── RED TEAM: a delivery id that carries a different order ──────────

  it('does not quietly accept a second order under a delivery id already used', async () => {
    const s = await setUp();
    const id = 'wh-reused';

    await deliver(s.domain, 'orders/paid', order('3001', '1000.00', [s.code]), { webhookId: id }).expect(201);
    const second = await deliver(s.domain, 'orders/paid', order('3002', '9000.00', [s.code]), { webhookId: id });

    // The first payload is the one that was claimed; the second must not be
    // processed under it.
    expect(second.body).toMatchObject({ status: 'duplicate' });
    expect(await conversionsForOrder('3002')).toHaveLength(0);
    expect(await accrualsFor(s.creatorId)).toHaveLength(1);
  });

  // ── RED TEAM: the payload does not decide economics ────────────────

  it('ignores anything the payload says about money it does not own', async () => {
    const s = await setUp({ bps: 1000 });

    await deliver(s.domain, 'orders/paid', order('4001', '1000.00', [s.code], {
      // Every field an attacker would reach for.
      commission: 999_999_999,
      commissionMinor: 999_999_999,
      commission_bps: 10_000,
      creatorId: 'somebody-else',
      creator_id: 'somebody-else',
      amountMinor: 999_999_999,
      revenuePaise: 999_999_999,
    })).expect(201);

    const accruals = await accrualsFor(s.creatorId);
    expect(accruals).toHaveLength(1);
    // 10% of ₹1,000, from the rules, not from the payload.
    expect(accruals[0].commissionMinor).toBe(10_000n);
    expect(accruals[0].saleRevenueMinor).toBe(100_000n);
  });

  // ── RED TEAM: repeated refunds ─────────────────────────────────────

  it('claws back once when the same refund arrives under three delivery ids', async () => {
    const s = await setUp();
    await deliver(s.domain, 'orders/paid', order('5001', '2000.00', [s.code])).expect(201);

    const body = { id: 7001, order_id: '5001', transactions: [{ id: 1, amount: '2000.00' }] };
    for (const id of ['wh-r1', 'wh-r2', 'wh-r3']) {
      const res = await deliver(s.domain, 'refunds/create', body, { webhookId: id });
      expect(res.status).toBeLessThan(500);
    }

    const accruals = await accrualsFor(s.creatorId);
    expect(accruals).toHaveLength(1);
    expect(accruals[0].status).toBe('CLAWED_BACK');
  });

  it('claws back once when three refund deliveries land together', async () => {
    const s = await setUp();
    await deliver(s.domain, 'orders/paid', order('5002', '2000.00', [s.code])).expect(201);

    const body = { id: 7002, order_id: '5002', transactions: [{ id: 1, amount: '2000.00' }] };
    const results = await Promise.all(
      ['a', 'b', 'c'].map((k) => deliver(s.domain, 'refunds/create', body, { webhookId: `wh-rr-${k}` })),
    );
    for (const r of results) expect(r.status).toBeLessThan(500);

    const accruals = await accrualsFor(s.creatorId);
    expect(accruals).toHaveLength(1);
    expect(accruals[0].status).toBe('CLAWED_BACK');
  });

  // ── RED TEAM: malformed money ──────────────────────────────────────

  it.each([
    ['a negative subtotal', '-5000.00'],
    ['a subtotal that is not a number', 'five thousand'],
    ['an empty subtotal', ''],
    ['a subtotal with an exponent', '1e9'],
  ])('creates nothing from %s', async (_label, subtotal) => {
    const s = await setUp();
    const res = await deliver(s.domain, 'orders/paid',
      order(`bad-${Math.random().toString(36).slice(2, 7)}`, subtotal, [s.code]));

    expect(res.status).toBeLessThan(500);
    expect(await accrualsFor(s.creatorId)).toHaveLength(0);
  });

  it('takes a zero-value order without inventing a commission', async () => {
    const s = await setUp();
    const res = await deliver(s.domain, 'orders/paid', order('6001', '0.00', [s.code]));
    expect(res.status).toBeLessThan(500);

    const accruals = await accrualsFor(s.creatorId);
    for (const a of accruals) expect(a.commissionMinor).toBe(0n);
  });

  // ── GAUNTLET: a delivery that failed once must still be retryable ───

  it('reprocesses a delivery recorded as failed, because that is what a retry is for', async () => {
    const s = await setUp();
    const id = 'wh-transient';
    const body = order('7001', '2000.00', [s.code]);

    // A delivery that did not complete. A database blip leaves exactly this:
    // the row as evidence it arrived, and no sale recorded.
    await prisma.webhookEvent.create({
      data: {
        provider: 'shopify',
        eventId: `${(await prisma.commerceShop.findFirstOrThrow({ where: { externalId: s.domain } })).id}:${id}`,
        type: 'orders/paid',
        status: 'FAILED',
        payload: {},
      },
    });
    expect(await accrualsFor(s.creatorId)).toHaveLength(0);

    // Shopify retries it. Answering `duplicate` here loses the sale for good.
    const retry = await deliver(s.domain, 'orders/paid', body, { webhookId: id });
    expect(retry.status).toBeLessThan(300);
    expect(retry.body).toMatchObject({ status: 'processed' });

    expect(await accrualsFor(s.creatorId)).toHaveLength(1);
  });

  it('answers a refusal the provider should stop retrying, not an error', async () => {
    const s = await setUp();
    await prisma.promoCode.updateMany({ where: { code: s.code }, data: { status: 'PAUSED' } });

    // A paused code is a permanent condition for this order. A 4xx or 5xx tells
    // Shopify to retry for two days over a sale that can never be attributed.
    const res = await deliver(s.domain, 'orders/paid', order('7002', '2000.00', [s.code]));
    expect(res.status).toBeLessThan(300);
    expect(await accrualsFor(s.creatorId)).toHaveLength(0);
  });

  // ── GAUNTLET: code matching ────────────────────────────────────────

  it('matches a code however the store cased or padded it', async () => {
    const s = await setUp();
    const messy = `  ${s.code.toLowerCase()}  `;

    await deliver(s.domain, 'orders/paid', order('7003', '1000.00', [messy])).expect(201);
    expect(await accrualsFor(s.creatorId)).toHaveLength(1);
  });

  it('treats the same code twice on one order as one code, not two', async () => {
    const s = await setUp();
    const res = await deliver(s.domain, 'orders/paid',
      order('7004', '1000.00', [s.code, s.code.toLowerCase()]));

    // Duplicates collapse, so this is not ambiguous — it is one creator.
    expect(res.body).toMatchObject({ status: 'processed' });
    expect(await accrualsFor(s.creatorId)).toHaveLength(1);
  });

  // ── GAUNTLET: identity across brands ───────────────────────────────

  it('keeps two brands numbering orders the same way apart', async () => {
    const a = await setUp();
    const b = await setUp();

    await deliver(a.domain, 'orders/paid', order('1', '1000.00', [a.code]), { webhookId: 'wh-b1' }).expect(201);
    await deliver(b.domain, 'orders/paid', order('1', '3000.00', [b.code]), { webhookId: 'wh-b2' }).expect(201);

    expect(await accrualsFor(a.creatorId)).toHaveLength(1);
    expect(await accrualsFor(b.creatorId)).toHaveLength(1);
  });

  // ── GAUNTLET: the pool, at its exact edge ──────────────────────────

  it('lets the final paise through and nothing after it', async () => {
    // ₹100 of pool at 10%: a ₹1,000 order earns exactly ₹100 and empties it.
    const s = await setUp({ bps: 1000, pool: 10_000n });

    await deliver(s.domain, 'orders/paid', order('8001', '1000.00', [s.code])).expect(201);
    await deliver(s.domain, 'orders/paid', order('8002', '1000.00', [s.code])).expect(201);

    const accruals = await accrualsFor(s.creatorId);
    const committed = accruals.reduce((n, a) => n + a.commissionMinor, 0n);
    expect(committed).toBe(10_000n);

    const terms = await prisma.affiliateTerms.findFirstOrThrow({ where: { campaignId: s.campaign.id } });
    expect(terms.accruedMinor).toBe(10_000n);
    expect(terms.accruedMinor).toBeLessThanOrEqual(terms.committedPoolMinor);
  });

  // ── GAUNTLET: partial refunds do not accumulate into a clawback ─────

  it('claws back once partial refunds add up to the whole order', async () => {
    const s = await setUp();
    await deliver(s.domain, 'orders/paid', order('9001', '5000.00', [s.code])).expect(201);

    // Five refunds of ₹1,000 against a ₹5,000 order. Each was weighed against
    // the order on its own, so none was ever "full" and the commission stood —
    // a loophole a brand could use on purpose by splitting a refund.
    for (let i = 0; i < 5; i++) {
      const res = await deliver(s.domain, 'refunds/create', {
        id: 8000 + i, order_id: '9001', transactions: [{ id: i, amount: '1000.00' }],
      }, { webhookId: `wh-pr-${i}` });
      expect(res.status).toBeLessThan(500);
    }

    const accruals = await accrualsFor(s.creatorId);
    expect(accruals).toHaveLength(1);
    expect(accruals[0].status).toBe('CLAWED_BACK');
  });

  it('leaves the commission alone while the refunds are still short', async () => {
    const s = await setUp();
    await deliver(s.domain, 'orders/paid', order('9011', '5000.00', [s.code])).expect(201);

    for (let i = 0; i < 4; i++) {
      await deliver(s.domain, 'refunds/create', {
        id: 8200 + i, order_id: '9011', transactions: [{ id: i, amount: '1000.00' }],
      }, { webhookId: `wh-short-${i}` });
    }

    // ₹4,000 of ₹5,000. The sale is not reversed, so neither is the commission.
    const accruals = await accrualsFor(s.creatorId);
    expect(accruals[0].status).not.toBe('CLAWED_BACK');
  });

  it('counts one refund once, however many deliveries carry it', async () => {
    const s = await setUp();
    await deliver(s.domain, 'orders/paid', order('9012', '5000.00', [s.code])).expect(201);

    // The same refund id, five times. If deliveries were counted instead of
    // refunds, this would reach ₹5,000 and reverse a sale nobody refunded.
    for (let i = 0; i < 5; i++) {
      await deliver(s.domain, 'refunds/create', {
        id: 8300, order_id: '9012', transactions: [{ id: 1, amount: '1000.00' }],
      }, { webhookId: `wh-same-${i}` });
    }

    const accruals = await accrualsFor(s.creatorId);
    expect(accruals[0].status).not.toBe('CLAWED_BACK');
  });

  it('does not claw back twice when a refund exceeds the order', async () => {
    const s = await setUp();
    await deliver(s.domain, 'orders/paid', order('9002', '2000.00', [s.code])).expect(201);

    for (const [i, amount] of ['5000.00', '5000.00'].entries()) {
      const res = await deliver(s.domain, 'refunds/create', {
        id: 8100 + i, order_id: '9002', transactions: [{ id: i, amount }],
      }, { webhookId: `wh-over-${i}` });
      expect(res.status).toBeLessThan(500);
    }

    const accruals = await accrualsFor(s.creatorId);
    expect(accruals).toHaveLength(1);
    expect(accruals[0].status).toBe('CLAWED_BACK');
  });

  // ── A refund that overtakes its own order ──────────────────────────

  /**
   * Webhook topics are not ordered, and an `orders/paid` that hit a transient
   * fault is retried seconds later — so a `refunds/create` can reach us while
   * the sale it reverses is still in flight.
   *
   * This used to be answered terminally and forgotten, which left the
   * commission standing on a refunded sale with nothing to look at it again.
   */
  it('claws back when a refund was delivered before its order', async () => {
    const s = await setUp();

    const early = await deliver(s.domain, 'refunds/create', {
      id: 9500, order_id: '9500', transactions: [{ id: 1, amount: '2000.00' }],
    }, { webhookId: 'wh-early-refund' });
    expect(early.body).toMatchObject({ status: 'unattributed' });

    await deliver(s.domain, 'orders/paid', order('9500', '2000.00', [s.code])).expect(201);

    const accruals = await accrualsFor(s.creatorId);
    expect(accruals).toHaveLength(1);
    expect(accruals[0].status).toBe('CLAWED_BACK');

    // The refund is kept, because a later one has to count against it — but
    // counted once, so the reversal cannot happen twice.
    const kept = await prisma.commerceRefund.findMany({ where: { orderExternalId: '9500' } });
    expect(kept).toHaveLength(1);
  });

  it('leaves a partial refund that arrived early for a person, exactly as it would a late one', async () => {
    const s = await setUp();

    await deliver(s.domain, 'refunds/create', {
      id: 9501, order_id: '9501', transactions: [{ id: 1, amount: '500.00' }],
    }, { webhookId: 'wh-early-partial' });

    await deliver(s.domain, 'orders/paid', order('9501', '2000.00', [s.code])).expect(201);

    const accruals = await accrualsFor(s.creatorId);
    expect(accruals).toHaveLength(1);
    expect(accruals[0].status).not.toBe('CLAWED_BACK');
    // Kept, so the next partial refund on this order adds to it.
    expect(await prisma.commerceRefund.findMany({ where: { orderExternalId: '9501' } })).toHaveLength(1);
  });

  it('adds up early refunds rather than keeping only one of them', async () => {
    const s = await setUp();

    // Two refunds before the order. Keeping only the largest would leave ₹10
    // of this sale unreversed; counting them is what makes them reach it.
    await deliver(s.domain, 'refunds/create', {
      id: 9502, order_id: '9502', transactions: [{ id: 1, amount: '1990.00' }],
    }, { webhookId: 'wh-early-big' });
    await deliver(s.domain, 'refunds/create', {
      id: 9503, order_id: '9502', transactions: [{ id: 2, amount: '10.00' }],
    }, { webhookId: 'wh-early-small' });

    await deliver(s.domain, 'orders/paid', order('9502', '2000.00', [s.code])).expect(201);

    const accruals = await accrualsFor(s.creatorId);
    expect(accruals[0].status).toBe('CLAWED_BACK');
  });

  it('does not let one store’s parked refund reverse another store’s order', async () => {
    const a = await setUp();
    const b = await setUp();

    await deliver(a.domain, 'refunds/create', {
      id: 9504, order_id: '9504', transactions: [{ id: 1, amount: '2000.00' }],
    }, { webhookId: 'wh-early-cross' });

    // Same order number, different store.
    await deliver(b.domain, 'orders/paid', order('9504', '2000.00', [b.code])).expect(201);

    const accruals = await accrualsFor(b.creatorId);
    expect(accruals).toHaveLength(1);
    expect(accruals[0].status).not.toBe('CLAWED_BACK');
  });

  it('forgets a parked refund whose order never came', async () => {
    const s = await setUp();

    await deliver(s.domain, 'refunds/create', {
      id: 9505, order_id: '9505', transactions: [{ id: 1, amount: '2000.00' }],
    }, { webhookId: 'wh-early-orphan' });
    expect(await prisma.commerceRefund.findMany({ where: { orderExternalId: '9505' } })).toHaveLength(1);

    // Aged past the window the nightly purge keeps.
    await prisma.commerceRefund.updateMany({
      where: { orderExternalId: '9505' },
      data: { seenAt: new Date(Date.now() - 40 * 86_400_000) },
    });
    await app.get(CommerceWebhooksService).purgeStale();

    expect(await prisma.commerceRefund.findMany({ where: { orderExternalId: '9505' } })).toHaveLength(0);
  });

  it('never purges a refund belonging to a real sale, however old', async () => {
    const s = await setUp();
    await deliver(s.domain, 'orders/paid', order('9507', '5000.00', [s.code])).expect(201);
    await deliver(s.domain, 'refunds/create', {
      id: 9507, order_id: '9507', transactions: [{ id: 1, amount: '1000.00' }],
    }, { webhookId: 'wh-attributed-old' });

    await prisma.commerceRefund.updateMany({
      where: { orderExternalId: '9507' },
      data: { seenAt: new Date(Date.now() - 400 * 86_400_000) },
    });
    await app.get(CommerceWebhooksService).purgeStale();

    // Dropping it would silently reset the total, and the next ₹4,000 refund
    // would leave the commission standing on a fully refunded sale.
    expect(await prisma.commerceRefund.findMany({ where: { orderExternalId: '9507' } })).toHaveLength(1);
  });

  it('does not purge a parked refund whose order could still arrive', async () => {
    const s = await setUp();
    await deliver(s.domain, 'refunds/create', {
      id: 9506, order_id: '9506', transactions: [{ id: 1, amount: '2000.00' }],
    }, { webhookId: 'wh-early-fresh' });

    await app.get(CommerceWebhooksService).purgeStale();
    expect(await prisma.commerceRefund.findMany({ where: { orderExternalId: '9506' } })).toHaveLength(1);
  });

});
