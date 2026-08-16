import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');
import { LedgerAccountType, LedgerDirection, UserRole } from '@prisma/client';

import { PrismaService } from '../src/common/prisma.service';
import { IntegrityService } from '../src/integrity/integrity.service';
import { LedgerService } from '../src/ledger/ledger.service';
import { assertTestDatabase, bootE2E, mockProvider, resetDb } from './app.e2e';
import { paymentWebhook, signWebhook } from './payment-provider.mock';

assertTestDatabase();

/**
 * Proving the detector can fail.
 *
 * A checker that has only ever been run against a healthy database has not been
 * tested — it has been demonstrated. `reconcile()` is the cautionary example:
 * it returned green for two years of development because it is green by
 * construction, and nobody noticed because nobody had ever seen it red.
 *
 * So every invariant here is exercised twice. Once against a real deal built
 * through the real endpoints, which must come back clean. Then again with one
 * specific corruption introduced directly into the database — the kind a bug
 * would produce — which must come back CRITICAL, naming the right invariant and
 * the right resource.
 *
 * The corruptions are written with raw Prisma rather than through the services,
 * because that is the whole point: they are states the services are supposed to
 * make impossible, and the detector's job is to notice if one ever becomes
 * possible.
 */
describe('money integrity detector (e2e)', () => {
  let app: NestExpressApplication;
  let http: request.SuperTest<request.Test>;
  let prisma: PrismaService;
  let ledger: LedgerService;
  let integrity: IntegrityService;

  const AGREED = 600_000;
  const MILESTONE = 300_000;
  const MILESTONE_NET = 285_000;

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    ledger = app.get(LedgerService);
    integrity = app.get(IntegrityService);
  });

  afterAll(async () => await app?.close());

  beforeEach(async () => {
    await resetDb(app);
    mockProvider.reset();
  });

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const idOf = (t: string) => JSON.parse(Buffer.from(t.split('.')[1], 'base64').toString()).sub as string;

  const register = async (email: string, role: 'BRAND' | 'CREATOR') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role }).expect(201);
    const token = res.body.accessToken as string;
    if (role === 'BRAND') await http.put('/users/me').set(auth(token)).send({ phone: '9999999999' });
    return token;
  };

  const deliver = (payload: unknown) => {
    const { body, signature, timestamp } = signWebhook(payload);
    return http.post('/webhooks/cashfree')
      .set('Content-Type', 'application/json')
      .set('x-webhook-signature', signature)
      .set('x-webhook-timestamp', timestamp)
      .send(body);
  };

  /** A funded deal with two milestones, through the real endpoints. */
  async function fundedDeal(suffix: string) {
    const brand = await register(`mib-${suffix}@instilify.com`, 'BRAND');
    const creator = await register(`mic-${suffix}@instilify.com`, 'CREATOR');
    const creatorId = idOf(creator);

    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({ title: `Integrity ${suffix}`, description: 'x', budgetTotal: 1_000_000, maxCreators: 1, status: 'ACTIVE' })
      .expect(201);
    const campaignId = campaign.body.id as string;

    await http.post(`/campaigns/${campaignId}/invite`).set(auth(brand))
      .send({ creatorId, message: 'Two reels for our launch, please.', amount: AGREED }).expect(201);
    const inbox = await http.get('/campaigns/applications/mine').set(auth(creator)).expect(200);
    await http.post(`/offers/${inbox.body[0].offers[0].id}/accept`).set(auth(creator)).expect(201);

    const funded = await http.post('/wallet/escrow/fund').set(auth(brand))
      .send({ campaignId, creatorUserId: creatorId, amount: AGREED }).expect(201);
    const escrowId = funded.body.escrow.id as string;
    await deliver(paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'success')).expect(201);

    const milestones: string[] = [];
    for (const title of ['First reel', 'Second reel']) {
      const ms = await http.post(`/campaigns/${campaignId}/milestones`).set(auth(brand))
        .send({ title, amount: MILESTONE, dueDate: '2026-12-31' }).expect(201);
      await http.post(`/milestones/${ms.body.id}/assign`).set(auth(brand)).send({ creatorId }).expect(201);
      milestones.push(ms.body.id as string);
    }
    return { brand, creator, creatorId, campaignId, escrowId, milestones };
  }

  async function releaseOne(deal: Awaited<ReturnType<typeof fundedDeal>>) {
    const [first] = deal.milestones;
    await http.post(`/milestones/${first}/start`).set(auth(deal.creator)).expect(201);
    await http.post(`/milestones/${first}/submit`).set(auth(deal.creator))
      .send({ deliverableUrl: 'https://cdn.example.com/a.mp4' }).expect(201);
    await http.post(`/milestones/${first}/approve`).set(auth(deal.brand)).expect(201);
    await http.post('/wallet/escrow/release').set(auth(deal.brand))
      .send({ escrowId: deal.escrowId, creatorUserId: deal.creatorId, amount: MILESTONE_NET, milestoneId: first })
      .expect(201);
  }

  /** Both milestones delivered, approved and paid. Escrow ends RELEASED. */
  async function releaseFully(deal: Awaited<ReturnType<typeof fundedDeal>>) {
    await releaseOne(deal);
    const [, second] = deal.milestones;
    await http.post(`/milestones/${second}/start`).set(auth(deal.creator)).expect(201);
    await http.post(`/milestones/${second}/submit`).set(auth(deal.creator))
      .send({ deliverableUrl: 'https://cdn.example.com/b.mp4' }).expect(201);
    await http.post(`/milestones/${second}/approve`).set(auth(deal.brand)).expect(201);
    await http.post('/wallet/escrow/release').set(auth(deal.brand))
      .send({ escrowId: deal.escrowId, creatorUserId: deal.creatorId, amount: MILESTONE_NET, milestoneId: second })
      .expect(201);
  }

  /** Writes entries straight into the ledger, bypassing `post()`. */
  async function forgeEntry(accountType: LedgerAccountType, direction: LedgerDirection, amount: bigint, opts: {
    refType?: string; refId?: string; userId?: string;
  } = {}) {
    const accountId = await ledger.accountFor({ type: accountType, userId: opts.userId });
    const posting = await prisma.ledgerPosting.create({
      data: {
        idempotencyKey: `forged:${Math.random()}`,
        description: 'Forged by a test fixture',
        refType: opts.refType,
        refId: opts.refId,
      },
    });
    await prisma.ledgerEntry.create({
      data: { postingId: posting.id, accountId, direction, amount, currency: 'INR' },
    });
    return posting.id;
  }

  const critical = (r: Awaited<ReturnType<IntegrityService['check']>>, invariant: string) =>
    r.violations.filter((v) => v.invariant === invariant && v.severity === 'CRITICAL');

  // ── The healthy baseline ─────────────────────────────────────────────

  describe('a healthy system', () => {
    it('passes every invariant on a funded deal', async () => {
      await fundedDeal('healthy');
      const result = await integrity.check();
      expect(result.violations).toEqual([]);
      expect(result.healthy).toBe(true);
    });

    it('passes after a partial release', async () => {
      const deal = await fundedDeal('partial');
      await releaseOne(deal);
      const result = await integrity.check();
      expect(result.violations).toEqual([]);
    });

    it('passes after a full release', async () => {
      const deal = await fundedDeal('full');
      await releaseOne(deal);
      const [, second] = deal.milestones;
      await http.post(`/milestones/${second}/start`).set(auth(deal.creator)).expect(201);
      await http.post(`/milestones/${second}/submit`).set(auth(deal.creator))
        .send({ deliverableUrl: 'https://cdn.example.com/b.mp4' }).expect(201);
      await http.post(`/milestones/${second}/approve`).set(auth(deal.brand)).expect(201);
      await http.post('/wallet/escrow/release').set(auth(deal.brand))
        .send({ escrowId: deal.escrowId, creatorUserId: deal.creatorId, amount: MILESTONE_NET, milestoneId: second })
        .expect(201);

      expect((await prisma.escrow.findUnique({ where: { id: deal.escrowId } }))?.status).toBe('RELEASED');
      const result = await integrity.check();
      expect(result.violations).toEqual([]);
    });

    it('passes on an empty database', async () => {
      const result = await integrity.check();
      expect(result.healthy).toBe(true);
    });
  });

  // ── A. Negative account ──────────────────────────────────────────────

  it('FAILS on a negative escrow account', async () => {
    // The state P0-2 could produce: a refund larger than what is held.
    await fundedDeal('negative');
    await forgeEntry(LedgerAccountType.ESCROW_HELD, LedgerDirection.DEBIT, 900_000n);

    const result = await integrity.check();
    expect(result.healthy).toBe(false);
    expect(critical(result, 'account-non-negative')).toHaveLength(1);
    expect(critical(result, 'account-non-negative')[0].actual).toBe('-300000');

    // And the old check still says everything is fine, which is the point.
    expect((await ledger.reconcile()).balanced).toBe(false);
  });

  it('FAILS on a negative creator balance', async () => {
    const deal = await fundedDeal('negcreator');
    await releaseOne(deal);
    await forgeEntry(LedgerAccountType.USER_AVAILABLE, LedgerDirection.DEBIT, 400_000n, {
      userId: deal.creatorId,
    });

    const result = await integrity.check();
    expect(critical(result, 'account-non-negative')).toHaveLength(1);
  });

  // ── B. Wrong escrow attribution ──────────────────────────────────────

  it('FAILS when money is attributed to the wrong escrow', async () => {
    /**
     * The corruption that the global check is blindest to.
     *
     * Both legs balance and both accounts are correct — only the *reference*
     * is wrong, so ESCROW_HELD holds the right total overall while two escrows
     * each disagree with their own columns. `reconcile()` reports balanced.
     */
    const a = await fundedDeal('attr-a');
    const b = await fundedDeal('attr-b');

    const escrowAcct = await ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD });
    const cashAcct = await ledger.accountFor({ type: LedgerAccountType.PLATFORM_CASH });
    const posting = await prisma.ledgerPosting.create({
      data: { idempotencyKey: 'forged:misattributed', description: 'x', refType: 'escrow', refId: b.escrowId },
    });
    await prisma.ledgerEntry.createMany({
      data: [
        { postingId: posting.id, accountId: escrowAcct, direction: LedgerDirection.DEBIT, amount: 100_000n, currency: 'INR' },
        { postingId: posting.id, accountId: cashAcct, direction: LedgerDirection.CREDIT, amount: 100_000n, currency: 'INR' },
      ],
    });

    expect((await ledger.reconcile()).balanced).toBe(true); // ← blind
    const result = await integrity.check();
    const found = critical(result, 'escrow-held-attribution');
    expect(found).toHaveLength(1);
    expect(found[0].resourceId).toBe(b.escrowId);
    expect(found[0].expected).toBe('600000');
    expect(found[0].actual).toBe('500000');
    expect(a.escrowId).not.toBe(found[0].resourceId);
  });

  // ── C. Stranded terminal escrow ──────────────────────────────────────

  it('FAILS on a RELEASED escrow that still holds money', async () => {
    // Exactly the shape the original P0 produced: terminal state, money left,
    // and no code path able to move it.
    const deal = await fundedDeal('stranded');
    await prisma.escrow.update({
      where: { id: deal.escrowId },
      data: { status: 'RELEASED', releasedAmount: 570_000n },
    });

    const result = await integrity.check();
    expect(critical(result, 'terminal-escrow-empty')).toHaveLength(1);
    expect(critical(result, 'terminal-escrow-empty')[0].actual).toBe('600000');
  });

  it('FAILS on a CANCELLED escrow holding money with no refund to return it', async () => {
    // The state the cancellation rollback used to leave behind.
    const deal = await fundedDeal('nocancelrefund');
    await prisma.escrow.update({ where: { id: deal.escrowId }, data: { status: 'CANCELLED' } });

    const result = await integrity.check();
    expect(critical(result, 'cancelled-escrow-has-refund')).toHaveLength(1);
  });

  it('does NOT fail a cancelled escrow whose refund is still in flight', async () => {
    // A legitimate window, not an incident. Crying wolf here is how a detector
    // gets switched off.
    const deal = await fundedDeal('inflight');
    await prisma.escrow.update({ where: { id: deal.escrowId }, data: { status: 'CANCELLED' } });
    await prisma.refund.create({
      data: {
        escrowId: deal.escrowId,
        amount: 600_000n,
        status: 'PROCESSING',
        idempotencyKey: `deal-cancel:${deal.escrowId}`,
      },
    });

    const result = await integrity.check();
    expect(critical(result, 'cancelled-escrow-has-refund')).toHaveLength(0);
  });

  // ── D. Wallet cache drift ────────────────────────────────────────────

  it('FAILS on wallet cache drift', async () => {
    const deal = await fundedDeal('drift');
    await releaseOne(deal);

    const wallet = await prisma.wallet.findFirst({ where: { userId: deal.creatorId } });
    await prisma.wallet.update({ where: { id: wallet!.id }, data: { balance: 999_999n } });

    const result = await integrity.check();
    const found = result.violations.filter((v) => v.invariant === 'wallet-cache-drift');
    expect(found).toHaveLength(1);
    expect(found[0].expected).toBe('285000');
    expect(found[0].actual).toBe('999999');
    // A warning: nothing is lost or created, so it must not drown the criticals.
    expect(found[0].severity).toBe('WARNING');
  });

  // ── E. Withdrawal reservation ────────────────────────────────────────

  it('FAILS when a settled payout returned its reservation anyway', async () => {
    /**
     * The double-credit shape: a payout that settled *and* was reversed. The
     * creator would be paid twice — once by the bank, once back into their
     * balance — and the books would still balance.
     */
    const deal = await fundedDeal('doublepay');
    await releaseOne(deal);

    const wallet = await prisma.wallet.findFirst({ where: { userId: deal.creatorId } });
    const withdrawal = await prisma.withdrawal.create({
      data: {
        userId: deal.creatorId,
        walletId: wallet!.id,
        amount: 285_000n,
        netAmount: 285_000n,
        provider: 'CASHFREE',
        status: 'COMPLETED',
      },
    });
    await forgeEntry(LedgerAccountType.USER_AVAILABLE, LedgerDirection.DEBIT, 285_000n, {
      refType: 'withdrawal', refId: withdrawal.id, userId: deal.creatorId,
    });
    const reversal = await prisma.ledgerPosting.create({
      data: {
        idempotencyKey: `withdrawal-reversal:${withdrawal.id}`,
        description: 'x', refType: 'withdrawal', refId: withdrawal.id,
      },
    });
    await prisma.ledgerEntry.create({
      data: {
        postingId: reversal.id,
        accountId: await ledger.accountFor({ type: LedgerAccountType.USER_AVAILABLE, userId: deal.creatorId }),
        direction: LedgerDirection.CREDIT,
        amount: 285_000n,
        currency: 'INR',
      },
    });

    const result = await integrity.check();
    expect(critical(result, 'withdrawal-reservation-release')).toHaveLength(1);
  });

  it('FAILS when a withdrawal reserved the wrong amount', async () => {
    const deal = await fundedDeal('wrongres');
    await releaseOne(deal);
    const wallet = await prisma.wallet.findFirst({ where: { userId: deal.creatorId } });
    const withdrawal = await prisma.withdrawal.create({
      data: {
        userId: deal.creatorId, walletId: wallet!.id,
        amount: 285_000n, netAmount: 285_000n, provider: 'CASHFREE', status: 'PENDING',
      },
    });
    await forgeEntry(LedgerAccountType.USER_AVAILABLE, LedgerDirection.DEBIT, 100_000n, {
      refType: 'withdrawal', refId: withdrawal.id, userId: deal.creatorId,
    });

    const result = await integrity.check();
    const found = critical(result, 'withdrawal-reservation');
    expect(found).toHaveLength(1);
    expect(found[0].expected).toBe('285000');
    expect(found[0].actual).toBe('100000');
  });

  // ── F. Platform fee ──────────────────────────────────────────────────

  it('FAILS on a fee earned where nothing was released', async () => {
    const deal = await fundedDeal('unearned');
    await forgeEntry(LedgerAccountType.PLATFORM_FEE, LedgerDirection.CREDIT, 30_000n, {
      refType: 'escrow', refId: deal.escrowId,
    });

    const result = await integrity.check();
    expect(critical(result, 'platform-fee-unearned')).toHaveLength(1);
  });

  it('FAILS on a fee taken twice', async () => {
    const deal = await fundedDeal('doublefee');
    await releaseFully(deal);
    // The real fee posted when the escrow completed. This is a *second* one
    // under a different key — which the ledger's own idempotency cannot
    // prevent, precisely because the key is different.
    await forgeEntry(LedgerAccountType.PLATFORM_FEE, LedgerDirection.CREDIT, 30_000n, {
      refType: 'escrow', refId: deal.escrowId,
    });

    const result = await integrity.check();
    expect(critical(result, 'platform-fee-overcharged')).toHaveLength(1);
  });

  // ── The operations surface ───────────────────────────────────────────

  describe('through the operations console', () => {
    const makeStaff = async (email: string) => {
      await register(email, 'CREATOR');
      await prisma.user.update({ where: { email }, data: { role: UserRole.ADMIN } });
      const res = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);
      return res.body.accessToken as string;
    };

    it('reports healthy for a real deal', async () => {
      await fundedDeal('ops-ok');
      const staff = await makeStaff('mi-staff@instilify.com');
      const res = await http.get('/ops/integrity').set(auth(staff)).expect(200);
      expect(res.body.healthy).toBe(true);
      expect(res.body.counts.critical).toBe(0);
    });

    it('reports the violation with enough detail to act on', async () => {
      const deal = await fundedDeal('ops-bad');
      await prisma.escrow.update({ where: { id: deal.escrowId }, data: { status: 'RELEASED' } });

      const staff = await makeStaff('mi-staff2@instilify.com');
      const res = await http.get('/ops/integrity').set(auth(staff)).expect(200);
      expect(res.body.healthy).toBe(false);
      const v = res.body.violations.find((x: any) => x.invariant === 'terminal-escrow-empty');
      expect(v).toMatchObject({ severity: 'CRITICAL', resourceType: 'escrow', resourceId: deal.escrowId });
      expect(v.expected).toBe('0');
      expect(v.detail).toContain('RELEASED');
    });

    it('audits every run', async () => {
      const staff = await makeStaff('mi-staff3@instilify.com');
      await http.get('/ops/integrity').set(auth(staff)).expect(200);
      const audit = await prisma.auditLog.findFirst({
        where: { action: 'ops.integrity_checked' },
        orderBy: { createdAt: 'desc' },
      });
      expect(audit).not.toBeNull();
      expect(audit!.userId).toBe(idOf(staff));
    });

    it('does not move any money', async () => {
      const deal = await fundedDeal('ops-readonly');
      const before = await prisma.ledgerEntry.count();
      const escrowBefore = await prisma.escrow.findUnique({ where: { id: deal.escrowId } });

      const staff = await makeStaff('mi-staff4@instilify.com');
      await http.get('/ops/integrity').set(auth(staff)).expect(200);

      expect(await prisma.ledgerEntry.count()).toBe(before);
      expect(await prisma.escrow.findUnique({ where: { id: deal.escrowId } })).toEqual(escrowBefore);
    });

    it('is not available to an ordinary user', async () => {
      const creator = await register('mi-nobody@instilify.com', 'CREATOR');
      await http.get('/ops/integrity').set(auth(creator)).expect(403);
    });

    it('is not available without a token', async () => {
      await http.get('/ops/integrity').expect(401);
    });
  });
});
