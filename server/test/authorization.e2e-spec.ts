import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, resetDb } from './app.e2e';

/**
 * Authorization and isolation, over real HTTP.
 *
 * Every object-level check that unit tests assert in isolation is asserted
 * again here through the full guard-pipe-controller-service stack, because a
 * guard that is silently removed, or a route that stops passing the caller's
 * id, would still pass the unit tests. These are the attacks a real tenant
 * would try: read someone else's object by id, act on it, escalate a role.
 */
describe('authorization (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    assertTestDatabase();
    app = await bootE2E();
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await resetDb(app);
  });

  const register = async (email: string, role: 'BRAND' | 'CREATOR', extra: Record<string, unknown> = {}) => {
    const res = await http
      .post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role, ...extra })
      .expect(201);
    return res.body.accessToken as string;
  };
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  it('refuses registration as ADMIN', async () => {
    await http
      .post('/auth/register')
      .send({ name: 'x', email: 'admin-e2e@instilify.com', password: 'password123', role: 'ADMIN' })
      .expect(400);
  });

  it('requires a token on a protected route', async () => {
    await http.get('/wallet/balance').expect(401);
    await http.get('/campaigns').expect(401);
  });

  it('rejects a body carrying a prototype-pollution key', async () => {
    const brand = await register('proto-e2e@instilify.com', 'BRAND');
    // Sent as a raw string: a JS object literal's `__proto__` sets the
    // prototype and never serializes as a JSON key, so the literal bytes are
    // what carries the attack.
    await http
      .post('/campaigns')
      .set(auth(brand))
      .set('Content-Type', 'application/json')
      .send('{"title":"x","__proto__":{"polluted":true}}')
      .expect(400);
  });

  it('rejects a profile update that carries role or passwordHash, and never leaks the hash', async () => {
    const creator = await register('massassign-e2e@instilify.com', 'CREATOR');

    // The DTO whitelists the editable fields and the pipe forbids the rest, so
    // the attack is refused at the boundary — defence in depth over the
    // service's own allowlist.
    await http
      .put('/users/me')
      .set(auth(creator))
      .send({ name: 'New Name', role: 'ADMIN', passwordHash: 'attacker' })
      .expect(400);

    // A legitimate update goes through, and the role is untouched.
    await http.put('/users/me').set(auth(creator)).send({ name: 'New Name' }).expect(200);
    const me = await http.get('/users/me').set(auth(creator)).expect(200);
    expect(me.body.role).toBe('CREATOR');
    expect(me.body.name).toBe('New Name');
    expect(me.body).not.toHaveProperty('passwordHash');
  });

  it('hides a campaign’s applicants and escrows from a non-owner', async () => {
    const brand = await register('owner-e2e@instilify.com', 'BRAND');
    const creator = await register('applicant-e2e@instilify.com', 'CREATOR');
    const outsider = await register('outsider-e2e@instilify.com', 'BRAND');

    const campaign = await http
      .post('/campaigns')
      .set(auth(brand))
      .send({ title: 'Private', description: 'x', budgetTotal: 500_000, maxCreators: 2 })
      .expect(201);
    await http.put(`/campaigns/${campaign.body.id}`).set(auth(brand)).send({ status: 'ACTIVE' }).expect(200);
    await http.post(`/campaigns/${campaign.body.id}/apply`).set(auth(creator)).send({ pitch: 'a real pitch here' }).expect(201);

    // The owner sees the applicant.
    const asOwner = await http.get(`/campaigns/${campaign.body.id}`).set(auth(brand)).expect(200);
    expect(asOwner.body.applications.length).toBe(1);

    // Another brand sees the listing but not who applied or the escrow position.
    const asOutsider = await http.get(`/campaigns/${campaign.body.id}`).set(auth(outsider)).expect(200);
    expect(asOutsider.body.applications).toEqual([]);
    expect(asOutsider.body.escrows).toEqual([]);
  });

  it('gives a non-owner nothing from campaign analytics', async () => {
    const brand = await register('an-owner-e2e@instilify.com', 'BRAND');
    const outsider = await register('an-outsider-e2e@instilify.com', 'BRAND');
    const campaign = await http
      .post('/campaigns')
      .set(auth(brand))
      .send({ title: 'A', description: 'x', budgetTotal: 100_000, maxCreators: 1 })
      .expect(201);

    const res = await http.get(`/analytics/campaigns/${campaign.body.id}`).set(auth(outsider)).expect(200);
    // A non-owner gets a null result, which serializes to an empty body — no
    // applicant counts, reach or spend leak out.
    expect(res.body.totalApplications).toBeUndefined();
    expect(res.body.totalReach).toBeUndefined();
    expect(res.text === '' || Object.keys(res.body).length === 0).toBe(true);
  });

  it('will not let a stranger read a conversation they are not in', async () => {
    const creator = await register('conv-c-e2e@instilify.com', 'CREATOR');
    const brand = await register('conv-b-e2e@instilify.com', 'BRAND');
    const stranger = await register('conv-x-e2e@instilify.com', 'CREATOR');
    const brandId = JSON.parse(Buffer.from(brand.split('.')[1], 'base64').toString()).sub;

    const convo = await http
      .post('/chat/conversations')
      .set(auth(creator))
      .send({ userId: brandId })
      .expect(201);

    // A member can read it; a stranger is told it does not exist.
    await http.get(`/chat/conversations/${convo.body.id}/messages`).set(auth(creator)).expect(200);
    await http.get(`/chat/conversations/${convo.body.id}/messages`).set(auth(stranger)).expect(404);
  });
});
