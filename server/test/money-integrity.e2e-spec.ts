import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');
import { LedgerAccountType, LedgerDirection, UserRole } from '@prisma/client';

import { PrismaService } from '../src/common/prisma.service';
import { IntegrityService } from '../src/integrity/integrity.service';
import { LedgerService } from '../src/ledger/ledger.service';
import { assertTestDatabase, bootE2E, closeE2E, mockProvider, payableFor, resetDb } from './app.e2e';
import { paymentWebhook, refundWebhook, signWebhook, transferWebhook } from './payment-provider.mock';
import { pendingOfferId } from './fixtures';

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
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let ledger: LedgerService;
  let integrity: IntegrityService;

  const AGREED = 600_000;
  const MILESTONE = 300_000;

  /**
   * What a release will actually accept for one milestone, asked rather than
   * assumed.
   *
   * This was `MILESTONE_NET = 285_000`, which was 95% of the milestone and
   * correct while the fee was the only thing withheld. Funding now snapshots
   * GST on the fee and the s.194-O deduction beside it, so every release in
   * this file began failing with a 400 while the arithmetic it was guarding
   * was perfectly right.
   *
   * `GET /wallet/escrow/:id/releasable` exists precisely so a caller does not
   * have to reimplement the split — "so the app does not have to reimplement
   * the fee split to know what amount a release will accept" — and it mirrors
   * `releaseEscrow`, last-milestone sweep included. Using it here means this
   * file tests what it is for, which is that the books stay balanced, and stops
   * pinning a fee policy it has no opinion about.
   */
  const netFor = (deal: { brand: string; escrowId: string }, milestoneId: string) =>
    payableFor(http, deal.brand, deal.escrowId, milestoneId);

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    ledger = app.get(LedgerService);
    integrity = app.get(IntegrityService);
  });

  afterAll(async () => await closeE2E(app));

  beforeEach(async () => {
    await resetDb(app);
    mockProvider.reset();
  });

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const idOf = (t: string) => JSON.parse(Buffer.from(t.split('.')[1], 'base64').toString()).sub as string;

  /**
   * Connecting a payout destination now needs a fresh step-up proof, because
   * the route decides where money lands and an access token alone is not
   * enough. These creators have no second factor, so the password is the
   * factor -- the same path a real creator without 2FA takes.
   */
  const connectPayoutFor = async (creatorToken: string) => {
    const proof = await http.post('/auth/step-up').set(auth(creatorToken))
      .send({ action: 'CHANGE_PAYOUT_ACCOUNT', password: 'password123' }).expect(200);
    return http.post('/wallet/payout/account').set(auth(creatorToken))
      .send({
        phone: '9888888888',
        name: 'A Creator',
        vpa: 'creator@upi',
        stepUpToken: proof.body.stepUpToken,
      })
      .expect(201);
  };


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
    const offerId = await pendingOfferId(http, creator, campaignId);
    await http.post(`/offers/${offerId}/accept`).set(auth(creator)).expect(201);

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
    /*
     * The split this escrow was actually funded with. Every figure below used
     * to be written down — 570,000 for the creator's pool, 285,000 a milestone
     * — which was right while the platform fee was the only thing withheld.
     */
    const escrow = await prisma.escrow.findUnique({ where: { id: escrowId } });
    return {
      brand, creator, creatorId, campaignId, escrowId, milestones,
      creatorAmount: escrow!.creatorAmount,
    };
  }

  async function releaseOne(deal: Awaited<ReturnType<typeof fundedDeal>>): Promise<number> {
    const [first] = deal.milestones;
    await http.post(`/milestones/${first}/start`).set(auth(deal.creator)).expect(201);
    await http.post(`/milestones/${first}/submit`).set(auth(deal.creator))
      .send({ deliverableUrl: 'https://cdn.example.com/a.mp4' }).expect(201);
    await http.post(`/milestones/${first}/approve`).set(auth(deal.brand)).expect(201);
    const net = await netFor(deal, first);
    await http.post('/wallet/escrow/release').set(auth(deal.brand))
      .send({
        escrowId: deal.escrowId,
        creatorUserId: deal.creatorId,
        amount: net,
        milestoneId: first,
      })
      .expect(201);
    return net;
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
      .send({
        escrowId: deal.escrowId,
        creatorUserId: deal.creatorId,
        amount: await netFor(deal, second),
        milestoneId: second,
      })
      .expect(201);
  }

  /**
   * Writes a *balanced* posting straight into the ledger, bypassing `post()`.
   *
   * Realistic corruption looks like this: both legs present, the arithmetic
   * perfect, and the meaning wrong. A one-legged entry is easy to catch and is
   * not a shape any bug in this codebase can produce, because `post()` refuses
   * to write one.
   */
  async function forgePosting(
    key: string,
    legs: { type: LedgerAccountType; direction: LedgerDirection; amount: bigint; userId?: string }[],
    ref: { refType?: string; refId?: string } = {},
  ) {
    const posting = await prisma.ledgerPosting.create({
      data: { idempotencyKey: key, description: 'Forged by a test fixture', ...ref },
    });
    for (const leg of legs) {
      await prisma.ledgerEntry.create({
        data: {
          postingId: posting.id,
          accountId: await ledger.accountFor({ type: leg.type, userId: leg.userId }),
          direction: leg.direction,
          amount: leg.amount,
          currency: 'INR',
        },
      });
    }
    return posting.id;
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

  /** ESCROW_HELD still attributable to one escrow. */
  async function heldFor(escrowId: string): Promise<bigint> {
    const refunds = await prisma.refund.findMany({ where: { escrowId }, select: { id: true } });
    const entries = await prisma.ledgerEntry.findMany({
      where: {
        account: { type: LedgerAccountType.ESCROW_HELD },
        posting: {
          OR: [
            { refType: 'escrow', refId: escrowId },
            { refType: 'refund', refId: { in: refunds.map((r) => r.id) } },
          ],
        },
      },
      select: { direction: true, amount: true },
    });
    return entries.reduce(
      (sum, e) => sum + (e.direction === LedgerDirection.CREDIT ? e.amount : -e.amount),
      0n,
    );
  }

  /** Every CRITICAL, whatever the invariant. */
  const criticalsAll = async () =>
    (await integrity.check()).violations.filter((v) => v.severity === 'CRITICAL');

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
        .send({
          escrowId: deal.escrowId,
          creatorUserId: deal.creatorId,
          amount: await netFor(deal, second),
          milestoneId: second,
        })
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

    await forgePosting(
      'forged:misattributed',
      [
        { type: LedgerAccountType.ESCROW_HELD, direction: LedgerDirection.DEBIT, amount: 100_000n },
        { type: LedgerAccountType.PLATFORM_CASH, direction: LedgerDirection.CREDIT, amount: 100_000n },
      ],
      { refType: 'escrow', refId: b.escrowId },
    );

    expect((await ledger.reconcile()).balanced).toBe(true); // ← blind
    const result = await integrity.check();
    // Money left an escrow for a reason nothing in the system can name.
    const found = critical(result, 'escrow-movement-unclassified');
    expect(found).toHaveLength(1);
    expect(found[0].detail).toContain('forged:misattributed');
    expect(a.escrowId).not.toBe(b.escrowId);
  });

  // ── C. Stranded terminal escrow ──────────────────────────────────────

  it('FAILS on a RELEASED escrow that still holds money', async () => {
    // Exactly the shape the original P0 produced: terminal state, money left,
    // and no code path able to move it.
    const deal = await fundedDeal('stranded');
    await prisma.escrow.update({ where: { id: deal.escrowId }, data: { status: 'RELEASED' } });

    const result = await integrity.check();
    expect(critical(result, 'terminal-escrow-empty')).toHaveLength(1);
    expect(critical(result, 'terminal-escrow-empty')[0].actual).toBe('600000');
  });

  it('FAILS on a CANCELLED escrow holding money with no refund to return it', async () => {
    // The state the cancellation rollback used to leave behind.
    const deal = await fundedDeal('nocancelrefund');
    await prisma.escrow.update({ where: { id: deal.escrowId }, data: { status: 'CANCELLED' } });

    const result = await integrity.check();
    expect(critical(result, 'closed-escrow-has-refund')).toHaveLength(1);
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
    expect(critical(result, 'closed-escrow-has-refund')).toHaveLength(0);
  });

  // ── The blind spot every other invariant has ─────────────────────────

  describe('money that reached the wrong creator', () => {
    /**
     * Right amount, right account type, **wrong person**.
     *
     * This is the corruption nothing else here can see. The escrow is debited
     * correctly, a creator's USER_AVAILABLE is credited correctly, the posting
     * balances, no account goes negative, the escrow's own held balance is
     * exactly right — and if the wallet cache is incremented for the same wrong
     * creator there is not even any drift to notice. `reconcile()` returns zero
     * and always will.
     *
     * The only question that catches it is who the escrow said should be paid.
     */
    async function payTheWrongCreator(suffix: string) {
      const deal = await fundedDeal(suffix);
      const stranger = await register(`mi-wrong-${suffix}@instilify.com`, 'CREATOR');
      const strangerId = idOf(stranger);

      await forgePosting(
        `escrow-release:${deal.escrowId}:285000`,
        [
          { type: LedgerAccountType.ESCROW_HELD, direction: LedgerDirection.DEBIT, amount: 285_000n },
          { type: LedgerAccountType.USER_AVAILABLE, direction: LedgerDirection.CREDIT, amount: 285_000n, userId: strangerId },
        ],
        { refType: 'escrow', refId: deal.escrowId },
      );
      // The escrow's own column agrees, so that cross-check passes too.
      await prisma.escrow.update({
        where: { id: deal.escrowId },
        data: { releasedAmount: 285_000n, status: 'PARTIAL_RELEASE' },
      });
      // And the cache is incremented for the same wrong creator, so there is
      // no drift either.
      await prisma.wallet.upsert({
        where: { userId: strangerId },
        create: { userId: strangerId, balance: 285_000n, totalEarned: 285_000n },
        update: { balance: 285_000n, totalEarned: 285_000n },
      });
      return { deal, strangerId };
    }

    it('leaves the old reconciliation completely satisfied', async () => {
      await payTheWrongCreator('recon');
      const recon = await ledger.reconcile();
      expect(recon.balanced).toBe(true);
      expect(recon.difference).toBe(0n);
    });

    it('leaves every balance-shaped invariant satisfied too', async () => {
      await payTheWrongCreator('balances');
      const result = await integrity.check();
      for (const blind of [
        'account-non-negative',
        'escrow-held-negative',
        'escrow-held-exceeds-funding',
        'released-amount-matches-ledger',
        'wallet-cache-drift',
      ]) {
        expect(result.violations.filter((v) => v.invariant === blind)).toEqual([]);
      }
    });

    it('and the detector FAILS anyway, naming the escrow and the wrong user', async () => {
      const { deal, strangerId } = await payTheWrongCreator('caught');
      const result = await integrity.check();

      const found = critical(result, 'escrow-credit-wrong-creator');
      expect(found).toHaveLength(1);
      expect(found[0].resourceId).toBe(deal.escrowId);
      expect(found[0].detail).toContain(strangerId);
      expect(found[0].detail).toContain(deal.creatorId);
      expect(result.healthy).toBe(false);
    });

    it('is happy when the right creator is paid', async () => {
      const deal = await fundedDeal('rightperson');
      await releaseOne(deal);
      const result = await integrity.check();
      expect(critical(result, 'escrow-credit-wrong-creator')).toEqual([]);
      expect(result.violations).toEqual([]);
    });

    it('flags a credit against an escrow that does not exist', async () => {
      const creator = await register('mi-ghost@instilify.com', 'CREATOR');
      await forgePosting(
        'escrow-release:ghost:1',
        [
          { type: LedgerAccountType.ESCROW_HELD, direction: LedgerDirection.DEBIT, amount: 1_000n },
          { type: LedgerAccountType.USER_AVAILABLE, direction: LedgerDirection.CREDIT, amount: 1_000n, userId: idOf(creator) },
        ],
        { refType: 'escrow', refId: 'no-such-escrow' },
      );
      const result = await integrity.check();
      expect(critical(result, 'escrow-credit-unattributable')).toHaveLength(1);
    });
  });

  // ── D. Wallet cache drift ────────────────────────────────────────────

  it('FAILS on wallet cache drift', async () => {
    const deal = await fundedDeal('drift');
    const released = await releaseOne(deal);

    const wallet = await prisma.wallet.findFirst({ where: { userId: deal.creatorId } });
    await prisma.wallet.update({ where: { id: wallet!.id }, data: { balance: 999_999n } });

    const result = await integrity.check();
    const found = result.violations.filter((v) => v.invariant === 'wallet-cache-drift');
    expect(found).toHaveLength(1);
    // What the ledger says the creator has, which is what was actually
    // released — not a figure written down when the fee was the only thing
    // withheld at funding.
    expect(found[0].expected).toBe(String(released));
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
    // The platform charging for work it never brokered.
    const deal = await fundedDeal('unearned');
    await forgePosting(
      `escrow-fee:${deal.escrowId}`,
      [
        { type: LedgerAccountType.ESCROW_HELD, direction: LedgerDirection.DEBIT, amount: 30_000n },
        { type: LedgerAccountType.PLATFORM_FEE, direction: LedgerDirection.CREDIT, amount: 30_000n },
      ],
      { refType: 'escrow', refId: deal.escrowId },
    );

    const result = await integrity.check();
    expect(critical(result, 'platform-fee-unearned')).toHaveLength(1);
  });

  it('FAILS on a fee taken twice', async () => {
    const deal = await fundedDeal('doublefee');
    await releaseFully(deal);
    // The real fee posted when the escrow completed. This is a *second* one
    // under a different key — which the ledger's own idempotency cannot
    // prevent, precisely because the key is different.
    await forgePosting(
      `escrow-fee:${deal.escrowId}:again`,
      [
        { type: LedgerAccountType.ESCROW_HELD, direction: LedgerDirection.DEBIT, amount: 30_000n },
        { type: LedgerAccountType.PLATFORM_FEE, direction: LedgerDirection.CREDIT, amount: 30_000n },
      ],
      { refType: 'escrow', refId: deal.escrowId },
    );

    const result = await integrity.check();
    expect(critical(result, 'platform-fee-overcharged')).toHaveLength(1);
  });

  // ── Every terminal outcome the system can produce ────────────────────

  /**
   * The matrix the previous detector failed.
   *
   * It derived what an escrow should hold from `releasedAmount`, and dispute
   * awards do not write that column — so a dispute resolved correctly in a
   * creator's favour came back CRITICAL. A detector that is wrong about healthy
   * outcomes gets switched off, and then it is worth nothing at all.
   *
   * Every path an escrow or a payout can finish on, asserted clean.
   */
  describe('every healthy terminal state', () => {
    const makeStaff = async (email: string) => {
      await register(email, 'CREATOR');
      await prisma.user.update({ where: { email }, data: { role: UserRole.ADMIN } });
      const res = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);
      return res.body.accessToken as string;
    };

    const deliver = (payload: unknown) => {
      const { body, signature, timestamp } = signWebhook(payload);
      return http.post('/webhooks/cashfree')
        .set('Content-Type', 'application/json')
        .set('x-webhook-signature', signature)
        .set('x-webhook-timestamp', timestamp)
        .send(body);
    };

    const clean = async () => (await integrity.check()).violations;

    it('1. fully released', async () => {
      const deal = await fundedDeal('t1');
      await releaseFully(deal);
      expect((await prisma.escrow.findUnique({ where: { id: deal.escrowId } }))?.status).toBe('RELEASED');
      expect(await clean()).toEqual([]);
    });

    it('2. partially released', async () => {
      const deal = await fundedDeal('t2');
      await releaseOne(deal);
      expect(await clean()).toEqual([]);
    });

    it('3. cancelled with nothing released', async () => {
      const deal = await fundedDeal('t3');
      const proposed = await http.post(`/escrows/${deal.escrowId}/cancellations`).set(auth(deal.brand))
        .send({ reason: 'The campaign was shelved.' }).expect(201);
      await http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(deal.creator)).expect(201);
      expect(await clean()).toEqual([]);
    });

    it('4. cancelled after a partial release', async () => {
      const deal = await fundedDeal('t4');
      await releaseOne(deal);
      const proposed = await http.post(`/escrows/${deal.escrowId}/cancellations`).set(auth(deal.brand))
        .send({ reason: 'Stopping here.' }).expect(201);
      await http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(deal.creator)).expect(201);
      expect(await clean()).toEqual([]);
    });

    it('5. refunded — the refund actually settled', async () => {
      const deal = await fundedDeal('t5');
      const order = mockProvider.orderForEscrow(deal.escrowId)!.orderId;
      const proposed = await http.post(`/escrows/${deal.escrowId}/cancellations`).set(auth(deal.brand))
        .send({ reason: 'Shelved.' }).expect(201);
      await http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(deal.creator)).expect(201);
      await deliver(refundWebhook(mockProvider.refundForOrder(order)!)).expect(201);

      expect(await heldFor(deal.escrowId)).toBe(0n);
      expect(await clean()).toEqual([]);
    });

    it('6. dispute awarded to the creator', async () => {
      /**
       * The case that made the previous detector unusable.
       *
       * A dispute award moves money out of ESCROW_HELD without touching
       * `releasedAmount`, and the old invariant expected the escrow to still
       * hold everything. It reported CRITICAL on a perfectly correct outcome.
       */
      const deal = await fundedDeal('t6');
      const dispute = await http.post('/disputes').set(auth(deal.creator))
        .send({ escrowId: deal.escrowId, reason: 'Delivered and approved but never released.' }).expect(201);
      const staff = await makeStaff('mi-t6-staff@instilify.com');
      await http.post(`/disputes/${dispute.body.id}/status`).set(auth(staff))
        .send({ status: 'UNDER_REVIEW' }).expect(201);
      await http.post(`/disputes/${dispute.body.id}/resolve`).set(auth(staff))
        .send({ amountBrand: 0, amountCreator: 600_000, resolution: 'Delivered as agreed.' }).expect(201);

      expect((await prisma.escrow.findUnique({ where: { id: deal.escrowId } }))?.status).toBe('RELEASED');
      expect(await heldFor(deal.escrowId)).toBe(0n);
      expect(await clean()).toEqual([]);
    });

    it('7. dispute refunded to the brand, through to settlement', async () => {
      const deal = await fundedDeal('t7');
      const order = mockProvider.orderForEscrow(deal.escrowId)!.orderId;
      const dispute = await http.post('/disputes').set(auth(deal.brand))
        .send({ escrowId: deal.escrowId, reason: 'Nothing was ever delivered.' }).expect(201);
      const staff = await makeStaff('mi-t7-staff@instilify.com');
      await http.post(`/disputes/${dispute.body.id}/status`).set(auth(staff))
        .send({ status: 'UNDER_REVIEW' }).expect(201);
      await http.post(`/disputes/${dispute.body.id}/resolve`).set(auth(staff))
        .send({ amountBrand: 600_000, amountCreator: 0, resolution: 'Nothing delivered.' }).expect(201);

      // Not REFUNDED yet — the provider only accepted the request.
      expect((await prisma.escrow.findUnique({ where: { id: deal.escrowId } }))?.status).toBe('DISPUTED');
      expect(await clean()).toEqual([]);

      await deliver(refundWebhook(mockProvider.refundForOrder(order)!)).expect(201);
      expect((await prisma.escrow.findUnique({ where: { id: deal.escrowId } }))?.status).toBe('REFUNDED');
      expect(await heldFor(deal.escrowId)).toBe(0n);
      expect(await clean()).toEqual([]);
    });

    it('8. payout completed', async () => {
      const deal = await fundedDeal('t8');
      const released = await releaseOne(deal);
      await connectPayoutFor(deal.creator);
      await http.post('/wallet/payout').set(auth(deal.creator)).send({ amount: released }).expect(201);
      const transfer = mockProvider.transfers.at(-1)!;
      await deliver(transferWebhook(transfer, 'success')).expect(201);
      expect(await clean()).toEqual([]);
    });

    it('9. payout failed before settling', async () => {
      const deal = await fundedDeal('t9');
      const released = await releaseOne(deal);
      await connectPayoutFor(deal.creator);
      await http.post('/wallet/payout').set(auth(deal.creator)).send({ amount: released }).expect(201);
      const transfer = mockProvider.transfers.at(-1)!;
      await deliver(transferWebhook(transfer, 'failed')).expect(201);
      expect(await clean()).toEqual([]);
    });

    it('10. payout reversed after settling', async () => {
      const deal = await fundedDeal('t10');
      const released = await releaseOne(deal);
      await connectPayoutFor(deal.creator);
      await http.post('/wallet/payout').set(auth(deal.creator)).send({ amount: released }).expect(201);
      const transfer = mockProvider.transfers.at(-1)!;
      await deliver(transferWebhook(transfer, 'success')).expect(201);
      await deliver(transferWebhook(transfer, 'failed', { eventId: 'cftr_rev' })).expect(201);
      expect(await clean()).toEqual([]);
    });
  });

  // ── The cache is a cache, and nothing decides money from it ──────────

  /**
   * `wallet.balance` is written in five places, three of them outside the
   * ledger's own transaction, so it can drift. The question that matters is not
   * whether it drifts — it is whether anything *believes* it.
   *
   * Audited: every money decision reads the ledger. Payout sufficiency goes
   * through `postIfSufficient`, which locks the USER_AVAILABLE account row and
   * sums its entries; the balance endpoint, the financial dashboard and the
   * account-deletion gate all call `ledger.availableBalance`. The column is
   * read only by the drift diagnostic and by this detector.
   *
   * These tests make it wrong on purpose and prove all three properties.
   */
  describe('two releases arriving at once', () => {
    /**
     * The one thing standing between a creator and a double payout.
     *
     * `releaseEscrow` claims the escrow with a conditional update —
     * `updateMany({ where: { id, releasedAmount: <the value it read> } })` —
     * so a second request that read the same balance matches no row and is
     * refused. Everything else about the release rides on that claim: the
     * ledger postings, the wallet credit and the milestone close all sit
     * inside the same transaction.
     *
     * Nothing tested it. Twelve releases across eight e2e suites and not one
     * of them concurrent, so the compare-and-swap was load-bearing and
     * unexercised — the exact shape of thing that survives a refactor because
     * every test still passes without it.
     */
    it('pays once when the same release is fired twice at the same moment', async () => {
      const deal = await fundedDeal('race-release');
      const [first] = deal.milestones;
      await http.post(`/milestones/${first}/start`).set(auth(deal.creator)).expect(201);
      await http.post(`/milestones/${first}/submit`).set(auth(deal.creator))
        .send({ deliverableUrl: 'https://cdn.example.com/a.mp4' }).expect(201);
      await http.post(`/milestones/${first}/approve`).set(auth(deal.brand)).expect(201);

      // Asked once and reused: both requests must name the same amount, which
      // is the whole point of firing them together.
      const payable = await netFor(deal, first);
      const release = () =>
        http.post('/wallet/escrow/release').set(auth(deal.brand)).send({
          escrowId: deal.escrowId,
          creatorUserId: deal.creatorId,
          amount: payable,
          milestoneId: first,
        });

      const results = await Promise.all([release(), release()]);
      const ok = results.filter((r) => r.status === 201);
      expect(ok).toHaveLength(1);

      // The refusal must not be a 500: a race is an expected outcome here, and
      // the caller has to be able to tell "already done" from "server broke".
      const refused = results.find((r) => r.status !== 201)!;
      expect(refused.status).toBeGreaterThanOrEqual(400);
      expect(refused.status).toBeLessThan(500);

      // The money is what actually matters.
      const escrow = await prisma.escrow.findUnique({ where: { id: deal.escrowId } });
      expect(escrow?.releasedAmount).toBe(BigInt(payable));

      const balance = await http.get('/wallet/balance').set(auth(deal.creator)).expect(200);
      expect(BigInt(balance.body.available)).toBe(BigInt(payable));

      // And the ledger, which is the authority.
      const entries = await prisma.ledgerEntry.findMany();
      const net = entries.reduce(
        (sum, e) => sum + (e.direction === 'CREDIT' ? e.amount : -e.amount),
        0n,
      );
      expect(net).toBe(0n);
    });

    /**
     * Five at once, because two can pass by luck.
     *
     * A compare-and-swap that is subtly wrong — reading inside the transaction
     * rather than before it, say — can still serialise two requests and fall
     * apart under more.
     */
    it('pays once when five arrive together', async () => {
      const deal = await fundedDeal('race-release-five');
      const [first] = deal.milestones;
      await http.post(`/milestones/${first}/start`).set(auth(deal.creator)).expect(201);
      await http.post(`/milestones/${first}/submit`).set(auth(deal.creator))
        .send({ deliverableUrl: 'https://cdn.example.com/a.mp4' }).expect(201);
      await http.post(`/milestones/${first}/approve`).set(auth(deal.brand)).expect(201);

      const net = await netFor(deal, first);
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          http.post('/wallet/escrow/release').set(auth(deal.brand)).send({
            escrowId: deal.escrowId,
            creatorUserId: deal.creatorId,
            amount: net,
            milestoneId: first,
          }),
        ),
      );

      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status >= 500)).toHaveLength(0);

      const escrow = await prisma.escrow.findUnique({ where: { id: deal.escrowId } });
      expect(escrow?.releasedAmount).toBe(BigInt(net));

      const balance = await http.get('/wallet/balance').set(auth(deal.creator)).expect(200);
      expect(BigInt(balance.body.available)).toBe(BigInt(net));
    });
  });

  describe('what each side is told is being held', () => {
    /**
     * The creator was told nothing was held for them, ever.
     *
     * `getBalance` aggregated escrows on `brandId` alone, and the home hero
     * and wallet screen rendered that figure as "in escrow" for whoever was
     * signed in. So a creator with a fully funded deal saw a zero — the exact
     * fact escrow exists to prove to them, reported as its opposite.
     *
     * Both directions are asserted here. A fix that made the creator's number
     * right by widening the brand's filter would show a brand money it has
     * not committed, so neither number is safe to check on its own.
     */
    it('tells the brand what it committed and the creator what is theirs', async () => {
      const deal = await fundedDeal('held-both-sides');

      const brandView = await http.get('/wallet/balance').set(auth(deal.brand)).expect(200);
      // The gross: the brand has parted with the fee as well as the fee-less
      // amount, and both are out of its hands.
      expect(BigInt(brandView.body.escrow)).toBe(600_000n);
      expect(BigInt(brandView.body.heldForYou)).toBe(0n);

      const creatorView = await http.get('/wallet/balance').set(auth(deal.creator)).expect(200);
      // Net of the platform fee: what they will actually be paid, not what the
      // brand spent. Showing the gross here would overstate their earnings by
      // the fee on every screen that reads it.
      expect(BigInt(creatorView.body.heldForYou)).toBe(deal.creatorAmount);
      expect(BigInt(creatorView.body.escrow)).toBe(0n);
    });

    it('draws both figures down as milestones are paid', async () => {
      const deal = await fundedDeal('held-partial');
      const released = await releaseOne(deal);

      const brandView = await http.get('/wallet/balance').set(auth(deal.brand)).expect(200);
      expect(BigInt(brandView.body.escrow)).toBe(BigInt(AGREED) - BigInt(released));

      const creatorView = await http.get('/wallet/balance').set(auth(deal.creator)).expect(200);
      expect(BigInt(creatorView.body.heldForYou)).toBe(deal.creatorAmount - BigInt(released));
      // Released money is no longer held — it is spendable, and has to appear
      // in exactly one of the two places.
      expect(BigInt(creatorView.body.available)).toBe(BigInt(released));
    });

    /**
     * The brand's headline figure was `wallet.totalEarned`, a column only ever
     * incremented on a creator's wallet. So "Total funded" could not be
     * anything but zero, however much the brand had paid.
     *
     * Asserted through a release as well, because the obvious wrong fix is to
     * report what is currently held: that number falls as milestones are paid,
     * and a cumulative total that shrinks when a deal goes well is not a total.
     */
    it('keeps counting what the brand funded after the money is released', async () => {
      const deal = await fundedDeal('funded-total');

      const before = await http.get('/wallet/balance').set(auth(deal.brand)).expect(200);
      expect(BigInt(before.body.totalFunded)).toBe(600_000n);
      // A creator funds nothing, so their side of this stays empty.
      const creatorBefore = await http.get('/wallet/balance').set(auth(deal.creator)).expect(200);
      expect(BigInt(creatorBefore.body.totalFunded)).toBe(0n);

      await releaseFully(deal);

      const after = await http.get('/wallet/balance').set(auth(deal.brand)).expect(200);
      expect(BigInt(after.body.totalFunded)).toBe(600_000n);
      // ...while what is *held* has correctly gone to nothing.
      expect(BigInt(after.body.escrow)).toBe(0n);
    });

    it('holds nothing once the escrow is emptied', async () => {
      const deal = await fundedDeal('held-emptied');
      await releaseFully(deal);

      const creatorView = await http.get('/wallet/balance').set(auth(deal.creator)).expect(200);
      expect(BigInt(creatorView.body.heldForYou)).toBe(0n);
      // The whole creator pool, whatever the withholding at funding made it —
      // this was written as a flat 570,000 when the fee was the only deduction.
      expect(BigInt(creatorView.body.available)).toBe(deal.creatorAmount);

      const brandView = await http.get('/wallet/balance').set(auth(deal.brand)).expect(200);
      expect(BigInt(brandView.body.escrow)).toBe(0n);
    });
  });

  describe('when the wallet cache is wrong', () => {
    async function driftedCreator(suffix: string, cached: bigint) {
      const deal = await fundedDeal(suffix);
      const released = await releaseOne(deal);
      const wallet = await prisma.wallet.findFirst({ where: { userId: deal.creatorId } });
      await prisma.wallet.update({ where: { id: wallet!.id }, data: { balance: cached } });
      return { ...deal, released };
    }

    it('the balance shown comes from the ledger, not the column', async () => {
      const deal = await driftedCreator('cache-read', 99_999_999n);
      const res = await http.get('/wallet/balance').set(auth(deal.creator)).expect(200);
      expect(BigInt(res.body.available)).toBe(BigInt(deal.released));

      /**
       * The response no longer carries the cached column alongside it.
       *
       * `_cachedBalance` and `_drift` were cutover diagnostics, marked in the
       * service as dropping out once the column stopped being authoritative,
       * and they have. Drift is still caught — by `wallet-cache-drift` in the
       * integrity check below, which is where an invariant belongs rather than
       * on a response every client parses.
       *
       * Asserted as an absence, so this cannot quietly come back as a field
       * nothing reads.
       */
      expect(res.body).not.toHaveProperty('_cachedBalance');
      expect(res.body).not.toHaveProperty('_drift');
    });

    it('a payout cannot spend money the ledger does not have', async () => {
      /**
       * The decision that would actually lose money if the cache were trusted.
       * The creator's column says nine hundred thousand; the ledger says
       * 285,000; the payout must refuse anything above the ledger figure.
       */
      const deal = await driftedCreator('cache-payout', 900_000n);
      await connectPayoutFor(deal.creator);

      const res = await http.post('/wallet/payout').set(auth(deal.creator))
        .send({ amount: 900_000 });
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(res.body)).toMatch(/insufficient/i);

      // And the honest amount still goes through.
      await http.post('/wallet/payout').set(auth(deal.creator)).send({ amount: deal.released }).expect(201);
    });

    it('the detector reports the drift', async () => {
      const deal = await driftedCreator('cache-detect', 99_999_999n);
      const result = await integrity.check();
      const found = result.violations.filter((v) => v.invariant === 'wallet-cache-drift');
      expect(found).toHaveLength(1);
      expect(found[0].expected).toBe(String(deal.released));
      expect(found[0].actual).toBe('99999999');
      expect(deal.creatorId).toBeTruthy();
    });

    it('no money was created or lost by the drift', async () => {
      await driftedCreator('cache-nomoney', 99_999_999n);
      const recon = await ledger.reconcile();
      expect(recon.difference).toBe(0n);
      // Drift is a WARNING; nothing about the money itself is wrong.
      expect(await criticalsAll()).toEqual([]);
    });

    it('the cache can be rebuilt from the ledger, because it is derived', async () => {
      // Not an endpoint — the point is that the authoritative value is always
      // recomputable, so a drifted cache is a nuisance rather than a loss.
      const deal = await driftedCreator('cache-rebuild', 99_999_999n);
      const truth = await ledger.availableBalance(deal.creatorId);
      const wallet = await prisma.wallet.findFirst({ where: { userId: deal.creatorId } });
      await prisma.wallet.update({ where: { id: wallet!.id }, data: { balance: truth } });

      const result = await integrity.check();
      expect(result.violations.filter((v) => v.invariant === 'wallet-cache-drift')).toEqual([]);
    });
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
