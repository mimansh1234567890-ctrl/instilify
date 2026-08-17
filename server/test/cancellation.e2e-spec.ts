import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');
import { LedgerAccountType } from '@prisma/client';

import { PrismaService } from '../src/common/prisma.service';
import { LedgerService } from '../src/ledger/ledger.service';
import { assertTestDatabase, bootE2E, closeE2E, mockProvider, resetDb } from './app.e2e';
import { paymentWebhook, signWebhook } from './payment-provider.mock';
import { pendingOfferId } from './fixtures';

assertTestDatabase();

/**
 * Ending a funded deal by agreement, against a real ledger.
 *
 * The unit tests prove the arithmetic and the guards. This one exists for the
 * property none of them can reach: that after a cancellation the books still
 * balance, and that two acceptances arriving together move money once.
 */
describe('deal cancellation (e2e)', () => {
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

  /** A funded deal, through the real endpoints. */
  async function fundedDeal(suffix: string) {
    const brand = await register(`cxb-${suffix}@instilify.com`, 'BRAND');
    const creator = await register(`cxc-${suffix}@instilify.com`, 'CREATOR');
    const creatorId = idOf(creator);

    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({ title: `Cancel ${suffix}`, description: 'x', budgetTotal: 1_000_000, maxCreators: 1, status: 'ACTIVE' })
      .expect(201);
    const campaignId = campaign.body.id as string;

    await http.post(`/campaigns/${campaignId}/invite`).set(auth(brand))
      .send({ creatorId, message: 'One reel for our launch, please.', amount: AGREED }).expect(201);
    const offerId = await pendingOfferId(http, creator, campaignId);
    await http.post(`/offers/${offerId}/accept`).set(auth(creator)).expect(201);

    const funded = await http.post('/wallet/escrow/fund').set(auth(brand))
      .send({ campaignId, creatorUserId: creatorId, amount: AGREED }).expect(201);
    const escrowId = funded.body.escrow.id as string;
    await deliver(paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'success')).expect(201);

    return { brand, creator, creatorId, campaignId, escrowId };
  }

  const held = async () =>
    ledger.balanceOf(await ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD }));
  const fees = async () =>
    ledger.balanceOf(await ledger.accountFor({ type: LedgerAccountType.PLATFORM_FEE }));

  it('ends a deal nobody started, and the books still balance', async () => {
    const { brand, creator, escrowId } = await fundedDeal('clean');
    expect(await held()).toBe(300_000n);

    const proposed = await http.post(`/escrows/${escrowId}/cancellations`).set(auth(brand))
      .send({ reason: 'The campaign was shelved.' }).expect(201);

    // A proposal moves nothing.
    expect(await held()).toBe(300_000n);
    expect((await prisma.escrow.findUnique({ where: { id: escrowId } }))?.status).toBe('FUNDED');

    await http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(creator)).expect(201);

    const escrow = await prisma.escrow.findUnique({ where: { id: escrowId } });
    expect(escrow?.status).toBe('CANCELLED');
    // Nothing was released, so the platform earned nothing.
    expect(await fees()).toBe(0n);
    // The refund posts when the provider confirms it, not here.
    expect(await held()).toBe(300_000n);
    expect((await ledger.reconcile()).balanced).toBe(true);
  });

  it('settles the books once the provider confirms the refund', async () => {
    const { brand, creator, escrowId } = await fundedDeal('settled');
    const proposed = await http.post(`/escrows/${escrowId}/cancellations`).set(auth(brand))
      .send({ reason: 'Shelved.' }).expect(201);
    await http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(creator)).expect(201);

    // The provider's confirmation is what empties the escrow account.
    const escrowAcct = await ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD });
    const cashAcct = await ledger.accountFor({ type: LedgerAccountType.PLATFORM_CASH });
    await ledger.post({
      idempotencyKey: 'cashfree:refund_evt_1',
      description: 'Refund to brand',
      refType: 'refund',
      legs: [
        { accountId: escrowAcct, direction: 'DEBIT' as never, amount: 300_000n },
        { accountId: cashAcct, direction: 'CREDIT' as never, amount: 300_000n },
      ],
    });

    expect(await held()).toBe(0n);
    expect((await ledger.reconcile()).balanced).toBe(true);
  });

  it('moves money exactly once when two acceptances race', async () => {
    const { brand, creator, escrowId } = await fundedDeal('race');
    const proposed = await http.post(`/escrows/${escrowId}/cancellations`).set(auth(brand))
      .send({ reason: 'Shelved.' }).expect(201);

    const results = await Promise.all([
      http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(creator)),
      http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(creator)),
    ]);
    // One wins; the other is refused rather than refunding again.
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);

    expect(await prisma.dealCancellation.count({ where: { status: 'ACCEPTED' } })).toBe(1);
    expect((await ledger.reconcile()).balanced).toBe(true);
  });

  it('cannot be cancelled twice', async () => {
    const { brand, creator, escrowId } = await fundedDeal('twice');
    const first = await http.post(`/escrows/${escrowId}/cancellations`).set(auth(brand))
      .send({ reason: 'Shelved.' }).expect(201);
    await http.post(`/cancellations/${first.body.id}/accept`).set(auth(creator)).expect(201);

    const again = await http.post(`/escrows/${escrowId}/cancellations`).set(auth(brand))
      .send({ reason: 'Again.' });
    expect(again.status).toBe(400);
  });

  it('cannot be released after it is cancelled', async () => {
    const { brand, creator, creatorId, escrowId } = await fundedDeal('norelease');
    const proposed = await http.post(`/escrows/${escrowId}/cancellations`).set(auth(brand))
      .send({ reason: 'Shelved.' }).expect(201);
    await http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(creator)).expect(201);

    const release = await http.post('/wallet/escrow/release').set(auth(brand))
      .send({ escrowId, creatorUserId: creatorId, amount: 100_000 });
    expect(release.status).toBeGreaterThanOrEqual(400);
    expect((await ledger.reconcile()).balanced).toBe(true);
  });

  it('refuses a stranger entirely', async () => {
    const { brand, escrowId } = await fundedDeal('nosy');
    const outsider = await register('cxo@instilify.com', 'CREATOR');

    await http.post(`/escrows/${escrowId}/cancellations`).set(auth(outsider))
      .send({ reason: 'let me in' }).expect(404);

    const proposed = await http.post(`/escrows/${escrowId}/cancellations`).set(auth(brand))
      .send({ reason: 'Shelved.' }).expect(201);
    await http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(outsider)).expect(404);
  });

  it('does not let the proposer accept their own proposal', async () => {
    // One party wanting an outcome the other has not agreed to is a dispute.
    const { brand, escrowId } = await fundedDeal('self');
    const proposed = await http.post(`/escrows/${escrowId}/cancellations`).set(auth(brand))
      .send({ reason: 'Shelved.' }).expect(201);
    await http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(brand)).expect(403);
  });

  it('leaves the deal running when the other side refuses', async () => {
    const { brand, creator, escrowId } = await fundedDeal('declined');
    const proposed = await http.post(`/escrows/${escrowId}/cancellations`).set(auth(brand))
      .send({ reason: 'Shelved.' }).expect(201);
    await http.post(`/cancellations/${proposed.body.id}/reject`).set(auth(creator)).expect(201);

    expect((await prisma.escrow.findUnique({ where: { id: escrowId } }))?.status).toBe('FUNDED');
    expect(await held()).toBe(300_000n);

    // And a second proposal is possible, which the old unique constraint blocked.
    await http.post(`/escrows/${escrowId}/cancellations`).set(auth(creator))
      .send({ reason: 'Trying again.' }).expect(201);
  });

  it('does not count as a dispute', async () => {
    const { brand, creator, escrowId } = await fundedDeal('notdispute');
    const proposed = await http.post(`/escrows/${escrowId}/cancellations`).set(auth(brand))
      .send({ reason: 'Shelved.' }).expect(201);
    await http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(creator)).expect(201);

    expect(await prisma.dispute.count()).toBe(0);
  });
});
