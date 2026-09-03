import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * Notes against a moment in a draft.
 *
 * `reviewComments` is one string per version, which works for "not quite" and
 * fails for the review a brand actually gives — two problems in two places.
 * These cover who may leave one, who may see them, and the ordering, which is
 * the part that decides whether a creator walks forward through their file or
 * scrubs back and forth replaying the reviewer's train of thought.
 */
describe('deliverable comments (e2e)', () => {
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

  const register = async (email: string, role: 'CREATOR' | 'BRAND') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role })
      .expect(201);
    return res.body.accessToken as string;
  };
  const idOf = (t: string) =>
    JSON.parse(Buffer.from(t.split('.')[1], 'base64').toString()).sub as string;

  /** A campaign with a milestone and one submitted deliverable version. */
  const setUp = async () => {
    const stamp = `${Date.now()}-${Math.random()}`;
    const brand = await register(`b-${stamp}@test.local`, 'BRAND');
    const creator = await register(`c-${stamp}@test.local`, 'CREATOR');

    const campaign = await prisma.campaign.create({
      data: {
        brandId: idOf(brand), title: 'Reel deal', description: 'x',
        budgetTotal: 100_000n, status: 'ACTIVE',
      },
    });
    const milestone = await prisma.milestone.create({
      data: {
        campaignId: campaign.id, creatorId: idOf(creator), title: 'The reel',
        amount: 100_000n, status: 'SUBMITTED', sortOrder: 1,
      },
    });
    const deliverable = await prisma.milestoneDeliverable.create({
      data: {
        milestoneId: milestone.id, version: 1,
        url: 'https://example.com/v1.mp4', submittedById: idOf(creator),
      },
    });
    return { brand, creator, deliverable: deliverable.id };
  };

  describe('leaving a note', () => {
    it('records a timestamp the way the reviewer typed it', async () => {
      const { brand, deliverable } = await setUp();
      const res = await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).send({ at: '0:14', body: 'The logo is cut off here.' }).expect(201);

      expect(res.body.atSeconds).toBe(14);
      expect(res.body.body).toBe('The logo is cut off here.');
      expect(res.body.resolvedAt).toBeNull();
    });

    it('reads an hour-long timestamp', async () => {
      const { brand, deliverable } = await setUp();
      const res = await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).send({ at: '1:02:03', body: 'Here.' }).expect(201);
      expect(res.body.atSeconds).toBe(3723);
    });

    it('treats no timestamp as being about the whole piece, not second zero', async () => {
      const { brand, deliverable } = await setUp();
      const res = await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).send({ body: 'Too long overall.' }).expect(201);
      expect(res.body.atSeconds).toBeNull();
    });

    it('refuses a timestamp it cannot read, as a 400 and not a 500', async () => {
      const { brand, deliverable } = await setUp();
      const res = await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).send({ at: '1:75', body: 'Here.' }).expect(400);
      // The message is the one worth showing, not a stack trace.
      expect(String(res.body.message)).toMatch(/59/);
    });

    it('refuses an empty note', async () => {
      const { brand, deliverable } = await setUp();
      await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).send({ at: '0:10', body: '   ' }).expect(400);
    });

    it('lets the creator answer, because it is one conversation', async () => {
      const { creator, deliverable } = await setUp();
      await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(creator)).send({ body: 'Done — the music is licensed for 30 days.' }).expect(201);
    });

    it('is closed to someone who is not on the deal', async () => {
      const { deliverable } = await setUp();
      const stranger = await register(`s-${Date.now()}@test.local`, 'BRAND');
      // 404, not 403: whether that deliverable id is real is not their business.
      await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(stranger)).send({ body: 'hello' }).expect(404);
    });
  });

  describe('reading them back', () => {
    it('orders them for whoever has to act, not by when they were written', async () => {
      const { brand, deliverable } = await setUp();
      // Written late, middle, early, plus one about the whole piece last.
      for (const [at, body] of [['1:30', 'late'], ['0:45', 'middle'], ['0:14', 'early']]) {
        await http.post(`/deliverables/${deliverable}/comments`)
          .set(auth(brand)).send({ at, body }).expect(201);
      }
      await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).send({ body: 'overall' }).expect(201);

      const res = await http.get(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).expect(200);

      expect(res.body.map((c: { body: string }) => c.body))
        .toEqual(['overall', 'early', 'middle', 'late']);
    });

    it('puts resolved notes after everything still outstanding', async () => {
      const { brand, deliverable } = await setUp();
      const first = await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).send({ at: '0:05', body: 'done one' }).expect(201);
      await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).send({ at: '2:00', body: 'still to do' }).expect(201);

      await http.post(`/deliverable-comments/${first.body.id}/resolve`)
        .set(auth(brand)).send({ resolved: true }).expect(201);

      const res = await http.get(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).expect(200);
      expect(res.body.map((c: { body: string }) => c.body)).toEqual(['still to do', 'done one']);
    });

    it('shows the creator the same notes as the brand', async () => {
      const { brand, creator, deliverable } = await setUp();
      await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).send({ at: '0:10', body: 'fix this' }).expect(201);

      const res = await http.get(`/deliverables/${deliverable}/comments`)
        .set(auth(creator)).expect(200);
      expect(res.body).toHaveLength(1);
    });

    it('is closed to a stranger', async () => {
      const { deliverable } = await setUp();
      const stranger = await register(`s2-${Date.now()}@test.local`, 'CREATOR');
      await http.get(`/deliverables/${deliverable}/comments`).set(auth(stranger)).expect(404);
    });
  });

  describe('resolving', () => {
    it('lets the creator mark their own work done', async () => {
      // The person who made the change knows it is done; making them wait for
      // the brand to tick it turns a checklist into another round of messages.
      const { brand, creator, deliverable } = await setUp();
      const c = await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).send({ at: '0:10', body: 'fix' }).expect(201);

      const res = await http.post(`/deliverable-comments/${c.body.id}/resolve`)
        .set(auth(creator)).send({ resolved: true }).expect(201);
      expect(res.body.resolvedAt).not.toBeNull();
    });

    it('can be put back', async () => {
      const { brand, deliverable } = await setUp();
      const c = await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).send({ body: 'x' }).expect(201);
      await http.post(`/deliverable-comments/${c.body.id}/resolve`)
        .set(auth(brand)).send({ resolved: true }).expect(201);

      const back = await http.post(`/deliverable-comments/${c.body.id}/resolve`)
        .set(auth(brand)).send({ resolved: false }).expect(201);
      expect(back.body.resolvedAt).toBeNull();
    });

    it('does not move the timestamp when told twice', async () => {
      const { brand, deliverable } = await setUp();
      const c = await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).send({ body: 'x' }).expect(201);

      const first = await http.post(`/deliverable-comments/${c.body.id}/resolve`)
        .set(auth(brand)).send({ resolved: true }).expect(201);
      const again = await http.post(`/deliverable-comments/${c.body.id}/resolve`)
        .set(auth(brand)).send({ resolved: true }).expect(201);

      // Two taps must not rewrite when the work was actually done.
      expect(again.body.resolvedAt).toBe(first.body.resolvedAt);
    });

    it('never deletes the note', async () => {
      // A resolved note still explains why v3 differs from v2, and that record
      // is the reason any of this is stored.
      const { brand, deliverable } = await setUp();
      const c = await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).send({ at: '0:10', body: 'the price is wrong' }).expect(201);
      await http.post(`/deliverable-comments/${c.body.id}/resolve`)
        .set(auth(brand)).send({ resolved: true }).expect(201);

      const res = await http.get(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).expect(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].body).toBe('the price is wrong');
    });

    it('is closed to a stranger', async () => {
      const { brand, deliverable } = await setUp();
      const c = await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).send({ body: 'x' }).expect(201);
      const stranger = await register(`s3-${Date.now()}@test.local`, 'BRAND');
      await http.post(`/deliverable-comments/${c.body.id}/resolve`)
        .set(auth(stranger)).send({ resolved: true }).expect(404);
    });
  });

  describe('notes belong to the version they were left on', () => {
    it('does not carry a note about v1 onto v2', async () => {
      // Otherwise a creator resubmitting sees feedback about a file they have
      // already replaced, still marked outstanding.
      const { brand, creator, deliverable } = await setUp();
      await http.post(`/deliverables/${deliverable}/comments`)
        .set(auth(brand)).send({ at: '0:14', body: 'v1 problem' }).expect(201);

      const v1 = await prisma.milestoneDeliverable.findUnique({ where: { id: deliverable } });
      const v2 = await prisma.milestoneDeliverable.create({
        data: {
          milestoneId: v1!.milestoneId, version: 2,
          url: 'https://example.com/v2.mp4', submittedById: idOf(creator),
        },
      });

      const res = await http.get(`/deliverables/${v2.id}/comments`).set(auth(brand)).expect(200);
      expect(res.body).toEqual([]);
    });
  });
});
