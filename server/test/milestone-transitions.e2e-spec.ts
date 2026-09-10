import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, mockProvider, payableFor, releasableItems, resetDb } from './app.e2e';
import { paymentWebhook, signWebhook } from './payment-provider.mock';
import { pendingOfferId } from './fixtures';

/**
 * The milestone lifecycle, attacked over HTTP.
 *
 * `MILESTONE_TRANSITIONS` is well covered by the unit spec — revision cannot
 * be approved without resubmission, PAID is terminal, work cannot skip from
 * PENDING to APPROVED. Those run against the service with a mocked Prisma.
 *
 * Two things they cannot answer, and this file does:
 *
 * 1. Whether the *routes* enforce it. A guard that lives in a service is only
 *    as good as every controller that remembers to go through it.
 *
 * 2. What happens when two transitions arrive together. `assertTransition`
 *    reads the milestone before the transaction opens, and `move` then updates
 *    unconditionally inside it — so two requests can both pass the guard on
 *    the same starting status. That is the shape a unit test with a mocked
 *    client cannot see at all.
 *
 * An APPROVED milestone is what authorises releasing its amount from escrow,
 * so every one of these is a question about money.
 */
describe('milestone transitions, over the real routes (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;

  const AGREED = 600_000;
  const MILESTONE = 300_000;
  /*
   * The release amount is asked for, not assumed: see `payableFor`. This was
   * `const MILESTONE_NET = 285_000`, which stopped being the answer when
   * funding began withholding GST and TDS alongside the fee.
   */
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    assertTestDatabase();
    app = await bootE2E();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
  });

  afterAll(async () => closeE2E(app));

  beforeEach(async () => {
    await resetDb(app);
    mockProvider.reset();
  });

  const register = async (email: string, role: 'BRAND' | 'CREATOR') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role }).expect(201);
    const token = res.body.accessToken as string;
    if (role === 'BRAND') await http.put('/users/me').set(auth(token)).send({ phone: '9999999999' });
    return token;
  };

  const deliver = (payload: unknown) => {
    const { body, signature, timestamp } = signWebhook(payload);
    return http.post('/webhooks/cashfree')
      .set('Content-Type', 'application/json')
      .set('x-webhook-signature', signature)
      .set('x-webhook-timestamp', timestamp)
      .send(body);
  };

  async function deal(suffix: string) {
    const brand = await register(`ms-b-${suffix}@instilify.com`, 'BRAND');
    const creator = await register(`ms-c-${suffix}@instilify.com`, 'CREATOR');
    const creatorId = (await http.get('/users/me').set(auth(creator)).expect(200)).body.id as string;

    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({ title: `MS ${suffix}`, description: 'x', budgetTotal: 1_000_000, maxCreators: 1, status: 'ACTIVE' })
      .expect(201);
    const campaignId = campaign.body.id as string;

    await http.post(`/campaigns/${campaignId}/invite`).set(auth(brand))
      .send({ creatorId, message: 'Two reels for our launch, please.', amount: AGREED }).expect(201);
    const offerId = await pendingOfferId(http, creator, campaignId);
    await http.post(`/offers/${offerId}/accept`).set(auth(creator)).expect(201);

    const funded = await http.post('/wallet/escrow/fund').set(auth(brand))
      .send({ campaignId, creatorUserId: creatorId, amount: AGREED }).expect(201);
    const escrowId = funded.body.escrow.id as string;
    await deliver(paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'success')).expect(201);

    /**
     * Two milestones, not one — because the release rule depends on it.
     *
     * `releaseEscrow` sweeps whatever is left when only one unpaid milestone
     * remains, so a single-milestone deal expects the whole `creatorAmount`
     * (570,000) and refuses one milestone's share. Written with one at first,
     * and the 400 that produced was the fixture being wrong, not the service.
     */
    const ids: string[] = [];
    for (const title of ['First reel', 'Second reel']) {
      const ms = await http.post(`/campaigns/${campaignId}/milestones`).set(auth(brand))
        .send({ title, amount: MILESTONE, dueDate: '2026-12-31' }).expect(201);
      await http.post(`/milestones/${ms.body.id}/assign`).set(auth(brand)).send({ creatorId }).expect(201);
      ids.push(ms.body.id as string);
    }

    return { brand, creator, creatorId, campaignId, escrowId, milestoneId: ids[0], milestoneIds: ids };
  }

  const statusOf = async (id: string) =>
    (await prisma.milestone.findUnique({ where: { id }, select: { status: true } }))?.status;

  describe('transitions the routes must refuse', () => {
    it('will not approve work that was never submitted', async () => {
      const d = await deal('skip-approve');
      expect(await statusOf(d.milestoneId)).toBe('PENDING');

      const res = await http.post(`/milestones/${d.milestoneId}/approve`).set(auth(d.brand));
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
      expect(await statusOf(d.milestoneId)).toBe('PENDING');
    });

    it('will not approve work that was sent back, until it is resubmitted', async () => {
      const d = await deal('revision-approve');
      await http.post(`/milestones/${d.milestoneId}/start`).set(auth(d.creator)).expect(201);
      await http.post(`/milestones/${d.milestoneId}/submit`).set(auth(d.creator))
        .send({ deliverableUrl: 'https://cdn.example.com/a.mp4' }).expect(201);
      await http.post(`/milestones/${d.milestoneId}/request-revision`).set(auth(d.brand))
        .send({ notes: 'The product is out of frame for most of it.' }).expect(201);
      expect(await statusOf(d.milestoneId)).toBe('REVISION_REQUESTED');

      const res = await http.post(`/milestones/${d.milestoneId}/approve`).set(auth(d.brand));
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(await statusOf(d.milestoneId)).toBe('REVISION_REQUESTED');
    });

    it('treats a paid milestone as finished, and will not reopen it', async () => {
      const d = await deal('paid-terminal');
      await http.post(`/milestones/${d.milestoneId}/start`).set(auth(d.creator)).expect(201);
      await http.post(`/milestones/${d.milestoneId}/submit`).set(auth(d.creator))
        .send({ deliverableUrl: 'https://cdn.example.com/a.mp4' }).expect(201);
      await http.post(`/milestones/${d.milestoneId}/approve`).set(auth(d.brand)).expect(201);
      const payable = await payableFor(http, d.brand, d.escrowId, d.milestoneId);
      await http.post('/wallet/escrow/release').set(auth(d.brand))
        .send({ escrowId: d.escrowId, creatorUserId: d.creatorId, amount: payable, milestoneId: d.milestoneId })
        .expect(201);
      expect(await statusOf(d.milestoneId)).toBe('PAID');

      // Every route that changes state, against a milestone that is done.
      for (const [path, body, who] of [
        ['approve', {}, d.brand],
        ['request-revision', { notes: 'Actually, please change the ending.' }, d.brand],
        ['submit', { deliverableUrl: 'https://cdn.example.com/b.mp4' }, d.creator],
        ['start', {}, d.creator],
      ] as const) {
        const res = await http.post(`/milestones/${d.milestoneId}/${path}`).set(auth(who)).send(body);
        expect(res.status).toBeGreaterThanOrEqual(400);
      }
      expect(await statusOf(d.milestoneId)).toBe('PAID');

      // And the money cannot move a second time behind it.
      const again = await http.post('/wallet/escrow/release').set(auth(d.brand))
        .send({ escrowId: d.escrowId, creatorUserId: d.creatorId, amount: payable, milestoneId: d.milestoneId });
      expect(again.status).toBeGreaterThanOrEqual(400);

      const escrow = await prisma.escrow.findUnique({ where: { id: d.escrowId } });
      expect(escrow?.releasedAmount).toBe(BigInt(payable));
    });
  });

  describe('two transitions arriving together', () => {
    /**
     * The guard runs before the transaction opens, so both requests can read
     * SUBMITTED and both can pass it. What must hold regardless is that the
     * milestone ends in one valid state and the money follows that state.
     */
    it('lands on one status when the same approval is fired twice', async () => {
      const d = await deal('race-approve');
      await http.post(`/milestones/${d.milestoneId}/start`).set(auth(d.creator)).expect(201);
      await http.post(`/milestones/${d.milestoneId}/submit`).set(auth(d.creator))
        .send({ deliverableUrl: 'https://cdn.example.com/a.mp4' }).expect(201);

      const results = await Promise.all([
        http.post(`/milestones/${d.milestoneId}/approve`).set(auth(d.brand)),
        http.post(`/milestones/${d.milestoneId}/approve`).set(auth(d.brand)),
      ]);
      expect(results.filter((r) => r.status >= 500)).toHaveLength(0);
      expect(await statusOf(d.milestoneId)).toBe('APPROVED');

      // One approval, one release: the escrow must not pay twice for it.
      const payable = await payableFor(http, d.brand, d.escrowId, d.milestoneId);
      await http.post('/wallet/escrow/release').set(auth(d.brand))
        .send({ escrowId: d.escrowId, creatorUserId: d.creatorId, amount: payable, milestoneId: d.milestoneId })
        .expect(201);
      const escrow = await prisma.escrow.findUnique({ where: { id: d.escrowId } });
      expect(escrow?.releasedAmount).toBe(BigInt(payable));
    });

    it('lands on one status when an approval and a revision request collide', async () => {
      const d = await deal('race-conflict');
      await http.post(`/milestones/${d.milestoneId}/start`).set(auth(d.creator)).expect(201);
      await http.post(`/milestones/${d.milestoneId}/submit`).set(auth(d.creator))
        .send({ deliverableUrl: 'https://cdn.example.com/a.mp4' }).expect(201);

      const [approved, revised] = await Promise.all([
        http.post(`/milestones/${d.milestoneId}/approve`).set(auth(d.brand)),
        http.post(`/milestones/${d.milestoneId}/request-revision`).set(auth(d.brand))
          .send({ notes: 'Second thoughts — the product is out of frame.' }),
      ]);
      expect([approved.status, revised.status].filter((s) => s >= 500)).toHaveLength(0);

      const status = await statusOf(d.milestoneId);
      expect(['APPROVED', 'REVISION_REQUESTED']).toContain(status);

      /**
       * The money must follow the status the milestone actually landed on, not
       * the request that happened to return 201. If it ended REVISION_REQUESTED
       * the release has to be refused, whatever the approval call answered.
       */
      /*
       * Asked rather than assumed, and tolerantly: if the milestone landed on
       * REVISION_REQUESTED there is nothing releasable for it at all, which is
       * the outcome under test. Any amount is then fine — the release has to be
       * refused whatever it names.
       */
      const items = await releasableItems(http, d.brand, d.escrowId);
      const payable = Number(items.find((i) => i.milestoneId === d.milestoneId)?.payable ?? 1_000);
      const release = await http.post('/wallet/escrow/release').set(auth(d.brand))
        .send({ escrowId: d.escrowId, creatorUserId: d.creatorId, amount: payable, milestoneId: d.milestoneId });

      if (status === 'APPROVED') {
        expect(release.status).toBe(201);
      } else {
        expect(release.status).toBeGreaterThanOrEqual(400);
        const escrow = await prisma.escrow.findUnique({ where: { id: d.escrowId } });
        expect(escrow?.releasedAmount).toBe(0n);
      }
    });
  });
});
