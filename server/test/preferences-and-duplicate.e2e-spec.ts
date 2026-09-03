import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * Two things a brand and a creator asked for and could not do: choose what
 * interrupts them, and run last month's brief again without retyping it.
 */
describe('push preferences and campaign duplication (e2e)', () => {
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

  const register = async (email: string, role: 'BRAND' | 'CREATOR' = 'BRAND') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role }).expect(201);
    const token = res.body.accessToken as string;
    const me = await http.get('/users/me').set(auth(token)).expect(200);
    return { token, id: me.body.id as string };
  };

  describe('push preferences', () => {
    it('is on for everything before anybody has saved anything', async () => {
      // The row is written lazily, so "no row" is the state of almost every
      // account. It must not read as "no notifications".
      const me = await register('np-1@test.local');
      const res = await http.get('/notifications/preferences').set(auth(me.token)).expect(200);

      expect(res.body).toEqual({
        pushCampaign: true, pushApplication: true, pushMessage: true,
        pushContract: true, pushReview: true, pushMilestone: true, pushSystem: true,
      });
    });

    it('saves one category without disturbing the others', async () => {
      const me = await register('np-2@test.local');

      const saved = await http.put('/notifications/preferences')
        .set(auth(me.token)).send({ pushMessage: false }).expect(200);
      expect(saved.body.pushMessage).toBe(false);
      expect(saved.body.pushCampaign).toBe(true);

      // And it is still off on a fresh read, so the row was actually written.
      const again = await http.get('/notifications/preferences').set(auth(me.token)).expect(200);
      expect(again.body.pushMessage).toBe(false);
    });

    it('applies only the keys sent, so omission is not a reset', async () => {
      const me = await register('np-3@test.local');

      await http.put('/notifications/preferences')
        .set(auth(me.token)).send({ pushMessage: false, pushReview: false }).expect(200);
      const after = await http.put('/notifications/preferences')
        .set(auth(me.token)).send({ pushCampaign: false }).expect(200);

      expect(after.body.pushMessage).toBe(false);
      expect(after.body.pushReview).toBe(false);
      expect(after.body.pushCampaign).toBe(false);
    });

    it('refuses a switch for money rather than accepting and ignoring it', async () => {
      // There is no column for payment or escrow, so `forbidNonWhitelisted`
      // rejects it. A setting that appears to save and does nothing is worse
      // than one that is not offered.
      const me = await register('np-4@test.local');
      await http.put('/notifications/preferences')
        .set(auth(me.token)).send({ pushPayment: false }).expect(400);
      await http.put('/notifications/preferences')
        .set(auth(me.token)).send({ pushEscrow: false }).expect(400);
    });

    it('keeps one person’s choices out of another’s', async () => {
      const a = await register('np-5@test.local');
      const b = await register('np-6@test.local');

      await http.put('/notifications/preferences')
        .set(auth(a.token)).send({ pushMessage: false }).expect(200);

      const theirs = await http.get('/notifications/preferences').set(auth(b.token)).expect(200);
      expect(theirs.body.pushMessage).toBe(true);
    });

    it('is closed to anyone not signed in', async () => {
      await http.get('/notifications/preferences').expect(401);
    });
  });

  describe('duplicating a campaign', () => {
    /** A campaign that has run: spend on it, applicants, a passed deadline. */
    const usedCampaign = async (brandId: string) =>
      prisma.campaign.create({
        data: {
          brandId,
          title: 'Autumn kit',
          description: 'Three reels',
          brief: 'Shoot outdoors, golden hour.',
          requirements: 'Must tag @brand',
          budgetTotal: 900_000n,
          budgetSpent: 750_000n,
          status: 'COMPLETED',
          niche: 'fashion',
          platforms: ['INSTAGRAM'],
          deliverables: [{ format: 'reel', quantity: 3 }] as never,
          dos: ['Show the label'],
          donts: ['No competitor products'],
          maxCreators: 9,
          acceptedCount: 9,
          applicationCount: 41,
          views: 1_204,
          applicationDeadline: new Date('2025-08-20'),
          startDate: new Date('2025-09-01'),
        },
      });

    it('carries the brief and leaves the old campaign’s life behind', async () => {
      const brand = await register('dc-1@test.local');
      const source = await usedCampaign(brand.id);

      const res = await http.post(`/campaigns/${source.id}/duplicate`)
        .set(auth(brand.token)).expect(201);

      expect(res.body.title).toBe('Autumn kit (copy)');
      expect(res.body.brief).toBe('Shoot outdoors, golden hour.');
      expect(res.body.dos).toEqual(['Show the label']);
      expect(res.body.deliverables).toEqual([{ format: 'reel', quantity: 3 }]);

      // The reason this is not a spread of the row.
      expect(String(res.body.budgetSpent)).toBe('0');
      expect(res.body.acceptedCount).toBe(0);
      expect(res.body.applicationCount).toBe(0);
      expect(res.body.views).toBe(0);

      // A deadline copied from last month has already passed, so none travels.
      expect(res.body.applicationDeadline).toBeNull();
      expect(res.body.startDate).toBeNull();

      // Never live on creation: nobody has re-read it, and it has no dates.
      expect(res.body.status).toBe('DRAFT');
    });

    it('leaves the original untouched', async () => {
      const brand = await register('dc-2@test.local');
      const source = await usedCampaign(brand.id);

      await http.post(`/campaigns/${source.id}/duplicate`).set(auth(brand.token)).expect(201);

      const original = await prisma.campaign.findUnique({ where: { id: source.id } });
      expect(original!.status).toBe('COMPLETED');
      expect(original!.budgetSpent).toBe(750_000n);
      expect(original!.title).toBe('Autumn kit');
    });

    it('numbers repeated copies rather than clashing', async () => {
      const brand = await register('dc-3@test.local');
      const source = await usedCampaign(brand.id);

      const first = await http.post(`/campaigns/${source.id}/duplicate`)
        .set(auth(brand.token)).expect(201);
      const second = await http.post(`/campaigns/${source.id}/duplicate`)
        .set(auth(brand.token)).expect(201);
      // Duplicating the copy gives "(copy 3)", not "(copy) (copy)".
      const third = await http.post(`/campaigns/${first.body.id}/duplicate`)
        .set(auth(brand.token)).expect(201);

      expect(first.body.title).toBe('Autumn kit (copy)');
      expect(second.body.title).toBe('Autumn kit (copy 2)');
      expect(third.body.title).toBe('Autumn kit (copy 3)');
    });

    it('is closed to another brand, as a 404 rather than a 403', async () => {
      const brand = await register('dc-4@test.local');
      const stranger = await register('dc-5@test.local');
      const source = await usedCampaign(brand.id);

      // A brand should not learn which campaign ids are real by probing.
      await http.post(`/campaigns/${source.id}/duplicate`)
        .set(auth(stranger.token)).expect(404);
    });

    it('is closed to a creator', async () => {
      const brand = await register('dc-6@test.local');
      const creator = await register('dc-7@test.local', 'CREATOR');
      const source = await usedCampaign(brand.id);

      await http.post(`/campaigns/${source.id}/duplicate`)
        .set(auth(creator.token)).expect(403);
    });
  });
});
