import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

/**
 * A creator's standing prices.
 *
 * `/profile/rate-card` returned a hardcoded `{ rateCard: [] }`, so the screen
 * was empty for everyone and read as a feature that did not exist. The prices
 * were already in the database the whole time: discover filters on
 * `ratePerPost`, the public creator card prints "From ₹X / post", and the
 * profile honours a `showRates` privacy setting. Three of the four columns
 * were simply not reachable — only `ratePerPost` was in the editable
 * allowlist, so a creator could price a post and not a reel, story or video.
 *
 * Two details are asserted because both were wrong in the version this
 * replaces: the response key is `rates`, which is what the client has always
 * read (`setRates(res.rates || [])`), and an unpriced format is left out
 * rather than published as ₹0 — advertising free work nobody offered.
 */
describe('rate card (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    assertTestDatabase();
    app = await bootE2E();
    http = request(app.getHttpServer());
  });
  afterAll(async () => closeE2E(app));
  beforeEach(async () => resetDb(app));

  const creator = async (email: string) => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role: 'CREATOR' }).expect(201);
    return res.body.accessToken as string;
  };

  const setRates = (token: string, rates: Record<string, number>) =>
    http.put('/users/me/creator-profile').set(auth(token)).send(rates);

  const rateCard = (token: string) =>
    http.get('/profile/rate-card').set(auth(token)).expect(200);

  it('is empty for a creator who has priced nothing', async () => {
    const token = await creator('rc-empty@instilify.com');
    expect((await rateCard(token)).body).toEqual({ rates: [] });
  });

  it('returns every format the creator has priced, in paise', async () => {
    const token = await creator('rc-set@instilify.com');
    await setRates(token, { ratePerPost: 500_000, ratePerReel: 750_000, ratePerStory: 150_000 }).expect(200);

    const { rates } = (await rateCard(token)).body as {
      rates: { kind: string; amountMinor: string; currency: string }[];
    };

    expect(rates.map((r) => r.kind)).toEqual(['post', 'reel', 'story']);
    expect(rates.find((r) => r.kind === 'post')!.amountMinor).toBe('500000');
    expect(rates.find((r) => r.kind === 'reel')!.amountMinor).toBe('750000');
    expect(rates.find((r) => r.kind === 'story')!.amountMinor).toBe('150000');
    expect(rates.every((r) => r.currency === 'INR')).toBe(true);

    // Never priced, so never advertised.
    expect(rates.some((r) => r.kind === 'video')).toBe(false);
  });

  it('leaves out a format priced at zero rather than offering it free', async () => {
    const token = await creator('rc-zero@instilify.com');
    await setRates(token, { ratePerPost: 500_000, ratePerVideo: 0 }).expect(200);

    const { rates } = (await rateCard(token)).body as { rates: { kind: string }[] };
    expect(rates.map((r) => r.kind)).toEqual(['post']);
  });

  it('rejects a negative price', async () => {
    const token = await creator('rc-negative@instilify.com');
    await setRates(token, { ratePerReel: -1 }).expect(400);
  });

  it('shows each creator only their own prices', async () => {
    const a = await creator('rc-a@instilify.com');
    const b = await creator('rc-b@instilify.com');
    await setRates(a, { ratePerPost: 500_000 }).expect(200);

    expect((await rateCard(a)).body.rates).toHaveLength(1);
    // B priced nothing. If the endpoint ever stopped scoping to the caller,
    // this is where A's price would show up in B's card.
    expect((await rateCard(b)).body.rates).toEqual([]);
  });
});
