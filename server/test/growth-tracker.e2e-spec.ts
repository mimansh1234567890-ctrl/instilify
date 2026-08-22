import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');
import { ContentPlatform } from '@prisma/client';

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * Growth is a difference over time, so the interesting cases are the ones with
 * not enough time yet. A screen about movement must not report "no growth"
 * when it means "not known".
 */
describe('growth tracker (e2e)', () => {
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

  const creator = async (email: string) => {
    const res = await http.post('/auth/register')
      .send({ name: 'g', email, password: 'password123', role: 'CREATOR' }).expect(201);
    const id = JSON.parse(
      Buffer.from(res.body.accessToken.split('.')[1], 'base64').toString(),
    ).sub as string;
    return { token: res.body.accessToken as string, id };
  };

  /** A connected account with however many snapshots the test needs. */
  const withSnapshots = async (userId: string, points: { followers: number; daysAgo: number }[]) => {
    const account = await prisma.creatorSocialAccount.create({
      data: {
        userId,
        platform: ContentPlatform.YOUTUBE,
        externalId: `ext-${userId}`,
        username: 'a-creator',
        lastSyncedAt: new Date(),
      },
    });
    for (const p of points) {
      await prisma.audienceSnapshot.create({
        data: {
          socialAccountId: account.id,
          followers: p.followers,
          fetchedAt: new Date(Date.now() - p.daysAgo * 86_400_000),
        },
      });
    }
  };

  it('says so when nothing is connected', async () => {
    const me = await creator('gt-none@instilify.com');
    const res = await http.get('/analytics/growth').set(auth(me.token)).expect(200);

    expect(res.body.state).toBe('no_connected_accounts');
    expect(res.body.platforms).toEqual([]);
  });

  it('refuses to call a single data point flat', async () => {
    const me = await creator('gt-one@instilify.com');
    await withSnapshots(me.id, [{ followers: 1000, daysAgo: 1 }]);

    const res = await http.get('/analytics/growth').set(auth(me.token)).expect(200);
    const platform = res.body.platforms[0];

    // Zero would read as "no growth". This is "not enough history to say".
    expect(platform.state).toBe('insufficient_history');
    expect(platform.followersGained).toBeUndefined();
  });

  it('reports real movement between two snapshots', async () => {
    const me = await creator('gt-growth@instilify.com');
    await withSnapshots(me.id, [
      { followers: 1000, daysAgo: 20 },
      { followers: 1250, daysAgo: 1 },
    ]);

    const res = await http.get('/analytics/growth').set(auth(me.token)).expect(200);
    const platform = res.body.platforms[0];

    expect(platform.state).toBe('ok');
    expect(platform.followersGained).toBe(250);
    expect(platform.percentChange).toBeCloseTo(25, 1);
    expect(platform.followersNow).toBe(1250);
  });

  it('reports a loss as a loss', async () => {
    const me = await creator('gt-loss@instilify.com');
    await withSnapshots(me.id, [
      { followers: 900, daysAgo: 10 },
      { followers: 800, daysAgo: 1 },
    ]);

    const res = await http.get('/analytics/growth').set(auth(me.token)).expect(200);
    expect(res.body.platforms[0].followersGained).toBe(-100);
  });

  it('leaves percent change null when starting from zero', async () => {
    const me = await creator('gt-zero@instilify.com');
    await withSnapshots(me.id, [
      { followers: 0, daysAgo: 10 },
      { followers: 50, daysAgo: 1 },
    ]);

    const res = await http.get('/analytics/growth').set(auth(me.token)).expect(200);
    // Undefined from zero, and that is exactly when a creator starts.
    expect(res.body.platforms[0].percentChange).toBeNull();
    expect(res.body.platforms[0].followersGained).toBe(50);
  });

  it('only counts snapshots inside the window', async () => {
    const me = await creator('gt-window@instilify.com');
    await withSnapshots(me.id, [
      { followers: 100, daysAgo: 200 },
      { followers: 500, daysAgo: 5 },
      { followers: 600, daysAgo: 1 },
    ]);

    const res = await http.get('/analytics/growth').query({ days: 30 }).set(auth(me.token)).expect(200);
    const platform = res.body.platforms[0];

    expect(platform.snapshots).toBe(2);
    expect(platform.followersGained).toBe(100);
  });

  it('never returns another creator’s audience', async () => {
    const victim = await creator('gt-victim@instilify.com');
    await withSnapshots(victim.id, [
      { followers: 5000, daysAgo: 10 },
      { followers: 6000, daysAgo: 1 },
    ]);

    const other = await creator('gt-other@instilify.com');
    const res = await http.get('/analytics/growth').set(auth(other.token)).expect(200);
    expect(res.body.state).toBe('no_connected_accounts');
  });

  it('never returns OAuth tokens', async () => {
    const me = await creator('gt-tokens@instilify.com');
    await withSnapshots(me.id, [
      { followers: 10, daysAgo: 5 },
      { followers: 20, daysAgo: 1 },
    ]);

    const body = JSON.stringify(
      (await http.get('/analytics/growth').set(auth(me.token)).expect(200)).body,
    );
    expect(body).not.toMatch(/accessTokenEnc|refreshTokenEnc/);
  });

  it('requires a session', async () => {
    expect((await http.get('/analytics/growth')).status).toBe(401);
  });
});
