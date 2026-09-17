import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * The tracking controller declared its routes as `api/tracking/...` while the
 * application already sets a global `api` prefix, so every one of them was
 * served at `/api/api/tracking/...` — reachable, and nowhere anything looks.
 *
 * The endpoints answered 200 the whole time. Nothing that asked for them ever
 * found them.
 */
describe('tracking routes (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
  });

  afterAll(async () => await closeE2E(app));
  beforeEach(async () => await resetDb(app));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  const creator = async (email: string) => {
    const res = await http.post('/auth/register')
      .send({ name: 't', email, password: 'password123', role: 'CREATOR' }).expect(201);
    return res.body.accessToken as string;
  };

  it('serves my-links at /tracking/my-links', async () => {
    const token = await creator('tr-mine@instilify.com');
    const res = await http.get('/tracking/my-links').set(auth(token)).expect(200);
    expect(res.body).toBeDefined();
  });

  it('is not served under a doubled prefix', async () => {
    const token = await creator('tr-double@instilify.com');
    // The bug this file exists for. A 200 here means the prefix came back.
    expect((await http.get('/api/tracking/my-links').set(auth(token))).status).toBe(404);
  });

  it('requires a session', async () => {
    expect((await http.get('/tracking/my-links')).status).toBe(401);
  });

  it('keeps the public redirect unprefixed', async () => {
    // `t/:code` is the short link people actually click; it must not move.
    const res = await http.get('/t/does-not-exist');
    expect([301, 302, 404]).toContain(res.status);
  });
});

/**
 * The conversion postback took an inline-typed body, so nothing validated it.
 *
 * An interface has no runtime metatype and the global `ValidationPipe` skips
 * the parameter entirely — `whitelist` and `forbidNonWhitelisted` never
 * applied, and no field was checked. `revenuePaise` then reached `BigInt()`,
 * which throws on anything that is not an integer, so a mistyped amount
 * answered 500; a negative one was accepted and subtracts from the campaign's
 * reported revenue, which the affiliate channel writing the same column
 * already refuses outright.
 *
 * These drive the real HTTP stack on purpose. The pipe is the thing under
 * test, and a service-level unit test would not run it.
 */
describe('conversion postback input (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
  });

  afterAll(async () => await closeE2E(app));
  beforeEach(async () => await resetDb(app));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  const register = async (email: string, role: 'BRAND' | 'CREATOR') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role })
      .expect(201);
    return res.body.accessToken as string;
  };

  /** A link, and the key its postback is authenticated with. */
  async function linkWithKey() {
    const brand = await register('cv-brand@instilify.com', 'BRAND');
    const creatorToken = await register('cv-creator@instilify.com', 'CREATOR');
    const me = await http.get('/users/me').set(auth(creatorToken)).expect(200);

    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({ title: 'Convert', description: 'x', budgetTotal: 1_000_000, maxCreators: 1 })
      .expect(201);

    const link = await http.post('/tracking/links').set(auth(brand))
      .send({
        campaignId: campaign.body.id,
        creatorId: me.body.id,
        destinationUrl: 'https://brand.example/product',
      })
      .expect(201);

    expect(link.body.conversionApiKey).toBeTruthy();
    return { code: link.body.shortCode as string, key: link.body.conversionApiKey as string };
  }

  const convert = (code: string, key: string, body: unknown) =>
    http.post(`/t/${code}/convert`).set('x-tracking-key', key).send(body as object);

  it('refuses an amount that is not a whole number instead of raising a 500', async () => {
    const { code, key } = await linkWithKey();

    // Each of these reached `BigInt()` before: the strings and the object raise
    // a SyntaxError, the fraction a RangeError, and the caller saw a 500.
    for (const revenuePaise of ['abc', '1.5', 1.5, {}, []] as unknown[]) {
      const res = await convert(code, key, { externalId: `o-${Math.random()}`, revenuePaise });
      expect(res.status).toBe(400);
    }
  });

  it('takes a number sent as a string, which is what the pipe is for', async () => {
    // `enableImplicitConversion` coerces it before `@IsInt` looks, so a server
    // that JSON-encodes its amounts as strings is not broken by this change.
    const { code, key } = await linkWithKey();
    const res = await convert(code, key, { externalId: 'str-amount', revenuePaise: '999' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ recorded: true });
  });

  it('refuses a negative amount, as the affiliate channel already does', async () => {
    const { code, key } = await linkWithKey();
    const res = await convert(code, key, { externalId: 'neg-1', revenuePaise: -5000 });
    expect(res.status).toBe(400);
  });

  it('refuses a conversion type that is not one', async () => {
    const { code, key } = await linkWithKey();
    const res = await convert(code, key, { externalId: 'bad-type', type: 'NOT_A_TYPE' });
    expect(res.status).toBe(400);
  });

  it('refuses a field nobody declared, now that the body is whitelisted', async () => {
    const { code, key } = await linkWithKey();
    const res = await convert(code, key, {
      externalId: 'extra-1',
      trackingLinkId: 'some-other-link',
      commissionPaise: 999_999,
    });
    expect(res.status).toBe(400);
  });

  it('refuses a missing externalId rather than deduplicating on nothing', async () => {
    const { code, key } = await linkWithKey();
    expect((await convert(code, key, { revenuePaise: 100 })).status).toBe(400);
  });

  it('still records a real sale, once', async () => {
    const { code, key } = await linkWithKey();

    const first = await convert(code, key, { externalId: 'order-1', type: 'SALE', revenuePaise: 250_000 });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ recorded: true });

    // The same sale reported twice is the same sale.
    const again = await convert(code, key, { externalId: 'order-1', type: 'SALE', revenuePaise: 250_000 });
    expect(again.body).toMatchObject({ recorded: false, reason: 'duplicate' });
  });

  it('still refuses a wrong key, and says nothing different about a missing one', async () => {
    const { code, key } = await linkWithKey();
    expect((await convert(code, 'wrong-key', { externalId: 'x' })).status).toBe(403);
    expect((await convert(code, '', { externalId: 'x' })).status).toBe(403);
    expect(key).toBeTruthy();
  });
});
