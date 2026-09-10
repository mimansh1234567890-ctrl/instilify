import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');
import { LedgerAccountType } from '@prisma/client';

import { PrismaService } from '../src/common/prisma.service';
import { IntegrityService } from '../src/integrity/integrity.service';
import { LedgerService } from '../src/ledger/ledger.service';
import { ProviderUnknownError } from '../src/payments/payment-provider.interface';
import { assertTestDatabase, bootE2E, closeE2E, mockProvider, payableFor, resetDb } from './app.e2e';
import { paymentWebhook, refundWebhook, signWebhook } from './payment-provider.mock';
import { pendingOfferId } from './fixtures';

assertTestDatabase();

/**
 * The brand's money going back, end to end.
 *
 * Two bugs lived on this path and neither could be seen from the outside.
 *
 * The first was in cancellation: the provider was called, and if a *later*
 * local step failed the escrow was rolled back to FUNDED on the stated
 * assumption that "nothing moved" — while a refund the provider had already
 * accepted was on its way to the brand. The second was in the webhook: it
 * debited ESCROW_HELD by whatever the event said, without resolving which
 * escrow the refund belonged to, without checking the amount or the currency,
 * and without anything stopping the account going negative.
 *
 * Everything here runs through the real endpoints against a real ledger, and
 * every assertion ends at the integrity checker rather than at
 * `reconcile().difference === 0` — which stays green through all of it.
 */
describe('refund lifecycle (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let ledger: LedgerService;
  let integrity: IntegrityService;

  const AGREED = 600_000;
  const MILESTONE = 300_000;
  /*
   * The release amount is asked for, not assumed: see `payableFor`. This was
   * `const MILESTONE_NET = 285_000`, which stopped being the answer when
   * funding began withholding GST and TDS alongside the fee.
   */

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

  const held = async () =>
    ledger.balanceOf(await ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD }));

  const criticals = async () =>
    (await integrity.check()).violations.filter((v) => v.severity === 'CRITICAL');

  async function fundedDeal(suffix: string) {
    const brand = await register(`rfb-${suffix}@instilify.com`, 'BRAND');
    const creator = await register(`rfc-${suffix}@instilify.com`, 'CREATOR');
    const creatorId = idOf(creator);

    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({ title: `Refund ${suffix}`, description: 'x', budgetTotal: 1_000_000, maxCreators: 1, status: 'ACTIVE' })
      .expect(201);
    const campaignId = campaign.body.id as string;

    await http.post(`/campaigns/${campaignId}/invite`).set(auth(brand))
      .send({ creatorId, message: 'Two reels for our launch, please.', amount: AGREED }).expect(201);
    const offerId = await pendingOfferId(http, creator, campaignId);
    await http.post(`/offers/${offerId}/accept`).set(auth(creator)).expect(201);

    const funded = await http.post('/wallet/escrow/fund').set(auth(brand))
      .send({ campaignId, creatorUserId: creatorId, amount: AGREED }).expect(201);
    const escrowId = funded.body.escrow.id as string;
    const orderId = mockProvider.orderForEscrow(escrowId)!.orderId;
    await deliver(paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'success')).expect(201);

    const milestones: string[] = [];
    for (const title of ['First reel', 'Second reel']) {
      const ms = await http.post(`/campaigns/${campaignId}/milestones`).set(auth(brand))
        .send({ title, amount: MILESTONE, dueDate: '2026-12-31' }).expect(201);
      await http.post(`/milestones/${ms.body.id}/assign`).set(auth(brand)).send({ creatorId }).expect(201);
      milestones.push(ms.body.id as string);
    }
    return { brand, creator, creatorId, campaignId, escrowId, orderId, milestones };
  }

  async function releaseOne(deal: Awaited<ReturnType<typeof fundedDeal>>) {
    const [first] = deal.milestones;
    await http.post(`/milestones/${first}/start`).set(auth(deal.creator)).expect(201);
    await http.post(`/milestones/${first}/submit`).set(auth(deal.creator))
      .send({ deliverableUrl: 'https://cdn.example.com/a.mp4' }).expect(201);
    await http.post(`/milestones/${first}/approve`).set(auth(deal.brand)).expect(201);
    await http.post('/wallet/escrow/release').set(auth(deal.brand))
      .send({
        escrowId: deal.escrowId,
        creatorUserId: deal.creatorId,
        amount: await payableFor(http, deal.brand, deal.escrowId, first),
        milestoneId: first,
      })
      .expect(201);
  }

  /**
   * Propose and accept, returning the accept response.
   *
   * The status is returned rather than asserted so a caller can check for 503
   * (ambiguous) or 500 (refused) as easily as 201 — the three answers this path
   * now distinguishes.
   */
  async function cancel(deal: { brand: string; creator: string; escrowId: string }, expect201 = true) {
    const proposed = await http.post(`/escrows/${deal.escrowId}/cancellations`).set(auth(deal.brand))
      .send({ reason: 'The launch was pulled forward, we are stopping here.' }).expect(201);
    const res = await http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(deal.creator));
    if (expect201 && res.status !== 201) {
      throw new Error(`Cancellation failed: HTTP ${res.status} ${JSON.stringify(res.body)}`);
    }
    return res;
  }

  // ── The happy path, and the one number that should change ────────────

  describe('a cancelled deal, refunded', () => {
    it('records the refund before the provider is called', async () => {
      const deal = await fundedDeal('durable');
      await cancel(deal);

      const refund = await prisma.refund.findFirst({ where: { escrowId: deal.escrowId } });
      expect(refund).not.toBeNull();
      expect(refund!.amount).toBe(600_000n);
      expect(refund!.idempotencyKey).toBe(`deal-cancel:${deal.escrowId}`);
      // Accepted, not settled. Only the webhook says SUCCEEDED.
      expect(refund!.status).toBe('PROCESSING');
    });

    it('holds the money until the provider confirms', async () => {
      const deal = await fundedDeal('holds');
      await cancel(deal);
      expect(await held()).toBe(600_000n);
      expect(await criticals()).toEqual([]);
    });

    it('returns the money when the refund settles', async () => {
      const deal = await fundedDeal('settles');
      await cancel(deal);

      const refund = mockProvider.refundForOrder(deal.orderId)!;
      await deliver(refundWebhook(refund)).expect(201);

      expect(await held()).toBe(0n);
      const row = await prisma.refund.findFirst({ where: { escrowId: deal.escrowId } });
      expect(row!.status).toBe('SUCCEEDED');
      expect(row!.settledAt).toBeInstanceOf(Date);
      expect(await criticals()).toEqual([]);
    });

    it('attributes the refund to its escrow, so the books can be checked', async () => {
      // It used to reference the provider's own id, which belongs to no local
      // object — the reason the held-balance invariant was not computable.
      const deal = await fundedDeal('attrib');
      await cancel(deal);
      const refund = mockProvider.refundForOrder(deal.orderId)!;
      await deliver(refundWebhook(refund)).expect(201);

      const row = await prisma.refund.findFirst({ where: { escrowId: deal.escrowId } });
      const posting = await prisma.ledgerPosting.findFirst({
        where: { refType: 'refund', refId: row!.id },
      });
      expect(posting).not.toBeNull();
    });

    it('refunds only the balance after a partial release', async () => {
      const deal = await fundedDeal('partial');
      await releaseOne(deal);
      await cancel(deal);

      const refund = await prisma.refund.findFirst({ where: { escrowId: deal.escrowId } });
      // 600000 funded − 285000 paid − 15000 fee earned on that half.
      expect(refund!.amount).toBe(300_000n);

      await deliver(refundWebhook(mockProvider.refundForOrder(deal.orderId)!)).expect(201);
      expect(await held()).toBe(0n);
      expect(await criticals()).toEqual([]);
    });
  });

  // ── P0-2: what must never move the ledger ────────────────────────────

  describe('a refund event that should not be honoured', () => {
    async function cancelled(suffix: string) {
      const deal = await fundedDeal(suffix);
      await cancel(deal);
      return { ...deal, refund: mockProvider.refundForOrder(deal.orderId)! };
    }

    it('refuses one for more than was requested', async () => {
      const deal = await cancelled('toobig');
      await deliver(refundWebhook(deal.refund, 'SUCCESS', { amount: 900_000n })).expect(500);
      expect(await held()).toBe(600_000n);
      expect(await criticals()).toEqual([]);
    });

    it('refuses one in the wrong currency', async () => {
      const deal = await cancelled('wrongccy');
      await deliver(refundWebhook(deal.refund, 'SUCCESS', { currency: 'USD' })).expect(500);
      expect(await held()).toBe(600_000n);
      expect(await criticals()).toEqual([]);
    });

    it('refuses one for an escrow it has never seen', async () => {
      await fundedDeal('unknown');
      await deliver(
        refundWebhook(
          { refundId: 'made_up', orderId: 'order_never_existed', amount: 100_000n, currency: 'INR' },
          'SUCCESS',
        ),
      ).expect(500);
      expect(await held()).toBe(600_000n);
    });

    it('does not settle a refund the provider says is still pending', async () => {
      const deal = await cancelled('pending');
      await deliver(refundWebhook(deal.refund, 'PENDING')).expect(201);
      expect(await held()).toBe(600_000n);
      expect((await prisma.refund.findFirst({ where: { escrowId: deal.escrowId } }))!.status).toBe('PROCESSING');
    });

    it('does not settle one the provider says failed', async () => {
      const deal = await cancelled('failed');
      await deliver(refundWebhook(deal.refund, 'FAILED')).expect(201);
      expect(await held()).toBe(600_000n);
    });

    it('has one effect across ten deliveries', async () => {
      const deal = await cancelled('tenfold');
      for (let i = 0; i < 10; i++) {
        await deliver(refundWebhook(deal.refund, 'SUCCESS', { eventId: `dup_${i}` }));
      }
      expect(await held()).toBe(0n);
      expect(
        await prisma.ledgerEntry.count({ where: { posting: { refType: 'refund' } } }),
      ).toBe(2); // one balanced posting, two legs
      expect(await criticals()).toEqual([]);
    });

    it('is harmless when redelivered after settling', async () => {
      const deal = await cancelled('resettle');
      await deliver(refundWebhook(deal.refund)).expect(201);
      const res = await deliver(refundWebhook(deal.refund, 'SUCCESS', { eventId: 'later' })).expect(201);
      expect(res.body.status).toBe('ignored');
      expect(await held()).toBe(0n);
      expect(await criticals()).toEqual([]);
    });

    it('never lets the escrow account go negative', async () => {
      // Settle it, then try to settle it again for the same amount under a
      // fresh event id — the exact sequence that drove ESCROW_HELD below zero.
      const deal = await cancelled('negative');
      await deliver(refundWebhook(deal.refund)).expect(201);
      await deliver(refundWebhook(deal.refund, 'SUCCESS', { eventId: 'again' })).expect(201);

      expect(await held()).toBe(0n);
      const negatives = (await integrity.check()).violations.filter(
        (v) => v.invariant === 'account-non-negative',
      );
      expect(negatives).toEqual([]);
    });
  });

  // ── P0-1: the provider may already have acted ────────────────────────

  describe('when the provider does not give a clear answer', () => {
    it('leaves the deal cancelled rather than making the money look available', async () => {
      const deal = await fundedDeal('ambiguous');
      mockProvider.refundThrows = new ProviderUnknownError('Cashfree POST /refunds', 'no response within 20000ms');

      const res = await cancel(deal, false);
      expect(res.status).toBe(503);

      // The escrow stays CANCELLED. Putting it back to FUNDED would present
      // money that may already be on its way to the brand as spendable.
      const escrow = await prisma.escrow.findUnique({ where: { id: deal.escrowId } });
      expect(escrow!.status).toBe('CANCELLED');
    });

    it('parks it as UNKNOWN with the provider’s own words', async () => {
      const deal = await fundedDeal('unknownstate');
      mockProvider.refundThrows = new ProviderUnknownError('Cashfree POST /refunds', 'no response within 20000ms');
      expect((await cancel(deal, false)).status).toBe(503);

      const refund = await prisma.refund.findFirst({ where: { escrowId: deal.escrowId } });
      expect(refund!.status).toBe('UNKNOWN');
      expect(refund!.failureReason).toMatch(/no response/);
    });

    it('shows it to an operator instead of hiding it', async () => {
      const deal = await fundedDeal('opsvisible');
      mockProvider.refundThrows = new ProviderUnknownError('Cashfree POST /refunds', 'timeout');
      expect((await cancel(deal, false)).status).toBe(503);

      const staff = await register('rf-staff@instilify.com', 'CREATOR');
      await prisma.user.update({ where: { email: 'rf-staff@instilify.com' }, data: { role: 'ADMIN' } });
      const token = (await http.post('/auth/login')
        .send({ email: 'rf-staff@instilify.com', password: 'password123' }).expect(200)).body.accessToken;

      const stuck = await http.get('/ops/refunds/stuck').set(auth(token)).expect(200);
      expect(stuck.body).toHaveLength(1);
      expect(stuck.body[0]).toMatchObject({ status: 'UNKNOWN', escrow: { id: deal.escrowId } });
      expect(stuck.body[0].ageHours).toBeGreaterThanOrEqual(0);

      const overview = await http.get('/ops/overview').set(auth(token)).expect(200);
      expect(overview.body.needsAttention.unknownRefunds).toBe(1);
    });

    it('still settles correctly if the refund did in fact go through', async () => {
      /**
       * The whole reason UNKNOWN is not failure.
       *
       * The call timed out, but Cashfree had accepted it — so the webhook
       * arrives later and must settle the same refund, not a second one.
       */
      const deal = await fundedDeal('lateconfirm');
      mockProvider.refundThrows = new ProviderUnknownError('Cashfree POST /refunds', 'timeout');
      expect((await cancel(deal, false)).status).toBe(503);
      mockProvider.refundThrows = null;

      const refundRow = await prisma.refund.findFirst({ where: { escrowId: deal.escrowId } });
      await deliver(
        refundWebhook(
          { refundId: refundRow!.idempotencyKey, orderId: deal.orderId, amount: 600_000n, currency: 'INR' },
          'SUCCESS',
        ),
      ).expect(201);

      expect(await held()).toBe(0n);
      expect((await prisma.refund.findFirst({ where: { escrowId: deal.escrowId } }))!.status).toBe('SUCCEEDED');
      expect(await criticals()).toEqual([]);
    });

    it('puts the deal back when the provider definitively refuses', async () => {
      // A 4xx with a reason. Nothing left, so the two parties can fix it and
      // cancel again — which is what makes this different from a timeout.
      const deal = await fundedDeal('refused');
      mockProvider.refundThrows = new Error('order already fully refunded');
      expect((await cancel(deal, false)).status).toBe(500);

      const escrow = await prisma.escrow.findUnique({ where: { id: deal.escrowId } });
      expect(escrow!.status).toBe('FUNDED');
      const refund = await prisma.refund.findFirst({ where: { escrowId: deal.escrowId } });
      expect(refund!.status).toBe('FAILED');
      expect(await criticals()).toEqual([]);
    });

    it('lets the cancellation be retried after a refusal, reusing the same refund', async () => {
      /**
       * The same proposal, accepted again.
       *
       * A refused refund leaves the proposal PROPOSED and the escrow back where
       * it was, which is exactly the state a retry needs — proposing a second
       * time is refused by the one-live-proposal rule, and rightly so.
       */
      const deal = await fundedDeal('retryable');
      const proposed = await http.post(`/escrows/${deal.escrowId}/cancellations`).set(auth(deal.brand))
        .send({ reason: 'The launch was pulled forward, we are stopping here.' }).expect(201);

      mockProvider.refundThrows = new Error('provider hiccup');
      await http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(deal.creator)).expect(500);

      mockProvider.refundThrows = null;
      await http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(deal.creator)).expect(201);

      // One refund row, not two. The key is deterministic.
      expect(await prisma.refund.count({ where: { escrowId: deal.escrowId } })).toBe(1);
      expect((await prisma.refund.findFirst({ where: { escrowId: deal.escrowId } }))!.status).toBe('PROCESSING');
      expect(await criticals()).toEqual([]);
    });
  });

  // ── P1-C: two refunds cannot spend the same held money ───────────────

  describe('refunds racing each other', () => {
    it('settles once when the same refund arrives twice at once', async () => {
      /**
       * The sufficiency check, the claim and the posting are one transaction
       * with the escrow row locked, so the second delivery either finds the
       * refund already settled or is serialised behind the first. Before that,
       * two events could each read the same held balance, each decide there was
       * room, and both post — driving ESCROW_HELD negative while
       * `reconcile()` reported balanced, because each posting balanced on its
       * own.
       */
      const deal = await fundedDeal('race1');
      await cancel(deal);
      const refund = mockProvider.refundForOrder(deal.orderId)!;

      const results = await Promise.all([
        deliver(refundWebhook(refund, 'SUCCESS', { eventId: 'race_a' })),
        deliver(refundWebhook(refund, 'SUCCESS', { eventId: 'race_b' })),
        deliver(refundWebhook(refund, 'SUCCESS', { eventId: 'race_c' })),
      ]);

      expect(results.filter((r) => r.status === 201).length).toBeGreaterThan(0);
      expect(await held()).toBe(0n);
      // One balanced posting, two legs. Not three postings.
      expect(await prisma.ledgerEntry.count({ where: { posting: { refType: 'refund' } } })).toBe(2);
      expect(await criticals()).toEqual([]);
    });

    it('never drives the escrow account negative under a race', async () => {
      const deal = await fundedDeal('race2');
      await cancel(deal);
      const refund = mockProvider.refundForOrder(deal.orderId)!;

      await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          deliver(refundWebhook(refund, 'SUCCESS', { eventId: `neg_${i}` })),
        ),
      );

      expect(await held()).toBe(0n);
      const negatives = (await integrity.check()).violations.filter(
        (v) => v.invariant === 'account-non-negative' || v.invariant === 'escrow-held-negative',
      );
      expect(negatives).toEqual([]);
    });

    it('leaves exactly one refund row in a terminal state', async () => {
      const deal = await fundedDeal('race3');
      await cancel(deal);
      const refund = mockProvider.refundForOrder(deal.orderId)!;
      await Promise.all([
        deliver(refundWebhook(refund, 'SUCCESS', { eventId: 'one' })),
        deliver(refundWebhook(refund, 'SUCCESS', { eventId: 'two' })),
      ]);

      const rows = await prisma.refund.findMany({ where: { escrowId: deal.escrowId } });
      expect(rows).toHaveLength(1);
      expect(rows[0].status).toBe('SUCCEEDED');
      expect(await criticals()).toEqual([]);
    });

    it('refuses a second refund on an escrow that has nothing left', async () => {
      // A partial cancellation refund settles, then a forged second event for
      // the same amount arrives. There is no held money left to give back.
      const deal = await fundedDeal('race4');
      await releaseOne(deal);
      await cancel(deal);
      const refund = mockProvider.refundForOrder(deal.orderId)!;
      await deliver(refundWebhook(refund)).expect(201);
      expect(await held()).toBe(0n);

      await deliver(refundWebhook(refund, 'SUCCESS', { eventId: 'second_bite' })).expect(201);
      expect(await held()).toBe(0n);
      expect(await criticals()).toEqual([]);
    });
  });

  // ── P2-2: the operator path out of UNKNOWN ───────────────────────────

  describe('an operator chasing a refund nobody got an answer for', () => {
    const staffToken = async (email: string) => {
      await register(email, 'CREATOR');
      await prisma.user.update({ where: { email }, data: { role: 'ADMIN' } });
      const res = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);
      return res.body.accessToken as string;
    };

    async function stuck(suffix: string) {
      const deal = await fundedDeal(suffix);
      mockProvider.refundThrows = new ProviderUnknownError('Cashfree POST /refunds', 'timeout');
      expect((await cancel(deal, false)).status).toBe(503);
      mockProvider.refundThrows = null;
      const refund = await prisma.refund.findFirst({ where: { escrowId: deal.escrowId } });
      expect(refund!.status).toBe('UNKNOWN');
      return { deal, refundId: refund!.id };
    }

    it('re-sends it and moves it to PROCESSING, never to settled', async () => {
      const { deal, refundId } = await stuck('opsretry');
      const staff = await staffToken('rf-ops1@instilify.com');

      await http.post(`/ops/refunds/${refundId}/retry`).set(auth(staff))
        .send({ reason: 'Chasing a timeout from this morning.' }).expect(201);

      const after = await prisma.refund.findUnique({ where: { id: refundId } });
      expect(after!.status).toBe('PROCESSING');
      // Nothing moved. The money is still held until a webhook says otherwise.
      expect(await held()).toBe(600_000n);
      expect((await prisma.escrow.findUnique({ where: { id: deal.escrowId } }))!.status).toBe('CANCELLED');
      expect(await criticals()).toEqual([]);
    });

    it('creates one refund, not two', async () => {
      const { deal, refundId } = await stuck('opsonce');
      const staff = await staffToken('rf-ops2@instilify.com');
      await http.post(`/ops/refunds/${refundId}/retry`).set(auth(staff))
        .send({ reason: 'Chasing it.' }).expect(201);

      expect(await prisma.refund.count({ where: { escrowId: deal.escrowId } })).toBe(1);
      expect(mockProvider.refunds).toHaveLength(1);
    });

    it('then settles normally when the webhook arrives', async () => {
      const { deal, refundId } = await stuck('opssettle');
      const staff = await staffToken('rf-ops3@instilify.com');
      await http.post(`/ops/refunds/${refundId}/retry`).set(auth(staff))
        .send({ reason: 'Chasing it.' }).expect(201);

      await deliver(refundWebhook(mockProvider.refundForOrder(deal.orderId)!)).expect(201);
      expect(await held()).toBe(0n);
      expect((await prisma.refund.findUnique({ where: { id: refundId } }))!.status).toBe('SUCCEEDED');
      expect(await criticals()).toEqual([]);
    });

    it('refuses to retry one that already has an answer', async () => {
      const { deal, refundId } = await stuck('opsanswered');
      const staff = await staffToken('rf-ops4@instilify.com');
      await http.post(`/ops/refunds/${refundId}/retry`).set(auth(staff))
        .send({ reason: 'First go.' }).expect(201);
      await deliver(refundWebhook(mockProvider.refundForOrder(deal.orderId)!)).expect(201);

      // Now SUCCEEDED. Asking again is how a second refund gets made.
      await http.post(`/ops/refunds/${refundId}/retry`).set(auth(staff))
        .send({ reason: 'Again.' }).expect(400);
      expect(await held()).toBe(0n);
      expect(await criticals()).toEqual([]);
    });

    it('is closed to ordinary users', async () => {
      const { refundId } = await stuck('opsauthz');
      const nobody = await register('rf-nobody@instilify.com', 'CREATOR');
      await http.post(`/ops/refunds/${refundId}/retry`).set(auth(nobody))
        .send({ reason: 'Let me in.' }).expect(403);
      await http.post(`/ops/refunds/${refundId}/retry`).send({ reason: 'x' }).expect(401);
    });

    it('demands a reason, which is recorded', async () => {
      const { refundId } = await stuck('opsreason');
      const staff = await staffToken('rf-ops5@instilify.com');
      await http.post(`/ops/refunds/${refundId}/retry`).set(auth(staff)).send({}).expect(400);

      await http.post(`/ops/refunds/${refundId}/retry`).set(auth(staff))
        .send({ reason: 'Cashfree dashboard shows nothing for this order.' }).expect(201);
      const audit = await prisma.auditLog.findFirst({
        where: { action: 'ops.refund_retried' },
        orderBy: { createdAt: 'desc' },
      });
      expect(audit).not.toBeNull();
      expect(JSON.stringify(audit!.metadata)).toContain('Cashfree dashboard');
    });

    it('offers no way to declare it settled', async () => {
      // The guarantee, asserted rather than assumed: operations has no route
      // that writes SUCCEEDED, edits the ledger, or marks an escrow REFUNDED.
      const { refundId } = await stuck('opsnofake');
      const staff = await staffToken('rf-ops6@instilify.com');
      for (const path of [
        `/ops/refunds/${refundId}/settle`,
        `/ops/refunds/${refundId}/succeed`,
        `/ops/refunds/${refundId}/mark-refunded`,
        `/ops/ledger/adjust`,
      ]) {
        const res = await http.post(path).set(auth(staff)).send({ reason: 'x' });
        expect(res.status).toBe(404);
      }
    });
  });

  // ── The party-scoped projection ──────────────────────────────────────

  describe('what a party can see about their own refund', () => {
    it('exposes the refund state, not just settled or not', async () => {
      /**
       * The gap this closes. `escrow.refundedAt` said only "settled" or "not
       * settled", and not-settled covers a refund progressing normally, one the
       * provider refused, and one that timed out — three different problems.
       */
      const deal = await fundedDeal('proj');
      await cancel(deal);

      const res = await http.get(`/escrows/${deal.escrowId}/cancellations`)
        .set(auth(deal.brand)).expect(200);

      expect(res.body.cancellations).toHaveLength(1);
      expect(res.body.refunds).toHaveLength(1);
      expect(res.body.refunds[0]).toMatchObject({ status: 'PROCESSING', currency: 'INR' });
      expect(res.body.refunds[0].requestedAt).toBeTruthy();
      expect(res.body.refunds[0].attemptedAt).toBeTruthy();
      expect(res.body.refunds[0].settledAt).toBeNull();
    });

    it('never leaks provider plumbing or the operator’s error text', async () => {
      // The select is the security boundary. `failureReason` carries the
      // provider's own words, written for an operator.
      const deal = await fundedDeal('leak');
      mockProvider.refundThrows = new ProviderUnknownError('Cashfree POST /refunds', 'timeout');
      expect((await cancel(deal, false)).status).toBe(503);
      mockProvider.refundThrows = null;

      const res = await http.get(`/escrows/${deal.escrowId}/cancellations`)
        .set(auth(deal.brand)).expect(200);

      expect(res.body.refunds[0].status).toBe('UNKNOWN');
      const serialised = JSON.stringify(res.body);
      for (const secret of ['providerRef', 'idempotencyKey', 'failureReason', 'deal-cancel:', 'Cashfree']) {
        expect(serialised).not.toContain(secret);
      }
    });

    it('shows SUCCEEDED once the provider confirms', async () => {
      const deal = await fundedDeal('projok');
      await cancel(deal);
      await deliver(refundWebhook(mockProvider.refundForOrder(deal.orderId)!)).expect(201);

      const res = await http.get(`/escrows/${deal.escrowId}/cancellations`)
        .set(auth(deal.brand)).expect(200);
      expect(res.body.refunds[0].status).toBe('SUCCEEDED');
      expect(res.body.refunds[0].settledAt).toBeTruthy();
      expect(await criticals()).toEqual([]);
    });

    it('shows FAILED when the provider definitively refused', async () => {
      const deal = await fundedDeal('projfail');
      mockProvider.refundThrows = new Error('order already fully refunded');
      expect((await cancel(deal, false)).status).toBe(500);
      mockProvider.refundThrows = null;

      const res = await http.get(`/escrows/${deal.escrowId}/cancellations`)
        .set(auth(deal.brand)).expect(200);
      expect(res.body.refunds[0].status).toBe('FAILED');
      expect(res.body.refunds[0].settledAt).toBeNull();
    });

    it('is empty, not absent, when no refund exists', async () => {
      const deal = await fundedDeal('projnone');
      const res = await http.get(`/escrows/${deal.escrowId}/cancellations`)
        .set(auth(deal.brand)).expect(200);
      expect(res.body.cancellations).toEqual([]);
      expect(res.body.refunds).toEqual([]);
    });

    // ── Authorization ──────────────────────────────────────────────────

    it('shows the creator their own deal’s refund', async () => {
      // Both parties are entitled to it — the creator's own settlement depends
      // on the same escrow.
      const deal = await fundedDeal('projcreator');
      await cancel(deal);
      const res = await http.get(`/escrows/${deal.escrowId}/cancellations`)
        .set(auth(deal.creator)).expect(200);
      expect(res.body.refunds[0].status).toBe('PROCESSING');
    });

    it('tells an unrelated brand the deal does not exist', async () => {
      const deal = await fundedDeal('idor-brand');
      await cancel(deal);
      const stranger = await register('rf-stranger-b@instilify.com', 'BRAND');

      const res = await http.get(`/escrows/${deal.escrowId}/cancellations`).set(auth(stranger));
      // NotFound rather than Forbidden: the route must not confirm the deal exists.
      expect(res.status).toBe(404);
      expect(JSON.stringify(res.body)).not.toContain('PROCESSING');
    });

    it('tells an unrelated creator the deal does not exist', async () => {
      const deal = await fundedDeal('idor-creator');
      await cancel(deal);
      const stranger = await register('rf-stranger-c@instilify.com', 'CREATOR');
      await http.get(`/escrows/${deal.escrowId}/cancellations`).set(auth(stranger)).expect(404);
    });

    it('refuses an unauthenticated reader outright', async () => {
      const deal = await fundedDeal('idor-anon');
      await http.get(`/escrows/${deal.escrowId}/cancellations`).expect(401);
    });

    it('does not leak one deal’s refund through another deal’s id', async () => {
      // The classic shape: a real party, someone else's escrow id.
      const mine = await fundedDeal('idor-mine');
      const theirs = await fundedDeal('idor-theirs');
      await cancel(theirs);

      await http.get(`/escrows/${theirs.escrowId}/cancellations`)
        .set(auth(mine.brand)).expect(404);
    });
  });
});
