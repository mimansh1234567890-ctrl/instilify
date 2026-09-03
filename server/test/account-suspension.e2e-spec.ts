import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, UserRole } from '@prisma/client';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * Suspension has to stop the account, not label it.
 *
 * A flag that only shows in an admin list is worse than no flag: staff read
 * "Suspended" and believe an account has been stopped while it goes on funding
 * escrow, applying to campaigns and withdrawing money. So the assertions here
 * are about what a suspended account can still *do*, not what the row says.
 *
 * The refusals are deliberately indistinguishable from a wrong password and
 * from an unknown account. Telling a suspended caller that they are
 * specifically suspended hands them a probe.
 */
describe('account suspension (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  const prisma = new PrismaClient();

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await closeE2E(app);
  });
  beforeEach(async () => await resetDb(app));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  const register = async (email: string, role: 'CREATOR' | 'BRAND' = 'CREATOR') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role })
      .expect(201);
    return res.body.accessToken as string;
  };

  const idOf = (token: string) =>
    JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sub as string;

  /** Staff exist only via an out-of-band grant; there is no HTTP path, by design. */
  const makeStaff = async (email: string, role: UserRole = UserRole.ADMIN) => {
    await register(email);
    await prisma.user.update({ where: { email }, data: { role } });
    const res = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);
    return res.body.accessToken as string;
  };

  describe('suspending an account', () => {
    it('stops a token that was already issued, on the very next request', async () => {
      const staff = await makeStaff('ops1@test.local');
      const victim = await register('victim1@test.local');

      // The token works before.
      await http.get('/users/me').set(auth(victim)).expect(200);

      await http.post(`/ops/users/${idOf(victim)}/suspend`)
        .set(auth(staff))
        .send({ reason: 'Fraudulent chargebacks' })
        .expect(201);

      // ...and is refused after, with no new sign-in involved. This is the
      // assertion that separates enforcement from a label.
      await http.get('/users/me').set(auth(victim)).expect(401);
    });

    it('refuses a fresh sign-in with the same message a wrong password gets', async () => {
      const staff = await makeStaff('ops2@test.local');
      const victim = await register('victim2@test.local');

      await http.post(`/ops/users/${idOf(victim)}/suspend`)
        .set(auth(staff)).send({ reason: 'Abuse' }).expect(201);

      const suspended = await http.post('/auth/login')
        .send({ email: 'victim2@test.local', password: 'password123' }).expect(401);
      const wrongPassword = await http.post('/auth/login')
        .send({ email: 'victim2@test.local', password: 'not-the-password' }).expect(401);
      const unknown = await http.post('/auth/login')
        .send({ email: 'nobody-at-all@test.local', password: 'password123' }).expect(401);

      // All three say the same thing. Any difference is an oracle.
      expect(suspended.body.message).toBe(wrongPassword.body.message);
      expect(suspended.body.message).toBe(unknown.body.message);
    });

    it('records the reason against the staff account that did it', async () => {
      const staff = await makeStaff('ops3@test.local');
      const victim = await register('victim3@test.local');

      await http.post(`/ops/users/${idOf(victim)}/suspend`)
        .set(auth(staff)).send({ reason: 'Impersonating a brand' }).expect(201);

      const row = await prisma.user.findUnique({
        where: { id: idOf(victim) },
        select: { suspendedAt: true, suspendedReason: true, suspendedBy: true },
      });
      expect(row?.suspendedAt).toBeTruthy();
      expect(row?.suspendedReason).toBe('Impersonating a brand');
      expect(row?.suspendedBy).toBe(idOf(staff));
    });

    it('demands a reason', async () => {
      const staff = await makeStaff('ops4@test.local');
      const victim = await register('victim4@test.local');

      await http.post(`/ops/users/${idOf(victim)}/suspend`)
        .set(auth(staff)).send({}).expect(400);
      await http.post(`/ops/users/${idOf(victim)}/suspend`)
        .set(auth(staff)).send({ reason: 'x' }).expect(400);

      // Still working, because neither attempt took effect.
      await http.get('/users/me').set(auth(victim)).expect(200);
    });

    it('will not let staff suspend themselves', async () => {
      const staff = await makeStaff('ops5@test.local');
      await http.post(`/ops/users/${idOf(staff)}/suspend`)
        .set(auth(staff)).send({ reason: 'Testing' }).expect(400);
      await http.get('/users/me').set(auth(staff)).expect(200);
    });

    it('is closed to an ordinary account', async () => {
      const ordinary = await register('ordinary@test.local');
      const victim = await register('victim6@test.local');

      await http.post(`/ops/users/${idOf(victim)}/suspend`)
        .set(auth(ordinary)).send({ reason: 'I would like to' }).expect(403);

      await http.get('/users/me').set(auth(victim)).expect(200);
    });
  });

  describe('lifting a suspension', () => {
    it('lets the account back in', async () => {
      const staff = await makeStaff('ops7@test.local');
      const victim = await register('victim7@test.local');
      const id = idOf(victim);

      await http.post(`/ops/users/${id}/suspend`)
        .set(auth(staff)).send({ reason: 'Mistaken identity' }).expect(201);
      await http.post('/auth/login')
        .send({ email: 'victim7@test.local', password: 'password123' }).expect(401);

      await http.post(`/ops/users/${id}/unsuspend`)
        .set(auth(staff)).send({ reason: 'It was not them' }).expect(201);

      await http.post('/auth/login')
        .send({ email: 'victim7@test.local', password: 'password123' }).expect(200);
    });

    it('refuses to lift one that is not there, rather than reporting success', async () => {
      const staff = await makeStaff('ops8@test.local');
      const victim = await register('victim8@test.local');
      await http.post(`/ops/users/${idOf(victim)}/unsuspend`)
        .set(auth(staff)).send({ reason: 'Nothing to lift' }).expect(400);
    });
  });

  describe('verification', () => {
    it('records who vouched and when, not just that someone did', async () => {
      const staff = await makeStaff('ops9@test.local');
      const creator = await register('creator9@test.local');

      await http.post(`/ops/users/${idOf(creator)}/verified`)
        .set(auth(staff)).send({ verified: true, reason: 'Government ID checked' }).expect(201);

      const row = await prisma.user.findUnique({
        where: { id: idOf(creator) },
        select: { verified: true, verifiedAt: true, verifiedBy: true },
      });
      expect(row?.verified).toBe(true);
      expect(row?.verifiedAt).toBeTruthy();
      expect(row?.verifiedBy).toBe(idOf(staff));
    });

    it('clears the trace when the badge is taken away', async () => {
      const staff = await makeStaff('ops10@test.local');
      const creator = await register('creator10@test.local');
      const id = idOf(creator);

      await http.post(`/ops/users/${id}/verified`)
        .set(auth(staff)).send({ verified: true, reason: 'ID checked' }).expect(201);
      await http.post(`/ops/users/${id}/verified`)
        .set(auth(staff)).send({ verified: false, reason: 'ID was forged' }).expect(201);

      const row = await prisma.user.findUnique({
        where: { id }, select: { verified: true, verifiedAt: true, verifiedBy: true },
      });
      expect(row?.verified).toBe(false);
      // A stale "verified by" on an unverified account is a claim nobody made.
      expect(row?.verifiedAt).toBeNull();
      expect(row?.verifiedBy).toBeNull();
    });
  });

  describe('searching accounts', () => {
    it('never returns a password hash or a two-factor secret', async () => {
      const staff = await makeStaff('ops11@test.local');
      await register('findme@test.local');

      const res = await http.get('/ops/users?q=findme').set(auth(staff)).expect(200);
      const body = JSON.stringify(res.body);

      expect(res.body.users.length).toBeGreaterThan(0);
      expect(body).not.toMatch(/passwordHash|\$2[aby]\$/);
      expect(body).not.toMatch(/twoFactorSecret|recoveryCode/i);
    });

    it('says how many there are, not just how many it sent', async () => {
      const staff = await makeStaff('ops12@test.local');
      for (const n of [1, 2, 3]) await register(`many${n}@test.local`);

      const res = await http.get('/ops/users?take=2').set(auth(staff)).expect(200);
      expect(res.body.showing).toBe(2);
      expect(res.body.total).toBeGreaterThan(2);
    });

    it('is closed to an ordinary account', async () => {
      const ordinary = await register('nosy@test.local');
      await http.get('/ops/users').set(auth(ordinary)).expect(403);
    });
  });

  describe('announcements', () => {
    it('reaches every account that can sign in, and no others', async () => {
      const staff = await makeStaff('ops13@test.local', UserRole.SUPER_ADMIN);
      const reader = await register('reader@test.local');
      const banned = await register('banned@test.local');

      await http.post(`/ops/users/${idOf(banned)}/suspend`)
        .set(auth(staff)).send({ reason: 'Spam' }).expect(201);

      const res = await http.post('/ops/announcements').set(auth(staff))
        .send({ title: 'Scheduled maintenance', body: 'Payouts pause at 02:00 IST for an hour.' })
        .expect(201);
      expect(res.body.sent).toBeGreaterThan(0);

      const got = await http.get('/notifications').set(auth(reader)).expect(200);
      const list = Array.isArray(got.body) ? got.body : (got.body.notifications ?? []);
      expect(list.some((n: { title: string }) => n.title === 'Scheduled maintenance')).toBe(true);

      // The suspended account got none: it cannot sign in to read one.
      const forBanned = await prisma.notification.count({
        where: { userId: idOf(banned), title: 'Scheduled maintenance' },
      });
      expect(forBanned).toBe(0);
    });

    it('can be narrowed to one role', async () => {
      const staff = await makeStaff('ops14@test.local', UserRole.SUPER_ADMIN);
      const creator = await register('c-only@test.local', 'CREATOR');
      const brand = await register('b-only@test.local', 'BRAND');

      await http.post('/ops/announcements').set(auth(staff))
        .send({ title: 'Creator rates update', body: 'New rate card fields are live.', role: 'CREATOR' })
        .expect(201);

      expect(await prisma.notification.count({
        where: { userId: idOf(creator), title: 'Creator rates update' },
      })).toBe(1);
      expect(await prisma.notification.count({
        where: { userId: idOf(brand), title: 'Creator rates update' },
      })).toBe(0);
    });

    it('is reserved for SUPER_ADMIN, not every operator', async () => {
      const operator = await makeStaff('ops15@test.local', UserRole.ADMIN);
      await http.post('/ops/announcements').set(auth(operator))
        .send({ title: 'Hello', body: 'Everyone' }).expect(403);
    });

    it('refuses one that would reach nobody rather than reporting a send', async () => {
      const staff = await makeStaff('ops16@test.local', UserRole.SUPER_ADMIN);
      await http.post('/ops/announcements').set(auth(staff))
        .send({ title: 'To an empty room', body: 'Nobody has this role.', role: 'AGENCY' })
        .expect(400);
    });
  });
});
