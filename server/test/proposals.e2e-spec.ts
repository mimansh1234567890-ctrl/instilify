import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, mockProvider, resetDb } from './app.e2e';
import { pendingOfferId } from './fixtures';

/**
 * `/proposals`, which used to be a hardcoded empty list.
 *
 * The whole module was a controller returning `{ proposals: [] }` while telling
 * Swagger it "returns active, sent, and received pitches". The screen reading
 * it falls back to three invented deals whenever the list is empty — which was
 * always — so an empty answer here put fabricated deals in front of a user.
 *
 * There is one negotiation object in this product and it is `Offer`. This is
 * the same data under the name the screen uses, so the tests that matter are
 * about scope: a negotiation is between two parties and nobody else.
 */
describe('proposals (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  const AGREED = 600_000;
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    assertTestDatabase();
    app = await bootE2E();
    http = request(app.getHttpServer());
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

  const idOf = async (t: string) =>
    (await http.get('/users/me').set(auth(t)).expect(200)).body.id as string;

  /** A brand, a creator, and one pending offer between them. */
  async function negotiation(suffix: string, amount = AGREED) {
    const brand = await register(`pr-b-${suffix}@instilify.com`, 'BRAND');
    const creator = await register(`pr-c-${suffix}@instilify.com`, 'CREATOR');
    const creatorId = await idOf(creator);

    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({
        title: `PR ${suffix}`, description: 'x', budgetTotal: 5_000_000,
        maxCreators: 2, status: 'ACTIVE',
      }).expect(201);
    const campaignId = campaign.body.id as string;

    await http.post(`/campaigns/${campaignId}/invite`).set(auth(brand))
      .send({ creatorId, message: 'Two reels for our launch, please.', amount }).expect(201);
    const offerId = await pendingOfferId(http, creator, campaignId);

    return { brand, creator, creatorId, campaignId, offerId, title: `PR ${suffix}` };
  }

  const list = async (token: string, qs = '') =>
    (await http.get(`/proposals${qs}`).set(auth(token)).expect(200)).body;

  it('needs a session', async () => {
    await http.get('/proposals').expect(401);
  });

  it('shows both sides of the table their own negotiation', async () => {
    const n = await negotiation('both');

    for (const token of [n.creator, n.brand]) {
      const body = await list(token);
      expect(body.proposals).toHaveLength(1);
      expect(body.proposals[0].id).toBe(n.offerId);
      expect(body.proposals[0].campaign).toBe(n.title);
    }
  });

  it('never shows one account another account’s negotiation', async () => {
    // The whole point of the scope. Built as two complete deals so the
    // outsider is a real user with offers of their own, not an empty account
    // that would pass this whether or not anything were scoped.
    const mine = await negotiation('mine');
    const theirs = await negotiation('theirs');

    const seen = await list(mine.creator);
    expect(seen.proposals.map((p: { id: string }) => p.id)).toEqual([mine.offerId]);
    expect(seen.proposals.map((p: { id: string }) => p.id)).not.toContain(theirs.offerId);
  });

  it('says which side proposed it, so the screen offers the right action', async () => {
    // The brand invited, so the brand proposed. A creator may accept or reject
    // that; only the brand may withdraw it. Without this the screen has to
    // offer every action to both and let the server's refusals teach the user.
    const n = await negotiation('whose');

    expect((await list(n.brand)).proposals[0].mine).toBe(true);
    expect((await list(n.creator)).proposals[0].mine).toBe(false);
  });

  it('says the status in the words the screen renders', async () => {
    const n = await negotiation('status');

    expect((await list(n.creator)).proposals[0].status).toBe('sent');

    await http.post(`/offers/${n.offerId}/accept`).set(auth(n.creator)).expect(201);
    expect((await list(n.creator)).proposals[0].status).toBe('accepted');
  });

  it('carries the currency on the amount', async () => {
    // The screen prints this string as it is. A bare number leaves the reader
    // deciding between rupees and paise.
    const n = await negotiation('amount', 600_000);

    expect((await list(n.creator)).proposals[0].amount).toBe('₹6,000');
  });

  it('pages with a cursor and stops', async () => {
    const n = await negotiation('paging');
    // Countering supersedes the first offer and creates a second, so this
    // account legitimately has two.
    const inbox = await http.get('/campaigns/applications/mine').set(auth(n.creator)).expect(200);
    const applicationId = (inbox.body as { id: string }[])[0].id;
    await http.post(`/applications/${applicationId}/offers`).set(auth(n.creator))
      .send({ amount: 750_000, message: 'Reels take longer than posts.' }).expect(201);

    const first = await list(n.creator, '?take=1');
    expect(first.proposals).toHaveLength(1);
    expect(first.nextCursor).not.toBeNull();

    const second = await list(n.creator, `?take=1&cursor=${first.nextCursor}`);
    expect(second.proposals).toHaveLength(1);
    expect(second.proposals[0].id).not.toBe(first.proposals[0].id);
    expect(second.nextCursor).toBeNull();
  });
});
