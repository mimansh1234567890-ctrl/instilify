import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * The referral backend was complete and unreachable.
 *
 * A full module — code issuing, listing, stats, applying — shipped behind a
 * screen that called none of it and rendered somebody else's code instead.
 * When the client methods were finally read against the controller, two of
 * the three pointed at routes that do not exist: `/referrals/list` (the
 * controller answers on `/referrals`) and a POST to `/referrals/apply` with
 * the code in the body (the controller takes it as a path segment). Both
 * would have 404'd on first use, and nothing tested them.
 *
 * These tests pin the routes the client actually calls.
 */
describe('referrals (e2e)', () => {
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

  const creator = async (email: string, handle?: string) => {
    const res = await http.post('/auth/register')
      .send({ name: 'r', email, password: 'password123', role: 'CREATOR' }).expect(201);
    const id = JSON.parse(
      Buffer.from(res.body.accessToken.split('.')[1], 'base64').toString(),
    ).sub as string;
    if (handle) await prisma.user.update({ where: { id }, data: { handle } });
    return { token: res.body.accessToken as string, id };
  };

  it('issues a code on first ask and returns the same one after', async () => {
    const a = await creator('ref-a@test.com', 'priya');

    const first = await http.get('/referrals/code').set(auth(a.token)).expect(200);
    expect(first.body.code).toEqual(expect.any(String));
    expect(first.body.code.length).toBeGreaterThan(0);
    expect(first.body.userId).toBe(a.id);

    const second = await http.get('/referrals/code').set(auth(a.token)).expect(200);
    expect(second.body.code).toBe(first.body.code);
  });

  it('gives two users different codes', async () => {
    const a = await creator('ref-b@test.com');
    const b = await creator('ref-c@test.com');
    const codeA = (await http.get('/referrals/code').set(auth(a.token)).expect(200)).body.code;
    const codeB = (await http.get('/referrals/code').set(auth(b.token)).expect(200)).body.code;
    expect(codeA).not.toBe(codeB);
  });

  it('lists referrals on /referrals, not /referrals/list', async () => {
    const a = await creator('ref-d@test.com');
    await http.get('/referrals').set(auth(a.token)).expect(200);
    await http.get('/referrals/list').set(auth(a.token)).expect(404);
  });

  it('takes the code as a path segment, not a body field', async () => {
    const a = await creator('ref-e@test.com');
    const b = await creator('ref-f@test.com');
    const code = (await http.get('/referrals/code').set(auth(a.token)).expect(200)).body.code;

    await http.post('/referrals/apply').set(auth(b.token)).send({ code }).expect(404);
    await http.post(`/referrals/apply/${code}`).set(auth(b.token)).expect(201);
  });

  it('counts an applied code as invited and pending, and earns nothing yet', async () => {
    const a = await creator('ref-g@test.com');
    const b = await creator('ref-h@test.com');
    const code = (await http.get('/referrals/code').set(auth(a.token)).expect(200)).body.code;
    await http.post(`/referrals/apply/${code}`).set(auth(b.token)).expect(201);

    const stats = await http.get('/referrals/stats').set(auth(a.token)).expect(200);
    expect(stats.body.stats.totalInvited).toBe(1);
    expect(stats.body.stats.pending).toBe(1);
    expect(stats.body.stats.converted).toBe(0);
    /* Nothing in the codebase ever credits a referral, so this must read zero.
       A screen promising "₹500 per signup" over this would be a promise the
       platform has no path to keep. */
    expect(Number(stats.body.stats.earned)).toBe(0);
  });

  it('refuses self-referral, an unknown code, and a second application', async () => {
    const a = await creator('ref-i@test.com');
    const b = await creator('ref-j@test.com');
    const c = await creator('ref-k@test.com');
    const code = (await http.get('/referrals/code').set(auth(a.token)).expect(200)).body.code;

    await http.post(`/referrals/apply/${code}`).set(auth(a.token)).expect(400);
    await http.post('/referrals/apply/NOPE-0000').set(auth(b.token)).expect(404);

    await http.post(`/referrals/apply/${code}`).set(auth(b.token)).expect(201);
    await http.post(`/referrals/apply/${code}`).set(auth(b.token)).expect(400);

    const codeC = (await http.get('/referrals/code').set(auth(c.token)).expect(200)).body.code;
    await http.post(`/referrals/apply/${codeC}`).set(auth(b.token)).expect(400);
  });

  it('requires a token on every referral route', async () => {
    await http.get('/referrals/code').expect(401);
    await http.get('/referrals').expect(401);
    await http.get('/referrals/stats').expect(401);
    await http.post('/referrals/apply/ANY').expect(401);
  });
});
