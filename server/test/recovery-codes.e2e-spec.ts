import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');
import { NobleCryptoPlugin, ScureBase32Plugin, TOTP } from 'otplib';

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

const totp = new TOTP({ crypto: new NobleCryptoPlugin(), base32: new ScureBase32Plugin() });
/** `epoch` is seconds; enrolment consumes the current step, so the next is needed. */
const nextStepCode = (secret: string) =>
  totp.generate({ secret, epoch: Math.floor(Date.now() / 1000) + 30 });

/**
 * Recovery codes are a second factor in their own right: whoever can mint a set
 * can sign in without the authenticator indefinitely. These are written as the
 * attacks that matters — minting without proof, reusing a spent code, and
 * spending a code that should already be dead.
 */
describe('recovery code regeneration (e2e)', () => {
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

  async function enrolled(email: string) {
    const token = await register(email);
    const start = await http.post('/auth/2fa/enroll').set(auth(token)).expect(200);
    const secret = start.body.secret as string;
    const done = await http.post('/auth/2fa/verify-enrollment').set(auth(token))
      .send({ code: await totp.generate({ secret }) }).expect(200);
    return { token, secret, email, recoveryCodes: done.body.recoveryCodes as string[] };
  }

  /** A proof for regeneration, obtained the way the product requires. */
  const proofFor = async (me: { token: string; secret: string }, action = 'REGENERATE_RECOVERY_CODES') => {
    const res = await http.post('/auth/step-up').set(auth(me.token))
      .send({ action, code: await nextStepCode(me.secret) }).expect(200);
    return res.body.stepUpToken as string;
  };

  const regenerate = (token: string, stepUpToken: string) =>
    http.post('/auth/2fa/recovery-codes/regenerate').set(auth(token)).send({ stepUpToken });

  /** Signs in with a recovery code, which is the only way to prove one works. */
  const signInWithRecovery = async (email: string, recoveryCode: string) => {
    const pending = await http.post('/auth/login')
      .send({ email, password: 'password123' }).expect(200);
    return http.post('/auth/2fa/complete')
      .send({ pendingToken: pending.body.pendingToken, recoveryCode });
  };

  describe('regenerating', () => {
    it('issues a fresh set to an authenticated user with a valid proof', async () => {
      const me = await enrolled('rc-happy@instilify.com');
      const res = await regenerate(me.token, await proofFor(me)).expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.recoveryCodes).toHaveLength(10);
      expect(new Set(res.body.recoveryCodes).size).toBe(10);
      // Different from the enrolment set, or nothing was replaced.
      expect(res.body.recoveryCodes).not.toEqual(me.recoveryCodes);
    });

    it('returns nothing that could identify or reproduce a code', async () => {
      const me = await enrolled('rc-leak@instilify.com');
      const res = await regenerate(me.token, await proofFor(me)).expect(200);

      const body = JSON.stringify(res.body);
      expect(body).not.toContain(me.secret);
      expect(body).not.toMatch(/secretEnc|backupCodeHashes|tokenHash/);
      // No stored hash may come back out.
      expect(body).not.toMatch(/"[0-9a-f]{64}"/);
      expect(res.body.accessToken).toBeUndefined();
      expect(res.body.refreshToken).toBeUndefined();
    });

    it('stores only hashes', async () => {
      const me = await enrolled('rc-storage@instilify.com');
      const res = await regenerate(me.token, await proofFor(me)).expect(200);

      const user = await prisma.user.findUnique({ where: { email: 'rc-storage@instilify.com' } });
      const row = await prisma.twoFactor.findUnique({ where: { userId: user!.id } });
      for (const code of res.body.recoveryCodes) {
        expect(row!.backupCodeHashes).not.toContain(code);
      }
      expect(row!.backupCodeHashes).toHaveLength(10);
    });
  });

  describe('the old codes stop working', () => {
    it('rejects every previously issued code', async () => {
      const me = await enrolled('rc-old@instilify.com');
      await regenerate(me.token, await proofFor(me)).expect(200);

      // Each one individually, because a partial replacement would leave some
      // of a set the user may have already discarded still working.
      for (const old of me.recoveryCodes) {
        const res = await signInWithRecovery('rc-old@instilify.com', old);
        expect(res.status).toBe(401);
      }
    });

    it('accepts a newly issued code', async () => {
      const me = await enrolled('rc-new@instilify.com');
      const fresh = await regenerate(me.token, await proofFor(me)).expect(200);

      const res = await signInWithRecovery('rc-new@instilify.com', fresh.body.recoveryCodes[0]);
      expect(res.status).toBe(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
    });

    it('spends a new code exactly once', async () => {
      const me = await enrolled('rc-once@instilify.com');
      const fresh = await regenerate(me.token, await proofFor(me)).expect(200);
      const code = fresh.body.recoveryCodes[0];

      expect((await signInWithRecovery('rc-once@instilify.com', code)).status).toBe(200);
      expect((await signInWithRecovery('rc-once@instilify.com', code)).status).toBe(401);
    });
  });

  describe('the proof is what authorises it', () => {
    it('refuses without one', async () => {
      const me = await enrolled('rc-noproof@instilify.com');
      // A session alone must not mint standing bypass credentials.
      await http.post('/auth/2fa/recovery-codes/regenerate')
        .set(auth(me.token)).send({}).expect(400);

      // And the original codes must still be the live set.
      expect((await signInWithRecovery('rc-noproof@instilify.com', me.recoveryCodes[0])).status).toBe(200);
    });

    it('refuses a proof minted for a different action', async () => {
      const me = await enrolled('rc-wrongaction@instilify.com');
      const proof = await proofFor(me, 'DISABLE_TWO_FACTOR');
      await regenerate(me.token, proof).expect(401);
    });

    it('refuses another account’s proof', async () => {
      const victim = await enrolled('rc-victim@instilify.com');
      const attacker = await enrolled('rc-attacker@instilify.com');
      const victimProof = await proofFor(victim);

      await regenerate(attacker.token, victimProof).expect(401);
      // The victim's codes are untouched.
      expect((await signInWithRecovery('rc-victim@instilify.com', victim.recoveryCodes[0])).status).toBe(200);
    });

    it('refuses a replayed proof', async () => {
      const me = await enrolled('rc-replay@instilify.com');
      const proof = await proofFor(me);

      await regenerate(me.token, proof).expect(200);
      // A second set from one confirmation would mean the user agreed once and
      // authorised twice.
      await regenerate(me.token, proof).expect(401);
    });

    it('refuses a forged proof', async () => {
      const me = await enrolled('rc-forged@instilify.com');
      await regenerate(me.token, 'not-a-real-proof').expect(401);
    });

    it('will not accept a password when the account has a second factor', async () => {
      const me = await enrolled('rc-pwpolicy@instilify.com');
      // The policy that stops the strongest protection being removed with the
      // weakest credential must apply here too.
      await http.post('/auth/step-up').set(auth(me.token))
        .send({ action: 'REGENERATE_RECOVERY_CODES', password: 'password123' })
        .expect(401);
    });
  });

  describe('authorization', () => {
    it('refuses an anonymous caller', async () => {
      expect((await http.post('/auth/2fa/recovery-codes/regenerate').send({ stepUpToken: 'x' })).status).toBe(401);
    });

    it('regenerates only for the account the token belongs to', async () => {
      const a = await enrolled('rc-owner-a@instilify.com');
      const b = await enrolled('rc-owner-b@instilify.com');

      await regenerate(a.token, await proofFor(a)).expect(200);

      // B's codes are unaffected — identity comes from the JWT, never a body.
      expect((await signInWithRecovery('rc-owner-b@instilify.com', b.recoveryCodes[0])).status).toBe(200);
    });
  });
});
