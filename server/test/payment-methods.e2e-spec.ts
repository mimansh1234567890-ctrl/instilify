import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * The screen where a creator checks that their money is going to the right
 * place. Its whole value is being truthful about what we actually know — and
 * we deliberately know very little, because the bank details go to the payment
 * provider and never to us.
 */
describe('payment methods (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
  });

  afterAll(async () => await closeE2E(app));
  beforeEach(async () => await resetDb(app));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  const register = async (email: string, role: 'CREATOR' | 'BRAND' = 'CREATOR') => {
    const res = await http.post('/auth/register')
      .send({ name: 'p', email, password: 'password123', role }).expect(201);
    return res.body.accessToken as string;
  };

  it('says plainly when nothing is connected', async () => {
    const token = await register('pm-none@instilify.com');
    const res = await http.get('/wallet/payment-methods').set(auth(token)).expect(200);

    expect(res.body).toMatchObject({ connected: false, canReceivePayouts: false, methods: [] });
    expect(res.body.note).toMatch(/no payout destination/i);
  });

  it('reports a connected destination once one is registered', async () => {
    const token = await register('pm-connected@instilify.com');

    // Connecting one needs a fresh step-up: this route decides where money
    // lands, which is the whole reason that guard exists.
    const proof = await http.post('/auth/step-up').set(auth(token))
      .send({ action: 'CHANGE_PAYOUT_ACCOUNT', password: 'password123' }).expect(200);

    await http.post('/wallet/payout/account').set(auth(token))
      .send({
        phone: '9888888888',
        name: 'A Creator',
        vpa: 'creator@upi',
        stepUpToken: proof.body.stepUpToken,
      })
      .expect(201);

    const res = await http.get('/wallet/payment-methods').set(auth(token)).expect(200);
    expect(res.body.connected).toBe(true);
    expect(res.body.methods).toHaveLength(1);
    expect(res.body.methods[0].connectedAt).toEqual(expect.any(String));
  });

  it('never returns bank or UPI details, because we never stored them', async () => {
    const token = await register('pm-leak@instilify.com');
    const proof = await http.post('/auth/step-up').set(auth(token))
      .send({ action: 'CHANGE_PAYOUT_ACCOUNT', password: 'password123' }).expect(200);

    await http.post('/wallet/payout/account').set(auth(token))
      .send({
        phone: '9888888888',
        name: 'A Creator',
        vpa: 'secret-handle@upi',
        stepUpToken: proof.body.stepUpToken,
      })
      .expect(201);

    const body = JSON.stringify(
      (await http.get('/wallet/payment-methods').set(auth(token)).expect(200)).body,
    );

    // Not masked — absent. A masked string would imply we hold the real one.
    expect(body).not.toContain('secret-handle@upi');
    expect(body).not.toContain('9888888888');
    expect(body).not.toMatch(/\*{2,}\d/);
  });

  it('shows one creator nothing of another’s', async () => {
    const victim = await register('pm-victim@instilify.com');
    const proof = await http.post('/auth/step-up').set(auth(victim))
      .send({ action: 'CHANGE_PAYOUT_ACCOUNT', password: 'password123' }).expect(200);
    await http.post('/wallet/payout/account').set(auth(victim))
      .send({ phone: '9888888888', vpa: 'victim@upi', stepUpToken: proof.body.stepUpToken })
      .expect(201);

    const other = await register('pm-other@instilify.com');
    const res = await http.get('/wallet/payment-methods').set(auth(other)).expect(200);
    expect(res.body.connected).toBe(false);
  });

  it('is creator-only and requires a session', async () => {
    const brand = await register('pm-brand@instilify.com', 'BRAND');
    expect((await http.get('/wallet/payment-methods').set(auth(brand))).status).toBe(403);
    expect((await http.get('/wallet/payment-methods')).status).toBe(401);
  });
});
