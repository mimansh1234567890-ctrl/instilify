import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');
import { NobleCryptoPlugin, ScureBase32Plugin, TOTP } from 'otplib';

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

const totp = new TOTP({ crypto: new NobleCryptoPlugin(), base32: new ScureBase32Plugin() });
/** `epoch` is seconds; enrolment consumes the current step, so login needs the next. */
const nextStepCode = (secret: string) =>
  totp.generate({ secret, epoch: Math.floor(Date.now() / 1000) + 30 });

/**
 * Step-up exists because an access token lives fifteen minutes and cannot be
 * revoked inside that window. These prove the protection rather than exercise
 * it: every test is written as the attack it is supposed to stop.
 */
describe('step-up authentication (e2e)', () => {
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
    return res.body.accessToken as string;
  };

  /** A creator with two-factor on, which is the stronger step-up path. */
  async function withTwoFactor(email: string) {
    const token = await register(email);
    const start = await http.post('/auth/2fa/enroll').set(auth(token)).expect(200);
    const secret = start.body.secret as string;
    const done = await http.post('/auth/2fa/verify-enrollment').set(auth(token))
      .send({ code: await totp.generate({ secret }) }).expect(200);
    return { token, secret, recoveryCodes: done.body.recoveryCodes as string[] };
  }

  const stepUp = (token: string, body: Record<string, unknown>) =>
    http.post('/auth/step-up').set(auth(token)).send(body);

  describe('obtaining a proof', () => {
    it('issues one for a correct authenticator code', async () => {
      const me = await withTwoFactor('su-ok@instilify.com');
      const res = await stepUp(me.token, {
        action: 'DISABLE_TWO_FACTOR',
        code: await nextStepCode(me.secret),
      }).expect(200);

      expect(res.body.stepUpToken).toEqual(expect.any(String));
      expect(res.body.expiresAt).toEqual(expect.any(String));
      // Nothing about the factor may come back out.
      expect(JSON.stringify(res.body)).not.toContain(me.secret);
    });

    it('refuses a wrong code, and issues nothing', async () => {
      const me = await withTwoFactor('su-wrong@instilify.com');
      const res = await stepUp(me.token, { action: 'DISABLE_TWO_FACTOR', code: '000000' });
      expect(res.status).toBe(401);
      expect(res.body.stepUpToken).toBeUndefined();
    });

    it('will not accept a password from an account that has a second factor', async () => {
      const me = await withTwoFactor('su-pwbypass@instilify.com');
      // Otherwise the strongest protection on the account could be removed with
      // the weakest thing an attacker most likely already has.
      const res = await stepUp(me.token, {
        action: 'DISABLE_TWO_FACTOR',
        password: 'password123',
      });
      expect(res.status).toBe(401);
    });

    it('accepts the password when that is the only factor the user has', async () => {
      const token = await register('su-nopw2fa@instilify.com');
      await stepUp(token, { action: 'CHANGE_PAYOUT_ACCOUNT', password: 'password123' }).expect(200);
    });

    it('refuses a wrong password', async () => {
      const token = await register('su-badpw@instilify.com');
      await stepUp(token, { action: 'CHANGE_PAYOUT_ACCOUNT', password: 'nope' }).expect(401);
    });

    it('rejects an action outside the server-side set', async () => {
      const token = await register('su-badaction@instilify.com');
      await stepUp(token, { action: 'DELETE_EVERYTHING', password: 'password123' }).expect(400);
    });

    it('requires a session', async () => {
      expect((await http.post('/auth/step-up').send({ action: 'DISABLE_TWO_FACTOR' })).status).toBe(401);
    });
  });

  describe('a proof only authorises what it was issued for', () => {
    it('will not disable two-factor with a proof minted for the payout account', async () => {
      const me = await withTwoFactor('su-crossaction@instilify.com');
      const proof = await stepUp(me.token, {
        action: 'CHANGE_PAYOUT_ACCOUNT',
        code: await nextStepCode(me.secret),
      }).expect(200);

      // The user agreed to change a bank account, not to remove their second
      // factor. One decision must not carry the other.
      await http.post('/auth/2fa/disable').set(auth(me.token))
        .send({ stepUpToken: proof.body.stepUpToken }).expect(401);

      expect((await http.get('/auth/2fa').set(auth(me.token)).expect(200)).body.enabled).toBe(true);
    });

    it('will not let one user spend another user’s proof', async () => {
      const victim = await withTwoFactor('su-victim@instilify.com');
      const attacker = await register('su-attacker@instilify.com');

      const proof = await stepUp(victim.token, {
        action: 'DISABLE_TWO_FACTOR',
        code: await nextStepCode(victim.secret),
      }).expect(200);

      await http.post('/auth/2fa/disable').set(auth(attacker))
        .send({ stepUpToken: proof.body.stepUpToken }).expect(401);

      expect((await http.get('/auth/2fa').set(auth(victim.token)).expect(200)).body.enabled).toBe(true);
    });

    it('rejects a made-up proof', async () => {
      const me = await withTwoFactor('su-forged@instilify.com');
      await http.post('/auth/2fa/disable').set(auth(me.token))
        .send({ stepUpToken: 'not-a-real-proof' }).expect(401);
    });
  });

  describe('a proof is spent once', () => {
    it('cannot be replayed', async () => {
      const me = await withTwoFactor('su-replay@instilify.com');
      const proof = await stepUp(me.token, {
        action: 'DISABLE_TWO_FACTOR',
        code: await nextStepCode(me.secret),
      }).expect(200);

      await http.post('/auth/2fa/disable').set(auth(me.token))
        .send({ stepUpToken: proof.body.stepUpToken }).expect(200);
      await http.post('/auth/2fa/disable').set(auth(me.token))
        .send({ stepUpToken: proof.body.stepUpToken }).expect(401);
    });

    it('lets exactly one of two concurrent requests spend it', async () => {
      const me = await withTwoFactor('su-concurrent@instilify.com');
      const proof = await stepUp(me.token, {
        action: 'DISABLE_TWO_FACTOR',
        code: await nextStepCode(me.secret),
      }).expect(200);

      const results = await Promise.all([
        http.post('/auth/2fa/disable').set(auth(me.token)).send({ stepUpToken: proof.body.stepUpToken }),
        http.post('/auth/2fa/disable').set(auth(me.token)).send({ stepUpToken: proof.body.stepUpToken }),
      ]);
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    });
  });

  describe('disabling two-factor', () => {
    it('refuses on an access token alone', async () => {
      const me = await withTwoFactor('su-tokenonly@instilify.com');
      // The whole point: a stolen session is not enough.
      await http.post('/auth/2fa/disable').set(auth(me.token)).send({}).expect(400);
      expect((await http.get('/auth/2fa').set(auth(me.token)).expect(200)).body.enabled).toBe(true);
    });

    it('leaves nothing behind once it succeeds', async () => {
      const me = await withTwoFactor('su-clean@instilify.com');
      const proof = await stepUp(me.token, {
        action: 'DISABLE_TWO_FACTOR',
        code: await nextStepCode(me.secret),
      }).expect(200);

      await http.post('/auth/2fa/disable').set(auth(me.token))
        .send({ stepUpToken: proof.body.stepUpToken }).expect(200);

      const user = await prisma.user.findUnique({ where: { email: 'su-clean@instilify.com' } });
      // No dangling secret or spent recovery codes waiting to be re-enabled.
      expect(await prisma.twoFactor.findUnique({ where: { userId: user!.id } })).toBeNull();
      // And logging in no longer asks for a factor.
      const login = await http.post('/auth/login')
        .send({ email: 'su-clean@instilify.com', password: 'password123' }).expect(200);
      expect(login.body.accessToken).toEqual(expect.any(String));
    });
  });

  describe('changing where money goes', () => {
    it('refuses a payout-account change on a stolen access token alone', async () => {
      const token = await register('su-payout-steal@instilify.com');
      // This route overwrites wallet.payoutAccountId, so without step-up a
      // fifteen-minute token could redirect every future payout.
      const res = await http.post('/wallet/payout/account').set(auth(token))
        .send({ phone: '9999999999', vpa: 'attacker@upi' });
      expect(res.status).toBe(400);

      const user = await prisma.user.findUnique({ where: { email: 'su-payout-steal@instilify.com' } });
      const wallet = await prisma.wallet.findUnique({ where: { userId: user!.id } });
      expect(wallet?.payoutAccountId ?? null).toBeNull();
    });

    it('refuses a proof minted for a different action', async () => {
      const me = await withTwoFactor('su-payout-cross@instilify.com');
      const proof = await stepUp(me.token, {
        action: 'DISABLE_TWO_FACTOR',
        code: await nextStepCode(me.secret),
      }).expect(200);

      await http.post('/wallet/payout/account').set(auth(me.token))
        .send({ phone: '9999999999', vpa: 'attacker@upi', stepUpToken: proof.body.stepUpToken })
        .expect(401);
    });
  });

  describe('ordinary endpoints are unaffected', () => {
    it('still serves a low-risk read on the access token alone', async () => {
      const token = await register('su-lowrisk@instilify.com');
      await http.get('/wallet/balance').set(auth(token)).expect(200);
      // POST, because the route takes the refresh token in the body — a
      // credential in a query string ends up in access logs.
      await http.post('/auth/sessions').set(auth(token)).send({}).expect(200);
    });
  });
});
