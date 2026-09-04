import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * Partnership Ads and Spark Ads.
 *
 * The feature Gemini's market review put first and this product had nothing
 * for: a brand running paid media from the creator's own handle. What is
 * tested here is who may ask, who may answer, and — the part that matters
 * most — that a credential which lets somebody spend money in a creator's
 * name never reaches anybody it was not granted to.
 */
describe('partnership ads (e2e)', () => {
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

  const register = async (email: string, role: 'BRAND' | 'CREATOR') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role }).expect(201);
    const token = res.body.accessToken as string;
    const me = await http.get('/users/me').set(auth(token)).expect(200);
    return { token, id: me.body.id as string };
  };

  /** A brand and a creator with the creator actually on the campaign. */
  const workingTogether = async (tag: string) => {
    const brand = await register(`pa-b-${tag}@test.local`, 'BRAND');
    const creator = await register(`pa-c-${tag}@test.local`, 'CREATOR');
    const campaign = await prisma.campaign.create({
      data: {
        brandId: brand.id, title: `Campaign ${tag}`, description: 'x',
        budgetTotal: 200_000n, status: 'ACTIVE',
      },
    });
    await prisma.campaignApplication.create({
      data: { campaignId: campaign.id, creatorId: creator.id, status: 'ACCEPTED' },
    });
    return { brand, creator, campaignId: campaign.id };
  };

  const ask = (campaignId: string, token: string, body: Record<string, unknown>) =>
    http.post(`/partnerships/campaigns/${campaignId}/permissions`).set(auth(token)).send(body);

  describe('asking', () => {
    it('opens a request to a creator on the campaign', async () => {
      const { brand, creator, campaignId } = await workingTogether('1');
      const res = await ask(campaignId, brand.token, {
        creatorId: creator.id, platform: 'INSTAGRAM', message: 'For the Diwali push', durationDays: 30,
      }).expect(201);

      expect(res.body.status).toBe('REQUESTED');
      // Said in every response, not only on the grant: nothing is verified.
      expect(res.body.verified).toBe(false);
      expect(res.body.authorizationCode).toBeNull();
    });

    it('refuses a creator who is not on the campaign', async () => {
      // Otherwise this is a cold-outreach channel with a credential attached.
      const { brand, campaignId } = await workingTogether('2');
      const outsider = await register('pa-out@test.local', 'CREATOR');
      const res = await ask(campaignId, brand.token, {
        creatorId: outsider.id, platform: 'INSTAGRAM',
      }).expect(400);
      expect(String(res.body.message)).toMatch(/on this campaign/i);
    });

    it('refuses a TikTok request with no post', async () => {
      // Spark Ads authorisation is per post. A request the creator cannot
      // fulfil is worse than none — they wait for an answer that cannot come.
      const { brand, creator, campaignId } = await workingTogether('3');
      const res = await ask(campaignId, brand.token, {
        creatorId: creator.id, platform: 'TIKTOK',
      }).expect(400);
      expect(String(res.body.message)).toMatch(/one post at a time/i);
    });

    it('treats asking twice as the same ask', async () => {
      const { brand, creator, campaignId } = await workingTogether('4');
      const first = await ask(campaignId, brand.token, { creatorId: creator.id, platform: 'FACEBOOK' }).expect(201);
      const again = await ask(campaignId, brand.token, { creatorId: creator.id, platform: 'FACEBOOK' }).expect(201);
      expect(again.body.id).toBe(first.body.id);

      const list = await http.get('/partnerships/permissions').set(auth(brand.token)).expect(200);
      expect(list.body).toHaveLength(1);
    });

    it('is closed to a creator', async () => {
      const { creator, campaignId } = await workingTogether('5');
      await ask(campaignId, creator.token, { creatorId: creator.id, platform: 'INSTAGRAM' }).expect(403);
    });

    it('is closed on somebody else’s campaign, as a 404', async () => {
      const { creator, campaignId } = await workingTogether('6');
      const stranger = await register('pa-str@test.local', 'BRAND');
      await ask(campaignId, stranger.token, { creatorId: creator.id, platform: 'INSTAGRAM' }).expect(404);
    });
  });

  describe('answering', () => {
    it('grants, dates the term, and says nothing was checked', async () => {
      const { brand, creator, campaignId } = await workingTogether('7');
      const req = await ask(campaignId, brand.token, {
        creatorId: creator.id, platform: 'INSTAGRAM', durationDays: 14,
      }).expect(201);

      const granted = await http.post(`/partnerships/requests/${req.body.id}/grant`)
        .set(auth(creator.token)).send({ authorizationCode: 'META-PARTNER-ABC123' }).expect(201);

      expect(granted.body.status).toBe('GRANTED');
      expect(granted.body.notice).toMatch(/did not check the code/i);

      const days = Math.round(
        (new Date(granted.body.expiresAt).getTime() - Date.now()) / 86_400_000,
      );
      expect(days).toBe(14);
    });

    it('refuses to re-answer, so a decision cannot be overwritten', async () => {
      const { brand, creator, campaignId } = await workingTogether('8');
      const req = await ask(campaignId, brand.token, { creatorId: creator.id, platform: 'INSTAGRAM' }).expect(201);

      await http.post(`/partnerships/requests/${req.body.id}/decline`)
        .set(auth(creator.token)).send({}).expect(201);
      await http.post(`/partnerships/requests/${req.body.id}/grant`)
        .set(auth(creator.token)).send({ authorizationCode: 'LATE-CODE-1' }).expect(400);
    });

    it('is closed to another creator', async () => {
      const { brand, creator, campaignId } = await workingTogether('9');
      const other = await register('pa-other@test.local', 'CREATOR');
      const req = await ask(campaignId, brand.token, { creatorId: creator.id, platform: 'INSTAGRAM' }).expect(201);

      await http.post(`/partnerships/requests/${req.body.id}/grant`)
        .set(auth(other.token)).send({ authorizationCode: 'NOT-MINE-1' }).expect(404);
    });
  });

  /**
   * The code is a credential. Everything below is about where it must not go.
   */
  describe('the authorisation code', () => {
    const grantOne = async (tag: string) => {
      const { brand, creator, campaignId } = await workingTogether(tag);
      const req = await ask(campaignId, brand.token, {
        creatorId: creator.id, platform: 'INSTAGRAM', durationDays: 30,
      }).expect(201);
      await http.post(`/partnerships/requests/${req.body.id}/grant`)
        .set(auth(creator.token)).send({ authorizationCode: 'SECRET-CODE-XYZ' }).expect(201);
      return { brand, creator, id: req.body.id as string };
    };

    it('reaches the brand it was granted to', async () => {
      const { brand, id } = await grantOne('10');
      const res = await http.get(`/partnerships/permissions/${id}`).set(auth(brand.token)).expect(200);
      expect(res.body.authorizationCode).toBe('SECRET-CODE-XYZ');
      expect(res.body.status).toBe('GRANTED');
    });

    it('is never in the list, however many are granted', async () => {
      // A screen showing twenty credentials at once is twenty chances to leak
      // one.
      const { brand } = await grantOne('11');
      const list = await http.get('/partnerships/permissions').set(auth(brand.token)).expect(200);
      expect(JSON.stringify(list.body)).not.toContain('SECRET-CODE-XYZ');
    });

    it('is not returned to the creator who issued it', async () => {
      // They already have it on the platform that made it; a second copy here
      // is a second place it can leak from.
      const { creator } = await grantOne('12');
      const mine = await http.get('/partnerships/requests').set(auth(creator.token)).expect(200);
      expect(JSON.stringify(mine.body)).not.toContain('SECRET-CODE-XYZ');
    });

    it('is stored encrypted, not as text in a column', async () => {
      await grantOne('13');
      const row = await prisma.adPermission.findFirst({
        where: { status: 'GRANTED' },
        select: { authorizationCodeEnc: true },
      });
      expect(row!.authorizationCodeEnc).toBeTruthy();
      expect(row!.authorizationCodeEnc).not.toContain('SECRET-CODE-XYZ');
    });

    it('stops the moment the grant expires', async () => {
      const { brand, id } = await grantOne('14');
      await prisma.adPermission.update({
        where: { id },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });

      const res = await http.get(`/partnerships/permissions/${id}`).set(auth(brand.token)).expect(200);
      // Read as expired before anything sweeps the row, and the code is gone
      // with it.
      expect(res.body.status).toBe('EXPIRED');
      expect(res.body.authorizationCode).toBeNull();
    });
  });

  describe('withdrawing', () => {
    it('records it and says plainly that we cannot cancel the code', async () => {
      const { brand, creator, campaignId } = await workingTogether('15');
      const req = await ask(campaignId, brand.token, { creatorId: creator.id, platform: 'TIKTOK', contentId: undefined })
        .expect(400); // TikTok needs a post — proven above; use Meta here.
      expect(req.body).toBeDefined();

      const meta = await ask(campaignId, brand.token, { creatorId: creator.id, platform: 'INSTAGRAM' }).expect(201);
      await http.post(`/partnerships/requests/${meta.body.id}/grant`)
        .set(auth(creator.token)).send({ authorizationCode: 'REVOKE-ME-1' }).expect(201);

      const revoked = await http.post(`/partnerships/requests/${meta.body.id}/revoke`)
        .set(auth(creator.token)).send({ reason: 'Changed my mind' }).expect(201);

      expect(revoked.body.status).toBe('REVOKED');
      // The sentence the whole feature turns on.
      expect(revoked.body.notice).toMatch(/cannot cancel the code for you/i);
      expect(revoked.body.notice).toMatch(/Meta Business Suite/);
      expect(revoked.body.notice).not.toMatch(/has been cancelled/i);

      // And the stored code goes with the grant.
      const after = await http.get(`/partnerships/permissions/${meta.body.id}`)
        .set(auth(brand.token)).expect(200);
      expect(after.body.authorizationCode).toBeNull();
      expect(after.body.status).toBe('REVOKED');
    });

    it('refuses to withdraw something that is not live', async () => {
      const { brand, creator, campaignId } = await workingTogether('16');
      const req = await ask(campaignId, brand.token, { creatorId: creator.id, platform: 'INSTAGRAM' }).expect(201);
      await http.post(`/partnerships/requests/${req.body.id}/revoke`)
        .set(auth(creator.token)).send({}).expect(400);
    });
  });
});
