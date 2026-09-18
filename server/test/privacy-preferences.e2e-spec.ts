import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';
import { PrismaService } from '../src/common/prisma.service';

assertTestDatabase();

/**
 * Privacy settings that are actually honoured.
 *
 * ── What these tests are really guarding ───────────────────────────────
 *
 * The screen offering these held six switches in local component state. Nothing
 * was stored, so turning one off moved the switch and changed nothing — and it
 * reset on the next launch. A creator could believe their rate was hidden while
 * every brand could still read it.
 *
 * So the assertion that matters is never "the preference saved". It is that the
 * thing the preference describes actually stops happening, checked from the
 * outside by the party it is being kept from.
 */
describe('privacy preferences (e2e)', () => {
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
    // Registration returns tokens only, so the id comes from the account itself.
    const me = await http.get('/users/me').set(auth(token)).expect(200);
    return { token, id: me.body.id as string };
  };

  const setPrivacy = (token: string, patch: Record<string, boolean>) =>
    http.patch('/account/privacy').set(auth(token)).send(patch).expect(200);

  it('defaults to permissive for an account that has never chosen', async () => {
    const { token } = await register('pp-default@instilify.com');
    const res = await http.get('/account/privacy').set(auth(token)).expect(200);

    // Permissive by default, because that is how the product behaved before
    // these were storable. A migration that quietly hid existing creators would
    // cost them work they were already getting.
    //
    // `showEarnings` is the exception and starts off. The other four describe
    // figures a creator publishes about themselves; that one is what the
    // platform paid them, and the earnings leaderboard was printing it beside
    // their name with nothing to turn off. Defaulting it to true would have
    // been the same disclosure with a switch drawn next to it.
    expect(res.body).toEqual({
      discoverable: true,
      showAudienceSize: true,
      showRates: true,
      allowDirectMessages: true,
      showEarnings: false,
    });
  });

  it('applies only the keys sent, leaving the others alone', async () => {
    const { token } = await register('pp-partial@instilify.com');
    await setPrivacy(token, { showRates: false });
    const res = await setPrivacy(token, { discoverable: false });

    // An older client that does not know about a switch must not reset it by
    // omission.
    expect(res.body).toEqual({
      discoverable: false,
      showAudienceSize: true,
      showRates: false,
      allowDirectMessages: true,
      showEarnings: false,
    });
  });

  it('REFUSES A STRINGLY-TYPED SWITCH rather than reading "false" as true', async () => {
    const { token } = await register('pp-coercion@instilify.com');

    /*
     * The global pipe runs with implicit conversion, which coerces toward the
     * property's declared type — and `Boolean("false")` is `true`. So a client
     * sending the string `"false"` asked to be hidden from discovery, got a
     * 200, and stayed visible. HTML form values and several HTTP clients send
     * booleans as strings, so this is the ordinary shape of the mistake.
     *
     * Everything in this file is about a preference that is actually honoured.
     * A switch that silently records the opposite of what was asked is the
     * same failure as one that records nothing.
     */
    await http.patch('/account/privacy').set(auth(token)).send({ discoverable: 'false' }).expect(400);
    await http.patch('/account/privacy').set(auth(token)).send({ showRates: 'no' }).expect(400);

    // Unchanged by the refusal: a rejected request must not half-apply.
    const after = await http.get('/account/privacy').set(auth(token)).expect(200);
    expect(after.body.discoverable).toBe(true);
    expect(after.body.showRates).toBe(true);

    // And a real boolean still works.
    const applied = await setPrivacy(token, { discoverable: false });
    expect(applied.body.discoverable).toBe(false);
  });

  describe('what a stranger can see', () => {
    it('omits audience size when it is turned off', async () => {
      const creator = await register('pp-hide-audience@instilify.com');
      const brand = await register('pp-watcher-a@instilify.com', 'BRAND');

      const before = await http.get(`/users/${creator.id}`).set(auth(brand.token)).expect(200);
      expect(before.body.creatorProfile).toHaveProperty('totalFollowers');

      await setPrivacy(creator.token, { showAudienceSize: false });

      const after = await http.get(`/users/${creator.id}`).set(auth(brand.token)).expect(200);
      // Omitted rather than zeroed: a 0 would be a claim about the account, and
      // a client cannot tell that apart from a refusal to answer.
      expect(after.body.creatorProfile).not.toHaveProperty('totalFollowers');
      expect(after.body.creatorProfile).not.toHaveProperty('avgEngagement');
      // The rest of the profile is untouched.
      expect(after.body.creatorProfile).toHaveProperty('ratePerPost');
      expect(after.body.name).toBe(before.body.name);
    });

    it('omits the rate when it is turned off', async () => {
      const creator = await register('pp-hide-rate@instilify.com');
      const brand = await register('pp-watcher-b@instilify.com', 'BRAND');

      await setPrivacy(creator.token, { showRates: false });

      const res = await http.get(`/users/${creator.id}`).set(auth(brand.token)).expect(200);
      expect(res.body.creatorProfile).not.toHaveProperty('ratePerPost');
      expect(res.body.creatorProfile).toHaveProperty('totalFollowers');
    });
  });

  /**
   * The public card is the surface with no login at all, and it was the one
   * surface that read no privacy setting.
   *
   * `/users/:id` honours `showRates` and `showAudienceSize` with a documented
   * default. `/c/:handle` — openable by anyone who can guess a handle — read
   * neither, and printed the rate and the follower count straight into the
   * page. A creator could turn their rate off, watch it disappear from the app,
   * and leave it on the internet.
   */
  describe('the public card at /c/:handle', () => {
    const cardFor = async (token: string, id: string) => {
      const me = await http.get('/users/me').set(auth(token)).expect(200);
      const handle = me.body.handle as string;
      await prisma.creatorProfile.update({
        where: { userId: id },
        data: { ratePerPost: 4_242_00n, totalFollowers: 987_654 },
      });
      return { handle };
    };

    it('leaves the rate off the page when the creator turned rates off', async () => {
      const creator = await register('pp-card-rate@instilify.com');
      const { handle } = await cardFor(creator.token, creator.id);

      const before = await http.get(`/c/${handle}`).expect(200);
      expect(before.text).toContain('4,242');

      await setPrivacy(creator.token, { showRates: false });

      const after = await http.get(`/c/${handle}`).expect(200);
      expect(after.text).not.toContain('4,242');
      // The rest of the card still renders.
      expect(after.status).toBe(200);
    });

    it('leaves the audience off the page when the creator turned it off', async () => {
      const creator = await register('pp-card-audience@instilify.com');
      const { handle } = await cardFor(creator.token, creator.id);

      // Indian grouping, which is what the card uses: 9,87,654 and not 987,654.
      const before = await http.get(`/c/${handle}`).expect(200);
      expect(before.text).toContain('9,87,654');

      await setPrivacy(creator.token, { showAudienceSize: false });

      const after = await http.get(`/c/${handle}`).expect(200);
      expect(after.text).not.toContain('9,87,654');
    });
  });

  describe('appearing in creator search', () => {
    const found = (body: any, id: string) =>
      JSON.stringify(body).includes(id);

    it('drops a creator who has turned discoverability off', async () => {
      const creator = await register('pp-searchable@instilify.com');
      const brand = await register('pp-searcher@instilify.com', 'BRAND');

      const before = await http.get('/discover/creators').set(auth(brand.token)).expect(200);
      expect(found(before.body, creator.id)).toBe(true);

      await setPrivacy(creator.token, { discoverable: false });

      const after = await http.get('/discover/creators').set(auth(brand.token)).expect(200);
      expect(found(after.body, creator.id)).toBe(false);
    });

    /**
     * The composition bug this guards against: a text query already puts an OR
     * on the user filter, so adding the privacy check as a second OR would turn
     * "matches the search" into "matches the search or is discoverable" — which
     * returns everyone, including the people who opted out.
     */
    it('still drops them when a text query is also applied', async () => {
      const creator = await register('pp-query-hidden@instilify.com');
      const brand = await register('pp-query-searcher@instilify.com', 'BRAND');

      await setPrivacy(creator.token, { discoverable: false });

      /*
       * `q`, not `query`. This sent `?query=` — a parameter the controller has
       * never read — so the text query this test is named for was never
       * applied, and it passed because the creator was hidden for the *other*
       * reason. Whitelisting the search parameters turned the typo into a 400
       * and exposed it. With the real name, the composition is actually under
       * test: the name matches, and the creator must still be absent.
       */
      const res = await http.get('/discover/creators?q=pp-query-hidden')
        .set(auth(brand.token)).expect(200);
      expect(found(res.body, creator.id)).toBe(false);

      // And the query itself works, or the assertion above proves nothing.
      const visible = await register('pp-query-visible@instilify.com');
      const shown = await http.get('/discover/creators?q=pp-query-visible')
        .set(auth(brand.token)).expect(200);
      expect(found(shown.body, visible.id)).toBe(true);
    });
  });

  describe('who may open a conversation', () => {
    it('refuses a cold approach when direct messages are off', async () => {
      const creator = await register('pp-nodm@instilify.com');
      const brand = await register('pp-cold@instilify.com', 'BRAND');

      await setPrivacy(creator.token, { allowDirectMessages: false });

      await http.post('/chat/conversations').set(auth(brand.token))
        .send({ userId: creator.id }).expect(403);
    });

    it('allows it while the setting is on', async () => {
      const creator = await register('pp-dm-ok@instilify.com');
      const brand = await register('pp-warm@instilify.com', 'BRAND');

      await http.post('/chat/conversations').set(auth(brand.token))
        .send({ userId: creator.id }).expect(201);
    });

    /**
     * Turning the setting off must not strand a thread already under way —
     * possibly one with a live deal in it.
     */
    it('does not close a conversation that already exists', async () => {
      const creator = await register('pp-existing@instilify.com');
      const brand = await register('pp-existing-brand@instilify.com', 'BRAND');

      await http.post('/chat/conversations').set(auth(brand.token))
        .send({ userId: creator.id }).expect(201);

      await setPrivacy(creator.token, { allowDirectMessages: false });

      await http.post('/chat/conversations').set(auth(brand.token))
        .send({ userId: creator.id }).expect(201);
    });
  });

  /**
   * A filter is an oracle, and `showAudienceSize` did not cover it.
   *
   * `visibility.ts` omits the audience and rate fields from a search result when
   * the creator has turned them off, and its own comment scopes the two flags to
   * "what a row says once it does [appear]". Appearing is the other half.
   * `searchCreators` filters on `totalFollowers` and `ratePerPost` in the `where`
   * with no regard for either flag, so presence in a filtered result is itself an
   * answer: raise `minFollowers` until the creator disappears and you have read
   * the number they chose not to publish, to whatever precision you care to spend
   * requests on.
   *
   * The response body was always clean. That is what made this worth testing —
   * the leak is in which rows come back, not in what they contain.
   *
   * Hiding the flag itself is not the goal and is not achievable: a creator
   * absent from a filtered search and present in an unfiltered one has plainly
   * turned something off. The *value* is what has to stay private.
   */
  describe('a hidden number cannot be recovered by filtering for it', () => {
    const PROFILE = {
      niche: 'food',
      category: 'LIFESTYLE',
      totalFollowers: 500_000,
      ratePerPost: 250_000,
      platforms: ['INSTAGRAM'],
    };

    /** A creator whose figures are real, and who has hidden them. */
    async function hiddenCreator(email: string, hide: Record<string, boolean>) {
      const { token, id } = await register(email);
      await http.put('/users/me/creator-profile').set(auth(token)).send(PROFILE).expect(200);
      await setPrivacy(token, hide);
      return { token, id };
    }

    const search = async (brand: string, query: string) => {
      const res = await http.get(`/discover/creators?${query}`).set(auth(brand)).expect(200);
      const rows = (res.body.creators ?? res.body.data ?? res.body) as { user?: { id?: string } }[];
      return Array.isArray(rows) ? rows.map((r) => r.user?.id).filter(Boolean) : [];
    };

    it('does not answer an audience filter for a creator who hid their audience', async () => {
      const { id } = await hiddenCreator('pp-aud@instilify.com', { showAudienceSize: false });
      const { token: brand } = await register('pp-aud-brand@instilify.com', 'BRAND');

      // Unfiltered, they are discoverable and should be here.
      expect(await search(brand, 'page=1')).toContain(id);

      // The oracle: one of these two would have answered, and neither may.
      const below = await search(brand, 'minFollowers=400000');
      const above = await search(brand, 'minFollowers=600000');
      expect(below).not.toContain(id);
      expect(above).not.toContain(id);
    });

    it('does not answer a rate filter for a creator who hid their rates', async () => {
      const { id } = await hiddenCreator('pp-rate@instilify.com', { showRates: false });
      const { token: brand } = await register('pp-rate-brand@instilify.com', 'BRAND');

      expect(await search(brand, 'page=1')).toContain(id);

      const under = await search(brand, 'maxRate=300000');
      const over = await search(brand, 'maxRate=100000');
      expect(under).not.toContain(id);
      expect(over).not.toContain(id);
    });

    it('still answers for a creator who publishes the number', async () => {
      const { token, id } = await register('pp-open@instilify.com');
      await http.put('/users/me/creator-profile').set(auth(token)).send(PROFILE).expect(200);
      const { token: brand } = await register('pp-open-brand@instilify.com', 'BRAND');

      expect(await search(brand, 'minFollowers=400000')).toContain(id);
      expect(await search(brand, 'minFollowers=600000')).not.toContain(id);
      expect(await search(brand, 'maxRate=300000')).toContain(id);
    });
  });

});
