import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * The calendar service and its CRUD were built; the client was asking for
 * `/calendar/events`, which is not a route. Worse, it would have been matched
 * by `/calendar/:id` with an id of "events" — so the request reached the by-id
 * handler and 404'd as if the feature did not exist.
 *
 * These pin the paths the server actually serves.
 */
describe('calendar routes (e2e)', () => {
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
      .send({ name: 'c', email, password: 'password123', role: 'CREATOR' }).expect(201);
    return res.body.accessToken as string;
  };

  it('lists events at /calendar, not /calendar/events', async () => {
    const token = await creator('cal-list@instilify.com');
    await http.get('/calendar').set(auth(token)).expect(200);
    // The old client path: matched as an id, and therefore not a list.
    expect((await http.get('/calendar/events').set(auth(token))).status).not.toBe(200);
  });

  it('serves upcoming at /calendar/upcoming', async () => {
    const token = await creator('cal-up@instilify.com');
    const res = await http.get('/calendar/upcoming').set(auth(token)).expect(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('creates, updates and deletes through /calendar', async () => {
    const token = await creator('cal-crud@instilify.com');

    const created = await http.post('/calendar').set(auth(token))
      .send({
        title: 'Shoot day',
        startTime: '2026-09-01T10:00:00.000Z',
        endTime: '2026-09-01T12:00:00.000Z',
      })
      .expect(201);
    expect(created.body.id).toEqual(expect.any(String));

    await http.put(`/calendar/${created.body.id}`).set(auth(token))
      .send({ title: 'Shoot day (moved)' }).expect(200);

    const listed = await http.get('/calendar').set(auth(token)).expect(200);
    expect(listed.body.some((e: { title: string }) => e.title === 'Shoot day (moved)')).toBe(true);

    await http.delete(`/calendar/${created.body.id}`).set(auth(token)).expect(200);
  });

  it('keeps one creator’s calendar out of another’s', async () => {
    const owner = await creator('cal-owner@instilify.com');
    const created = await http.post('/calendar').set(auth(owner))
      .send({ title: 'Private', startTime: '2026-09-01T10:00:00.000Z' }).expect(201);

    const other = await creator('cal-other@instilify.com');
    expect((await http.get(`/calendar/${created.body.id}`).set(auth(other))).status).toBe(404);
    expect((await http.get('/calendar').set(auth(other)).expect(200)).body).toEqual([]);
  });

  it('requires a session', async () => {
    expect((await http.get('/calendar')).status).toBe(401);
    expect((await http.get('/calendar/upcoming')).status).toBe(401);
  });
});
