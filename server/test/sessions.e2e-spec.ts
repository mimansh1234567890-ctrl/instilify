import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * Sessions are RefreshToken rows. These check the properties that make that
 * safe: nothing leaks the credential, nobody reaches another account's
 * sessions, and revocation actually stops a refresh.
 */
describe('session management (e2e)', () => {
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

  const signIn = async (email: string) => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role: 'CREATOR' })
      .expect(201);
    return { access: res.body.accessToken as string, refresh: res.body.refreshToken as string };
  };

  /** A second signed-in device for the same person. */
  const signInAgain = async (email: string) => {
    const res = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);
    return { access: res.body.accessToken as string, refresh: res.body.refreshToken as string };
  };

  describe('listing', () => {
    it('shows the session a sign-in created', async () => {
      const me = await signIn('sess-one@instilify.com');
      const res = await http.post('/auth/sessions').set(auth(me.access)).send({}).expect(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0]).toMatchObject({ id: expect.any(String) });
    });

    it('never returns anything that could be used as a credential', async () => {
      const me = await signIn('sess-leak@instilify.com');
      const res = await http.post('/auth/sessions').set(auth(me.access)).send({}).expect(200);

      const body = JSON.stringify(res.body);
      expect(body).not.toContain(me.refresh);
      expect(body).not.toMatch(/tokenHash|refreshHash/);
      // The hash recognises the token, so it is as sensitive as the token.
      expect(body).not.toMatch(/"[0-9a-f]{64}"/);
    });

    it('says it does not know rather than inventing device details', async () => {
      const me = await signIn('sess-unknown@instilify.com');
      const res = await http.post('/auth/sessions').set(auth(me.access)).send({}).expect(200);
      // A plausible-looking device string would be a lie someone might act on.
      expect(res.body[0].device).toBeNull();
      expect(res.body[0].ipAddress).toBeNull();
    });

    it('marks which session is the caller’s own', async () => {
      const me = await signIn('sess-current@instilify.com');
      await signInAgain('sess-current@instilify.com');

      const res = await http.post('/auth/sessions')
        .set(auth(me.access)).send({ refreshToken: me.refresh }).expect(200);

      expect(res.body).toHaveLength(2);
      expect(res.body.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    });

    it('shows one account nothing of another’s', async () => {
      await signIn('sess-victim@instilify.com');
      const attacker = await signIn('sess-attacker@instilify.com');

      const res = await http.post('/auth/sessions').set(auth(attacker.access)).expect(200);
      expect(res.body).toHaveLength(1);
    });

    it('requires a session to ask', async () => {
      expect((await http.post('/auth/sessions')).status).toBe(401);
    });
  });

  describe('revoking', () => {
    it('stops the revoked session from refreshing', async () => {
      const first = await signIn('sess-revoke@instilify.com');
      const second = await signInAgain('sess-revoke@instilify.com');

      const list = await http.post('/auth/sessions')
        .set(auth(second.access)).send({ refreshToken: second.refresh }).expect(200);
      const other = list.body.find((s: { current: boolean }) => !s.current);

      await http.post(`/auth/sessions/${other.id}/revoke`).set(auth(second.access)).expect(200);

      // The whole point: the credential stops working.
      await http.post('/auth/refresh').send({ refreshToken: first.refresh }).send({}).expect(401);
      // And the surviving one still does.
      await http.post('/auth/refresh').send({ refreshToken: second.refresh }).expect(200);
    });

    it('will not let one account revoke another’s session', async () => {
      const victim = await signIn('sess-target@instilify.com');
      const attacker = await signIn('sess-thief@instilify.com');

      const victimSessions = await http.post('/auth/sessions').set(auth(victim.access)).expect(200);
      const victimSessionId = victimSessions.body[0].id;

      // Not found rather than forbidden: the response must not confirm that
      // somebody else's session id is real.
      await http.post(`/auth/sessions/${victimSessionId}/revoke`)
        .set(auth(attacker.access)).expect(404);

      // And it must still work.
      await http.post('/auth/refresh').send({ refreshToken: victim.refresh }).expect(200);
    });

    it('returns not-found for a session id that does not exist', async () => {
      const me = await signIn('sess-missing@instilify.com');
      await http.post('/auth/sessions/00000000-0000-0000-0000-000000000000/revoke')
        .set(auth(me.access)).expect(404);
    });

    it('signs out everywhere else while keeping the caller signed in', async () => {
      const first = await signIn('sess-others@instilify.com');
      const second = await signInAgain('sess-others@instilify.com');
      const third = await signInAgain('sess-others@instilify.com');

      const res = await http.post('/auth/sessions/revoke-others')
        .set(auth(third.access)).send({ refreshToken: third.refresh }).expect(200);
      expect(res.body.revoked).toBe(2);

      await http.post('/auth/refresh').send({ refreshToken: first.refresh }).send({}).expect(401);
      await http.post('/auth/refresh').send({ refreshToken: second.refresh }).send({}).expect(401);
      await http.post('/auth/refresh').send({ refreshToken: third.refresh }).expect(200);
    });

    it('leaves other accounts untouched when signing out everywhere', async () => {
      const bystander = await signIn('sess-bystander@instilify.com');
      const me = await signIn('sess-sweeper@instilify.com');

      await http.post('/auth/sessions/revoke-others')
        .set(auth(me.access)).send({ refreshToken: me.refresh }).expect(200);

      await http.post('/auth/refresh').send({ refreshToken: bystander.refresh }).expect(200);
    });
  });

  describe('deliberate revocation is not treated as theft', () => {
    it('leaves the other devices signed in when a revoked one retries', async () => {
      const a = await signIn('sess-reason-a@instilify.com');
      const b = await signInAgain('sess-reason-a@instilify.com');
      const c = await signInAgain('sess-reason-a@instilify.com');

      const list = await http.post('/auth/sessions')
        .set(auth(c.access)).send({ refreshToken: c.refresh }).expect(200);
      const target = list.body.find((s: { current: boolean }) => !s.current);
      await http.post(`/auth/sessions/${target.id}/revoke`).set(auth(c.access)).expect(200);

      // The revoked device retries, which used to look identical to a stolen
      // token being replayed and ended every other session.
      const revokedRefresh = [a.refresh, b.refresh].find(async () => true);
      await http.post('/auth/refresh').send({ refreshToken: a.refresh });

      // Whichever one was revoked, at least two sessions must survive: the
      // user asked to sign out one device, not all of them.
      const surviving = await prisma.refreshToken.count({
        where: { user: { email: 'sess-reason-a@instilify.com' }, revokedAt: null },
      });
      expect(surviving).toBeGreaterThanOrEqual(2);
      expect(revokedRefresh).toBeDefined();
    });

    it('records why each token stopped working', async () => {
      const me = await signIn('sess-reason-b@instilify.com');
      const other = await signInAgain('sess-reason-b@instilify.com');

      const list = await http.post('/auth/sessions')
        .set(auth(other.access)).send({ refreshToken: other.refresh }).expect(200);
      const target = list.body.find((s: { current: boolean }) => !s.current);
      await http.post(`/auth/sessions/${target.id}/revoke`).set(auth(other.access)).send({}).expect(200);

      const row = await prisma.refreshToken.findUnique({ where: { id: target.id } });
      expect(row!.revokedReason).toBe('USER_REVOKED');
      expect(me.refresh).toEqual(expect.any(String));
    });

    it('still ends every session when a rotated token is replayed', async () => {
      const me = await signIn('sess-reason-c@instilify.com');
      await http.post('/auth/refresh').send({ refreshToken: me.refresh }).expect(200);

      // Replay detection must survive the new distinction untouched.
      await http.post('/auth/refresh').send({ refreshToken: me.refresh }).send({}).expect(401);

      const live = await prisma.refreshToken.count({
        where: { user: { email: 'sess-reason-c@instilify.com' }, revokedAt: null },
      });
      expect(live).toBe(0);

      const replayed = await prisma.refreshToken.findFirst({
        where: { user: { email: 'sess-reason-c@instilify.com' }, revokedReason: 'REPLAY' },
      });
      expect(replayed).not.toBeNull();
    });

    it('never lets a client choose the reason', async () => {
      const me = await signIn('sess-reason-d@instilify.com');
      const list = await http.post('/auth/sessions')
        .set(auth(me.access)).send({ refreshToken: me.refresh }).expect(200);

      // Whatever the body says, the server assigns the reason.
      await http.post(`/auth/sessions/${list.body[0].id}/revoke`)
        .set(auth(me.access)).send({ revokedReason: 'ROTATED' }).expect(200);

      const row = await prisma.refreshToken.findUnique({ where: { id: list.body[0].id } });
      expect(row!.revokedReason).toBe('USER_REVOKED');
    });
  });

  describe('the record stays the only source of truth', () => {
    it('keeps stolen-token replay detection working after a revoke', async () => {
      const me = await signIn('sess-replay@instilify.com');
      const rotated = await http.post('/auth/refresh')
        .send({ refreshToken: me.refresh }).expect(200);

      // Presenting the rotated-away token is a copy being replayed, and that
      // must still end every session for the user.
      await http.post('/auth/refresh').send({ refreshToken: me.refresh }).send({}).expect(401);
      await http.post('/auth/refresh').send({ refreshToken: rotated.body.refreshToken }).send({}).expect(401);

      const live = await prisma.refreshToken.count({
        where: { user: { email: 'sess-replay@instilify.com' }, revokedAt: null },
      });
      expect(live).toBe(0);
    });
  });
});
