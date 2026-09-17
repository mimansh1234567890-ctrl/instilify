import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * A CRM deal carries three numbers that cannot be fractions, and none was
 * checked.
 *
 * `value` is `BigInt` paise and goes through `BigInt()`, which raises a
 * RangeError on anything that is not an integer; `probability` is an `Int`
 * column; `closeDate` was any string at all, so `new Date('garbage')` produced
 * an invalid Date. Each of the three answered 500 rather than 400, and the DTO
 * said `@IsNumber()` — which accepts 1.5 — where the column says whole.
 *
 * This is the same class as the campaign budget filter, the conversion
 * postback and the shipment declared value: a client number reaching a sink
 * that assumes it is whole.
 */
describe('crm deal numbers (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
  });

  afterAll(async () => await closeE2E(app));
  beforeEach(async () => await resetDb(app));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  const brandToken = async () => {
    const res = await http.post('/auth/register')
      .send({
        name: 'crm', email: `crm-${Date.now()}-${Math.random()}@test.local`,
        password: 'password123', role: 'BRAND',
      })
      .expect(201);
    return res.body.accessToken as string;
  };

  const deal = (token: string, body: object) =>
    http.post('/crm/deals').set(auth(token)).send({ title: 'A deal', ...body });

  it('refuses a value that is not a whole number of paise', async () => {
    const token = await brandToken();
    for (const value of [1.5, -1, 'abc', {}]) {
      expect((await deal(token, { value })).status).toBe(400);
    }
  });

  it('refuses a fractional probability, which the column cannot hold', async () => {
    const token = await brandToken();
    expect((await deal(token, { probability: 50.5 })).status).toBe(400);
    expect((await deal(token, { probability: 101 })).status).toBe(400);
    expect((await deal(token, { probability: -1 })).status).toBe(400);
  });

  it('refuses a close date it cannot read', async () => {
    const token = await brandToken();
    for (const closeDate of ['garbage', 'not-a-date', '2026-13-45']) {
      expect((await deal(token, { closeDate })).status).toBe(400);
    }
  });

  it('still takes a real deal', async () => {
    const token = await brandToken();
    const res = await deal(token, {
      value: 250_000,
      probability: 60,
      closeDate: '2026-12-31T00:00:00.000Z',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ title: 'A deal' });
  });

  it('leaves all three optional, as they were', async () => {
    const token = await brandToken();
    expect((await deal(token, {})).status).toBe(201);
  });
});
