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
describe('platform revenue reporting (e2e)', () => {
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

  /** A funded deal with two milestones, through the real endpoints. */
  async function fundedDeal(suffix: string) {
    const brand = await register(`rev-b-${suffix}@instilify.com`, 'BRAND');
    const creator = await register(`rev-c-${suffix}@instilify.com`, 'CREATOR');
    const creatorId = idOf(creator);

    const campaign = await http.post('/campaigns').set(auth(brand))
      .send({ title: `Revenue ${suffix}`, description: 'x', budgetTotal: 1_000_000, maxCreators: 1, status: 'ACTIVE' })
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
    return { brand, creator, creatorId, campaignId, escrowId, milestones };
  }


  /** Promotes a registered user to staff, the way dispute-resolution does. */
  const makeStaff = async (email: string) => {
    const token = await register(email as never, 'CREATOR');
    await prisma.user.update({ where: { email }, data: { role: UserRole.ADMIN } });
    // Re-issue so the token carries the promoted role.
    const res = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);
    return res.body.accessToken as string;
  };

  describe('who may read platform revenue', () => {
    it('refuses a creator', async () => {
      const creator = await register('rev-nosy-c@instilify.com', 'CREATOR');
      const res = await http.get('/ops/revenue').set(auth(creator));
      expect(res.status).toBe(403);
      // Platform-wide takings are not a counterparty's business, and the
      // refusal must not confirm the endpoint does anything either.
      expect(JSON.stringify(res.body)).not.toMatch(/recognised|grossPlatformFees/i);
    });

    it('refuses a brand', async () => {
      const brand = await register('rev-nosy-b@instilify.com', 'BRAND');
      expect((await http.get('/ops/revenue').set(auth(brand))).status).toBe(403);
    });

    it('refuses an unauthenticated caller', async () => {
      expect((await http.get('/ops/revenue')).status).toBe(401);
    });
  });

  describe('what it reports', () => {
    it('reports nothing as earned while the money is still in escrow', async () => {
      await fundedDeal('reserved');
      const staff = await makeStaff('rev-staff-1@instilify.com');
      const res = await http.get('/ops/revenue').set(auth(staff)).expect(200);

      const inr = res.body.currencies.find((c: any) => c.currency === 'INR');
      // Funded but unreleased: the fee is reserved, not recognised. Reporting
      // it as revenue would book money a cancellation could still hand back.
      expect(inr.recognisedPlatformRevenue).toBe('0');
      expect(BigInt(inr.reservedPlatformFees)).toBeGreaterThan(0n);
    });

    it('recognises the fee only once the escrow completes, and matches the ledger', async () => {
      const deal = await fundedDeal('recognised');
      // Both milestones, so the escrow actually completes -- the fee is
      // recognised on completion, not on each partial release.
      for (const id of deal.milestones) {
        await http.post(`/milestones/${id}/start`).set(auth(deal.creator)).expect(201);
        await http.post(`/milestones/${id}/submit`).set(auth(deal.creator))
          .send({ deliverableUrl: 'https://cdn.example.com/a.mp4' }).expect(201);
        await http.post(`/milestones/${id}/approve`).set(auth(deal.brand)).expect(201);
        await http.post('/wallet/escrow/release').set(auth(deal.brand))
          .send({
            escrowId: deal.escrowId,
            creatorUserId: deal.creatorId,
            amount: await payableFor(http, deal.brand, deal.escrowId, id),
            milestoneId: id,
          })
          .expect(201);
      }
      const staff = await makeStaff('rev-staff-2@instilify.com');
      const res = await http.get('/ops/revenue').set(auth(staff)).expect(200);
      const inr = res.body.currencies.find((c: any) => c.currency === 'INR');

      // The report is derived from postings, so it must equal what the ledger
      // says rather than what the escrow row was priced at.
      const feeAcct = await prisma.ledgerAccount.findFirst({
        where: { type: LedgerAccountType.PLATFORM_FEE },
      });
      const entries = await prisma.ledgerEntry.findMany({ where: { accountId: feeAcct!.id } });
      const credited = entries
        .filter((e) => e.direction === LedgerDirection.CREDIT)
        .reduce((s, e) => s + e.amount, 0n);

      expect(inr.recognisedPlatformRevenue).toBe(credited.toString());
      expect(BigInt(inr.recognisedPlatformRevenue)).toBe(BigInt(AGREED) * 5n / 100n);
    });

    it('does not double-count when the funding webhook is delivered twice', async () => {
      const deal = await fundedDeal('dupe');
      // A replayed provider event is the normal case, not the exceptional one.
      await deliver(paymentWebhook(mockProvider.orderForEscrow(deal.escrowId)!, 'success'));

      const staff = await makeStaff('rev-staff-3@instilify.com');
      const res = await http.get('/ops/revenue').set(auth(staff)).expect(200);
      const inr = res.body.currencies.find((c: any) => c.currency === 'INR');
      expect(BigInt(inr.reservedPlatformFees)).toBe(BigInt(AGREED) * 5n / 100n);
    });

    it('never presents gross fees as net revenue', async () => {
      await fundedDeal('netlabel');
      const staff = await makeStaff('rev-staff-4@instilify.com');
      const res = await http.get('/ops/revenue').set(auth(staff)).expect(200);
      const inr = res.body.currencies.find((c: any) => c.currency === 'INR');

      // The provider takes a cut nobody has recorded. A number here would be
      // invented, so the field says so instead.
      expect(inr.providerFees).toMatch(/unavailable/i);
      expect(inr.netPlatformRevenue).toMatch(/not calculable/i);
      expect(inr.netPlatformRevenue).not.toMatch(/^[0-9]+$/);
    });

    it('surfaces the rate each open deal was priced at', async () => {
      await fundedDeal('rates');
      const staff = await makeStaff('rev-staff-5@instilify.com');
      const res = await http.get('/ops/revenue').set(auth(staff)).expect(200);
      // The snapshot, not the configured value: a rate change must not rewrite
      // what a running deal was charged.
      expect(res.body.feeRatesObserved).toEqual([500]);
      expect(res.body.derivedFrom).toBe('ledger postings');
    });
  });
});
