import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';
import { PrismaService } from '../src/common/prisma.service';

assertTestDatabase();

/**
 * The marketplace could only be asked about niche and reach.
 *
 * `CreatorProfile` has carried location, languages, a minimum budget, an
 * availability window, four separate rates and an earned completion rate since
 * the beginning. Discovery filtered on four of those columns and ignored the
 * rest, and three of them — languages, minimum budget, availability — were not
 * even in `EDITABLE_CREATOR_FIELDS`, so no creator could fill them in. A brand
 * searching for "Hindi creators free in November under ₹50,000" was searching
 * three empty columns.
 *
 * These prove the whole path: a creator sets the value, and a brand can find
 * them by it.
 */
describe('finding a creator by what they actually are (e2e)', () => {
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

  const register = async (email: string, role: 'CREATOR' | 'BRAND' = 'CREATOR') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role }).expect(201);
    const token = res.body.accessToken as string;
    const me = await http.get('/users/me').set(auth(token)).expect(200);
    return { token, id: me.body.id as string };
  };

  const creator = async (email: string, profile: Record<string, unknown>) => {
    const { token, id } = await register(email);
    await http.put('/users/me/creator-profile').set(auth(token)).send(profile).expect(200);
    return { token, id };
  };

  const found = async (brand: string, query: string) => {
    const res = await http.get(`/discover/creators?${query}`).set(auth(brand)).expect(200);
    const rows = (res.body.creators ?? res.body.data ?? res.body) as { user?: { id?: string } }[];
    return Array.isArray(rows) ? rows.map((r) => r.user?.id).filter(Boolean) : [];
  };

  const BASE = { niche: 'food', category: 'LIFESTYLE', platforms: ['INSTAGRAM'] };

  it('lets a creator set the three groups that were unreachable, and reads them back', async () => {
    const { token } = await register('cs-set@instilify.com');
    await http.put('/users/me/creator-profile').set(auth(token)).send({
      ...BASE,
      languages: ['Hindi', 'Marathi'],
      minimumBudget: 50_000,
      available: true,
      availableFrom: '2026-11-01T00:00:00.000Z',
      availableUntil: '2026-12-31T00:00:00.000Z',
    }).expect(200);

    const me = await http.get('/users/me').set(auth(token)).expect(200);
    const p = me.body.creatorProfile ?? me.body.profile ?? {};
    expect(p.languages).toEqual(['Hindi', 'Marathi']);
    expect(String(p.minimumBudget)).toBe('50000');
  });

  it('finds by language', async () => {
    const hindi = await creator('cs-hi@instilify.com', { ...BASE, languages: ['Hindi'] });
    const tamil = await creator('cs-ta@instilify.com', { ...BASE, languages: ['Tamil'] });
    const { token: brand } = await register('cs-lang-brand@instilify.com', 'BRAND');

    const hits = await found(brand, 'language=Hindi');
    expect(hits).toContain(hindi.id);
    expect(hits).not.toContain(tamil.id);
  });

  it('finds by city or country, either way round', async () => {
    const mumbai = await creator('cs-mum@instilify.com', { ...BASE, locationCity: 'Mumbai', locationCountry: 'India' });
    const berlin = await creator('cs-ber@instilify.com', { ...BASE, locationCity: 'Berlin', locationCountry: 'Germany' });
    const { token: brand } = await register('cs-loc-brand@instilify.com', 'BRAND');

    expect(await found(brand, 'location=mumbai')).toContain(mumbai.id);
    expect(await found(brand, 'location=mumbai')).not.toContain(berlin.id);
    // The country side of the same filter.
    expect(await found(brand, 'location=Germany')).toContain(berlin.id);
  });

  it('finds who will work for what the brand actually has', async () => {
    const cheap = await creator('cs-cheap@instilify.com', { ...BASE, minimumBudget: 20_000 });
    const dear = await creator('cs-dear@instilify.com', { ...BASE, minimumBudget: 500_000 });
    const { token: brand } = await register('cs-budget-brand@instilify.com', 'BRAND');

    const hits = await found(brand, 'budget=50000');
    expect(hits).toContain(cheap.id);
    expect(hits).not.toContain(dear.id);
  });

  it('respects an availability window, including its open ends', async () => {
    const november = await creator('cs-nov@instilify.com', {
      ...BASE, available: true,
      availableFrom: '2026-11-01T00:00:00.000Z', availableUntil: '2026-11-30T00:00:00.000Z',
    });
    const always = await creator('cs-always@instilify.com', { ...BASE, available: true });
    const busy = await creator('cs-busy@instilify.com', { ...BASE, available: false });
    const { token: brand } = await register('cs-avail-brand@instilify.com', 'BRAND');

    const inNovember = await found(brand, 'availableOn=2026-11-15T00:00:00.000Z');
    expect(inNovember).toContain(november.id);
    // No bounds set means no bound claimed, not "unavailable".
    expect(inNovember).toContain(always.id);
    expect(inNovember).not.toContain(busy.id);

    const inJanuary = await found(brand, 'availableOn=2027-01-15T00:00:00.000Z');
    expect(inJanuary).not.toContain(november.id);
    expect(inJanuary).toContain(always.id);
  });

  it('prices by the format the brand is actually buying', async () => {
    // Cheap on a post, expensive on a reel. The old filter saw only the post.
    const id = (await creator('cs-fmt@instilify.com', {
      ...BASE, ratePerPost: 10_000, ratePerReel: 900_000,
    })).id;
    const { token: brand } = await register('cs-fmt-brand@instilify.com', 'BRAND');

    expect(await found(brand, 'maxRate=50000')).toContain(id);
    expect(await found(brand, 'maxRate=50000&format=reel')).not.toContain(id);
    expect(await found(brand, 'maxRate=1000000&format=reel')).toContain(id);
  });

  it('finds people who finish, on a number nobody can set about themselves', async () => {
    const reliable = await creator('cs-good@instilify.com', BASE);
    const flaky = await creator('cs-flaky@instilify.com', BASE);
    // Earned, so it is written by the platform and not through the profile.
    await prisma.creatorProfile.update({ where: { userId: flaky.id }, data: { completionRate: 40 } });
    const { token: brand } = await register('cs-comp-brand@instilify.com', 'BRAND');

    const hits = await found(brand, 'minCompletionRate=80');
    expect(hits).toContain(reliable.id);
    expect(hits).not.toContain(flaky.id);
  });

  describe('the new filters obey the same privacy rule as the old ones', () => {
    it('does not answer a budget filter for a creator who hid their rates', async () => {
      const { token, id } = await creator('cs-hide-rate@instilify.com', { ...BASE, minimumBudget: 20_000 });
      await http.patch('/account/privacy').set(auth(token)).send({ showRates: false }).expect(200);
      const { token: brand } = await register('cs-hr-brand@instilify.com', 'BRAND');

      expect(await found(brand, 'page=1')).toContain(id);
      // Would otherwise have matched, and matching is the answer.
      expect(await found(brand, 'budget=50000')).not.toContain(id);
    });

    it('does not answer an engagement filter for a creator who hid their audience', async () => {
      const { token, id } = await creator('cs-hide-aud@instilify.com', { ...BASE, avgEngagement: 8 });
      await http.patch('/account/privacy').set(auth(token)).send({ showAudienceSize: false }).expect(200);
      const { token: brand } = await register('cs-ha-brand@instilify.com', 'BRAND');

      expect(await found(brand, 'page=1')).toContain(id);
      expect(await found(brand, 'minEngagement=5')).not.toContain(id);
    });
  });

  it('refuses a query it cannot read rather than guessing', async () => {
    const { token: brand } = await register('cs-bad-brand@instilify.com', 'BRAND');
    for (const q of ['page=-1', 'budget=abc', 'availableOn=garbage', 'format=billboard', 'minEngagement=200']) {
      const res = await http.get(`/discover/creators?${q}`).set(auth(brand));
      expect(res.status).toBe(400);
    }
  });
});
