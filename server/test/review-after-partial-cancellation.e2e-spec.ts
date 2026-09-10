import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { PrismaService } from '../src/common/prisma.service';
import { LedgerService } from '../src/ledger/ledger.service';
import { assertTestDatabase, bootE2E, closeE2E, mockProvider, payableFor, resetDb } from './app.e2e';
import { paymentWebhook, signWebhook } from './payment-provider.mock';
import { pendingOfferId } from './fixtures';

assertTestDatabase();

/**
 * Reviewing a deal that was paid in part and then ended by agreement.
 *
 * Phase 2 introduced mutual cancellation and stated the rule plainly: a
 * cancelled deal is reviewable only if something was actually released. The
 * eligibility check was never updated to match, so it still asked for
 * `EscrowStatus.RELEASED` and nothing else. A deal with real funded money,
 * approved work and money paid to the creator produced no reputation for
 * either side the moment the leftover was cancelled — which is the ordinary
 * ending for a campaign that gets cut short halfway.
 *
 * Everything here goes through the real endpoints: real funding, a real
 * payment webhook, a real approval, a real release and the real two-sided
 * cancellation. Nothing sets an escrow status directly, because the state this
 * is about is precisely the one produced by that sequence.
 */
describe('reviewing a partially released, then cancelled deal (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let ledger: LedgerService;

  /** ₹6,000 agreed, split across two ₹3,000 milestones. */
  const AGREED = 600_000;
  const MILESTONE = 300_000;
  /** What one milestone pays after the 5% platform fee. */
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

  const review = (token: string, campaignId: string, rating = 5) =>
    http.post(`/campaigns/${campaignId}/reviews`).set(auth(token))
      .send({ rating, title: 'Good work', comment: 'Delivered what was agreed.' });

  /**
   * A funded deal with two milestones assigned, ready for work.
   *
   * Two rather than one on purpose: `releaseEscrow` lets the final unpaid
   * milestone sweep whatever is left, so a single milestone would produce a
   * full release and never the PARTIAL_RELEASE this is about.
   */
  async function fundedDealWithTwoMilestones(suffix: string) {
    const brand = await register(`rpb-${suffix}@instilify.com`, 'BRAND');
    const creator = await register(`rpc-${suffix}@instilify.com`, 'CREATOR');
    const creatorId = idOf(creator);
    const brandId = idOf(brand);

    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({ title: `Partial ${suffix}`, description: 'x', budgetTotal: 1_000_000, maxCreators: 1, status: 'ACTIVE' })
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
      await http.post(`/milestones/${ms.body.id}/assign`).set(auth(brand))
        .send({ creatorId }).expect(201);
      milestones.push(ms.body.id as string);
    }

    return { brand, creator, brandId, creatorId, campaignId, escrowId, milestones };
  }

  /** Work delivered, accepted and paid for. Leaves the escrow PARTIAL_RELEASE. */
  async function releaseOneMilestone(deal: Awaited<ReturnType<typeof fundedDealWithTwoMilestones>>) {
    const [first] = deal.milestones;
    await http.post(`/milestones/${first}/start`).set(auth(deal.creator)).expect(201);
    await http.post(`/milestones/${first}/submit`).set(auth(deal.creator))
      .send({ deliverableUrl: 'https://cdn.example.com/reel-v1.mp4' }).expect(201);
    await http.post(`/milestones/${first}/approve`).set(auth(deal.brand)).expect(201);

    const net = await payableFor(http, deal.brand, deal.escrowId, first);
    await http.post('/wallet/escrow/release').set(auth(deal.brand))
      .send({ escrowId: deal.escrowId, creatorUserId: deal.creatorId, amount: net, milestoneId: first })
      .expect(201);

    const escrow = await prisma.escrow.findUnique({ where: { id: deal.escrowId } });
    expect(escrow?.status).toBe('PARTIAL_RELEASE');
    expect(escrow?.releasedAmount).toBe(BigInt(net));
  }

  /** The real two-sided exit. Leaves the escrow CANCELLED. */
  async function cancelRemainder(deal: { brand: string; creator: string; escrowId: string }) {
    const proposed = await http.post(`/escrows/${deal.escrowId}/cancellations`).set(auth(deal.brand))
      .send({ reason: 'The launch was pulled forward, we are stopping here.' }).expect(201);
    await http.post(`/cancellations/${proposed.body.id}/accept`).set(auth(deal.creator)).expect(201);
    expect((await prisma.escrow.findUnique({ where: { id: deal.escrowId } }))?.status).toBe('CANCELLED');
  }

  const makeStaff = async (email: string) => {
    await register(email, 'CREATOR');
    await prisma.user.update({ where: { email }, data: { role: 'ADMIN' } });
    const res = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);
    return res.body.accessToken as string;
  };

  const complete = (brand: string, campaignId: string) =>
    http.put(`/campaigns/${campaignId}`).set(auth(brand)).send({ status: 'COMPLETED' }).expect(200);

  // ── 3. CANCELLED after partial release → allowed ──────────────────────

  describe('a deal paid in part, then ended by agreement', () => {
    it('lets both sides review', async () => {
      const deal = await fundedDealWithTwoMilestones('both');
      await releaseOneMilestone(deal);
      await cancelRemainder(deal);
      await complete(deal.brand, deal.campaignId);

      await review(deal.brand, deal.campaignId).expect(201);
      await review(deal.creator, deal.campaignId).expect(201);
    });

    it('says so on the eligibility endpoint, so the app offers the prompt', async () => {
      const deal = await fundedDealWithTwoMilestones('elig');
      await releaseOneMilestone(deal);
      await cancelRemainder(deal);
      await complete(deal.brand, deal.campaignId);

      const res = await http.get(`/campaigns/${deal.campaignId}/review-eligibility`)
        .set(auth(deal.creator)).expect(200);
      expect(res.body.canReview).toBe(true);
      expect(res.body.revieweeId).toBe(deal.brandId);
    });

    it('names the right counterparty in each direction', async () => {
      const deal = await fundedDealWithTwoMilestones('party');
      await releaseOneMilestone(deal);
      await cancelRemainder(deal);
      await complete(deal.brand, deal.campaignId);

      await review(deal.brand, deal.campaignId).expect(201);
      const written = await prisma.review.findFirst({ where: { campaignId: deal.campaignId } });
      expect(written?.reviewerId).toBe(deal.brandId);
      expect(written?.revieweeId).toBe(deal.creatorId);
    });

    it('moves no money and leaves the books balanced', async () => {
      const deal = await fundedDealWithTwoMilestones('money');
      await releaseOneMilestone(deal);
      await cancelRemainder(deal);
      await complete(deal.brand, deal.campaignId);

      const before = await prisma.ledgerEntry.count();
      const escrowBefore = await prisma.escrow.findUnique({ where: { id: deal.escrowId } });

      await review(deal.brand, deal.campaignId).expect(201);

      // A review is a reputation event, not a financial one.
      expect(await prisma.ledgerEntry.count()).toBe(before);
      const escrowAfter = await prisma.escrow.findUnique({ where: { id: deal.escrowId } });
      expect(escrowAfter?.releasedAmount).toBe(escrowBefore?.releasedAmount);
      expect(escrowAfter?.status).toBe('CANCELLED');
      expect((await ledger.reconcile()).difference).toBe(0n);
    });
  });

  // ── 2. CANCELLED with nothing released → rejected ─────────────────────

  it('refuses a review when the deal was cancelled before any money moved', async () => {
    // Nothing happened here that either side can speak to. Funding and
    // agreeing are not evidence of a working relationship.
    const deal = await fundedDealWithTwoMilestones('nothing');
    await cancelRemainder(deal);
    await complete(deal.brand, deal.campaignId);

    expect((await prisma.escrow.findUnique({ where: { id: deal.escrowId } }))?.releasedAmount).toBe(0n);
    await review(deal.brand, deal.campaignId).expect(400);
    await review(deal.creator, deal.campaignId).expect(400);

    const res = await http.get(`/campaigns/${deal.campaignId}/review-eligibility`)
      .set(auth(deal.creator)).expect(200);
    expect(res.body.canReview).toBe(false);
  });

  // ── 1 & 4. RELEASED deals → allowed, unchanged ────────────────────────

  it('still lets a fully paid deal be reviewed', async () => {
    const deal = await fundedDealWithTwoMilestones('full');
    await releaseOneMilestone(deal);

    const [, second] = deal.milestones;
    await http.post(`/milestones/${second}/start`).set(auth(deal.creator)).expect(201);
    await http.post(`/milestones/${second}/submit`).set(auth(deal.creator))
      .send({ deliverableUrl: 'https://cdn.example.com/reel-v2.mp4' }).expect(201);
    await http.post(`/milestones/${second}/approve`).set(auth(deal.brand)).expect(201);
    await http.post('/wallet/escrow/release').set(auth(deal.brand))
      .send({
        escrowId: deal.escrowId,
        creatorUserId: deal.creatorId,
        amount: await payableFor(http, deal.brand, deal.escrowId, second),
        milestoneId: second,
      })
      .expect(201);

    expect((await prisma.escrow.findUnique({ where: { id: deal.escrowId } }))?.status).toBe('RELEASED');
    await complete(deal.brand, deal.campaignId);
    await review(deal.brand, deal.campaignId).expect(201);
  });

  // ── 5 & 6. Money held or not yet paid → rejected ──────────────────────

  it('refuses a review while the money is still held', async () => {
    const deal = await fundedDealWithTwoMilestones('held');
    // FUNDED, nothing released. The campaign cannot even be completed yet,
    // which is the first of the two gates — assert the review itself too.
    await http.put(`/campaigns/${deal.campaignId}`).set(auth(deal.brand))
      .send({ status: 'COMPLETED' }).expect(400);
    await review(deal.brand, deal.campaignId).expect(400);
  });

  it('refuses a review on a checkout that was never paid', async () => {
    const brand = await register('rpb-open@instilify.com', 'BRAND');
    const creator = await register('rpc-open@instilify.com', 'CREATOR');
    const creatorId = idOf(creator);

    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({ title: 'Open', description: 'x', budgetTotal: 1_000_000, maxCreators: 1, status: 'ACTIVE' })
      .expect(201);
    const campaignId = campaign.body.id as string;
    await http.post(`/campaigns/${campaignId}/invite`).set(auth(brand))
      .send({ creatorId, message: 'One reel for our launch, please.', amount: AGREED }).expect(201);
    const offerId = await pendingOfferId(http, creator, campaignId);
    await http.post(`/offers/${offerId}/accept`).set(auth(creator)).expect(201);
    await http.post('/wallet/escrow/fund').set(auth(brand))
      .send({ campaignId, creatorUserId: creatorId, amount: AGREED }).expect(201);

    await review(brand, campaignId).expect(400);
  });

  // ── 8. A stranger → the existing authorization behaviour ──────────────

  it('does not let someone outside the deal review it', async () => {
    const deal = await fundedDealWithTwoMilestones('outsider');
    await releaseOneMilestone(deal);
    await cancelRemainder(deal);
    await complete(deal.brand, deal.campaignId);

    const stranger = await register('rp-stranger@instilify.com', 'BRAND');
    await review(stranger, deal.campaignId).expect(400);
    const eligibility = await http.get(`/campaigns/${deal.campaignId}/review-eligibility`)
      .set(auth(stranger)).expect(200);
    expect(eligibility.body.canReview).toBe(false);
    expect(await prisma.review.count({ where: { campaignId: deal.campaignId } })).toBe(0);
  });

  // ── 9. Twice → rejected ───────────────────────────────────────────────

  it('allows one review per side and no more', async () => {
    const deal = await fundedDealWithTwoMilestones('twice');
    await releaseOneMilestone(deal);
    await cancelRemainder(deal);
    await complete(deal.brand, deal.campaignId);

    await review(deal.brand, deal.campaignId).expect(201);
    await review(deal.brand, deal.campaignId, 1).expect(400);
    expect(await prisma.review.count({ where: { reviewerId: deal.brandId } })).toBe(1);
  });

  // ── 10. Reputation counts it once, and only as a review ───────────────

  it('counts once towards reputation and is not read as a dispute', async () => {
    const deal = await fundedDealWithTwoMilestones('rep');
    await releaseOneMilestone(deal);
    await cancelRemainder(deal);
    await complete(deal.brand, deal.campaignId);

    await review(deal.brand, deal.campaignId, 4).expect(201);

    const reputation = await http.get(`/users/${deal.creatorId}/reputation`)
      .set(auth(deal.brand)).expect(200);
    expect(JSON.stringify(reputation.body)).toContain('"reviewCount":1');

    // The cancellation stays a cancellation. Reviewing it changes neither the
    // brand's cancellation count nor their dispute count.
    const trust = await http.get(`/brands/${deal.brandId}/trust`).set(auth(deal.creator)).expect(200);
    expect(trust.body.history.dealsFunded).toBe(1);
    expect(await prisma.dispute.count()).toBe(0);
    expect(await prisma.escrow.count({ where: { status: 'CANCELLED' } })).toBe(1);
  });

  // ── 7. Disputes — existing behaviour, preserved deliberately ──────────

  describe('deals that went through a dispute', () => {
    it('refuses a review while the dispute is still open', async () => {
      const deal = await fundedDealWithTwoMilestones('open-dispute');
      await http.post('/disputes').set(auth(deal.creator))
        .send({ escrowId: deal.escrowId, reason: 'The brief changed after I started.' }).expect(201);

      // The escrow is frozen, so the campaign cannot be completed and nothing
      // has been paid. Both gates hold.
      await review(deal.brand, deal.campaignId).expect(400);
      await review(deal.creator, deal.campaignId).expect(400);
    });

    it('lets a dispute awarded to the creator be reviewed', async () => {
      /**
       * The case that decided the shape of the fix.
       *
       * Resolving a dispute for the creator sets the escrow RELEASED and writes
       * `releasedAt`, but never `releasedAmount` — the award posts to the ledger
       * through its own path. So requiring `releasedAmount > 0` on RELEASED,
       * which is the obvious reading of "money actually moved", would have
       * quietly made every dispute-resolved deal unreviewable. The RELEASED
       * branch is deliberately left unconditional, and this is what says so.
       */
      const deal = await fundedDealWithTwoMilestones('won-dispute');
      const dispute = await http.post('/disputes').set(auth(deal.creator))
        .send({ escrowId: deal.escrowId, reason: 'Delivered and approved but never released.' }).expect(201);

      const staff = await makeStaff('rp-staff@instilify.com');
      await http.post(`/disputes/${dispute.body.id}/status`).set(auth(staff))
        .send({ status: 'UNDER_REVIEW' }).expect(201);
      await http.post(`/disputes/${dispute.body.id}/resolve`).set(auth(staff))
        .send({ amountBrand: 0, amountCreator: AGREED, resolution: 'Delivered as agreed.' }).expect(201);

      const escrow = await prisma.escrow.findUnique({ where: { id: deal.escrowId } });
      expect(escrow?.status).toBe('RELEASED');
      // The premise of this test, asserted rather than assumed.
      expect(escrow?.releasedAmount).toBe(0n);

      await complete(deal.brand, deal.campaignId);
      await review(deal.creator, deal.campaignId).expect(201);
      await review(deal.brand, deal.campaignId).expect(201);
    });

    it('does not let a dispute refunded to the brand be reviewed', async () => {
      // REFUNDED, not RELEASED. Nothing reached the creator, so there is no
      // working relationship to report on — and this fix does not add one.
      const deal = await fundedDealWithTwoMilestones('lost-dispute');
      const dispute = await http.post('/disputes').set(auth(deal.brand))
        .send({ escrowId: deal.escrowId, reason: 'Nothing was ever delivered.' }).expect(201);

      const staff = await makeStaff('rp-staff2@instilify.com');
      await http.post(`/disputes/${dispute.body.id}/status`).set(auth(staff))
        .send({ status: 'UNDER_REVIEW' }).expect(201);
      await http.post(`/disputes/${dispute.body.id}/resolve`).set(auth(staff))
        .send({ amountBrand: AGREED, amountCreator: 0, resolution: 'Nothing delivered.' }).expect(201);

      /**
       * DISPUTED until the refund actually settles, not REFUNDED.
       *
       * Resolution used to write REFUNDED the moment the provider *accepted*
       * the refund request — an acknowledgement, not a settlement — so an
       * escrow read as finished while its money was still held. The status now
       * follows the money: `refund.succeeded` writes it, in the same
       * transaction as the ledger posting.
       */
      expect((await prisma.escrow.findUnique({ where: { id: deal.escrowId } }))?.status).toBe('DISPUTED');

      /**
       * And the campaign cannot be closed while that money is still held.
       *
       * `assertSettled` refuses, correctly: the brand's refund has been
       * requested but not confirmed, so the deal is not over. It closes when
       * `refund.succeeded` arrives — which is the point of the change.
       */
      await http.put(`/campaigns/${deal.campaignId}`).set(auth(deal.brand))
        .send({ status: 'COMPLETED' }).expect(400);

      // Nothing reached the creator, so there is nothing to review either way.
      await review(deal.brand, deal.campaignId).expect(400);
    });
  });
});
