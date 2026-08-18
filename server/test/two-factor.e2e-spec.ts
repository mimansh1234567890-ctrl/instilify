import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');
import { NobleCryptoPlugin, ScureBase32Plugin, TOTP } from 'otplib';

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

const totp = new TOTP({ crypto: new NobleCryptoPlugin(), base32: new ScureBase32Plugin() });

/**
 * A code from the following time step.
 *
 * Enrolment consumes the current step and replay protection then refuses
 * anything at or before it, so a login moments later legitimately needs the
 * *next* code — which is what a real user reads off their phone after finishing
 * setup. Generating it directly beats sleeping thirty seconds, and unlike a
 * sleep it states the reason.
 *
 * `epoch` is **seconds**, not milliseconds. Passing `Date.now()` here produces
 * a code for a time roughly fifty thousand years away, which verifies against
 * nothing — that mistake is what made three of these tests look like a replay
 * bug in the server.
 */
const nextStepCode = (secret: string) =>
  totp.generate({ secret, epoch: Math.floor(Date.now() / 1000) + 30 });

/**
 * The whole point of a second factor is the journey, not the service. These
 * exercise it through the real endpoints: password, pending, code, session.
 */
describe('two-factor authentication (e2e)', () => {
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

  const register = async (email: string) => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role: 'CREATOR' })
      .expect(201);
    return res.body.accessToken as string;
  };

  /** Registers a user and takes them all the way through enrolment. */
  async function enrolled(email: string) {
    const token = await register(email);
    const start = await http.post('/auth/2fa/enroll').set(auth(token)).expect(200);
    const secret = start.body.secret as string;
    const confirm = await http.post('/auth/2fa/verify-enrollment').set(auth(token))
      .send({ code: await totp.generate({ secret }) }).expect(200);
    return { token, secret, recoveryCodes: confirm.body.recoveryCodes as string[], email };
  }

  describe('enrolment', () => {
    it('refuses to start without a session', async () => {
      expect((await http.post('/auth/2fa/enroll')).status).toBe(401);
    });

    it('returns a secret and provisioning URI, and does not enable anything yet', async () => {
      const token = await register('tfa-start@instilify.com');
      const res = await http.post('/auth/2fa/enroll').set(auth(token)).expect(200);

      expect(res.body.uri).toMatch(/^otpauth:\/\/totp\//);
      // Still off: enabling before proof would lock the user out of their own
      // login the moment they closed the screen.
      expect((await http.get('/auth/2fa').set(auth(token)).expect(200)).body.enabled).toBe(false);
    });

    it('refuses to enable on a wrong code', async () => {
      const token = await register('tfa-wrong@instilify.com');
      await http.post('/auth/2fa/enroll').set(auth(token)).expect(200);
      await http.post('/auth/2fa/verify-enrollment').set(auth(token)).send({ code: '000000' }).expect(401);
      expect((await http.get('/auth/2fa').set(auth(token)).expect(200)).body.enabled).toBe(false);
    });

    it('enables on a correct code and issues recovery codes once', async () => {
      const { token, recoveryCodes } = await enrolled('tfa-ok@instilify.com');
      expect(recoveryCodes).toHaveLength(10);

      const status = await http.get('/auth/2fa').set(auth(token)).expect(200);
      expect(status.body).toMatchObject({ enabled: true, recoveryCodesRemaining: 10 });
      // Status must never carry secret material of any kind.
      expect(JSON.stringify(status.body)).not.toContain('secretEnc');
      expect(JSON.stringify(status.body)).not.toContain(recoveryCodes[0]);
    });

    it('never stores the secret or the recovery codes in readable form', async () => {
      const { secret, recoveryCodes, email } = await enrolled('tfa-storage@instilify.com');
      const user = await prisma.user.findUnique({ where: { email } });
      const row = await prisma.twoFactor.findUnique({ where: { userId: user!.id } });

      expect(row!.secretEnc).not.toContain(secret);
      expect(row!.secretEnc).toMatch(/^v1:/);
      for (const code of recoveryCodes) {
        expect(row!.backupCodeHashes).not.toContain(code);
      }
    });
  });

  describe('signing in once it is on', () => {
    it('does not hand out a session for the password alone', async () => {
      const { email } = await enrolled('tfa-login@instilify.com');
      const res = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);

      expect(res.body.twoFactorRequired).toBe(true);
      expect(res.body.pendingToken).toEqual(expect.any(String));
      // The part that matters: nothing usable as a session came back.
      expect(res.body.accessToken).toBeUndefined();
      expect(res.body.refreshToken).toBeUndefined();
    });

    it('refuses to let the pending ticket act as a session', async () => {
      const { email } = await enrolled('tfa-pending-abuse@instilify.com');
      const res = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);
      // It is not a JWT and must open nothing.
      expect((await http.get('/auth/2fa').set(auth(res.body.pendingToken))).status).toBe(401);
    });

    it('issues a real session once the code is presented', async () => {
      const { secret, email } = await enrolled('tfa-complete@instilify.com');
      const pending = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);

      const done = await http.post('/auth/2fa/complete')
        .send({ pendingToken: pending.body.pendingToken, code: await nextStepCode(secret) })
        .expect(200);

      expect(done.body.accessToken).toEqual(expect.any(String));
      expect((await http.get('/auth/2fa').set(auth(done.body.accessToken))).status).toBe(200);
    });

    it('refuses a wrong code without spending the pending ticket', async () => {
      const { secret, email } = await enrolled('tfa-retry@instilify.com');
      const pending = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);

      await http.post('/auth/2fa/complete')
        .send({ pendingToken: pending.body.pendingToken, code: '000000' }).expect(401);

      // A mistyped digit should cost an attempt, not the whole sign-in.
      await http.post('/auth/2fa/complete')
        .send({ pendingToken: pending.body.pendingToken, code: await nextStepCode(secret) })
        .expect(200);
    });

    it('spends the pending ticket, so it cannot be replayed', async () => {
      const { secret, email } = await enrolled('tfa-replay@instilify.com');
      const pending = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);
      const code = await nextStepCode(secret);

      await http.post('/auth/2fa/complete').send({ pendingToken: pending.body.pendingToken, code }).expect(200);
      // Captured ticket, replayed: must not yield a second session.
      const replay = await http.post('/auth/2fa/complete')
        .send({ pendingToken: pending.body.pendingToken, code });
      expect(replay.status).toBe(401);
    });

    it('rejects a made-up pending ticket', async () => {
      await http.post('/auth/2fa/complete')
        .send({ pendingToken: 'not-a-real-ticket', code: '123456' }).expect(401);
    });
  });

  describe('recovery codes', () => {
    it('signs in with a recovery code', async () => {
      const { recoveryCodes, email } = await enrolled('tfa-recovery@instilify.com');
      const pending = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);

      const done = await http.post('/auth/2fa/complete')
        .send({ pendingToken: pending.body.pendingToken, recoveryCode: recoveryCodes[0] })
        .expect(200);
      expect(done.body.accessToken).toEqual(expect.any(String));
    });

    it('will not accept the same recovery code twice', async () => {
      const { token, recoveryCodes, email } = await enrolled('tfa-recovery-once@instilify.com');
      const first = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);
      await http.post('/auth/2fa/complete')
        .send({ pendingToken: first.body.pendingToken, recoveryCode: recoveryCodes[0] }).expect(200);

      const second = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);
      await http.post('/auth/2fa/complete')
        .send({ pendingToken: second.body.pendingToken, recoveryCode: recoveryCodes[0] }).expect(401);

      expect((await http.get('/auth/2fa').set(auth(token)).expect(200)).body.recoveryCodesRemaining).toBe(9);
    });
  });

  describe('cross-user safety', () => {
    it('gives one user no way to read or change another user’s two-factor state', async () => {
      const victim = await enrolled('tfa-victim@instilify.com');
      const attacker = await register('tfa-attacker@instilify.com');

      // Identity comes from the token, so the attacker only ever sees their own.
      const status = await http.get('/auth/2fa').set(auth(attacker)).expect(200);
      expect(status.body.enabled).toBe(false);

      // And enrolling as the attacker must not touch the victim's record.
      await http.post('/auth/2fa/enroll').set(auth(attacker)).expect(200);
      expect((await http.get('/auth/2fa').set(auth(victim.token)).expect(200)).body.enabled).toBe(true);
    });
  });
});
