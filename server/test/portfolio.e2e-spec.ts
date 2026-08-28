import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';
import { pendingOfferId } from './fixtures';

/**
 * A portfolio of work that was actually delivered.
 *
 * The schema settled this design before the endpoint existed:
 *
 *   "The portfolio is a view over this flag, never a separate table a creator
 *    can type into — work they did not do must not be claimable."
 *
 * So the interesting assertions here are the exclusions, not the inclusion.
 * A deliverable is an asset a brand paid for; the creator card's query — which
 * this endpoint reuses unchanged — requires an explicit opt-in, an approved
 * deliverable, and a campaign that has finished, precisely so that live
 * campaign material cannot be published from a creator's profile.
 *
 * `/profile/portfolio` returned a hardcoded `[]` before this, while the flag,
 * the index, the toggle route and the public card were all already in place.
 */
describe('portfolio (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    assertTestDatabase();
    app = await bootE2E();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
  });
  afterAll(async () => closeE2E(app));
  beforeEach(async () => resetDb(app));

  const register = async (email: string, role: 'BRAND' | 'CREATOR') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role }).expect(201);
    return res.body.accessToken as string;
  };

  /** An approved deliverable on a campaign, ready to be featured or not. */
  async function deliveredWork(suffix: string) {
    const brand = await register(`pf-b-${suffix}@instilify.com`, 'BRAND');
    const creator = await register(`pf-c-${suffix}@instilify.com`, 'CREATOR');
    const creatorId = (await http.get('/users/me').set(auth(creator)).expect(200)).body.id as string;

    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({ title: `PF ${suffix}`, description: 'x', budgetTotal: 1_000_000, maxCreators: 1, status: 'ACTIVE' })
      .expect(201);
    const campaignId = campaign.body.id as string;

    await http.post(`/campaigns/${campaignId}/invite`).set(auth(brand))
      .send({ creatorId, message: 'A reel for the launch, please.', amount: 600_000 }).expect(201);
    const offerId = await pendingOfferId(http, creator, campaignId);
    await http.post(`/offers/${offerId}/accept`).set(auth(creator)).expect(201);

    const ms = await http.post(`/campaigns/${campaignId}/milestones`).set(auth(brand))
      .send({ title: 'Launch reel', amount: 300_000, dueDate: '2026-12-31' }).expect(201);
    const milestoneId = ms.body.id as string;
    await http.post(`/milestones/${milestoneId}/assign`).set(auth(brand)).send({ creatorId }).expect(201);

    await http.post(`/milestones/${milestoneId}/start`).set(auth(creator)).expect(201);
    await http.post(`/milestones/${milestoneId}/submit`).set(auth(creator))
      .send({ deliverableUrl: 'https://cdn.example.com/reel.mp4' }).expect(201);
    await http.post(`/milestones/${milestoneId}/approve`).set(auth(brand)).expect(201);

    const deliverable = await prisma.milestoneDeliverable.findFirst({ where: { milestoneId } });
    return { brand, creator, creatorId, campaignId, milestoneId, deliverableId: deliverable!.id };
  }

  const feature = (token: string, deliverableId: string, featured: boolean) =>
    http.post(`/deliverables/${deliverableId}/featured`).set(auth(token)).send({ featured });

  const completeCampaign = (campaignId: string) =>
    prisma.campaign.update({ where: { id: campaignId }, data: { status: 'COMPLETED' } });

  const portfolio = async (token: string) =>
    (await http.get('/profile/portfolio').set(auth(token)).expect(200)).body.portfolio as {
      id: string; title: string; campaign: string | null; brand: string | null;
    }[];

  it('shows featured, approved work from a campaign that finished', async () => {
    const w = await deliveredWork('happy');
    await feature(w.creator, w.deliverableId, true).expect(201);
    await completeCampaign(w.campaignId);

    const items = await portfolio(w.creator);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Launch reel');
    expect(items[0].campaign).toBe('PF happy');
    expect(items[0].brand).toBe('pf-b-happy');
  });

  it('leaves out work the creator has not chosen to show', async () => {
    const w = await deliveredWork('unfeatured');
    await completeCampaign(w.campaignId);
    // Never featured: an approved deliverable is not a portfolio piece by default.
    expect(await portfolio(w.creator)).toEqual([]);
  });

  /**
   * The leak this design exists to prevent: a brand's material published from a
   * creator's profile while the campaign is still running.
   */
  it('leaves out featured work while the campaign is still live', async () => {
    const w = await deliveredWork('live');
    await feature(w.creator, w.deliverableId, true).expect(201);
    // Campaign deliberately left ACTIVE.
    expect(await portfolio(w.creator)).toEqual([]);
  });

  it('un-features on request, and the piece leaves the portfolio', async () => {
    const w = await deliveredWork('toggle');
    await feature(w.creator, w.deliverableId, true).expect(201);
    await completeCampaign(w.campaignId);
    expect(await portfolio(w.creator)).toHaveLength(1);

    await feature(w.creator, w.deliverableId, false).expect(201);
    expect(await portfolio(w.creator)).toEqual([]);
  });

  /*

   * The client gates the control on who submitted the work, which is a

   * convenience. This is the part that actually holds: the app now has a

   * button for featuring, and a button is a URL somebody else can also call.

   */

  it('will not let anyone but the creator who submitted it feature a piece', async () => {

    const w = await deliveredWork('not-yours');

    const stranger = await register('pf-stranger@instilify.com', 'CREATOR');


    // The brand paid for it and still does not get to put it on someone's

    // profile; another creator certainly does not.

    await feature(w.brand, w.deliverableId, true).expect(403);

    await feature(stranger, w.deliverableId, true).expect(403);


    const row = await prisma.milestoneDeliverable.findUnique({

      where: { id: w.deliverableId }, select: { featuredOnProfile: true },

    });

    expect(row?.featuredOnProfile).toBe(false);

  });


  it('answers with the flag it saved, so the screen does not have to guess', async () => {

    const w = await deliveredWork('echo');


    const on = await feature(w.creator, w.deliverableId, true).expect(201);

    expect(on.body.featuredOnProfile).toBe(true);


    const off = await feature(w.creator, w.deliverableId, false).expect(201);

    expect(off.body.featuredOnProfile).toBe(false);

  });


  it('never shows one creator another creator’s work', async () => {
    const w = await deliveredWork('isolation');
    await feature(w.creator, w.deliverableId, true).expect(201);
    await completeCampaign(w.campaignId);

    const stranger = await register('pf-stranger@instilify.com', 'CREATOR');
    expect(await portfolio(stranger)).toEqual([]);
    // And the owner still sees it, so this is scoping rather than emptiness.
    expect(await portfolio(w.creator)).toHaveLength(1);
  });
});
