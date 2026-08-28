import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, mockProvider, resetDb } from './app.e2e';
import { paymentWebhook, signWebhook } from './payment-provider.mock';
import { pendingOfferId } from './fixtures';

/**
 * `/financial` against `/wallet/balance`, on the same account at the same moment.
 *
 * `FinancialService` exists because wallet, payouts, escrow and "financial"
 * were four screens each computing its own answer to "what am I owed", and its
 * header states the guarantee plainly: `available` is the ledger balance, the
 * same number a payout is checked against, so what the screen shows and what
 * the payout allows cannot disagree.
 *
 * Nothing tested that. It is a read model reachable from the wallet tab and the
 * profile, and it had no coverage at all — so the guarantee was a comment.
 *
 * The second thing here matters more than the first: money sitting in escrow
 * must never appear as spendable. Its own comment says showing them as one
 * number is how a creator comes to believe they can withdraw money that is
 * still held.
 */
describe('financial centre agrees with the wallet (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;

  const AGREED = 600_000;
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    assertTestDatabase();
    app = await bootE2E();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
  });

  afterAll(async () => closeE2E(app));

  beforeEach(async () => {
    await resetDb(app);
    mockProvider.reset();
  });

  const register = async (email: string, role: 'BRAND' | 'CREATOR') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role }).expect(201);
    const token = res.body.accessToken as string;
    if (role === 'BRAND') await http.put('/users/me').set(auth(token)).send({ phone: '9999999999' });
    return token;
  };

  const idOf = async (t: string) =>
    (await http.get('/users/me').set(auth(t)).expect(200)).body.id as string;

  const deliver = (payload: unknown) => {
    const { body, signature, timestamp } = signWebhook(payload);
    return http.post('/webhooks/cashfree')
      .set('Content-Type', 'application/json')
      .set('x-webhook-signature', signature)
      .set('x-webhook-timestamp', timestamp)
      .send(body);
  };

  /** A deal funded into escrow, with nothing released yet. */
  async function funded(suffix: string) {
    const brand = await register(`fin-b-${suffix}@instilify.com`, 'BRAND');
    const creator = await register(`fin-c-${suffix}@instilify.com`, 'CREATOR');
    const creatorId = await idOf(creator);

    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({
        title: `FIN ${suffix}`, description: 'x', budgetTotal: 1_000_000,
        maxCreators: 1, status: 'ACTIVE',
      }).expect(201);
    const campaignId = campaign.body.id as string;

    await http.post(`/campaigns/${campaignId}/invite`).set(auth(brand))
      .send({ creatorId, message: 'Two reels for our launch, please.', amount: AGREED }).expect(201);
    const offerId = await pendingOfferId(http, creator, campaignId);
    await http.post(`/offers/${offerId}/accept`).set(auth(creator)).expect(201);

    const res = await http.post('/wallet/escrow/fund').set(auth(brand))
      .send({ campaignId, creatorUserId: creatorId, amount: AGREED }).expect(201);
    const escrowId = res.body.escrow.id as string;
    await deliver(paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'success')).expect(201);

    return { brand, creator, creatorId, campaignId, escrowId };
  }

  const financial = async (token: string) =>
    (await http.get('/financial').set(auth(token)).expect(200)).body;
  const wallet = async (token: string) =>
    (await http.get('/wallet/balance').set(auth(token)).expect(200)).body;

  it('reports the same available balance as the wallet does', async () => {
    const d = await funded('agree');
    const escrow = await prisma.escrow.findUnique({
      where: { id: d.escrowId }, select: { creatorAmount: true },
    });
    await http.post('/wallet/escrow/release').set(auth(d.brand))
      .send({ escrowId: d.escrowId, creatorUserId: d.creatorId, amount: Number(escrow!.creatorAmount) })
      .expect(201);

    const [fin, wal] = [await financial(d.creator), await wallet(d.creator)];

    // Both read `ledger.availableBalance`. The point of the read model is that
    // they cannot drift apart, so this compares them rather than a constant.
    expect(String(fin.available)).toBe(String(wal.available));
    expect(String(fin.available)).toBe(String(escrow!.creatorAmount));
  });

  it('does not count money still in escrow as spendable', async () => {
    // The expensive misunderstanding: a creator seeing held money in their
    // balance and believing they can withdraw it.
    const d = await funded('held');
    const fin = await financial(d.creator);

    expect(String(fin.available)).toBe('0');
    expect(BigInt(fin.inEscrow)).toBeGreaterThan(0n);
  });

  it('moves the money from escrow into available when it is released', async () => {
    const d = await funded('move');
    const before = await financial(d.creator);
    const escrow = await prisma.escrow.findUnique({
      where: { id: d.escrowId }, select: { creatorAmount: true },
    });

    await http.post('/wallet/escrow/release').set(auth(d.brand))
      .send({ escrowId: d.escrowId, creatorUserId: d.creatorId, amount: Number(escrow!.creatorAmount) })
      .expect(201);

    const after = await financial(d.creator);
    // The same amount leaves one side and arrives on the other — a release
    // moves money, it does not create it.
    expect(BigInt(before.inEscrow) - BigInt(after.inEscrow)).toBe(escrow!.creatorAmount);
    expect(BigInt(after.available) - BigInt(before.available)).toBe(escrow!.creatorAmount);
  });

  it('shows a brand its own side, not the creator’s', async () => {
    const d = await funded('roles');
    const [creatorView, brandView] = [await financial(d.creator), await financial(d.brand)];

    expect(creatorView.role).toBe('CREATOR');
    expect(brandView.role).toBe('BRAND');
    // A brand that funded an escrow has not earned anything by doing so.
    expect(String(brandView.available ?? '0')).toBe('0');
  });
});
