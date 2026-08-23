import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * The two account actions an access token alone should not be enough for.
 *
 * ── Why these two ──────────────────────────────────────────────────────
 *
 * An access token lives for fifteen minutes and cannot be revoked inside that
 * window. Most requests are not worth re-asking for. These are: the export is
 * every piece of someone's personal data in a single response, and deletion is
 * the one action in the product with no undo.
 *
 * The asymmetry these tests close is that a proof was already required to turn
 * the second factor *off*, while deleting the entire account — a strictly worse
 * outcome for the person it happens to — needed only the token.
 */
describe('account step-up (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
  });

  afterAll(async () => await closeE2E(app));
  beforeEach(async () => await resetDb(app));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  const register = async (email: string) => {
    const res = await http.post('/auth/register')
      .send({ name: 'a', email, password: 'password123', role: 'CREATOR' }).expect(201);
    return res.body.accessToken as string;
  };

  const proofFor = async (token: string, action: string) => {
    const res = await http.post('/auth/step-up').set(auth(token))
      .send({ action, password: 'password123' }).expect(200);
    return res.body.stepUpToken as string;
  };

  describe('exporting everything held about you', () => {
    it('refuses a request carrying no proof', async () => {
      const token = await register('su-export-bare@instilify.com');
      await http.post('/account/export').set(auth(token)).send({}).expect(400);
    });

    it('refuses a proof that was never issued', async () => {
      const token = await register('su-export-forged@instilify.com');
      await http.post('/account/export').set(auth(token))
        .send({ stepUpToken: 'not-a-real-proof' }).expect(401);
    });

    it('answers with a valid proof', async () => {
      const token = await register('su-export-ok@instilify.com');
      const res = await http.post('/account/export').set(auth(token))
        .send({ stepUpToken: await proofFor(token, 'EXPORT_DATA') }).expect(200);

      expect(res.body.profile.email).toBe('su-export-ok@instilify.com');
      // The export is the one bulk egress of a user's own rows, so the thing
      // most worth asserting is what is *not* in it.
      expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    });

    /**
     * A proof is bound to one action, so one obtained for a harmless purpose
     * cannot be spent on a dangerous one.
     */
    it('refuses a proof minted for a different action', async () => {
      const token = await register('su-export-crossed@instilify.com');
      await http.post('/account/export').set(auth(token))
        .send({ stepUpToken: await proofFor(token, 'DISABLE_TWO_FACTOR') }).expect(401);
    });

    /** Spent on use, so a proof left on a screen is not standing authority. */
    it('refuses the same proof twice', async () => {
      const token = await register('su-export-replay@instilify.com');
      const proof = await proofFor(token, 'EXPORT_DATA');

      await http.post('/account/export').set(auth(token)).send({ stepUpToken: proof }).expect(200);
      await http.post('/account/export').set(auth(token)).send({ stepUpToken: proof }).expect(401);
    });
  });

  describe('deleting your account', () => {
    it('refuses a request carrying no proof', async () => {
      const token = await register('su-del-bare@instilify.com');
      await http.delete('/account').set(auth(token)).send({}).expect(400);

      // The account must still be usable: a refused deletion that half-happened
      // would be worse than one that never started.
      await http.get('/users/me').set(auth(token)).expect(200);
    });

    it('refuses a proof minted for a different action', async () => {
      const token = await register('su-del-crossed@instilify.com');
      await http.delete('/account').set(auth(token))
        .send({ stepUpToken: await proofFor(token, 'EXPORT_DATA') }).expect(401);

      await http.get('/users/me').set(auth(token)).expect(200);
    });

    it("refuses another user's proof", async () => {
      const victim = await register('su-del-victim@instilify.com');
      const attacker = await register('su-del-attacker@instilify.com');

      // The attacker holds the victim's access token but can only mint a proof
      // for themselves, because minting needs the password.
      await http.delete('/account').set(auth(victim))
        .send({ stepUpToken: await proofFor(attacker, 'DELETE_ACCOUNT') }).expect(401);

      await http.get('/users/me').set(auth(victim)).expect(200);
    });

    it('deletes with a valid proof', async () => {
      const token = await register('su-del-ok@instilify.com');
      await http.delete('/account').set(auth(token))
        .send({ stepUpToken: await proofFor(token, 'DELETE_ACCOUNT') }).expect(200);

      // Tombstoned accounts have their sessions severed, which the JWT strategy
      // enforces on the next request.
      await http.get('/users/me').set(auth(token)).expect(401);
    });
  });
});
