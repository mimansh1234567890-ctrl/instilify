import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');
import { LedgerAccountType, LedgerDirection } from '@prisma/client';

import { PrismaService } from '../src/common/prisma.service';
import { LedgerService } from '../src/ledger/ledger.service';
import { assertTestDatabase, bootE2E, closeE2E, mockProvider, resetDb } from './app.e2e';
import { paymentWebhook, signWebhook } from './payment-provider.mock';
import { pendingOfferId } from './fixtures';

assertTestDatabase();

/**
 * Funding the same deal again after cancelling it.
 *
 * ── The bug this file exists for ───────────────────────────────────────
 *
 * The escrow funding key was `escrow-fund:{campaign}:{creator}:{amount}` and
 * the lookup returned whatever row carried it, in whatever state. So the most
 * ordinary sequence on the platform —
 *
 *     fund a deal → cancel it → agree again at the same price → fund
 *
 * — handed the brand back the CANCELLED escrow with a fresh Cashfree session
 * attached. When that payment succeeded, the webhook credited ESCROW_HELD and
 * only then tried to claim PENDING_PAYMENT → FUNDED, which matched nothing.
 * Real money sat in the books against a deal that release refuses (CANCELLED is
 * guarded) and that cancellation refuses (already terminal). Nothing could move
 * it, and the webhook returned `processed`.
 *
 * The unit tests cover both halves in isolation. This one is here for what only
 * a real database and a real HTTP path can show: that the second funding is a
 * genuinely separate financial object, that nothing new is ever attached to the
 * cancelled one, and that the books balance at every step.
 */
describe('funding again after a cancellation (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let ledger: LedgerService;

  const AGREED = 300_000;

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
    ledger = app.get(LedgerService);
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

  /** An accepted deal, ready to be funded. No money has moved yet. */
  async function agreedDeal(suffix: string) {
    const brand = await register(`rcb-${suffix}@instilify.com`, 'BRAND');
    const creator = await register(`rcc-${suffix}@instilify.com`, 'CREATOR');
    const creatorId = idOf(creator);

    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({ title: `Refund ${suffix}`, description: 'x', budgetTotal: 2_000_000, maxCreators: 2, status: 'ACTIVE' })
      .expect(201);
    const campaignId = campaign.body.id as string;

    await http.post(`/campaigns/${campaignId}/invite`).set(auth(brand))
      .send({ creatorId, message: 'One reel for our launch, please.', amount: AGREED }).expect(201);
    const offerId = await pendingOfferId(http, creator, campaignId);
    await http.post(`/offers/${offerId}/accept`).set(auth(creator)).expect(201);

    return { brand, creator, creatorId, campaignId };
  }

  const fund = (brand: string, campaignId: string, creatorUserId: string, amount = AGREED) =>
    http.post('/wallet/escrow/fund').set(auth(brand)).send({ campaignId, creatorUserId, amount });

  /** Everything the ledger has ever posted against one escrow, netted. */
  async function netAgainst(escrowId: string): Promise<bigint> {
    const entries = await prisma.ledgerEntry.findMany({
      where: { posting: { refType: 'escrow', refId: escrowId } },
      select: { direction: true, amount: true, account: { select: { type: true } } },
    });
    return entries
      .filter((e) => e.account.type === LedgerAccountType.ESCROW_HELD)
      .reduce((sum, e) => sum + (e.direction === LedgerDirection.CREDIT ? e.amount : -e.amount), 0n);
  }

  const held = async () =>
    ledger.balanceOf(await ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD }));

  /** Fund, pay, cancel by agreement. Leaves a CANCELLED escrow behind. */
  async function cancelledDeal(suffix: string) {
    const deal = await agreedDeal(suffix);
    const first = await fund(deal.brand, deal.campaignId, deal.creatorId).expect(201);
    const escrowId = first.body.escrow.id as string;
    await deliver(paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'success')).expect(201);

    const proposed = await http.post(`/escrows/${escrowId}/cancellations`).set(auth(deal.brand))
      .send({ reason: 'The campaign was shelved.' }).expect(201);
    await http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(deal.creator)).expect(201);

    expect((await prisma.escrow.findUnique({ where: { id: escrowId } }))?.status).toBe('CANCELLED');
    return { ...deal, cancelledEscrowId: escrowId };
  }

  it('starts a new escrow rather than reusing the cancelled one', async () => {
    const deal = await cancelledDeal('new');

    const again = await fund(deal.brand, deal.campaignId, deal.creatorId).expect(201);
    const second = again.body.escrow.id as string;

    expect(second).not.toBe(deal.cancelledEscrowId);
    const row = await prisma.escrow.findUnique({ where: { id: second } });
    expect(row?.status).toBe('PENDING_PAYMENT');
  });

  it('gives the second attempt its own funding key and its own order', async () => {
    const deal = await cancelledDeal('key');

    const again = await fund(deal.brand, deal.campaignId, deal.creatorId).expect(201);
    const second = again.body.escrow.id as string;

    const [oldRow, newRow] = await Promise.all([
      prisma.escrow.findUnique({ where: { id: deal.cancelledEscrowId } }),
      prisma.escrow.findUnique({ where: { id: second } }),
    ]);
    expect(newRow!.fundingKey).not.toBe(oldRow!.fundingKey);
    // A distinct provider order, so the webhook can say which escrow it funded.
    expect(newRow!.paymentIntentId).not.toBe(oldRow!.paymentIntentId);
  });

  it('funds the new escrow and never touches the cancelled one', async () => {
    const deal = await cancelledDeal('pay');
    const before = await netAgainst(deal.cancelledEscrowId);

    const again = await fund(deal.brand, deal.campaignId, deal.creatorId).expect(201);
    const second = again.body.escrow.id as string;
    await deliver(paymentWebhook(mockProvider.orderForEscrow(second)!, 'success')).expect(201);

    expect((await prisma.escrow.findUnique({ where: { id: second } }))?.status).toBe('FUNDED');
    // The whole point: the second payment added nothing to the dead deal.
    expect(await netAgainst(deal.cancelledEscrowId)).toBe(before);
    expect(await netAgainst(second)).toBe(300_000n);
    expect((await prisma.escrow.findUnique({ where: { id: deal.cancelledEscrowId } }))?.status).toBe('CANCELLED');
    expect((await ledger.reconcile()).difference).toBe(0n);
  });

  it('refuses a payment aimed straight at the cancelled escrow', async () => {
    // Defence in depth. Even if an order for the dead escrow existed — a stale
    // checkout the brand left open in another tab — the webhook will not post.
    const deal = await cancelledDeal('direct');
    const before = await netAgainst(deal.cancelledEscrowId);
    const heldBefore = await held();

    const order = mockProvider.orderForEscrow(deal.cancelledEscrowId)!;
    // The event id has to be new, or the idempotency check answers first and
    // the guard is never exercised.
    const replay = paymentWebhook(order, 'success') as Record<string, unknown>;
    const data = replay.data as Record<string, Record<string, unknown>>;
    data.payment.cf_payment_id = `${data.payment.cf_payment_id}-stale`;

    await deliver(replay).expect(500);

    expect(await netAgainst(deal.cancelledEscrowId)).toBe(before);
    expect(await held()).toBe(heldBefore);
    expect((await prisma.escrow.findUnique({ where: { id: deal.cancelledEscrowId } }))?.status).toBe('CANCELLED');
    expect((await ledger.reconcile()).difference).toBe(0n);
  });

  it('records the refusal for an operator instead of losing it', async () => {
    const deal = await cancelledDeal('ops');
    const order = mockProvider.orderForEscrow(deal.cancelledEscrowId)!;
    const replay = paymentWebhook(order, 'success') as Record<string, unknown>;
    const data = replay.data as Record<string, Record<string, unknown>>;
    data.payment.cf_payment_id = `${data.payment.cf_payment_id}-ops`;

    await deliver(replay).expect(500);

    const event = await prisma.webhookEvent.findFirst({
      where: { status: 'FAILED' },
      orderBy: { receivedAt: 'desc' },
    });
    expect(event).not.toBeNull();
    expect(event!.error).toMatch(/CANCELLED/);
  });

  it('still treats a repeated tap on a live checkout as one payment', async () => {
    // The idempotency that already worked is not weakened by any of the above.
    const deal = await agreedDeal('repeat');
    const first = await fund(deal.brand, deal.campaignId, deal.creatorId).expect(201);
    const again = await fund(deal.brand, deal.campaignId, deal.creatorId).expect(201);

    expect(again.body.escrow.id).toBe(first.body.escrow.id);
    expect(await prisma.escrow.count({ where: { campaignId: deal.campaignId } })).toBe(1);
  });

  it('creates one escrow when two funding requests arrive together', async () => {
    // The new key is derived from the attempt count, not from randomness, so
    // both racers build the same string and the unique index picks a winner.
    const deal = await agreedDeal('race');

    const results = await Promise.all([
      fund(deal.brand, deal.campaignId, deal.creatorId),
      fund(deal.brand, deal.campaignId, deal.creatorId),
      fund(deal.brand, deal.campaignId, deal.creatorId),
    ]);

    const ok = results.filter((r) => r.status === 201);
    expect(ok.length).toBeGreaterThan(0);
    const ids = new Set(ok.map((r) => r.body.escrow.id as string));
    expect(ids.size).toBe(1);
    expect(await prisma.escrow.count({ where: { campaignId: deal.campaignId } })).toBe(1);
  });

  it('creates one escrow when the deal is re-funded from two tabs at once', async () => {
    // The same race, but after a cancellation — the path the fix introduced.
    const deal = await cancelledDeal('race2');

    const results = await Promise.all([
      fund(deal.brand, deal.campaignId, deal.creatorId),
      fund(deal.brand, deal.campaignId, deal.creatorId),
    ]);

    const ok = results.filter((r) => r.status === 201);
    const ids = new Set(ok.map((r) => r.body.escrow.id as string));
    expect(ids.size).toBe(1);
    expect([...ids][0]).not.toBe(deal.cancelledEscrowId);
    expect(await prisma.escrow.count({ where: { campaignId: deal.campaignId } })).toBe(2);
    expect((await ledger.reconcile()).difference).toBe(0n);
  });

  it('lets a failed payment be retried on the same escrow', async () => {
    // A decline does not end the attempt, so this must NOT fork a new escrow —
    // otherwise every card retry would leave an abandoned row behind.
    const deal = await agreedDeal('retry');
    const first = await fund(deal.brand, deal.campaignId, deal.creatorId).expect(201);
    const escrowId = first.body.escrow.id as string;

    await deliver(paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'failed')).expect(201);

    const again = await fund(deal.brand, deal.campaignId, deal.creatorId).expect(201);
    expect(again.body.escrow.id).toBe(escrowId);

    await deliver(paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'success')).expect(201);
    expect((await prisma.escrow.findUnique({ where: { id: escrowId } }))?.status).toBe('FUNDED');
    expect((await ledger.reconcile()).difference).toBe(0n);
  });

  it('never confuses a ₹3,000 deal with a ₹30,000 one', async () => {
    // The key is a string, and the previous shape invited a prefix match:
    // `...:300000` is a prefix of `...:3000000`. Attempts are found by campaign,
    // creator and amount as columns, so this cannot happen — but it is asserted
    // rather than assumed.
    const deal = await agreedDeal('amount');
    const small = await fund(deal.brand, deal.campaignId, deal.creatorId, 300_000).expect(201);
    const large = await fund(deal.brand, deal.campaignId, deal.creatorId, 3_000_000);

    if (large.status === 201) {
      expect(large.body.escrow.id).not.toBe(small.body.escrow.id);
    } else {
      // Refused for a reason of its own (budget, one-live-deal). Either way it
      // was never silently merged into the ₹3,000 escrow.
      expect(small.body.escrow.id).toBeDefined();
    }
    const rows = await prisma.escrow.findMany({ where: { campaignId: deal.campaignId }, select: { amount: true } });
    expect(new Set(rows.map((r) => r.amount.toString())).size).toBe(rows.length);
  });
});
