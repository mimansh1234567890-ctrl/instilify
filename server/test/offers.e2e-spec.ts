import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, mockProvider, resetDb } from './app.e2e';
import { pendingOfferId } from './fixtures';

/**
 * Offers, over the real routes.
 *
 * The offer is where a price stops being a suggestion. Accepting one writes
 * `agreedAmount` onto the application and claims a place on the campaign, and
 * funding an escrow then requires exactly that amount — so an offer that can be
 * accepted twice, accepted by the wrong person, or accepted past a campaign's
 * last place is a money defect, not a workflow one.
 *
 * The service is written carefully: the status change is a compare-and-swap
 * conditional on PENDING, the place is claimed conditionally on
 * `acceptedCount < maxCreators`, and both sit inside one transaction. None of
 * it had a test. This file exists because "written carefully" and "proven" are
 * different claims, and only the second one survives a refactor.
 */
describe('offers, over the real routes (e2e)', () => {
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

  /** The application a creator holds on a campaign, with its live offer. */
  const applicationOn = async (token: string, campaignId: string) => {
    const inbox = await http.get('/campaigns/applications/mine').set(auth(token)).expect(200);
    const rows = inbox.body as { id: string; campaign?: { id?: string } }[];
    const mine = rows.find((r) => r.campaign?.id === campaignId);
    if (!mine) throw new Error(`No application on ${campaignId} for this creator`);
    return mine.id;
  };

  /**
   * A campaign with `places` places and one invited creator per suffix given.
   * Inviting creates the application and the brand's opening offer in one step,
   * which is the only way an offer exists without a creator having applied.
   */
  async function table(suffix: string, creators: string[], places = 1) {
    const brand = await register(`of-b-${suffix}@instilify.com`, 'BRAND');
    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({
        title: `OF ${suffix}`, description: 'x', budgetTotal: 5_000_000,
        maxCreators: places, status: 'ACTIVE',
      }).expect(201);
    const campaignId = campaign.body.id as string;

    const invited = [];
    for (const c of creators) {
      const token = await register(`of-c-${suffix}-${c}@instilify.com`, 'CREATOR');
      const creatorId = await idOf(token);
      await http.post(`/campaigns/${campaignId}/invite`).set(auth(brand))
        .send({ creatorId, message: 'Two reels for our launch, please.', amount: AGREED }).expect(201);
      invited.push({ token, creatorId, offerId: await pendingOfferId(http, token, campaignId) });
    }
    return { brand, campaignId, invited };
  }

  const applicationState = async (campaignId: string, creatorId: string) =>
    prisma.campaignApplication.findFirst({
      where: { campaignId, creatorId },
      select: { status: true, agreedAmount: true },
    });

  describe('who may touch an offer', () => {
    it('does not admit an offer exists to someone outside the deal', async () => {
      const t = await table('outsider', ['a']);
      const stranger = await register('of-stranger@instilify.com', 'CREATOR');

      // 404 rather than 403: a non-party is not told there is something here.
      await http.post(`/offers/${t.invited[0].offerId}/accept`).set(auth(stranger)).expect(404);

      const state = await applicationState(t.campaignId, t.invited[0].creatorId);
      expect(state?.status).not.toBe('ACCEPTED');
      expect(state?.agreedAmount).toBeNull();
    });

    it('will not let the side that proposed a price also accept it', async () => {
      const t = await table('self-accept', ['a']);

      const res = await http.post(`/offers/${t.invited[0].offerId}/accept`).set(auth(t.brand));
      expect(res.status).toBe(400);

      const state = await applicationState(t.campaignId, t.invited[0].creatorId);
      expect(state?.agreedAmount).toBeNull();
    });
  });

  describe('accepting', () => {
    it('agrees the price and lets the creator in, in one step', async () => {
      const t = await table('accept', ['a']);
      const { offerId, creatorId } = t.invited[0];

      await http.post(`/offers/${offerId}/accept`).set(auth(t.invited[0].token)).expect(201);

      /*
       * Both halves matter. Writing only `agreedAmount` was the original bug:
       * funding requires an ACCEPTED application, so a price both sides had
       * agreed still returned 400 until someone tapped Accept somewhere else.
       */
      const state = await applicationState(t.campaignId, creatorId);
      expect(state?.status).toBe('ACCEPTED');
      expect(state?.agreedAmount).toBe(BigInt(AGREED));

      const campaign = await prisma.campaign.findUnique({
        where: { id: t.campaignId }, select: { acceptedCount: true },
      });
      expect(campaign?.acceptedCount).toBe(1);
    });

    it('refuses an offer that has already been answered', async () => {
      const t = await table('twice', ['a']);
      const { offerId, token } = t.invited[0];

      await http.post(`/offers/${offerId}/accept`).set(auth(token)).expect(201);
      const again = await http.post(`/offers/${offerId}/accept`).set(auth(token));
      expect(again.status).toBe(400);

      // The place was claimed once, not once per request.
      const campaign = await prisma.campaign.findUnique({
        where: { id: t.campaignId }, select: { acceptedCount: true },
      });
      expect(campaign?.acceptedCount).toBe(1);
    });

    it('kills the old price when a counter is made', async () => {
      const t = await table('counter', ['a']);
      const { offerId, token } = t.invited[0];
      const applicationId = await applicationOn(token, t.campaignId);

      await http.post(`/applications/${applicationId}/offers`).set(auth(token))
        .send({ amount: 750_000, message: 'Reels take longer than posts.' }).expect(201);

      expect(
        (await prisma.offer.findUnique({ where: { id: offerId }, select: { status: true } }))?.status,
      ).toBe('COUNTERED');

      // The superseded price must not still be acceptable — otherwise both
      // sides can agree two different amounts for the same deal.
      const stale = await http.post(`/offers/${offerId}/accept`).set(auth(t.brand));
      expect(stale.status).toBe(400);
    });
  });

  describe('when two requests arrive together', () => {
    it('accepts one offer once, however many callers press at the same moment', async () => {
      /*
       * Four places, deliberately. With one place, this test passed even after
       * the status compare-and-swap was deleted — the places-left check was
       * quietly doing the work, and the test's name was a claim it could not
       * back. Room to seat everyone leaves the status guard as the only thing
       * standing between four presses and four acceptances.
       */
      const t = await table('race-same', ['a'], 4);
      const { offerId, token, creatorId } = t.invited[0];

      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          http.post(`/offers/${offerId}/accept`).set(auth(token)).then((r) => r.status)),
      );

      expect(results.filter((s) => s === 201)).toHaveLength(1);
      expect(await applicationState(t.campaignId, creatorId)).toMatchObject({
        status: 'ACCEPTED', agreedAmount: BigInt(AGREED),
      });
      const campaign = await prisma.campaign.findUnique({
        where: { id: t.campaignId }, select: { acceptedCount: true },
      });
      expect(campaign?.acceptedCount).toBe(1);
    });

    it('does not seat two creators in a campaign with one place', async () => {
      // The expensive failure: every seated creator is money the brand owes.
      const t = await table('race-place', ['a', 'b'], 1);

      const results = await Promise.all(
        t.invited.map((i) =>
          http.post(`/offers/${i.offerId}/accept`).set(auth(i.token)).then((r) => r.status)),
      );

      expect(results.filter((s) => s === 201)).toHaveLength(1);

      const campaign = await prisma.campaign.findUnique({
        where: { id: t.campaignId }, select: { acceptedCount: true, maxCreators: true },
      });
      expect(campaign!.acceptedCount).toBeLessThanOrEqual(campaign!.maxCreators);
      expect(campaign!.acceptedCount).toBe(1);

      const seated = await prisma.campaignApplication.count({
        where: { campaignId: t.campaignId, status: 'ACCEPTED' },
      });
      expect(seated).toBe(1);
    });
  });
});
