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
