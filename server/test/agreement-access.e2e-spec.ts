import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';
import { pendingOfferId } from './fixtures';

assertTestDatabase();

/**
 * Who may read a campaign agreement, and whose.
 *
 * ── The disclosure this closes ─────────────────────────────────────────
 *
 * The agreement page prints the agreed price, the creator's name, handle and
 * email, the brand's email, and every milestone with its amount and due date.
 * Three things combined to hand that to the wrong people:
 *
 *   • the gate asked only whether the caller had *an* application on the
 *     campaign — no status filter. Applications are self-service and a
 *     rejection sets `status: REJECTED` rather than deleting the row, so a
 *     creator the brand had turned down kept a passing row forever.
 *
 *   • the signature covered `agreement:{campaignId}:{expires}` and nothing
 *     else, so one link was valid for whoever held it.
 *
 *   • the renderer loaded `findFirst({ campaignId, status: 'ACCEPTED' })` with
 *     no reference to the caller — on a multi-creator campaign it returned an
 *     arbitrary deal.
 *
 * A status check alone would have fixed only the first. The token now names a
 * creator and the renderer is scoped to it, so a link is for one deal and the
 * `creator` parameter cannot be swapped without breaking the signature.
 */
describe('agreement access (e2e)', () => {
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
  const idOf = (t: string) => JSON.parse(Buffer.from(t.split('.')[1], 'base64').toString()).sub as string;

  const register = async (email: string, role: 'BRAND' | 'CREATOR') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role }).expect(201);
    const token = res.body.accessToken as string;
    if (role === 'BRAND') await http.put('/users/me').set(auth(token)).send({ phone: '9999999999' });
    return token;
  };

  /** A campaign with one accepted creator, plus other creators in other states. */
  async function campaignWithDeal(suffix: string, maxCreators = 2) {
    const brand = await register(`ag-b-${suffix}@instilify.com`, 'BRAND');
    const winner = await register(`ag-w-${suffix}@instilify.com`, 'CREATOR');
    const winnerId = idOf(winner);

    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({ title: `Agreement ${suffix}`, description: 'x', budgetTotal: 2_000_000, maxCreators, status: 'ACTIVE' })
      .expect(201);
    const campaignId = campaign.body.id as string;

    await http.post(`/campaigns/${campaignId}/invite`).set(auth(brand))
      .send({ creatorId: winnerId, message: 'One reel for our launch, please.', amount: 300_000 }).expect(201);
    const offerId = await pendingOfferId(http, winner, campaignId);
    await http.post(`/offers/${offerId}/accept`).set(auth(winner)).expect(201);

    return { brand, winner, winnerId, campaignId };
  }

  /** A creator who applied and was rejected — the row survives the rejection. */
  async function rejectedApplicant(suffix: string, campaignId: string, brand: string) {
    const loser = await register(`ag-r-${suffix}@instilify.com`, 'CREATOR');
    const applied = await http.post(`/campaigns/${campaignId}/apply`).set(auth(loser))
      .send({ pitch: 'I would love to work on this.' });
    if (applied.status !== 201) {
      throw new Error(`apply failed: ${applied.status} ${JSON.stringify(applied.body)}`);
    }
    await http.put(`/applications/${applied.body.id}/status`).set(auth(brand))
      .send({ status: 'REJECTED' });
    return { loser, applicationId: applied.body.id as string };
  }

  const linkFor = (token: string, campaignId: string, creator?: string) =>
    http.get(`/campaigns/${campaignId}/agreement${creator ? `?creator=${creator}` : ''}`).set(auth(token));

  // ── Who may mint a link ──────────────────────────────────────────────

  it('gives the accepted creator their own agreement', async () => {
    const deal = await campaignWithDeal('own');
    const res = await linkFor(deal.winner, deal.campaignId).expect(200);
    expect(res.body.url).toContain(`creator=${deal.winnerId}`);
    expect(res.body.url).toContain('signature=');
  });

  it('gives the brand the agreement for their own deal', async () => {
    const deal = await campaignWithDeal('brand');
    const res = await linkFor(deal.brand, deal.campaignId).expect(200);
    expect(res.body.url).toContain(`creator=${deal.winnerId}`);
  });

  it('refuses a REJECTED applicant, whose row still exists', async () => {
    // The exact hole: rejection does not delete the application.
    const deal = await campaignWithDeal('rejected');
    const { loser, applicationId } = await rejectedApplicant('rejected', deal.campaignId, deal.brand);
    const row = await prisma.campaignApplication.findUnique({ where: { id: applicationId } });
    expect(row).not.toBeNull(); // the row that used to pass the gate

    await linkFor(loser, deal.campaignId).expect(404);
  });

  it('refuses a PENDING applicant', async () => {
    const deal = await campaignWithDeal('pending');
    const waiting = await register('ag-p-pending@instilify.com', 'CREATOR');
    await http.post(`/campaigns/${deal.campaignId}/apply`).set(auth(waiting))
      .send({ pitch: 'Still waiting to hear back.' }).expect(201);

    await linkFor(waiting, deal.campaignId).expect(404);
  });

  it('refuses a creator with no application at all', async () => {
    const deal = await campaignWithDeal('stranger');
    const stranger = await register('ag-s-stranger@instilify.com', 'CREATOR');
    await linkFor(stranger, deal.campaignId).expect(404);
  });

  it('refuses an unauthenticated caller', async () => {
    const deal = await campaignWithDeal('anon');
    await http.get(`/campaigns/${deal.campaignId}/agreement`).expect(401);
  });

  // ── What a minted link can be made to render ─────────────────────────

  it('renders the deal the signature names', async () => {
    const deal = await campaignWithDeal('render');
    const link = (await linkFor(deal.winner, deal.campaignId).expect(200)).body.url as string;
    const res = await http.get(link.replace(/^.*\/api/, '')).expect(200);
    expect(res.text).toContain('ag-w-render');
  });

  it('cannot be pointed at another creator by editing the URL', async () => {
    /**
     * The second half of the fix. Adding a status check alone would still have
     * left one signature valid for any creator on the campaign.
     */
    const deal = await campaignWithDeal('swap', 2);
    const other = await register('ag-o-swap@instilify.com', 'CREATOR');
    const otherId = idOf(other);

    const link = (await linkFor(deal.winner, deal.campaignId).expect(200)).body.url as string;
    const swapped = link.replace(`creator=${deal.winnerId}`, `creator=${otherId}`).replace(/^.*\/api/, '');
    // 404, not 400: `assertSignature` answers "Not found" so a mismatched link
    // does not confirm what a correct one would have looked like.
    await http.get(swapped).expect(404);
  });

  it('cannot be replayed with the creator parameter removed', async () => {
    const deal = await campaignWithDeal('strip');
    const link = (await linkFor(deal.winner, deal.campaignId).expect(200)).body.url as string;
    const stripped = link.replace(`creator=${deal.winnerId}&`, '').replace(/^.*\/api/, '');
    await http.get(stripped).expect(404);
  });

  it('refuses a forged signature', async () => {
    const deal = await campaignWithDeal('forge');
    const link = (await linkFor(deal.winner, deal.campaignId).expect(200)).body.url as string;
    const forged = link.replace(/signature=[0-9a-f]+/, `signature=${'0'.repeat(64)}`).replace(/^.*\/api/, '');
    await http.get(forged).expect(404);
  });

  // ── Multi-creator campaigns resolve deterministically ────────────────

  it('will not guess which deal a brand means when there are several', async () => {
    // `findFirst` used to pick arbitrarily, so a brand could be shown — and a
    // creator could be sent — the wrong creator's price.
    const deal = await campaignWithDeal('multi', 2);
    const second = await register('ag-2-multi@instilify.com', 'CREATOR');
    const secondId = idOf(second);
    await http.post(`/campaigns/${deal.campaignId}/invite`).set(auth(deal.brand))
      .send({ creatorId: secondId, message: 'You too, please.', amount: 400_000 }).expect(201);
    const offerId = await pendingOfferId(http, second, deal.campaignId);
    await http.post(`/offers/${offerId}/accept`).set(auth(second)).expect(201);

    await linkFor(deal.brand, deal.campaignId).expect(400);

    // Naming one is unambiguous, and each names its own creator.
    const a = (await linkFor(deal.brand, deal.campaignId, deal.winnerId).expect(200)).body.url as string;
    const b = (await linkFor(deal.brand, deal.campaignId, secondId).expect(200)).body.url as string;
    expect(a).toContain(deal.winnerId);
    expect(b).toContain(secondId);
    expect(a).not.toBe(b);
  });

  it('gives each accepted creator only their own deal', async () => {
    const deal = await campaignWithDeal('each', 2);
    const second = await register('ag-2-each@instilify.com', 'CREATOR');
    const secondId = idOf(second);
    await http.post(`/campaigns/${deal.campaignId}/invite`).set(auth(deal.brand))
      .send({ creatorId: secondId, message: 'You too, please.', amount: 400_000 }).expect(201);
    const offerId = await pendingOfferId(http, second, deal.campaignId);
    await http.post(`/offers/${offerId}/accept`).set(auth(second)).expect(201);

    const mine = (await linkFor(second, deal.campaignId).expect(200)).body.url as string;
    expect(mine).toContain(`creator=${secondId}`);
    expect(mine).not.toContain(deal.winnerId);

    const page = await http.get(mine.replace(/^.*\/api/, '')).expect(200);
    // The other creator's identity and price must not appear anywhere on it.
    expect(page.text).toContain('ag-2-each');
    expect(page.text).not.toContain('ag-w-each');
  });

  it('a brand cannot mint a link for a campaign that is not theirs', async () => {
    const mine = await campaignWithDeal('mine');
    const otherBrand = await register('ag-b2-mine@instilify.com', 'BRAND');
    await linkFor(otherBrand, mine.campaignId).expect(404);
  });

  // ── F1: the escrow list must not ship provider plumbing ──────────────

  describe('what an escrow response contains', () => {
    /**
     * `include:` returns every scalar on the model. Escrow carries the payment
     * provider's references — `paymentIntentId` is Cashfree's merchant order
     * id, the `{order_id}` used to issue refunds — plus `fundingKey` and a
     * free-form `metadata` blob. All three went to both parties, so a creator
     * held the brand's payment order id.
     */
    const FORBIDDEN = ['paymentIntentId', 'fundingKey', 'metadata'];

    async function fundedEscrow(suffix: string) {
      const deal = await campaignWithDeal(suffix);
      await http.post('/wallet/escrow/fund').set(auth(deal.brand))
        .send({ campaignId: deal.campaignId, creatorUserId: deal.winnerId, amount: 300_000 })
        .expect(201);
      return deal;
    }

    it('does not send provider references to the brand', async () => {
      const deal = await fundedEscrow('leak-brand');
      const res = await http.get('/wallet/escrows').set(auth(deal.brand)).expect(200);
      expect(res.body.length).toBeGreaterThan(0);
      for (const field of FORBIDDEN) {
        expect(JSON.stringify(res.body)).not.toContain(field);
      }
    });

    it('does not send them to the creator either', async () => {
      // The creator has no role in the brand's payment at all.
      const deal = await fundedEscrow('leak-creator');
      const res = await http.get('/wallet/escrows').set(auth(deal.winner)).expect(200);
      for (const field of FORBIDDEN) {
        expect(JSON.stringify(res.body)).not.toContain(field);
      }
    });

    it('still sends everything the screens actually need', async () => {
      // A projection that broke the product would be a worse bug than the leak.
      const deal = await fundedEscrow('leak-shape');
      const res = await http.get('/wallet/escrows').set(auth(deal.brand)).expect(200);
      const row = res.body[0];
      for (const field of [
        'id', 'status', 'amount', 'releasedAmount', 'currency', 'campaignId',
        'brandId', 'creatorId', 'refundedAt', 'createdAt',
      ]) {
        expect(row).toHaveProperty(field);
      }
      expect(row.campaign).toHaveProperty('title');
      expect(row.creator).toHaveProperty('name');
      expect(row.disputes).toBeDefined();
    });

    it('keeps them out of the account export as well', async () => {
      const deal = await fundedEscrow('leak-export');
      const proof = await http.post('/auth/step-up').set(auth(deal.brand))
        .send({ action: 'EXPORT_DATA', password: 'password123' }).expect(200);
      const res = await http.post('/account/export').set(auth(deal.brand))
        .send({ stepUpToken: proof.body.stepUpToken }).expect(200);
      const escrows = JSON.stringify(res.body.escrows ?? []);
      for (const field of FORBIDDEN) {
        expect(escrows).not.toContain(field);
      }
    });
  });
});
