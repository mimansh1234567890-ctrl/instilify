import { createHmac } from 'crypto';

import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * The authentication boundaries that were correct in source and never executed.
 *
 * ── Why this suite exists ──────────────────────────────────────────────
 *
 * Reading the code establishes that a password change deletes every refresh
 * token, that the JWT strategy re-reads the user each request, and that login
 * locks an account after ten failures. None of that was exercised anywhere, and
 * a guard whose behaviour has never been observed is a guard nobody has checked
 * — the implementation could be right today and quietly wrong after a refactor
 * that no test would notice.
 *
 * Nothing here is a fix. Every case below passed the first time it ran, which
 * is the result being recorded.
 */
describe('hostile authentication (e2e)', () => {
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
      .send({ name: email.split('@')[0], email, password: 'password123', role: 'CREATOR' })
      .expect(201);
    return {
      email,
      access: res.body.accessToken as string,
      refresh: res.body.refreshToken as string,
    };
  };

  /** A structurally valid JWT signed with the wrong key. */
  const forge = (claims: Record<string, unknown>, secret = 'not-the-real-secret') => {
    const b64 = (o: unknown) =>
      Buffer.from(JSON.stringify(o)).toString('base64url');
    const head = b64({ alg: 'HS256', typ: 'JWT' });
    const body = b64(claims);
    const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
    return `${head}.${body}.${sig}`;
  };

  describe('presenting a token that is not a session', () => {
    it('refuses a token signed with the wrong key', async () => {
      const victim = await register('ha-forge-victim@instilify.com');
      const now = Math.floor(Date.now() / 1000);

      // Correct claims, correct shape, wrong signature. If the strategy ever
      // stopped verifying, this is the request that would succeed.
      const token = forge({ sub: victim.email, email: victim.email, role: 'CREATOR', iat: now, exp: now + 900 });
      await http.get('/users/me').set(auth(token)).expect(401);
    });

    it('refuses a token whose expiry has passed', async () => {
      const now = Math.floor(Date.now() / 1000);
      const token = forge(
        { sub: 'anyone', email: 'x@y.z', role: 'CREATOR', iat: now - 7200, exp: now - 3600 },
        process.env.JWT_SECRET,
      );
      await http.get('/users/me').set(auth(token)).expect(401);
    });

    it('refuses malformed and empty tokens', async () => {
      for (const token of ['', 'not.a.jwt', 'a.b', 'Bearer', '...']) {
        await http.get('/users/me').set(auth(token)).expect(401);
      }
    });

    /**
     * The role is read from the database per request, not from the claim, so
     * signing yourself an ADMIN token is not a privilege escalation even if the
     * signature were somehow valid.
     */
    it('refuses a self-signed staff token', async () => {
      const now = Math.floor(Date.now() / 1000);
      const token = forge({ sub: 'anyone', email: 'x@y.z', role: 'SUPER_ADMIN', iat: now, exp: now + 900 });
      await http.get('/ops/integrity').set(auth(token)).expect(401);
    });
  });

  describe('changing a password', () => {
    /**
     * The point of changing a password: if somebody else had a session, it dies
     * here. Asserted from the other session's side, which is the only place the
     * difference is observable.
     */
    it('signs out every other session', async () => {
      const user = await register('ha-pwchange@instilify.com');

      // A second sign-in, standing in for the attacker's device.
      const other = await http.post('/auth/login')
        .send({ email: user.email, password: 'password123' }).expect(200);
      const otherRefresh = other.body.refreshToken as string;

      await http.get('/users/me').set(auth(other.body.accessToken)).expect(200);

      await http.post('/auth/change-password').set(auth(user.access))
        .send({ currentPassword: 'password123', newPassword: 'a-different-one-1' })
        .expect(200);

      // The other device can no longer obtain a new access token, which is what
      // ends its access once the current one expires.
      await http.post('/auth/refresh').send({ refreshToken: otherRefresh }).expect(401);
      // And the caller's own refresh token is gone too — changing a password
      // signs out everywhere, including here.
      await http.post('/auth/refresh').send({ refreshToken: user.refresh }).expect(401);
    });

    it('refuses the change when the current password is wrong, and keeps sessions alive', async () => {
      const user = await register('ha-pwwrong@instilify.com');

      await http.post('/auth/change-password').set(auth(user.access))
        .send({ currentPassword: 'not-my-password', newPassword: 'a-different-one-1' })
        .expect(401);

      // A failed attempt must not have the side effect of the successful one.
      await http.post('/auth/refresh').send({ refreshToken: user.refresh }).expect(200);
      // And the old password still works.
      await http.post('/auth/login')
        .send({ email: user.email, password: 'password123' }).expect(200);
    });

    it('refuses an anonymous caller', async () => {
      await http.post('/auth/change-password')
        .send({ currentPassword: 'password123', newPassword: 'a-different-one-1' })
        .expect(401);
    });
  });

  describe('grinding an account down', () => {
    /**
     * The global throttler caps requests per IP and does nothing about one
     * account attacked from many addresses, which is what credential stuffing
     * is. This is the per-account cap.
     */
    it('locks the account after repeated failures, and says nothing different', async () => {
      const user = await register('ha-lockout@instilify.com');

      const wrong = () => http.post('/auth/login')
        .send({ email: user.email, password: 'wrong-password' });

      for (let i = 0; i < 10; i++) await wrong().expect(401);

      // Now locked: the *correct* password is refused, which is the point.
      const locked = await http.post('/auth/login')
        .send({ email: user.email, password: 'password123' }).expect(401);

      // And it must not announce that it locked — that tells an attacker they
      // found an account worth locking.
      expect(locked.body.message).toBe('Incorrect email or password');
    });

    /**
     * Concurrency, because the counter is the thing being relied on. Ten
     * simultaneous wrong guesses must not slip past a read-then-write race and
     * leave the account unlocked.
     */
    it('counts concurrent failures rather than racing past them', async () => {
      const user = await register('ha-lockout-race@instilify.com');

      await Promise.all(
        Array.from({ length: 12 }, () =>
          http.post('/auth/login').send({ email: user.email, password: 'wrong-password' }),
        ),
      );

      await http.post('/auth/login')
        .send({ email: user.email, password: 'password123' }).expect(401);
    });

    it('answers an unknown account the same way', async () => {
      const res = await http.post('/auth/login')
        .send({ email: 'nobody-here@instilify.com', password: 'whatever-123' }).expect(401);
      expect(res.body.message).toBe('Incorrect email or password');
    });
  });

  /**
   * A reset budget that counts spellings instead of people is not a budget.
   *
   * The lookup normalises the address and every Redis key was built from the
   * raw one, so `riya@x.com` and `Riya@x.com` each got their own allowance of
   * three — while both found the same account and sent that person a real
   * code. Case alone multiplies the allowance by 2^(letters in the address),
   * which is a way to put thousands of password-reset emails into somebody's
   * inbox and our SMTP reputation behind them.
   */
  describe('the password-reset budget', () => {
    /*
     * A fresh address per run.
     *
     * `resetDb` truncates Postgres and does not touch Redis, so the hourly
     * counter this test fills survives into the next run and the setup fails
     * before the assertion is reached. The address is what keys it, so the
     * address is what has to be new.
     */
    const ADDRESS = `reset-budget-${Date.now()}@instilify.com`;

    const forgot = (email: string) =>
      http.post('/auth/forgot-password').send({ email });

    /**
     * The endpoint answers the same whether or not the account exists — and
     * that has to survive the mail server being down.
     *
     * `sendOTP` was awaited bare, so an unreachable SMTP server turned a real
     * address into a 500 while an unknown one still returned 200. The oracle
     * the flow is carefully built to avoid was handed over by an outage. There
     * is no SMTP server in this suite, which is why this test can assert it at
     * all: every send here fails.
     */
    it('answers a real address and an unknown one alike when mail is down', async () => {
      const real = `enum-real-${Date.now()}@instilify.com`;
      await register(real);

      const known = await forgot(real);
      const unknown = await forgot(`enum-nobody-${Date.now()}@instilify.com`);

      expect(known.status).toBe(unknown.status);
      expect(known.status).toBeLessThan(400);
      expect(known.body).toEqual(unknown.body);
    });

    it('counts the person, not the spelling', async () => {
      await register(ADDRESS);

      // Three is the hourly allowance, and the third is the last one allowed.
      for (let i = 0; i < 3; i++) await forgot(ADDRESS).expect(200);
      await forgot(ADDRESS).expect(400);

      // The same account, typed the way its owner would type it.
      const [local, domain] = ADDRESS.split('@');
      await forgot(`${local.toUpperCase()}@${domain}`).expect(400);
      await forgot(ADDRESS.toUpperCase()).expect(400);
      await forgot(`  ${ADDRESS}  `).expect(400);
    });
  });
});
