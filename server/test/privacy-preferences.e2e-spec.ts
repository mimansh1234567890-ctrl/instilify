import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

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

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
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

      const res = await http.get('/discover/creators?query=pp-query-hidden')
        .set(auth(brand.token)).expect(200);
      expect(found(res.body, creator.id)).toBe(false);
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
});
