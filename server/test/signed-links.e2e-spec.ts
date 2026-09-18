import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, mockProvider, resetDb } from './app.e2e';
import { paymentWebhook, signWebhook } from './payment-provider.mock';
import { pendingOfferId } from './fixtures';

/**
 * Receipts and agreements, which are read without a session.
 *
 * These two pages are deliberately unauthenticated: the point is that a brand
 * can forward a receipt to an accountant who has no Instilify login. So the
 * signature is not a convenience — it is the entire access control, and every
 * property it is supposed to have is worth a test:
 *
 *   - a link that was not minted here does not open
 *   - a link minted for one escrow does not open another
 *   - a link minted for one creator does not open another creator's deal
 *   - a link stops working when it says it will
 *
 * The third is a regression test with a history. The comment in
 * `renderAgreement` records that the signature once covered
 * `agreement:{campaignId}:{expires}` and nothing else, which left `creator` a
 * free parameter in the URL — anyone holding one valid link could read every
 * creator's terms on that campaign. It was fixed by signing the creator too,
 * and until now nothing stopped it coming back.
 */
describe('signed receipt and agreement links (e2e)', () => {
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

  const idOf = async (token: string) =>
    (await http.get('/users/me').set(auth(token)).expect(200)).body.id as string;

  const deliver = (payload: unknown) => {
    const { body, signature, timestamp } = signWebhook(payload);
    return http.post('/webhooks/cashfree')
      .set('Content-Type', 'application/json')
      .set('x-webhook-signature', signature)
      .set('x-webhook-timestamp', timestamp)
      .send(body);
  };

  /** A deal carried all the way to money having actually moved. */
  async function settled(suffix: string) {
    const brand = await register(`sl-b-${suffix}@instilify.com`, 'BRAND');
    const creator = await register(`sl-c-${suffix}@instilify.com`, 'CREATOR');
    const creatorId = await idOf(creator);

    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({
        title: `SL ${suffix}`, description: 'x', budgetTotal: 1_000_000,
        maxCreators: 1, status: 'ACTIVE',
      }).expect(201);
    const campaignId = campaign.body.id as string;

    await http.post(`/campaigns/${campaignId}/invite`).set(auth(brand))
      .send({ creatorId, message: 'Two reels for our launch, please.', amount: AGREED }).expect(201);
    const offerId = await pendingOfferId(http, creator, campaignId);
    await http.post(`/offers/${offerId}/accept`).set(auth(creator)).expect(201);

    const funded = await http.post('/wallet/escrow/fund').set(auth(brand))
      .send({ campaignId, creatorUserId: creatorId, amount: AGREED }).expect(201);
    const escrowId = funded.body.escrow.id as string;
    await deliver(paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'success')).expect(201);

    /*
     * A receipt for money that has not moved is refused, so the link cannot be
     * minted until something is released. The amount is read back rather than
     * assumed: the platform fee comes out first, and hardcoding the creator's
     * share here would make this fixture wrong the day the fee changes.
     */
    const escrow = await prisma.escrow.findUnique({
      where: { id: escrowId }, select: { creatorAmount: true },
    });
    await http.post('/wallet/escrow/release').set(auth(brand))
      .send({ escrowId, creatorUserId: creatorId, amount: Number(escrow!.creatorAmount) })
      .expect(201);

    return { brand, creator, creatorId, campaignId, escrowId };
  }

  /** The minted URL, split into the parts a caller could tamper with. */
  const partsOf = (url: string) => {
    const u = new URL(url);
    return {
      path: u.pathname.replace(/^\/api/, ''),
      expires: u.searchParams.get('expires')!,
      signature: u.searchParams.get('signature')!,
      creator: u.searchParams.get('creator'),
    };
  };

  const receiptLink = async (token: string, escrowId: string) =>
    partsOf((await http.get(`/wallet/escrow/${escrowId}/receipt`).set(auth(token)).expect(200))
      .body.url as string);

  describe('a receipt', () => {
    it('opens for whoever was sent the link, with no session at all', async () => {
      const d = await settled('open');
      const l = await receiptLink(d.brand, d.escrowId);

      const res = await http.get(`${l.path}?expires=${l.expires}&signature=${l.signature}`).expect(200);
      expect(res.headers['content-type']).toMatch(/html/);
      expect(res.text).toContain('Receipt');
    });

    /**
     * The second line, after escaping.
     *
     * These pages interpolate names, handles, campaign titles and dispute
     * notes, and every one of them is escaped — that is what stops a script
     * getting into the markup, and it is tested where the escaping lives. This
     * asserts what happens on the day somebody adds a field and forgets: a
     * document that may not script, fetch, frame or submit anywhere.
     */
    it('serves the page under a policy that can run nothing', async () => {
      const d = await settled('csp');
      const l = await receiptLink(d.brand, d.escrowId);

      const res = await http
        .get(`${l.path}?expires=${l.expires}&signature=${l.signature}`)
        .expect(200);

      const csp = res.headers['content-security-policy'];
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("base-uri 'none'");
      expect(csp).toContain("form-action 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
      // No script source of any kind is named, so `default-src 'none'` is what
      // a script falls back to.
      expect(csp).not.toMatch(/script-src/);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    });

    it('does not open on a signature this server did not produce', async () => {
      const d = await settled('forged');
      const l = await receiptLink(d.brand, d.escrowId);

      // Same length, one character different — a shorter string would be
      // rejected by the length check before the comparison is reached.
      const forged = l.signature.slice(0, -1) + (l.signature.endsWith('a') ? 'b' : 'a');
      await http.get(`${l.path}?expires=${l.expires}&signature=${forged}`).expect(404);
      await http.get(`${l.path}?expires=${l.expires}`).expect(404);
    });

    it('does not open a different escrow than the one it was minted for', async () => {
      // The substitution that matters: a brand with one legitimate receipt
      // walking its signature along to someone else's settled deal.
      const mine = await settled('sub-mine');
      const theirs = await settled('sub-theirs');
      const l = await receiptLink(mine.brand, mine.escrowId);

      await http.get(`/receipts/${theirs.escrowId}?expires=${l.expires}&signature=${l.signature}`)
        .expect(404);

      // Still good for what it was actually minted for.
      await http.get(`${l.path}?expires=${l.expires}&signature=${l.signature}`).expect(200);
    });

    it('stops working once it says it has', async () => {
      const d = await settled('expiry');
      const l = await receiptLink(d.brand, d.escrowId);

      const past = Math.floor(Date.now() / 1000) - 60;
      const res = await http.get(`${l.path}?expires=${past}&signature=${l.signature}`);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/expired/i);
    });
  });

  describe('an agreement', () => {
    it('will not read another creator’s terms by swapping the creator in the URL', async () => {
      const brand = await register('sl-ag-brand@instilify.com', 'BRAND');
      const campaign = await http.post('/campaigns').set(auth(brand))
        .send({
          title: 'SL agreement', description: 'x', budgetTotal: 5_000_000,
          maxCreators: 2, status: 'ACTIVE',
        }).expect(201);
      const campaignId = campaign.body.id as string;

      const seated: string[] = [];
      for (const who of ['one', 'two']) {
        const token = await register(`sl-ag-${who}@instilify.com`, 'CREATOR');
        const creatorId = await idOf(token);
        await http.post(`/campaigns/${campaignId}/invite`).set(auth(brand))
          .send({ creatorId, message: 'Two reels for our launch, please.', amount: AGREED }).expect(201);
        const offerId = await pendingOfferId(http, token, campaignId);
        await http.post(`/offers/${offerId}/accept`).set(auth(token)).expect(201);
        seated.push(creatorId);
      }

      const link = await http.get(`/campaigns/${campaignId}/agreement?creator=${seated[0]}`)
        .set(auth(brand)).expect(200);
      const l = partsOf(link.body.url as string);
      expect(l.creator).toBe(seated[0]);

      // The link works for the creator it names...
      await http.get(`${l.path}?creator=${seated[0]}&expires=${l.expires}&signature=${l.signature}`)
        .expect(200);

      // ...and the same signature must not carry over to the other one.
      await http.get(`${l.path}?creator=${seated[1]}&expires=${l.expires}&signature=${l.signature}`)
        .expect(404);
    });

    it('is not minted for someone outside the deal', async () => {
      const d = await settled('ag-outsider');
      const outsider = await register('sl-ag-outsider@instilify.com', 'BRAND');

      await http.get(`/campaigns/${d.campaignId}/agreement?creator=${d.creatorId}`)
        .set(auth(outsider)).expect(404);
      await http.get(`/wallet/escrow/${d.escrowId}/receipt`).set(auth(outsider)).expect(404);
    });
  });
});
