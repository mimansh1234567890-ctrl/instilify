import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * The agency views, which used to be entirely invented.
 *
 * Every method of AgencyService returned hardcoded data — ₹14,50,000 of spend,
 * campaigns for Nike India and L'Oréal Paris, three creators who do not exist,
 * ₹28,40,000 of invoices — and ignored the user it was given, so every agency
 * saw the same figures. The four screens rendering them were not gated, so this
 * reached people as their own business.
 *
 * These tests are therefore mostly about absence: a new organisation must see
 * zeros, and no name from that fixture may ever appear again.
 */
describe('agency (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
  });

  afterAll(async () => await closeE2E(app));
  beforeEach(async () => await resetDb(app));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  const register = async (email: string, role: 'BRAND' | 'CREATOR' = 'BRAND') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role }).expect(201);
    const token = res.body.accessToken as string;
    const me = await http.get('/users/me').set(auth(token)).expect(200);
    return { token, id: me.body.id as string, email };
  };

  /** An owner whose token reflects the organisation they just created. */
  const withOrg = async (email: string) => {
    const owner = await register(email);
    await http.post('/organizations').set(auth(owner.token)).send({ name: 'Bright' }).expect(201);
    const again = await http.post('/auth/login')
      .send({ email, password: 'password123' }).expect(200);
    return { ...owner, token: again.body.accessToken as string };
  };

  it('refuses every view to somebody with no organisation', async () => {
    const lone = await register('ag-noorg@instilify.com');
    for (const path of ['/agency/dashboard', '/agency/clients', '/agency/roster', '/agency/billing']) {
      await http.get(path).set(auth(lone.token)).expect(400);
    }
  });

  /**
   * The heart of it. A new agency has done nothing, and the only truthful
   * answer is zero — not a plausible-looking figure.
   */
  it('shows a new organisation zeros and empty lists', async () => {
    const owner = await withOrg('ag-empty@instilify.com');

    const dash = await http.get('/agency/dashboard').set(auth(owner.token)).expect(200);
    expect(dash.body.overview).toMatchObject({
      budgetCommitted: '0',
      budgetSpent: '0',
      campaignsTotal: 0,
      campaignsLive: 0,
      rosterSize: 0,
      deliverablesAwaitingReview: 0,
    });

    for (const path of ['/agency/clients', '/agency/roster']) {
      const res = await http.get(path).set(auth(owner.token)).expect(200);
      expect(res.body).toEqual([]);
    }

    const billing = await http.get('/agency/billing').set(auth(owner.token)).expect(200);
    expect(billing.body).toMatchObject({ totalBilled: '0', outstandingReceivable: '0', invoices: [] });
  });

  /**
   * A regression guard rather than a behaviour test.
   *
   * These strings were shipped to users as their own data. If any of them
   * reappears — a reverted file, a copied fixture, a seed leaking into a
   * response — this fails and names it.
   */
  it('never returns the fabricated fixture again', async () => {
    const owner = await withOrg('ag-nofixture@instilify.com');

    const responses = await Promise.all(
      ['/agency/dashboard', '/agency/clients', '/agency/roster', '/agency/billing'].map((p) =>
        http.get(p).set(auth(owner.token)).expect(200),
      ),
    );
    const body = JSON.stringify(responses.map((r) => r.body));

    for (const invented of [
      'Nike India', "L'Oréal", 'Zomato', 'Arjun Fitness', 'Neha Beauty', 'Techie Raj',
      '₹14,50,000', '₹28,40,000', '₹3,25,000', 'INV-001', 'rosterUtilization',
    ]) {
      expect(body).not.toContain(invented);
    }
  });

  /**
   * Two campaigns, because one does not exercise addition.
   *
   * The totals are summed by the database now rather than by a loop over every
   * campaign the organisation has ever run. A single-campaign test passes
   * against an aggregate that returns the first row, or the last, or ignores
   * the filter — so the arithmetic has to be visible in the assertion.
   */
  it('adds the budgets up across campaigns, and counts them', async () => {
    const owner = await withOrg('ag-sum@instilify.com');

    for (const [title, budget] of [['First', 300000], ['Second', 250000]] as const) {
      await http.post('/campaigns').set(auth(owner.token))
        .send({ title, description: 'x', budgetTotal: budget, maxCreators: 1, status: 'ACTIVE' })
        .expect(201);
    }

    const dash = await http.get('/agency/dashboard').set(auth(owner.token)).expect(200);
    expect(dash.body.overview.budgetCommitted).toBe('550000');
    expect(dash.body.overview.campaignsTotal).toBe(2);
    expect(dash.body.overview.campaignsLive).toBe(2);
    // Nothing has been spent, and an empty sum must read as zero rather than
    // null crossing the wire.
    expect(dash.body.overview.budgetSpent).toBe('0');
  });

  it('counts a real campaign and its brand, and nobody else', async () => {
    const owner = await withOrg('ag-real@instilify.com');
    const outsider = await withOrg('ag-outsider@instilify.com');

    const campaign = await http.post('/campaigns').set(auth(owner.token))
      .send({
        title: 'Monsoon launch',
        description: 'A real campaign for a real test',
        budgetTotal: 500000,
        maxCreators: 2,
        status: 'ACTIVE',
      });

    // Asserted rather than assumed: if this did not create a campaign, every
    // count below would silently pass against zero.
    expect(campaign.status).toBe(201);

    const dash = await http.get('/agency/dashboard').set(auth(owner.token)).expect(200);
    expect(dash.body.overview.campaignsTotal).toBe(1);
    expect(dash.body.overview.budgetCommitted).toBe('500000');

    const clients = await http.get('/agency/clients').set(auth(owner.token)).expect(200);
    expect(clients.body).toHaveLength(1);
    expect(clients.body[0].budgetCommitted).toBe('500000');

    // Another agency's totals must not move. This is the property the old code
    // could not have: it returned the same numbers to everyone.
    const theirs = await http.get('/agency/dashboard').set(auth(outsider.token)).expect(200);
    expect(theirs.body.overview.campaignsTotal).toBe(0);
    expect(theirs.body.overview.budgetCommitted).toBe('0');
  });
});
