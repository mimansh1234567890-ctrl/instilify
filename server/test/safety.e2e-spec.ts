import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, UserRole } from '@prisma/client';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * Reporting somebody, and refusing to hear from them.
 *
 * A marketplace where strangers message each other about money had neither.
 * The only escalation was a `Dispute`, which needs an escrow — so the person
 * with no deal, and the person being harassed before a deal exists, had
 * nothing at all.
 *
 * The case that matters most here is the last one in the blocking section: a
 * block has to stop a message inside a conversation that already exists,
 * because that is the conversation the block is about.
 */
describe('safety (e2e)', () => {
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

  const register = async (email: string, role: 'BRAND' | 'CREATOR' = 'BRAND') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role }).expect(201);
    const token = res.body.accessToken as string;
    const me = await http.get('/users/me').set(auth(token)).expect(200);
    return { token, id: me.body.id as string, email };
  };

  const makeStaff = async (email: string, role: UserRole = UserRole.SUPER_ADMIN) => {
    await register(email);
    await prisma.user.update({ where: { email }, data: { role } });
    const res = await http.post('/auth/login')
      .send({ email, password: 'password123' }).expect(200);
    return res.body.accessToken as string;
  };

  const REPORT = { reason: 'HARASSMENT', detail: 'Sent abusive messages after I declined.' };

  describe('reporting', () => {
    it('accepts a report and tells the reporter nothing about the outcome', async () => {
      const reporter = await register('sf-r1@test.local');
      const subject = await register('sf-s1@test.local', 'CREATOR');

      const res = await http.post(`/safety/report/${subject.id}`)
        .set(auth(reporter.token)).send(REPORT).expect(201);

      expect(res.body.status).toBe('OPEN');
      // Deliberately vague: a reporter who learns the verdict learns which
      // reports work, and can use that.
      expect(res.body.acknowledgement).toMatch(/read every report/i);
      expect(JSON.stringify(res.body)).not.toMatch(/suspend/i);
    });

    it('refuses a second open report about the same person', async () => {
      const reporter = await register('sf-r2@test.local');
      const subject = await register('sf-s2@test.local', 'CREATOR');

      await http.post(`/safety/report/${subject.id}`)
        .set(auth(reporter.token)).send(REPORT).expect(201);
      const again = await http.post(`/safety/report/${subject.id}`)
        .set(auth(reporter.token)).send(REPORT).expect(400);

      expect(String(again.body.message)).toMatch(/already have a report/i);
    });

    it('refuses reporting yourself', async () => {
      const me = await register('sf-self@test.local');
      await http.post(`/safety/report/${me.id}`)
        .set(auth(me.token)).send(REPORT).expect(400);
    });

    it('refuses a report with no detail worth reading', async () => {
      // A reason code alone cannot be acted on, and a queue of those wastes
      // the time of the people it was built to reach.
      const reporter = await register('sf-r3@test.local');
      const subject = await register('sf-s3@test.local', 'CREATOR');
      await http.post(`/safety/report/${subject.id}`)
        .set(auth(reporter.token)).send({ reason: 'SPAM', detail: 'bad' }).expect(400);
    });

    it('shows the reporter their own reports without staff notes', async () => {
      const reporter = await register('sf-r4@test.local');
      const subject = await register('sf-s4@test.local', 'CREATOR');
      await http.post(`/safety/report/${subject.id}`)
        .set(auth(reporter.token)).send(REPORT).expect(201);

      const mine = await http.get('/safety/reports/mine').set(auth(reporter.token)).expect(200);
      expect(mine.body).toHaveLength(1);
      expect(mine.body[0].subject.id).toBe(subject.id);
      // `resolution` is staff's note about a third party's account.
      expect(mine.body[0]).not.toHaveProperty('resolution');
    });

    it('is closed to anyone not signed in', async () => {
      const subject = await register('sf-s5@test.local', 'CREATOR');
      await http.post(`/safety/report/${subject.id}`).send(REPORT).expect(401);
    });
  });

  describe('blocking', () => {
    it('blocks, lists and unblocks', async () => {
      const me = await register('sf-b1@test.local');
      const them = await register('sf-b2@test.local', 'CREATOR');

      await http.post(`/safety/block/${them.id}`)
        .set(auth(me.token)).send({ reason: 'Kept messaging' }).expect(201);

      const list = await http.get('/safety/blocks').set(auth(me.token)).expect(200);
      expect(list.body).toHaveLength(1);
      expect(list.body[0].blocked.id).toBe(them.id);

      await http.delete(`/safety/block/${them.id}`).set(auth(me.token)).expect(200);
      const after = await http.get('/safety/blocks').set(auth(me.token)).expect(200);
      expect(after.body).toEqual([]);
    });

    it('treats a second block as the same block', async () => {
      const me = await register('sf-b3@test.local');
      const them = await register('sf-b4@test.local', 'CREATOR');

      await http.post(`/safety/block/${them.id}`).set(auth(me.token)).send({}).expect(201);
      await http.post(`/safety/block/${them.id}`).set(auth(me.token)).send({}).expect(201);

      const list = await http.get('/safety/blocks').set(auth(me.token)).expect(200);
      expect(list.body).toHaveLength(1);
    });

    /**
     * The money rule, over real rows.
     *
     * A block while an escrow still holds funds would cut off the only channel
     * where that deal is discussed. The refusal has to point at the thing that
     * does work there, which is a dispute.
     */
    it('refuses while an escrow between them still holds money', async () => {
      const brand = await register('sf-b5@test.local');
      const creator = await register('sf-b6@test.local', 'CREATOR');

      const campaign = await prisma.campaign.create({
        data: {
          brandId: brand.id, title: 'Winter kit', description: 'x',
          budgetTotal: 150_000n, status: 'ACTIVE',
        },
      });
      const escrow = await prisma.escrow.create({
        data: {
          campaignId: campaign.id, brandId: brand.id, creatorId: creator.id,
          amount: 150_000n, platformFee: 7_500n, feeBps: 500, creatorAmount: 142_500n,
          status: 'FUNDED', fundingKey: `sf-${Date.now()}`,
        },
      });

      const refused = await http.post(`/safety/block/${creator.id}`)
        .set(auth(brand.token)).send({}).expect(400);
      expect(String(refused.body.message)).toMatch(/still holding money/i);
      expect(String(refused.body.message)).toMatch(/dispute/i);

      // Both directions — the creator cannot strand the brand either.
      await http.post(`/safety/block/${brand.id}`).set(auth(creator.token)).send({}).expect(400);

      // And once it is settled, the block goes through like any other.
      await prisma.escrow.update({ where: { id: escrow.id }, data: { status: 'RELEASED' } });
      await http.post(`/safety/block/${creator.id}`)
        .set(auth(brand.token)).send({}).expect(201);
    });

    /**
     * The case the whole feature turns on.
     *
     * Conversations almost always predate the block, and
     * `getOrCreateConversation` hands an existing one back without asking
     * anything. A block enforced only when a thread is opened would work on
     * strangers and do nothing about the person actually being blocked.
     */
    it('stops messages in a conversation that already existed', async () => {
      const me = await register('sf-m1@test.local');
      const them = await register('sf-m2@test.local', 'CREATOR');

      const convo = await http.post('/chat/conversations')
        .set(auth(me.token)).send({ userId: them.id }).expect(201);
      const convoId = convo.body.id as string;

      // Talking works before the block, in both directions.
      await http.post(`/chat/conversations/${convoId}/messages`)
        .set(auth(me.token)).send({ text: 'hello' }).expect(201);
      await http.post(`/chat/conversations/${convoId}/messages`)
        .set(auth(them.token)).send({ text: 'hi' }).expect(201);

      await http.post(`/safety/block/${them.id}`).set(auth(me.token)).send({}).expect(201);

      // And now neither of them can, with the same wording for both — the
      // blocked person must not learn that they were blocked.
      const mine = await http.post(`/chat/conversations/${convoId}/messages`)
        .set(auth(me.token)).send({ text: 'still here?' }).expect(403);
      const theirs = await http.post(`/chat/conversations/${convoId}/messages`)
        .set(auth(them.token)).send({ text: 'hello?' }).expect(403);

      expect(String(mine.body.message)).toBe(String(theirs.body.message));
      expect(String(theirs.body.message)).not.toMatch(/block/i);

      // Unblocking puts it back.
      await http.delete(`/safety/block/${them.id}`).set(auth(me.token)).expect(200);
      await http.post(`/chat/conversations/${convoId}/messages`)
        .set(auth(them.token)).send({ text: 'back' }).expect(201);
    });
  });

  describe('the staff queue', () => {
    it('is closed to a brand and a creator', async () => {
      const brand = await register('sf-q1@test.local');
      const creator = await register('sf-q2@test.local', 'CREATOR');
      await http.get('/ops/reports').set(auth(brand.token)).expect(403);
      await http.get('/ops/reports').set(auth(creator.token)).expect(403);
    });

    it('orders harassment ahead of an older ordinary report', async () => {
      const staff = await makeStaff('sf-staff1@test.local');
      const r1 = await register('sf-q3@test.local');
      const r2 = await register('sf-q4@test.local');
      const spammer = await register('sf-q5@test.local', 'CREATOR');
      const harasser = await register('sf-q6@test.local', 'CREATOR');

      // The spam report is filed first, so age alone would put it on top.
      await http.post(`/safety/report/${spammer.id}`).set(auth(r1.token))
        .send({ reason: 'SPAM', detail: 'Posting the same pitch everywhere.' }).expect(201);
      await http.post(`/safety/report/${harasser.id}`).set(auth(r2.token))
        .send(REPORT).expect(201);

      const queue = await http.get('/ops/reports').set(auth(staff)).expect(200);
      expect(queue.body).toHaveLength(2);
      expect(queue.body[0].subject.id).toBe(harasser.id);
      expect(queue.body[0].urgency).toBe('urgent');
      expect(queue.body[1].urgency).toBe('normal');
    });

    it('records a decision once and refuses to decide it twice', async () => {
      const staff = await makeStaff('sf-staff2@test.local');
      const reporter = await register('sf-q7@test.local');
      const subject = await register('sf-q8@test.local', 'CREATOR');

      const filed = await http.post(`/safety/report/${subject.id}`)
        .set(auth(reporter.token)).send(REPORT).expect(201);

      const decided = await http.post(`/ops/reports/${filed.body.id}/decide`)
        .set(auth(staff)).send({ status: 'UPHELD', resolution: 'Warned, account restricted.' })
        .expect(201);
      expect(decided.body.status).toBe('UPHELD');
      expect(decided.body.reviewedAt).toBeTruthy();

      await http.post(`/ops/reports/${filed.body.id}/decide`)
        .set(auth(staff)).send({ status: 'DISMISSED', resolution: 'Changed my mind.' })
        .expect(403);
    });

    it('lets the same reporter file again once the first is closed', async () => {
      // Two separate incidents are two reports. Collapsing them would hide a
      // pattern, which is the thing staff most need to see.
      const staff = await makeStaff('sf-staff3@test.local');
      const reporter = await register('sf-q9@test.local');
      const subject = await register('sf-q10@test.local', 'CREATOR');

      const first = await http.post(`/safety/report/${subject.id}`)
        .set(auth(reporter.token)).send(REPORT).expect(201);
      await http.post(`/ops/reports/${first.body.id}/decide`)
        .set(auth(staff)).send({ status: 'DISMISSED', resolution: 'Not enough to act on.' })
        .expect(201);

      await http.post(`/safety/report/${subject.id}`)
        .set(auth(reporter.token)).send(REPORT).expect(201);
    });

    it('promotes a report about somebody already found against', async () => {
      const staff = await makeStaff('sf-staff4@test.local');
      const reporter = await register('sf-q11@test.local');
      const other = await register('sf-q12@test.local');
      const repeat = await register('sf-q13@test.local', 'CREATOR');

      const first = await http.post(`/safety/report/${repeat.id}`)
        .set(auth(reporter.token)).send({ reason: 'SPAM', detail: 'Same pitch to everyone.' })
        .expect(201);
      await http.post(`/ops/reports/${first.body.id}/decide`)
        .set(auth(staff)).send({ status: 'UPHELD', resolution: 'Warned.' }).expect(201);

      // An ordinary reason, about a person staff have already upheld one
      // against. It is not a fresh accusation and the queue must not read it
      // as one.
      await http.post(`/safety/report/${repeat.id}`).set(auth(other.token))
        .send({ reason: 'OTHER', detail: 'Doing it again after the warning.' }).expect(201);

      const queue = await http.get('/ops/reports').set(auth(staff)).expect(200);
      expect(queue.body).toHaveLength(1);
      expect(queue.body[0].urgency).toBe('urgent');
      expect(queue.body[0].priorUpheld).toBe(1);
    });
  });
});
