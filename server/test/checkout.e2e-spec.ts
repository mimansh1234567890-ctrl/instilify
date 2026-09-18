import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * The step that did not exist: opening a payment.
 *
 * `fundEscrow` created the order and handed back a session id, and nothing
 * opened it — every deal reached PENDING_PAYMENT and stopped. These cover the
 * link and the page: who may mint one, what the signature protects, and what
 * happens on an escrow that is already paid.
 *
 * What they cannot cover is Cashfree itself. The provider is not configured in
 * this environment, so the page's provider call fails and it renders the
 * refusal rather than a checkout. That is the correct behaviour to pin here;
 * the real hand-off needs sandbox credentials and is verified separately.
 */
describe('checkout (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  const prisma = new PrismaClient();

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
  });
  afterAll(async () => {
    await prisma.$disconnect();
    await closeE2E(app);
  });
  beforeEach(async () => await resetDb(app));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const register = async (email: string, role: 'CREATOR' | 'BRAND') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role })
      .expect(201);
    return res.body.accessToken as string;
  };
  const idOf = (t: string) =>
    JSON.parse(Buffer.from(t.split('.')[1], 'base64').toString()).sub as string;

  /** A campaign with an escrow waiting to be paid. */
  const setUp = async (status: 'PENDING_PAYMENT' | 'FUNDED' = 'PENDING_PAYMENT') => {
    const stamp = `${Date.now()}-${Math.random()}`;
    const brand = await register(`b-${stamp}@test.local`, 'BRAND');
    const creator = await register(`c-${stamp}@test.local`, 'CREATOR');
    const campaign = await prisma.campaign.create({
      data: {
        brandId: idOf(brand), title: 'Autumn kit', description: 'x',
        budgetTotal: 150_000n, status: 'ACTIVE',
      },
    });
    const escrow = await prisma.escrow.create({
      data: {
        campaignId: campaign.id, brandId: idOf(brand), creatorId: idOf(creator),
        amount: 150_000n, platformFee: 7_500n, feeBps: 500, creatorAmount: 142_500n,
        status, fundingKey: `k-${stamp}`,
      },
    });
    return { brand, creator, escrow: escrow.id };
  };

  describe('minting the link', () => {
    it('gives the brand a signed, expiring URL', async () => {
      const { brand, escrow } = await setUp();
      const res = await http.get(`/wallet/escrow/${escrow}/checkout`).set(auth(brand)).expect(200);

      expect(res.body.url).toContain(`/api/pay/${escrow}`);
      expect(res.body.url).toMatch(/expires=\d+/);
      expect(res.body.url).toMatch(/signature=[a-f0-9]{64}/);
      expect(new Date(res.body.expiresAt).getTime()).toBeGreaterThan(Date.now());
      // The amount travels as a string of paise, never a float.
      expect(res.body.amountMinor).toBe('150000');
    });

    it('does not leak the provider secret or the session into the link', async () => {
      const { brand, escrow } = await setUp();
      const res = await http.get(`/wallet/escrow/${escrow}/checkout`).set(auth(brand)).expect(200);
      const blob = JSON.stringify(res.body);
      expect(blob).not.toMatch(/secret/i);
      expect(blob).not.toContain('payment_session');
    });

    it('is closed to the creator on the deal', async () => {
      // The creator is party to the escrow and still may not pay into it —
      // paying is the brand's act, and a link is the ability to do it.
      const { creator, escrow } = await setUp();
      await http.get(`/wallet/escrow/${escrow}/checkout`).set(auth(creator)).expect(404);
    });

    it('is closed to a stranger, as a 404 rather than a 403', async () => {
      const { escrow } = await setUp();
      const stranger = await register(`s-${Date.now()}@test.local`, 'BRAND');
      await http.get(`/wallet/escrow/${escrow}/checkout`).set(auth(stranger)).expect(404);
    });

    it('refuses once the escrow is funded', async () => {
      // A second payment on a funded escrow is money the platform would have
      // to give back. The cheapest place to stop it is before a page exists.
      const { brand, escrow } = await setUp('FUNDED');
      const res = await http.get(`/wallet/escrow/${escrow}/checkout`).set(auth(brand)).expect(400);
      expect(String(res.body.message)).toMatch(/already funded/i);
    });

    it('is closed to an unauthenticated caller', async () => {
      const { escrow } = await setUp();
      await http.get(`/wallet/escrow/${escrow}/checkout`).expect(401);
    });
  });

  describe('the page', () => {
    /**
     * The link carries the `/api` prefix `main.ts` adds in production; the
     * e2e app is booted without it, so the tests hit the route as mounted.
     * Stripping it here rather than changing the link keeps the URL a brand
     * receives exactly as it ships.
     */
    const linkFor = async (brand: string, escrow: string) => {
      const res = await http.get(`/wallet/escrow/${escrow}/checkout`).set(auth(brand)).expect(200);
      const url = new URL(res.body.url);
      return { url, path: `${url.pathname.replace(/^\/api/, '')}${url.search}` };
    };

    it('opens without a bearer token, because a browser tab has none', async () => {
      const { brand, escrow } = await setUp();
      const { path } = await linkFor(brand, escrow);
      await http.get(path).expect(200);
    });

    /**
     * The one page here that loads somebody else's script, so the one page
     * whose policy cannot be written from the documentation alone.
     *
     * Report-only is the whole point: the browser evaluates it and reports what
     * it *would* have blocked without blocking anything, so a wrong origin list
     * costs a console line rather than a payment that never opens. This test
     * exists to stop it being switched to the enforcing header before anybody
     * has watched a real payment succeed under it.
     */
    it('watches the checkout page under a policy rather than enforcing one', async () => {
      const { brand, escrow } = await setUp();
      const { path } = await linkFor(brand, escrow);
      const res = await http.get(path).expect(200);

      expect(res.headers['content-security-policy-report-only']).toBeDefined();
      // Enforcing this one blind is how a security header becomes an outage.
      expect(res.headers['content-security-policy']).toBeUndefined();

      const csp = res.headers['content-security-policy-report-only'];
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain('https://sdk.cashfree.com');
      expect(csp).toContain("base-uri 'none'");
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    });

    it('refuses a tampered signature', async () => {
      const { brand, escrow } = await setUp();
      const { url } = await linkFor(brand, escrow);
      url.searchParams.set('signature', 'f'.repeat(64));
      await http.get(`${url.pathname.replace(/^\/api/, '')}${url.search}`).expect(404);
    });

    it('refuses a signature for a different escrow', async () => {
      const a = await setUp();
      const b = await setUp();
      const { url: urlA } = await linkFor(a.brand, a.escrow);
      // B's id with A's signature: the HMAC covers the id, so this must fail.
      await http
        .get(`/pay/${b.escrow}?expires=${urlA.searchParams.get('expires')}&signature=${urlA.searchParams.get('signature')}`)
        .expect(404);
    });

    it('refuses an expired link and says to get a new one', async () => {
      const { brand, escrow } = await setUp();
      const { url } = await linkFor(brand, escrow);
      url.searchParams.set('expires', String(Math.floor(Date.now() / 1000) - 60));
      const res = await http.get(`${url.pathname.replace(/^\/api/, '')}${url.search}`).expect(400);
      expect(String(res.body.message)).toMatch(/expired/i);
    });

    it('is never cached', async () => {
      // It carries a one-time session and a short-lived signature.
      const { brand, escrow } = await setUp();
      const { path } = await linkFor(brand, escrow);
      const res = await http.get(path).expect(200);
      expect(res.headers['cache-control']).toContain('no-store');
    });

    it('says there is nothing to pay on an escrow that is already funded', async () => {
      const { brand, escrow } = await setUp();
      const { path } = await linkFor(brand, escrow);
      // Funded between minting the link and opening it — the race that matters.
      await prisma.escrow.update({ where: { id: escrow }, data: { status: 'FUNDED' } });

      const res = await http.get(path).expect(200);
      expect(res.text).toContain('Nothing to pay');
      expect(res.text).toContain('already been funded');
      // And it must not have loaded a checkout for it.
      expect(res.text).not.toContain('sdk.cashfree.com');
    });

    it('says nothing was charged when the provider will not open an order', async () => {
      // Cashfree is not configured here, so this is the path a brand hits.
      // Silence or a spinner would leave them wondering whether money moved.
      const { brand, escrow } = await setUp();
      const { path } = await linkFor(brand, escrow);
      const res = await http.get(path).expect(200);
      expect(res.text).toMatch(/could not be opened|Nothing to pay/);
      expect(res.text).toContain('Nothing has been charged');
    });

    it('never puts a secret in the page', async () => {
      const { brand, escrow } = await setUp();
      const { path } = await linkFor(brand, escrow);
      const res = await http.get(path).expect(200);
      expect(res.text).not.toMatch(/CASHFREE_CLIENT_SECRET|x-client-secret/i);
      expect(res.text).not.toContain(process.env.CASHFREE_CLIENT_SECRET ?? '@@none@@');
      expect(res.text).not.toContain(process.env.JWT_SECRET ?? '@@none@@');
    });
  });
});
