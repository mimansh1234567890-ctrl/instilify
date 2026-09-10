import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { assertTestDatabase, bootE2E, resetDb } from './app.e2e';
import { PrismaService } from '../src/common/prisma.service';
import { LedgerService } from '../src/ledger/ledger.service';
import { LedgerAccountType, LedgerDirection } from '@prisma/client';

/**
 * The deal loop, end to end, over real HTTP against a real database.
 *
 * This is the coverage the unit tests structurally cannot give: a route that
 * is deleted from a controller fails here as a 404, where it passed 250 unit
 * specs that call the service directly. It walks the whole journey a brand and
 * a creator actually take, and asserts the money lands where it should with
 * the ledger balancing to zero.
 *
 * The one step that is simulated is the provider charge itself — there are no
 * Stripe keys — so the funding webhook's effect is applied directly to the
 * ledger and escrow, exactly as the real webhook handler would.
 */
describe('deal loop (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let ledger: LedgerService;

  beforeAll(async () => {
    assertTestDatabase();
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
  });

  const register = async (email: string, role: 'BRAND' | 'CREATOR') => {
    const res = await http
      .post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role })
      .expect(201);
    const token = res.body.accessToken as string;
    // A brand cannot fund without a phone: the payment provider requires one on
    // every order. Registration does not collect it, so this is the same step a
    // real brand takes on its profile before paying.
    if (role === 'BRAND') {
      await http.put('/users/me').set({ Authorization: `Bearer ${token}` }).send({ phone: '9999999999' });
    }
    return token;
  };

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  it('runs create → publish → apply → accept → fund → release, and the money balances', async () => {
    const brand = await register('brand-e2e@instilify.com', 'BRAND');
    const creator = await register('creator-e2e@instilify.com', 'CREATOR');
    const creatorId = JSON.parse(
      Buffer.from(creator.split('.')[1], 'base64').toString(),
    ).sub as string;

    // 1. Brand creates a ₹20,000 campaign (starts DRAFT by design).
    const created = await http
      .post('/campaigns')
      .set(auth(brand))
      .send({ title: 'E2E campaign', description: 'one reel', budgetTotal: 2_000_000, maxCreators: 1 })
      .expect(201);
    const campaignId = created.body.id;
    expect(created.body.status).toBe('DRAFT');

    // 2. Publish it.
    await http.put(`/campaigns/${campaignId}`).set(auth(brand)).send({ status: 'ACTIVE' }).expect(200);

    // 3. Creator applies.
    const applied = await http
      .post(`/campaigns/${campaignId}/apply`)
      .set(auth(creator))
      .send({ pitch: 'I can deliver three reels by Friday.', proposedRate: 1_800_000 })
      .expect(201);
    const applicationId = applied.body.id;

    // 4. The two sides agree a price, which also accepts the creator onto the
    //    campaign and claims the single slot. Funding requires this: without an
    //    accepted offer the brand would be picking an arbitrary number, which
    //    is what the negotiation flow exists to replace.
    const offer = await http
      .post(`/applications/${applicationId}/offers`)
      .set(auth(brand))
      .send({ amount: 2_000_000 })
      .expect(201);
    await http.post(`/offers/${offer.body.id}/accept`).set(auth(creator)).expect(201);

    const afterAccept = await http.get(`/campaigns/${campaignId}`).set(auth(brand)).expect(200);
    expect(afterAccept.body.acceptedCount).toBe(1);

    // 5. Fund. fundEscrow creates a PENDING_PAYMENT escrow; the real webhook
    //    would then confirm it. Here we apply that confirmation directly.
    const funded = await http
      .post('/wallet/escrow/fund')
      .set(auth(brand))
      .send({ campaignId, creatorUserId: creatorId, amount: 2_000_000 })
      .expect(201);
    const escrowId = funded.body.escrow.id;
    expect(funded.body.escrow.status).toBe('PENDING_PAYMENT');

    const cash = await ledger.accountFor({ type: LedgerAccountType.PLATFORM_CASH });
    const held = await ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD });
    await ledger.post({
      idempotencyKey: `e2e-fund:${escrowId}`,
      description: 'Campaign funded (e2e webhook)',
      refType: 'escrow',
      refId: escrowId,
      legs: [
        { accountId: cash, direction: LedgerDirection.DEBIT, amount: 2_000_000n },
        { accountId: held, direction: LedgerDirection.CREDIT, amount: 2_000_000n },
      ],
    });
    await prisma.escrow.update({ where: { id: escrowId }, data: { status: 'FUNDED' } });

    /*
     * 6. Brand releases the full creator share.
     *
     * Read off the escrow rather than written here as 1,900,000. That figure
     * was the old flat 95% split, and it went stale the day funding began
     * snapshotting GST and the s.194-O deduction alongside the fee — this test
     * then failed with "Only 17820 is left in this escrow" while the arithmetic
     * it was checking was perfectly correct.
     *
     * What this test is actually for is that the loop runs and the books
     * balance, not what the fee policy happens to be this quarter. Deriving the
     * amount keeps it honest about the first and silent about the second.
     */
    const funding = await prisma.escrow.findUnique({ where: { id: escrowId } });
    const creatorShare = funding!.creatorAmount;
    expect(creatorShare).toBe(
      funding!.amount - funding!.platformFee - funding!.gstOnFee - funding!.tdsAmount,
    );

    const release = await http
      .post('/wallet/escrow/release')
      .set(auth(brand))
      .send({ escrowId, creatorUserId: creatorId, amount: Number(creatorShare) })
      .expect(201);
    expect(release.body.released).toBe(Number(creatorShare));

    // 7. The creator has exactly their share, and the escrow is emptied.
    const balance = await http.get('/wallet/balance').set(auth(creator)).expect(200);
    expect(balance.body.available).toBe(Number(creatorShare));

    const escrow = await prisma.escrow.findUnique({ where: { id: escrowId } });
    expect(escrow?.status).toBe('RELEASED');
    expect(escrow?.releasedAmount).toBe(creatorShare);

    // 8. The ledger balances to zero across every account.
    const entries = await prisma.ledgerEntry.findMany();
    const net = entries.reduce(
      (sum, e) => sum + (e.direction === 'CREDIT' ? e.amount : -e.amount),
      0n,
    );
    expect(net).toBe(0n);

    // And the platform took exactly its 5%.
    const fee = await ledger.balanceOf(await ledger.accountFor({ type: LedgerAccountType.PLATFORM_FEE }));
    expect(fee).toBe(100_000n);
  });

  it('refuses a payout with no connected account, rather than pretending it worked', async () => {
    const creator = await register('creator2-e2e@instilify.com', 'CREATOR');
    const res = await http.post('/wallet/payout').set(auth(creator)).send({ amount: 1000 }).expect(400);
    expect(res.body.message).toMatch(/not connected/i);
  });

  it('will not accept a second creator into a one-slot campaign', async () => {
    const brand = await register('brand3-e2e@instilify.com', 'BRAND');
    const c1 = await register('c1-e2e@instilify.com', 'CREATOR');
    const c2 = await register('c2-e2e@instilify.com', 'CREATOR');

    const campaign = await http
      .post('/campaigns')
      .set(auth(brand))
      .send({ title: 'One slot', description: 'x', budgetTotal: 1_000_000, maxCreators: 1 })
      .expect(201);
    await http.put(`/campaigns/${campaign.body.id}`).set(auth(brand)).send({ status: 'ACTIVE' }).expect(200);

    const a1 = await http.post(`/campaigns/${campaign.body.id}/apply`).set(auth(c1)).send({ pitch: 'pitch one here' }).expect(201);
    const a2 = await http.post(`/campaigns/${campaign.body.id}/apply`).set(auth(c2)).send({ pitch: 'pitch two here' }).expect(201);

    await http.put(`/campaigns/applications/${a1.body.id}`).set(auth(brand)).send({ status: 'ACCEPTED' }).expect(200);
    const second = await http.put(`/campaigns/applications/${a2.body.id}`).set(auth(brand)).send({ status: 'ACCEPTED' }).expect(400);
    expect(second.body.message).toMatch(/no places left/i);
  });

  /**
   * The other direction: the brand starts it.
   *
   * Worth an end-to-end test rather than only unit coverage, because the whole
   * claim of the feature is that a brand-initiated deal rejoins the ordinary
   * lifecycle — if the invitation produced something the offer, acceptance and
   * funding code did not recognise, every unit test would still pass.
   */
  it('runs invite → creator accepts → fundable, from the brand side', async () => {
    const brand = await register('brand4-e2e@instilify.com', 'BRAND');
    const creator = await register('c4-e2e@instilify.com', 'CREATOR');
    const creatorId = JSON.parse(
      Buffer.from(creator.split('.')[1], 'base64').toString(),
    ).sub as string;

    const campaign = await http
      .post('/campaigns')
      .set(auth(brand))
      .send({ title: 'Approach', description: 'x', budgetTotal: 1_000_000, maxCreators: 1 })
      .expect(201);
    await http.put(`/campaigns/${campaign.body.id}`).set(auth(brand)).send({ status: 'ACTIVE' }).expect(200);

    const invite = await http
      .post(`/campaigns/${campaign.body.id}/invite`)
      .set(auth(brand))
      .send({ creatorId, message: 'One 30s reel for our launch, please.', amount: 300_000 })
      .expect(201);
    expect(invite.body.invitedById).toBeTruthy();
    expect(invite.body.status).toBe('NEGOTIATING');

    // The creator finds it where their own applications live, with the offer on it.
    const inbox = await http.get('/campaigns/applications/mine').set(auth(creator)).expect(200);
    expect(inbox.body).toHaveLength(1);
    expect(inbox.body[0].invitedBy.id).toBeTruthy();
    const offerId = inbox.body[0].offers[0].id;
    expect(String(inbox.body[0].offers[0].amount)).toBe('300000');

    await http.post(`/offers/${offerId}/accept`).set(auth(creator)).expect(201);

    // And from here it is an ordinary deal: accepted, priced, and fundable.
    const app = await prisma.campaignApplication.findUnique({ where: { id: invite.body.id } });
    expect(app?.status).toBe('ACCEPTED');
    expect(app?.agreedAmount).toBe(300_000n);

    const ready = await http
      .get('/wallet/escrow/ready')
      .query({ campaignId: campaign.body.id, creatorUserId: creatorId })
      .set(auth(brand))
      .expect(200);
    expect(ready.body.ready).toBe(true);
  });
});
