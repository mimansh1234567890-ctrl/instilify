import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, mockProvider, resetDb } from './app.e2e';
import { paymentWebhook, signWebhook } from './payment-provider.mock';
import { pendingOfferId } from './fixtures';

/**
 * Can an authenticated stranger read someone else's money?
 *
 * The authorization suite covers campaigns, conversations, profile updates and
 * the balance route. The money-side single-id routes — escrow status, what is
 * releasable, cancellations, the receipt link — were not covered by anything,
 * and each takes an id straight out of the URL.
 *
 * ── Why this is an e2e and not a probe against the dev server ──────────
 *
 * A funded escrow cannot be created on the development API: it answers 503,
 * "This payment provider is not configured on this server". So the routes that
 * matter most could not be exercised there at all. Here the mock provider
 * signs a real webhook and the escrow genuinely funds.
 *
 * ── What counts as a pass ──────────────────────────────────────────────
 *
 * Not "did it return 200". A campaign row comes back to any authenticated user
 * on purpose — it is a marketplace listing — while its applicants and escrows
 * are stripped for anyone not party to it. Checked directly: an owner and an
 * applicant see the application list populated, a rival brand sees `[]`. So
 * these assert on the body, and on the specific facts that must not cross.
 */
describe('money routes, asked for by a stranger (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;

  const AGREED = 600_000;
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

  const idOf = async (token: string) =>
    (await http.get('/users/me').set(auth(token)).expect(200)).body.id as string;

  /** A funded escrow, through the real endpoints and a signed webhook. */
  async function fundedDeal(suffix: string) {
    const brand = await register(`idor-b-${suffix}@instilify.com`, 'BRAND');
    const creator = await register(`idor-c-${suffix}@instilify.com`, 'CREATOR');
    const creatorId = await idOf(creator);

    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({ title: `IDOR ${suffix}`, description: 'x', budgetTotal: 1_000_000, maxCreators: 1, status: 'ACTIVE' })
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

    return { brand, creator, creatorId, campaignId, escrowId };
  }

  it('funds the fixture, so the rest of this file is testing something real', async () => {
    const deal = await fundedDeal('sanity');
    const escrow = await prisma.escrow.findUnique({ where: { id: deal.escrowId } });
    expect(escrow?.status).toBe('FUNDED');
    expect(escrow?.amount).toBe(BigInt(AGREED));
  });

  describe('an unrelated brand', () => {
    it('is refused every money route on a deal it has nothing to do with', async () => {
      const deal = await fundedDeal('outsider');
      const outsider = await register('idor-outsider@instilify.com', 'BRAND');

      /**
       * Readable by the brand that funded it, at this point in the deal.
       *
       * `/receipt` is deliberately not in this list: it answers 400 with
       * "Nothing has been released on this escrow yet" even for the owner,
       * because a receipt for money that has not moved is not a thing. It is
       * still swept for leakage below — a stranger must be refused whatever
       * the reason.
       */
      const ownerReadable = [
        `/wallet/escrow/${deal.escrowId}/status`,
        `/wallet/escrow/${deal.escrowId}/releasable`,
        `/escrows/${deal.escrowId}/cancellations`,
      ];
      const alsoSweep = [`/wallet/escrow/${deal.escrowId}/receipt`];

      // If the owner cannot read these either, "the stranger was refused"
      // proves nothing at all.
      for (const route of ownerReadable) {
        const mine = await http.get(route).set(auth(deal.brand));
        expect(mine.status).toBeLessThan(400);
      }

      const leaked: string[] = [];
      for (const route of [...ownerReadable, ...alsoSweep]) {
        const theirs = await http.get(route).set(auth(outsider));
        if (theirs.status < 400) leaked.push(`${route} -> ${theirs.status} ${JSON.stringify(theirs.body).slice(0, 120)}`);
      }
      expect(leaked).toEqual([]);
    });

    it('cannot release someone else’s escrow to anyone, including itself', async () => {
      const deal = await fundedDeal('release-outsider');
      const outsider = await register('idor-thief@instilify.com', 'BRAND');
      const thiefId = await idOf(outsider);

      // To the real creator...
      const toCreator = await http.post('/wallet/escrow/release').set(auth(outsider))
        .send({ escrowId: deal.escrowId, creatorUserId: deal.creatorId, amount: 285_000 });
      expect(toCreator.status).toBeGreaterThanOrEqual(400);

      // ...and to itself, which is the version that steals.
      const toSelf = await http.post('/wallet/escrow/release').set(auth(outsider))
        .send({ escrowId: deal.escrowId, creatorUserId: thiefId, amount: 285_000 });
      expect(toSelf.status).toBeGreaterThanOrEqual(400);

      const escrow = await prisma.escrow.findUnique({ where: { id: deal.escrowId } });
      expect(escrow?.releasedAmount).toBe(0n);
      expect(escrow?.status).toBe('FUNDED');
    });
  });

  describe('a creator who is not the payee', () => {
    it('cannot read the escrow held for somebody else', async () => {
      const deal = await fundedDeal('other-creator');
      const other = await register('idor-other-creator@instilify.com', 'CREATOR');

      for (const route of [
        `/wallet/escrow/${deal.escrowId}/status`,
        `/wallet/escrow/${deal.escrowId}/releasable`,
        `/escrows/${deal.escrowId}/cancellations`,
      ]) {
        const res = await http.get(route).set(auth(other));
        expect(res.status).toBeGreaterThanOrEqual(400);
      }
    });

    it('does not see it in their own escrow list', async () => {
      const deal = await fundedDeal('list-scope');
      const other = await register('idor-list@instilify.com', 'CREATOR');

      const mine = await http.get('/wallet/escrows').set(auth(other)).expect(200);
      const ids = (mine.body as { id: string }[]).map((e) => e.id);
      expect(ids).not.toContain(deal.escrowId);
    });
  });

  describe('the campaign row itself', () => {
    /**
     * A marketplace listing is readable; what hangs off it is not. This is the
     * distinction a status code cannot express, and the reason the checks above
     * assert on bodies.
     */
    it('reaches a rival brand without its applicants or escrows', async () => {
      const deal = await fundedDeal('campaign-scope');
      const rival = await register('idor-rival@instilify.com', 'BRAND');

      const owner = await http.get(`/campaigns/${deal.campaignId}`).set(auth(deal.brand)).expect(200);
      const seen = await http.get(`/campaigns/${deal.campaignId}`).set(auth(rival)).expect(200);

      // The owner's own view is populated — otherwise "empty for the rival"
      // would pass on a campaign that simply has nothing.
      expect((owner.body.escrows ?? []).length).toBeGreaterThan(0);

      expect(seen.body.applications ?? []).toEqual([]);
      expect(seen.body.escrows ?? []).toEqual([]);
    });
  });
});
