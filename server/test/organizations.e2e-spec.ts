import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * Agency and brand teams.
 *
 * ── What was actually wrong ────────────────────────────────────────────
 *
 * `Organization`, `OrgMember` and the whole team surface were already written
 * and none of it could be reached: nothing created an organisation, so
 * `User.orgId` was always null and every endpoint answered "Organization
 * required" regardless of who asked.
 *
 * Making it reachable is the easy half. The half worth testing is that it did
 * not arrive with a hole in it — the service had no permission checks at all
 * beyond refusing to remove the last owner, so a viewer could have removed an
 * admin the moment this became usable.
 */
describe('organizations (e2e)', () => {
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

  const register = async (email: string, role: 'BRAND' | 'CREATOR' = 'BRAND') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role }).expect(201);
    const token = res.body.accessToken as string;
    const me = await http.get('/users/me').set(auth(token)).expect(200);
    return { token, id: me.body.id as string, email };
  };

  /** An owner with an organisation, which is the starting point for most of these. */
  const withOrg = async (email: string, name = 'Bright Agency', seats = 1) => {
    const owner = await register(email);
    const org = await http.post('/organizations').set(auth(owner.token))
      .send({ name }).expect(201);
    const orgId = org.body.id as string;

    /*
     * A new organisation is on FREE, which is one seat — the owner's. Every
     * invite below is then correctly refused with "The Free plan includes 1
     * seat and all of them are taken". These tests are about membership and
     * the role boundary, not about billing, so the ones that need colleagues
     * buy the seats for them.
     */
    if (seats > 1) {
      await prisma.subscription.create({
        data: { orgId, tier: 'PRO', status: 'active', seatsUsed: 1, seatsLimit: seats },
      });
    }

    return { owner, orgId };
  };

  describe('the last seat', () => {
    it('is taken by one invitation when two arrive together', async () => {
      /**
       * `canAddMember` reads `seatsUsed`, compares it to the plan, and answers.
       * That answer is stale the moment it is given: two invitations to the
       * last seat both read the same count, both pass, and — while the
       * membership was created without re-checking — both landed. The
       * organisation ended up with one more seat than it pays for, and nothing
       * afterwards noticed, because every later read reports the larger number
       * as the truth.
       *
       * The seat is now counted again inside the transaction, under
       * `SELECT ... FOR UPDATE` on the organisation, so the second invitation
       * waits for the first to commit and then counts a membership that exists.
       *
       * Two seats: the owner holds one, leaving exactly one to race for.
       */
      const { owner, orgId } = await withOrg('seat-race@instilify.com', 'Seat Race', 2);
      await register('racer-a@instilify.com');
      await register('racer-b@instilify.com');

      const results = await Promise.all([
        http.post('/teams/invite').set(auth(owner.token))
          .send({ email: 'racer-a@instilify.com', role: 'member' }),
        http.post('/teams/invite').set(auth(owner.token))
          .send({ email: 'racer-b@instilify.com', role: 'member' }),
      ]);

      const accepted = results.filter((r) => r.status < 400);
      const refused = results.filter((r) => r.status >= 400);
      expect(accepted).toHaveLength(1);
      expect(refused).toHaveLength(1);
      expect(String(refused[0].body.message)).toMatch(/seat/i);

      // Two members in total — the owner and exactly one of the two racers.
      expect(await prisma.orgMember.count({ where: { orgId } })).toBe(2);
    });
  });

  /** Adds somebody at a given role and returns a token that reflects it. */
  const addMember = async (ownerToken: string, email: string, role: string) => {
    const member = await register(email);
    await http.post('/teams/invite').set(auth(ownerToken))
      .send({ email, role }).expect(201);
    // Re-authenticated because orgId is read per request from the user row, and
    // the row changed after this token was issued.
    const res = await http.post('/auth/login')
      .send({ email, password: 'password123' }).expect(200);
    return { ...member, token: res.body.accessToken as string };
  };

  describe('creating one', () => {
    it('makes the creator its owner', async () => {
      const { owner } = await withOrg('org-owner@instilify.com');
      const res = await http.get('/organizations/current').set(auth(owner.token)).expect(200);

      expect(res.body).toMatchObject({ name: 'Bright Agency', yourRole: 'owner', memberCount: 1 });
      expect(res.body.slug).toBe('bright-agency');
    });

    it('refuses a second organisation for the same person', async () => {
      const { owner } = await withOrg('org-twice@instilify.com');
      await http.post('/organizations').set(auth(owner.token))
        .send({ name: 'Another' }).expect(400);
    });

    /** Two agencies may genuinely share a name; the second must still work. */
    it('gives a colliding name a distinct slug', async () => {
      const { owner: first } = await withOrg('org-slug-a@instilify.com', 'Bright');
      const second = await register('org-slug-b@instilify.com');
      const res = await http.post('/organizations').set(auth(second.token))
        .send({ name: 'Bright' }).expect(201);

      const firstOrg = await http.get('/organizations/current').set(auth(first.token)).expect(200);
      expect(firstOrg.body.slug).toBe('bright');
      expect(res.body.slug).toBe('bright-2');
    });

    it('is not offered to creators', async () => {
      const creator = await register('org-creator@instilify.com', 'CREATOR');
      await http.post('/organizations').set(auth(creator.token))
        .send({ name: 'Nope' }).expect(403);
    });
  });

  describe('membership', () => {
    it('lets an invited member actually see the organisation', async () => {
      const { owner, orgId } = await withOrg('org-invite@instilify.com', 'Bright Agency', 3);
      const member = await addMember(owner.token, 'org-invited@instilify.com', 'member');

      // The bug this guards: invite wrote OrgMember and not User.orgId, so the
      // person appeared in the team list and could see nothing.
      const res = await http.get('/organizations/current').set(auth(member.token)).expect(200);
      expect(res.body.id).toBe(orgId);
      expect(res.body.yourRole).toBe('member');
    });

    /**
     * Addresses are stored lowercased, and the invite looked one up as typed.
     *
     * `@IsEmail()` validates an address; it does not change it. So inviting
     * `Riya@Brand.com` — the way a person writes their own address — missed the
     * row entirely and answered "User must have an account before being
     * invited" about somebody who has one. Every other place that looks up an
     * address in this application matches without case; this one did not.
     */
    it('invites somebody who typed their own address with capitals', async () => {
      const { owner, orgId } = await withOrg('org-case@instilify.com', 'Case Agency', 3);
      await register('org-mixed@instilify.com');

      await http.post('/teams/invite').set(auth(owner.token))
        .send({ email: 'Org-Mixed@Instilify.com', role: 'member' })
        .expect(201);

      expect(await prisma.orgMember.count({ where: { orgId } })).toBe(2);
    });

    it('refuses somebody who already belongs to another organisation', async () => {
      const { owner } = await withOrg('org-poach-a@instilify.com', 'First');
      await withOrg('org-poach-b@instilify.com', 'Second');

      // Moving them would silently hand one agency's campaigns and CRM to
      // another, because User.orgId is what scopes both.
      await http.post('/teams/invite').set(auth(owner.token))
        .send({ email: 'org-poach-b@instilify.com', role: 'member' }).expect(400);
    });

    it('clears the org pointer when somebody is removed', async () => {
      const { owner } = await withOrg('org-remove@instilify.com', 'Bright Agency', 3);
      const member = await addMember(owner.token, 'org-removed@instilify.com', 'member');

      const list = await http.get('/teams').set(auth(owner.token)).expect(200);
      const row = list.body.find((m: any) => m.user.email === member.email);

      await http.delete(`/teams/${row.id}`).set(auth(owner.token)).expect(200);

      const after = await http.post('/auth/login')
        .send({ email: member.email, password: 'password123' }).expect(200);
      await http.get('/organizations/current').set(auth(after.body.accessToken)).expect(400);
    });
  });

  /**
   * The half that matters. Every one of these passed before the permission
   * model existed, because there was nothing to stop them.
   */
  describe('privilege', () => {
    const setup = async (prefix: string) => {
      const { owner } = await withOrg(`${prefix}-owner@instilify.com`, 'Bright Agency', 4);
      const admin = await addMember(owner.token, `${prefix}-admin@instilify.com`, 'admin');
      const viewer = await addMember(owner.token, `${prefix}-viewer@instilify.com`, 'viewer');
      const list = await http.get('/teams').set(auth(owner.token)).expect(200);
      const idOf = (email: string) => list.body.find((m: any) => m.user.email === email).id;
      return { owner, admin, viewer, idOf, prefix };
    };

    it('does not let a viewer invite anybody', async () => {
      const { viewer } = await setup('priv-a');
      await register('priv-a-target@instilify.com');
      await http.post('/teams/invite').set(auth(viewer.token))
        .send({ email: 'priv-a-target@instilify.com', role: 'member' }).expect(403);
    });

    it('does not let a viewer remove an admin', async () => {
      const { viewer, admin, idOf } = await setup('priv-b');
      await http.delete(`/teams/${idOf(admin.email)}`).set(auth(viewer.token)).expect(403);
    });

    /**
     * The escalation that makes every other check pointless: if an admin can
     * mint an owner, they have promoted themselves by proxy.
     */
    it('does not let an admin invite an owner', async () => {
      const { admin } = await setup('priv-c');
      await register('priv-c-target@instilify.com');
      await http.post('/teams/invite').set(auth(admin.token))
        .send({ email: 'priv-c-target@instilify.com', role: 'owner' }).expect(403);
    });

    it('does not let an admin promote anybody to owner', async () => {
      const { admin, viewer, idOf } = await setup('priv-d');
      await http.put(`/teams/${idOf(viewer.email)}/role`).set(auth(admin.token))
        .send({ role: 'owner' }).expect(403);
    });

    it('does not let an admin act on the owner', async () => {
      const { admin, owner, idOf } = await setup('priv-e');
      await http.delete(`/teams/${idOf(owner.email)}`).set(auth(admin.token)).expect(403);
    });

    /** Two admins removing each other is a race with no correct winner. */
    it('does not let an admin act on another admin', async () => {
      const { owner, admin } = await setup('priv-f');
      const second = await addMember(owner.token, 'priv-f-admin2@instilify.com', 'admin');
      const list = await http.get('/teams').set(auth(owner.token)).expect(200);
      const id = list.body.find((m: any) => m.user.email === second.email).id;

      await http.delete(`/teams/${id}`).set(auth(admin.token)).expect(403);
    });

    it('lets an owner do all of it', async () => {
      const { owner, viewer, idOf } = await setup('priv-g');
      await http.put(`/teams/${idOf(viewer.email)}/role`).set(auth(owner.token))
        .send({ role: 'manager' }).expect(200);
      await http.delete(`/teams/${idOf(viewer.email)}`).set(auth(owner.token)).expect(200);
    });

    /** Nobody should need permission to stop being in an organisation. */
    it('lets a member remove themselves', async () => {
      const { viewer, idOf } = await setup('priv-h');
      await http.delete(`/teams/${idOf(viewer.email)}`).set(auth(viewer.token)).expect(200);
    });

    it('will not let the last owner leave', async () => {
      const { owner } = await withOrg('priv-last@instilify.com');
      const list = await http.get('/teams').set(auth(owner.token)).expect(200);
      await http.delete(`/teams/${list.body[0].id}`).set(auth(owner.token)).expect(400);
    });

    it('does not let a viewer rename the organisation', async () => {
      const { viewer } = await setup('priv-i');
      await http.patch('/organizations/current').set(auth(viewer.token))
        .send({ name: 'Mine Now' }).expect(403);
    });
  });
});
