import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { PrismaService } from '../src/common/prisma.service';
import { LedgerService } from '../src/ledger/ledger.service';
import { LedgerAccountType } from '@prisma/client';
import { assertTestDatabase, bootE2E, mockProvider, resetDb } from './app.e2e';
import { paymentWebhook, signWebhook } from './payment-provider.mock';

assertTestDatabase();

/**
 * The funding half of the deal loop, from the brand's tap to the creator's
 * notification.
 *
 * This is the path that had never run. `deal-loop.e2e-spec.ts` proves the
 * ledger and the release rules, but it funds by calling `ledger.post()`
 * directly, because the old provider stub refused to verify webhooks. So every
 * step between "the brand opened checkout" and "the escrow is FUNDED" —
 * signature verification, event normalisation, the amount and currency checks,
 * the escrow transition, the audit row, the notifications — was covered by unit
 * tests with a mocked Prisma and by nothing else.
 *
 * Here the application creates a real order through the mock provider, and the
 * webhook is built from *that order* and signed with the documented Cashfree
 * scheme, so the real `CashfreeProvider.verifyWebhook` authenticates it. The
 * only thing standing in for Cashfree is the outbound HTTP call.
 *
 * It does not prove that real Cashfree payments work. Nothing local can.
 */
describe('payment funding lifecycle (e2e)', () => {
  let app: NestExpressApplication;
  let http: request.SuperTest<request.Test>;
  let prisma: PrismaService;
  let ledger: LedgerService;

  const AGREED = 300_000; // ₹3,000 in paise.

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    ledger = app.get(LedgerService);
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await resetDb(app);
    mockProvider.reset();
  });

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const idOf = (token: string) =>
    JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sub as string;

  const register = async (email: string, role: 'BRAND' | 'CREATOR') => {
    const res = await http
      .post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role })
      .expect(201);
    const token = res.body.accessToken as string;
    if (role === 'BRAND') {
      await http.put('/users/me').set(auth(token)).send({ phone: '9999999999' });
    }
    return token;
  };

  /**
   * Everything up to the moment money is asked for, through the real endpoints.
   *
   * Deliberately the brand-initiated route: it is the newest way a deal can
   * start, and the point of funding it here is to prove it lands in the same
   * escrow as any other.
   */
  async function dealReadyToFund(suffix: string) {
    const brand = await register(`brand-${suffix}@instilify.com`, 'BRAND');
    const creator = await register(`creator-${suffix}@instilify.com`, 'CREATOR');
    const creatorId = idOf(creator);

    const campaign = await http
      .post('/campaigns')
      .set(auth(brand))
      .send({ title: `Campaign ${suffix}`, description: 'one reel', budgetTotal: 1_000_000, maxCreators: 1 })
      .expect(201);
    const campaignId = campaign.body.id as string;
    await http.put(`/campaigns/${campaignId}`).set(auth(brand)).send({ status: 'ACTIVE' }).expect(200);

    await http
      .post(`/campaigns/${campaignId}/invite`)
      .set(auth(brand))
      .send({ creatorId, message: 'One 30s reel for our launch, please.', amount: AGREED })
      .expect(201);

    const inbox = await http.get('/campaigns/applications/mine').set(auth(creator)).expect(200);
    await http.post(`/offers/${inbox.body[0].offers[0].id}/accept`).set(auth(creator)).expect(201);

    const ready = await http
      .get('/wallet/escrow/ready')
      .query({ campaignId, creatorUserId: creatorId })
      .set(auth(brand))
      .expect(200);
    expect(ready.body.ready).toBe(true);

    return { brand, creator, creatorId, campaignId };
  }

  /** Starts the payment: creates the escrow row and the provider order. */
  async function startFunding(brand: string, campaignId: string, creatorUserId: string) {
    const res = await http
      .post('/wallet/escrow/fund')
      .set(auth(brand))
      .send({ campaignId, creatorUserId, amount: AGREED })
      .expect(201);
    return res.body.escrow.id as string;
  }

  /** Posts a signed webhook the way Cashfree would. */
  const deliver = (payload: unknown, opts: { secret?: string; timestamp?: string } = {}) => {
    const { body, signature, timestamp } = signWebhook(payload, opts.secret, opts.timestamp);
    return http
      .post('/webhooks/cashfree')
      .set('Content-Type', 'application/json')
      .set('x-webhook-signature', signature)
      .set('x-webhook-timestamp', timestamp)
      .send(body);
  };

  const escrowHeldBalance = async () =>
    ledger.balanceOf(await ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD }));

  // ────────────────────────────────────────────────────────────────────
  // The happy path, in full.
  // ────────────────────────────────────────────────────────────────────

  it('runs invite → accept → fund → webhook → FUNDED, and the money is real', async () => {
    const { brand, creator, creatorId, campaignId } = await dealReadyToFund('happy');
    const escrowId = await startFunding(brand, campaignId, creatorId);

    // Creating an order is not a payment. Nothing has moved yet, and the
    // creator has been told nothing — this is the state an abandoned checkout
    // leaves behind, and it used to claim the money was already secured.
    const beforePay = await prisma.escrow.findUnique({ where: { id: escrowId } });
    expect(beforePay?.status).toBe('PENDING_PAYMENT');
    expect(await escrowHeldBalance()).toBe(0n);
    // Scoped to ESCROW: the creator has heard about the invitation and the
    // accepted offer, which are true. What they must not have heard is that
    // money is being held for them.
    const escrowNotesEarly = await prisma.notification.count({
      where: { userId: creatorId, type: 'ESCROW' },
    });
    expect(escrowNotesEarly).toBe(0);

    const status = await http.get(`/wallet/escrow/${escrowId}/status`).set(auth(brand)).expect(200);
    expect(status.body).toMatchObject({ funded: false, lastPaymentFailed: false });

    // The webhook is built from the order the application asked for, not from
    // numbers this test chose.
    const order = mockProvider.orderForEscrow(escrowId);
    expect(order).toBeDefined();
    expect(order!.amount).toBe(BigInt(AGREED));
    expect(order!.metadata.campaignId).toBe(campaignId);

    const delivered = await deliver(paymentWebhook(order!, 'success')).expect(201);
    expect(delivered.body.status).toBe('processed');

    const funded = await prisma.escrow.findUnique({ where: { id: escrowId } });
    expect(funded?.status).toBe('FUNDED');
    expect(funded?.amount).toBe(BigInt(AGREED));
    expect(funded?.campaignId).toBe(campaignId);
    expect(funded?.creatorId).toBe(creatorId);

    // ₹3,000 became 300000 paise and stayed there.
    expect(await escrowHeldBalance()).toBe(300_000n);
    expect((await ledger.reconcile()).balanced).toBe(true);

    const txn = await prisma.transaction.findFirst({
      where: { referenceType: 'escrow', referenceId: escrowId },
    });
    expect(txn?.status).toBe('COMPLETED');
    expect(txn?.completedAt).not.toBeNull();

    // And now — only now — both sides are told.
    const creatorNote = await prisma.notification.findFirst({
      where: { userId: creatorId, type: 'ESCROW' },
    });
    expect(creatorNote?.title).toBe('Your payment is secured');
    const brandNote = await prisma.notification.findFirst({
      where: { userId: idOf(brand), type: 'ESCROW' },
    });
    expect(brandNote?.title).toBe('Payment secured');

    const audit = await prisma.auditLog.findMany({
      where: { resourceType: 'escrow', resourceId: escrowId },
      orderBy: { createdAt: 'asc' },
    });
    // Two rows, in order, saying two different things: an order was opened,
    // and then a payment was confirmed. It used to write "escrow.funded" for
    // the first of those and nothing for the second.
    expect(audit.map((a) => a.action)).toEqual(['escrow.funding_started', 'escrow.funded']);

    const after = await http.get(`/wallet/escrow/${escrowId}/status`).set(auth(creator)).expect(200);
    expect(after.body.funded).toBe(true);
  });

  it('does nothing at all the second time the same webhook arrives', async () => {
    const { brand, creatorId, campaignId } = await dealReadyToFund('dup');
    const escrowId = await startFunding(brand, campaignId, creatorId);
    const order = mockProvider.orderForEscrow(escrowId)!;
    const payload = paymentWebhook(order, 'success');

    await deliver(payload).expect(201);
    const balanceOnce = await escrowHeldBalance();
    const notesOnce = await prisma.notification.count({ where: { type: 'ESCROW' } });

    // Ten times, as a provider retrying a delivery it never saw acknowledged.
    for (let i = 0; i < 10; i++) {
      const again = await deliver(payload).expect(201);
      expect(again.body.status).toBe('duplicate');
    }

    expect(await escrowHeldBalance()).toBe(balanceOnce);
    expect(await prisma.ledgerPosting.count({ where: { refId: escrowId } })).toBe(1);
    expect(await prisma.notification.count({ where: { type: 'ESCROW' } })).toBe(notesOnce);
    expect((await ledger.reconcile()).balanced).toBe(true);
  });

  it('funds once when two deliveries of the same event race', async () => {
    // Not contrived: a provider that times out and retries produces exactly
    // this. The unique index on the posting key is what holds, and the handler
    // now returns the winner's posting instead of throwing P2002 at Cashfree.
    const { brand, creatorId, campaignId } = await dealReadyToFund('race');
    const escrowId = await startFunding(brand, campaignId, creatorId);
    const payload = paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'success');

    const results = await Promise.all([deliver(payload), deliver(payload), deliver(payload)]);
    expect(results.every((r) => r.status === 201)).toBe(true);

    expect(await escrowHeldBalance()).toBe(300_000n);
    expect(await prisma.ledgerPosting.count({ where: { refId: escrowId } })).toBe(1);
    expect((await prisma.escrow.findUnique({ where: { id: escrowId } }))?.status).toBe('FUNDED');
  });

  it('will not fund the same deal twice', async () => {
    const { brand, creatorId, campaignId } = await dealReadyToFund('twice');
    const escrowId = await startFunding(brand, campaignId, creatorId);
    await deliver(paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'success')).expect(201);

    const second = await http
      .post('/wallet/escrow/fund')
      .set(auth(brand))
      .send({ campaignId, creatorUserId: creatorId, amount: AGREED })
      .expect(400);
    expect(second.body.message).toMatch(/already has a funded escrow/i);
    expect(await escrowHeldBalance()).toBe(300_000n);
  });

  // ────────────────────────────────────────────────────────────────────
  // Everything that must not fund an escrow.
  // ────────────────────────────────────────────────────────────────────

  describe('refusals', () => {
    it('refuses a webhook signed with the wrong secret', async () => {
      const { brand, creatorId, campaignId } = await dealReadyToFund('badsig');
      const escrowId = await startFunding(brand, campaignId, creatorId);
      const payload = paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'success');

      await deliver(payload, { secret: 'not-the-secret' }).expect(400);

      expect((await prisma.escrow.findUnique({ where: { id: escrowId } }))?.status).toBe('PENDING_PAYMENT');
      expect(await escrowHeldBalance()).toBe(0n);
      // Not even recorded: it never authenticated, so it is not an event.
      expect(await prisma.webhookEvent.count()).toBe(0);
    });

    it('refuses a body altered after signing', async () => {
      // The attack the signature exists to stop: a real payload for ₹3,000,
      // edited to ₹300,000 on the way in.
      const { brand, creatorId, campaignId } = await dealReadyToFund('tamper');
      const escrowId = await startFunding(brand, campaignId, creatorId);
      const order = mockProvider.orderForEscrow(escrowId)!;
      const { signature, timestamp } = signWebhook(paymentWebhook(order, 'success'));
      const tampered = JSON.stringify(paymentWebhook(order, 'success', { amount: 30_000_000n }));

      await http
        .post('/webhooks/cashfree')
        .set('Content-Type', 'application/json')
        .set('x-webhook-signature', signature)
        .set('x-webhook-timestamp', timestamp)
        .send(tampered)
        .expect(400);

      expect(await escrowHeldBalance()).toBe(0n);
    });

    it('refuses a replay of a valid body under a fresh timestamp', async () => {
      // Cashfree signs timestamp + body together, so an intercepted body cannot
      // be re-dated. This is the assertion that pins that property.
      const { brand, creatorId, campaignId } = await dealReadyToFund('replay');
      const escrowId = await startFunding(brand, campaignId, creatorId);
      const payload = paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'success');
      const { body, signature } = signWebhook(payload, undefined, '1000000000');

      await http
        .post('/webhooks/cashfree')
        .set('Content-Type', 'application/json')
        .set('x-webhook-signature', signature)
        .set('x-webhook-timestamp', String(Date.now()))
        .send(body)
        .expect(400);

      expect(await escrowHeldBalance()).toBe(0n);
    });

    it('refuses a webhook with no signature at all', async () => {
      await http
        .post('/webhooks/cashfree')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK' }))
        .expect(400);
    });

    it('refuses malformed JSON even when correctly signed', async () => {
      const { body, signature, timestamp } = signWebhook('not-an-object');
      const res = await http
        .post('/webhooks/cashfree')
        .set('Content-Type', 'application/json')
        .set('x-webhook-signature', signature)
        .set('x-webhook-timestamp', timestamp)
        .send(body.slice(0, -1));
      expect(res.status).toBeGreaterThanOrEqual(400);
    });

    it('refuses to fund an amount the order was never created for', async () => {
      const { brand, creatorId, campaignId } = await dealReadyToFund('amount');
      const escrowId = await startFunding(brand, campaignId, creatorId);
      const order = mockProvider.orderForEscrow(escrowId)!;

      // Correctly signed, genuinely from the provider — and for the wrong
      // money. The signature cannot catch this; only the escrow can.
      const res = await deliver(paymentWebhook(order, 'success', { amount: 100n }));
      expect(res.status).toBeGreaterThanOrEqual(400);

      expect((await prisma.escrow.findUnique({ where: { id: escrowId } }))?.status).toBe('PENDING_PAYMENT');
      expect(await escrowHeldBalance()).toBe(0n);
      const recorded = await prisma.webhookEvent.findFirst();
      expect(recorded?.status).toBe('FAILED');
      expect(recorded?.error).toMatch(/does not match escrow/);
    });

    it('refuses a payment in a currency the escrow is not denominated in', async () => {
      // 300000 paise and 300000 cents are the same integer and different money.
      const { brand, creatorId, campaignId } = await dealReadyToFund('currency');
      const escrowId = await startFunding(brand, campaignId, creatorId);
      const order = mockProvider.orderForEscrow(escrowId)!;

      const res = await deliver(paymentWebhook(order, 'success', { currency: 'USD' }));
      expect(res.status).toBeGreaterThanOrEqual(400);

      expect((await prisma.escrow.findUnique({ where: { id: escrowId } }))?.status).toBe('PENDING_PAYMENT');
      expect(
        await ledger.balanceOf(
          await ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD, currency: 'USD' }),
        ),
      ).toBe(0n);
    });

    it('refuses a payment naming an escrow that does not exist', async () => {
      // Was IGNORED, which buried it. An authenticated payment we cannot
      // attribute is money at the provider with nothing in our books to
      // explain it — the event has to sit FAILED where an operator sees it.
      const { brand, creatorId, campaignId } = await dealReadyToFund('ghost');
      const escrowId = await startFunding(brand, campaignId, creatorId);
      const order = mockProvider.orderForEscrow(escrowId)!;

      const res = await deliver(
        paymentWebhook(order, 'success', {
          metadata: { ...order.metadata, escrowId: 'no-such-escrow' },
        }),
      );
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(await escrowHeldBalance()).toBe(0n);
      const recorded = await prisma.webhookEvent.findFirst();
      expect(recorded?.status).toBe('FAILED');
      expect(recorded?.error).toMatch(/matches no escrow/);
    });

    it('funds from the merchant order id when order_tags are missing', async () => {
      // Cashfree's samples show order_tags as null. Before, that meant the
      // ledger was credited and the escrow was left PENDING_PAYMENT — books
      // showing money against a product showing an unfunded deal.
      const { brand, creatorId, campaignId } = await dealReadyToFund('notags');
      const escrowId = await startFunding(brand, campaignId, creatorId);
      const order = mockProvider.orderForEscrow(escrowId)!;

      await deliver(paymentWebhook(order, 'success', { metadata: {} })).expect(201);

      expect((await prisma.escrow.findUnique({ where: { id: escrowId } }))?.status).toBe('FUNDED');
      expect(await escrowHeldBalance()).toBe(300_000n);
    });

    it('clears a failed attempt once the brand actually pays', async () => {
      // Declined, then paid. The fund transaction stayed FAILED against a
      // FUNDED escrow, so the app kept telling a brand who had paid that their
      // payment had failed.
      const { brand, creatorId, campaignId } = await dealReadyToFund('thenpaid');
      const escrowId = await startFunding(brand, campaignId, creatorId);
      const order = mockProvider.orderForEscrow(escrowId)!;

      await deliver(paymentWebhook(order, 'failed')).expect(201);
      await deliver(paymentWebhook(order, 'success', { paymentId: 'cfpay_after' })).expect(201);

      const status = await http.get(`/wallet/escrow/${escrowId}/status`).set(auth(brand)).expect(200);
      expect(status.body).toMatchObject({ funded: true, lastPaymentFailed: false });
    });
  });

  // ────────────────────────────────────────────────────────────────────
  // When the money does not arrive.
  // ────────────────────────────────────────────────────────────────────

  describe('a payment that fails', () => {
    it('leaves the deal fundable and tells the brand why', async () => {
      const { brand, creatorId, campaignId } = await dealReadyToFund('failed');
      const escrowId = await startFunding(brand, campaignId, creatorId);

      const res = await deliver(paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'failed')).expect(201);
      expect(res.body.status).toBe('processed');

      // Nothing moved, because nothing had.
      expect(await escrowHeldBalance()).toBe(0n);
      const escrow = await prisma.escrow.findUnique({ where: { id: escrowId } });
      expect(escrow?.status).toBe('PENDING_PAYMENT');

      // But the attempt is closed, which is what the screen reads.
      const txn = await prisma.transaction.findFirst({
        where: { referenceType: 'escrow', referenceId: escrowId },
      });
      expect(txn?.status).toBe('FAILED');

      // And the app can tell "refused" from "still waiting", which is the only
      // difference the brand can act on.
      const seen = await http.get(`/wallet/escrow/${escrowId}/status`).set(auth(brand)).expect(200);
      expect(seen.body).toMatchObject({ funded: false, lastPaymentFailed: true });

      const note = await prisma.notification.findFirst({
        where: { userId: idOf(brand), type: 'ESCROW' },
      });
      expect(note?.title).toBe('Payment did not go through');
      // The creator is told nothing: they were never promised this money, so a
      // failure is not their news.
      expect(await prisma.notification.count({ where: { userId: creatorId, type: 'ESCROW' } })).toBe(0);
    });

    it('lets the brand pay again on the same escrow', async () => {
      const { brand, creatorId, campaignId } = await dealReadyToFund('retry');
      const escrowId = await startFunding(brand, campaignId, creatorId);
      await deliver(paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'failed')).expect(201);

      // The same call again returns the same escrow rather than a second one —
      // the funding key is unique, and one abandoned attempt must not strand
      // the deal.
      const retry = await http
        .post('/wallet/escrow/fund')
        .set(auth(brand))
        .send({ campaignId, creatorUserId: creatorId, amount: AGREED })
        .expect(201);
      expect(retry.body.escrow.id).toBe(escrowId);
      expect(await prisma.escrow.count()).toBe(1);

      await deliver(
        paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'success', { paymentId: 'cfpay_second' }),
      ).expect(201);
      expect((await prisma.escrow.findUnique({ where: { id: escrowId } }))?.status).toBe('FUNDED');
      expect(await escrowHeldBalance()).toBe(300_000n);
    });

    it('does not un-fund a paid escrow when a stale failure arrives late', async () => {
      // Out-of-order delivery is routine. A failure for an earlier attempt
      // must not touch a payment that has already succeeded.
      const { brand, creatorId, campaignId } = await dealReadyToFund('late');
      const escrowId = await startFunding(brand, campaignId, creatorId);
      const order = mockProvider.orderForEscrow(escrowId)!;

      await deliver(paymentWebhook(order, 'success')).expect(201);
      const res = await deliver(paymentWebhook(order, 'failed', { paymentId: 'cfpay_earlier' })).expect(201);
      expect(res.body.status).toBe('ignored');

      expect((await prisma.escrow.findUnique({ where: { id: escrowId } }))?.status).toBe('FUNDED');
      expect(await escrowHeldBalance()).toBe(300_000n);
      const txn = await prisma.transaction.findFirst({
        where: { referenceType: 'escrow', referenceId: escrowId },
      });
      expect(txn?.status).toBe('COMPLETED');
    });
  });

  // ────────────────────────────────────────────────────────────────────
  // Who is allowed to start one.
  // ────────────────────────────────────────────────────────────────────

  describe('authorization', () => {
    it('refuses a creator trying to fund', async () => {
      const { creator, creatorId, campaignId } = await dealReadyToFund('creator-funds');
      await http
        .post('/wallet/escrow/fund')
        .set(auth(creator))
        .send({ campaignId, creatorUserId: creatorId, amount: AGREED })
        .expect(403);
      expect(await prisma.escrow.count()).toBe(0);
    });

    it("refuses a brand funding another brand's campaign", async () => {
      const { creatorId, campaignId } = await dealReadyToFund('other-brand');
      const intruder = await register('intruder@instilify.com', 'BRAND');

      const res = await http
        .post('/wallet/escrow/fund')
        .set(auth(intruder))
        .send({ campaignId, creatorUserId: creatorId, amount: AGREED })
        .expect(403);
      expect(res.body.message).toMatch(/only the brand running this campaign/i);
      expect(await prisma.escrow.count()).toBe(0);
    });

    it('refuses an amount the creator did not agree to', async () => {
      // The client sends the figure, so the client must not be believed. The
      // accepted offer is the authority.
      const { brand, creatorId, campaignId } = await dealReadyToFund('underpay');
      const res = await http
        .post('/wallet/escrow/fund')
        .set(auth(brand))
        .send({ campaignId, creatorUserId: creatorId, amount: 100 })
        .expect(400);
      expect(res.body.message).toMatch(/agreed price/i);
      expect(await prisma.escrow.count()).toBe(0);
    });

    it('refuses to show an escrow to someone who is not party to it', async () => {
      const { brand, creatorId, campaignId } = await dealReadyToFund('nosy');
      const escrowId = await startFunding(brand, campaignId, creatorId);
      const outsider = await register('outsider@instilify.com', 'CREATOR');

      await http.get(`/wallet/escrow/${escrowId}/status`).set(auth(outsider)).expect(404);
    });
  });
});
