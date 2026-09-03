import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request = require('supertest');

import { AffiliateService } from '../src/affiliate/affiliate.service';
import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * Affiliate commission, end to end.
 *
 * The invariant every assertion here serves: a creator is only ever told
 * they are owed money the brand has actually funded. An affiliate
 * commission that is really an invoice the brand might honour is the thing
 * escrow exists to replace, and it must not come back through a different
 * campaign type.
 */
describe('affiliate commission (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  const prisma = new PrismaClient();

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await closeE2E(app);
  });
  beforeEach(async () => await resetDb(app));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  /**
   * Money arrives as a JSON number, not a string.
   *
   * `BigIntSerializerInterceptor` converts BigInt to Number on the way out,
   * deliberately, so the API keeps returning numbers. Paise stay exact well
   * past any amount a brand will fund — 2^53 paise is about ₹90 trillion —
   * and these assertions are written the way a client actually receives them.
   */

  const register = async (email: string, role: 'CREATOR' | 'BRAND') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role })
      .expect(201);
    return res.body.accessToken as string;
  };

  const idOf = (token: string) =>
    JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sub as string;

  /** A funded affiliate campaign with a code in a creator's hands. */
  const setUp = async (opts: { commissionBps?: number; poolMinor?: bigint } = {}) => {
    const brand = await register(`brand-${Date.now()}-${Math.random()}@test.local`, 'BRAND');
    const creator = await register(`creator-${Date.now()}-${Math.random()}@test.local`, 'CREATOR');

    const campaign = await prisma.campaign.create({
      data: {
        brandId: idOf(brand),
        title: 'Affiliate launch',
        description: 'Drive sales',
        budgetTotal: 1_000_000n,
        type: 'AFFILIATE',
        status: 'ACTIVE',
      },
    });

    await http.post(`/affiliate/campaigns/${campaign.id}/terms`)
      .set(auth(brand))
      .send({ commissionBps: opts.commissionBps ?? 1000, attributionWindowDays: 30, holdDays: 14 })
      .expect(201);

    // The pool is funded directly here. Funding it through escrow is the next
    // phase; these tests are about what happens to a sale once money exists.
    await prisma.affiliateTerms.update({
      where: { campaignId: campaign.id },
      data: { committedPoolMinor: opts.poolMinor ?? 1_000_000n },
    });

    const code = await http.post(`/affiliate/campaigns/${campaign.id}/codes`)
      .set(auth(brand))
      .send({ creatorId: idOf(creator) })
      .expect(201);

    return { brand, creator, campaign, code: code.body.code as string };
  };

  describe('issuing a code', () => {
    it('builds it from the creator handle so they can say it out loud', async () => {
      const { code } = await setUp();
      expect(code).toMatch(/^[A-Z0-9]+$/);
      // No characters that are ambiguous when read aloud or heard in a video.
      expect(code.slice(-4)).not.toMatch(/[01OIL]/);
    });

    it('refuses a code somebody already has rather than quietly altering it', async () => {
      const { brand, campaign, creator } = await setUp();
      await http.post(`/affiliate/campaigns/${campaign.id}/codes`)
        .set(auth(brand)).send({ creatorId: idOf(creator), preferred: 'SAVE20' }).expect(201);
      await http.post(`/affiliate/campaigns/${campaign.id}/codes`)
        .set(auth(brand)).send({ creatorId: idOf(creator), preferred: 'SAVE20' }).expect(400);
    });

    it('will not give a code to a suspended account', async () => {
      const { brand, campaign, creator } = await setUp();
      await prisma.user.update({
        where: { id: idOf(creator) }, data: { suspendedAt: new Date() },
      });
      await http.post(`/affiliate/campaigns/${campaign.id}/codes`)
        .set(auth(brand)).send({ creatorId: idOf(creator) }).expect(400);
    });

    it('is closed to a brand that does not own the campaign', async () => {
      const { campaign, creator } = await setUp();
      const stranger = await register(`stranger-${Date.now()}@test.local`, 'BRAND');
      await http.post(`/affiliate/campaigns/${campaign.id}/codes`)
        .set(auth(stranger)).send({ creatorId: idOf(creator) }).expect(404);
    });
  });

  describe('a sale', () => {
    it('earns exactly the rate, in paise', async () => {
      const { brand, code } = await setUp({ commissionBps: 1000 });

      const res = await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand))
        .send({ externalId: 'order-1', revenueMinor: '250000' }) // ₹2,500
        .expect(201);

      expect(res.body.accrual.commissionMinor).toBe(25_000); // ₹250
      expect(res.body.accrual.status).toBe('PENDING');
      expect(res.body.capped).toBe(false);
    });

    it('rounds down rather than overdrawing the pool by a fraction', async () => {
      const { brand, code } = await setUp({ commissionBps: 2000 });
      const res = await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand))
        .send({ externalId: 'order-2', revenueMinor: '199999' }) // ₹1,999.99 at 20%
        .expect(201);
      // 39,999.8 paise. There is no eight tenths of a paisa.
      expect(res.body.accrual.commissionMinor).toBe(39_999);
    });

    it('is not payable until the hold has passed', async () => {
      const { brand, code } = await setUp();
      const res = await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand)).send({ externalId: 'order-3', revenueMinor: '100000' }).expect(201);

      expect(res.body.accrual.status).toBe('PENDING');
      const payable = new Date(res.body.accrual.payableAt).getTime();
      expect(payable).toBeGreaterThan(Date.now());
    });

    it('uses a creator override in place of the campaign rate', async () => {
      const { brand, creator, campaign, code } = await setUp({ commissionBps: 1000 });

      await http.post(`/affiliate/campaigns/${campaign.id}/overrides`)
        .set(auth(brand))
        .send({ creatorId: idOf(creator), commissionBps: 1500, reason: 'Negotiated on signing' })
        .expect(201);

      const res = await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand)).send({ externalId: 'order-4', revenueMinor: '100000' }).expect(201);

      expect(res.body.accrual.commissionBps).toBe(1500);
      expect(res.body.accrual.commissionMinor).toBe(15_000);
    });

    it('moves the pool, so the next sale sees less headroom', async () => {
      const { brand, campaign, code } = await setUp({ poolMinor: 100_000n });
      await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand)).send({ externalId: 'order-5', revenueMinor: '200000' }).expect(201);

      const terms = await prisma.affiliateTerms.findUnique({ where: { campaignId: campaign.id } });
      expect(terms?.accruedMinor).toBe(20_000n);
    });
  });

  describe('reporting the same sale twice', () => {
    it('credits once, and says the second was a repeat', async () => {
      const { brand, code } = await setUp();

      const first = await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand)).send({ externalId: 'order-dup', revenueMinor: '100000' }).expect(201);
      const second = await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand)).send({ externalId: 'order-dup', revenueMinor: '100000' }).expect(201);

      expect(second.body.repeated).toBe(true);
      expect(second.body.conversion.id).toBe(first.body.conversion.id);

      // The assertion that matters: one accrual, not two.
      expect(await prisma.commissionAccrual.count()).toBe(1);
    });

    it('does not move the pool twice', async () => {
      const { brand, campaign, code } = await setUp();
      for (const _ of [1, 2, 3]) {
        await http.post(`/affiliate/codes/${code}/redeem`)
          .set(auth(brand)).send({ externalId: 'order-retry', revenueMinor: '100000' }).expect(201);
      }
      const terms = await prisma.affiliateTerms.findUnique({ where: { campaignId: campaign.id } });
      expect(terms?.accruedMinor).toBe(10_000n);
      expect(await prisma.promoCode.findFirst({ where: { code } }).then((c) => c?.redemptionCount))
        .toBe(1);
    });
  });

  describe('when the pool runs out', () => {
    it('caps the commission at what was funded and says so', async () => {
      const { brand, code } = await setUp({ commissionBps: 1000, poolMinor: 5_000n });

      const res = await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand)).send({ externalId: 'order-cap', revenueMinor: '200000' }).expect(201);

      // ₹200 earned, ₹50 funded.
      expect(res.body.accrual.commissionMinor).toBe(5_000);
      expect(res.body.capped).toBe(true);
    });

    it('still records the sale when there is nothing left to pay', async () => {
      const { brand, code } = await setUp({ poolMinor: 0n });

      const res = await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand)).send({ externalId: 'order-empty', revenueMinor: '100000' }).expect(201);

      // A brand whose pool ran dry needs to see the sales it is not paying
      // for, not lose them.
      expect(res.body.poolEmpty).toBe(true);
      expect(res.body.accrual).toBeNull();
      expect(await prisma.conversion.count()).toBe(1);
    });

    it('never accrues more than was funded, across many sales', async () => {
      const { brand, campaign, code } = await setUp({ commissionBps: 1000, poolMinor: 35_000n });

      for (let i = 0; i < 10; i++) {
        await http.post(`/affiliate/codes/${code}/redeem`)
          .set(auth(brand)).send({ externalId: `order-many-${i}`, revenueMinor: '100000' })
          .expect(201);
      }

      const terms = await prisma.affiliateTerms.findUnique({ where: { campaignId: campaign.id } });
      expect(terms?.accruedMinor).toBe(35_000n);

      const sum = await prisma.commissionAccrual.aggregate({ _sum: { commissionMinor: true } });
      expect(sum._sum.commissionMinor).toBe(35_000n);
    });
  });

  describe('refusals', () => {
    it('will not redeem a paused code', async () => {
      const { brand, code } = await setUp();
      const promo = await prisma.promoCode.findFirst({ where: { code } });
      await http.post(`/affiliate/codes/${promo!.id}/status`)
        .set(auth(brand)).send({ status: 'PAUSED' }).expect(201);

      await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand)).send({ externalId: 'order-paused', revenueMinor: '100000' }).expect(400);
    });

    it('will not redeem past the attribution window', async () => {
      const { brand, code } = await setUp();
      const wayLater = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();

      await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand))
        .send({ externalId: 'order-late', revenueMinor: '100000', occurredAt: wayLater })
        .expect(400);
    });

    it('will not redeem past a redemption limit', async () => {
      const { brand, campaign, creator } = await setUp();
      const res = await http.post(`/affiliate/campaigns/${campaign.id}/codes`)
        .set(auth(brand)).send({ creatorId: idOf(creator), maxRedemptions: 1 }).expect(201);
      const code = res.body.code as string;

      await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand)).send({ externalId: 'lim-1', revenueMinor: '100000' }).expect(201);
      await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand)).send({ externalId: 'lim-2', revenueMinor: '100000' }).expect(400);
    });

    it('refuses a negative sale rather than treating it as a reversal', async () => {
      const { brand, code } = await setUp();
      await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand)).send({ externalId: 'order-neg', revenueMinor: '-100000' }).expect(400);
    });

    it('is closed to a creator, who would otherwise credit themselves', async () => {
      const { creator, code } = await setUp();
      await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(creator)).send({ externalId: 'order-self', revenueMinor: '100000' }).expect(403);
    });

    it('refuses terms on a campaign that is not an affiliate campaign', async () => {
      const brand = await register(`fixed-${Date.now()}@test.local`, 'BRAND');
      const campaign = await prisma.campaign.create({
        data: {
          brandId: idOf(brand), title: 'Fixed fee', description: 'x',
          budgetTotal: 100_000n, status: 'ACTIVE',
        },
      });
      await http.post(`/affiliate/campaigns/${campaign.id}/terms`)
        .set(auth(brand)).send({ commissionBps: 1000 }).expect(400);
    });
  });

  describe('a reversed sale', () => {
    it('gives the pool back what it had set aside', async () => {
      const { brand, campaign, code } = await setUp();
      await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand)).send({ externalId: 'order-cb', revenueMinor: '100000' }).expect(201);

      await http.post(`/affiliate/codes/${code}/clawback`)
        .set(auth(brand)).send({ externalId: 'order-cb', reason: 'Buyer returned it' }).expect(201);

      const terms = await prisma.affiliateTerms.findUnique({ where: { campaignId: campaign.id } });
      expect(terms?.accruedMinor).toBe(0n);

      const accrual = await prisma.commissionAccrual.findFirst();
      expect(accrual?.status).toBe('CLAWED_BACK');
      expect(accrual?.clawedBackReason).toBe('Buyer returned it');
    });

    it('has one effect however many times it is reported', async () => {
      const { brand, campaign, code } = await setUp();
      await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand)).send({ externalId: 'order-cb2', revenueMinor: '100000' }).expect(201);

      for (const _ of [1, 2, 3]) {
        await http.post(`/affiliate/codes/${code}/clawback`)
          .set(auth(brand)).send({ externalId: 'order-cb2', reason: 'Returned' }).expect(201);
      }

      const terms = await prisma.affiliateTerms.findUnique({ where: { campaignId: campaign.id } });
      // Not negative: the pool is given back once, not three times.
      expect(terms?.accruedMinor).toBe(0n);
    });

    it('refuses to claw back money that has already been paid', async () => {
      const { brand, code } = await setUp();
      await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand)).send({ externalId: 'order-paid', revenueMinor: '100000' }).expect(201);
      await prisma.commissionAccrual.updateMany({ data: { status: 'RELEASED' } });

      const res = await http.post(`/affiliate/codes/${code}/clawback`)
        .set(auth(brand)).send({ externalId: 'order-paid', reason: 'Too late' }).expect(400);

      // Named, so nobody reads the refusal as "nothing happened".
      expect(String(res.body.message)).toMatch(/already been paid/i);
    });
  });

  describe('what the creator sees', () => {
    it('separates what is pending from what is confirmed', async () => {
      const { brand, creator, code } = await setUp();
      await http.post(`/affiliate/codes/${code}/redeem`)
        .set(auth(brand)).send({ externalId: 'order-e1', revenueMinor: '100000' }).expect(201);

      const before = await http.get('/affiliate/me/earnings').set(auth(creator)).expect(200);
      expect(before.body.pendingMinor).toBe(10_000);
      expect(before.body.confirmedMinor).toBe(0);

      // The hold passing is not an event anybody sends us.
      await prisma.commissionAccrual.updateMany({
        data: { payableAt: new Date(Date.now() - 1000) },
      });
      await app.get(AffiliateService).confirmMatured();

      const after = await http.get('/affiliate/me/earnings').set(auth(creator)).expect(200);
      expect(after.body.pendingMinor).toBe(0);
      expect(after.body.confirmedMinor).toBe(10_000);
    });

    it('lists only their own codes', async () => {
      const { creator, code } = await setUp();
      const other = await setUp();

      const res = await http.get('/affiliate/me/codes').set(auth(creator)).expect(200);
      const codes = res.body.map((c: { code: string }) => c.code);
      expect(codes).toContain(code);
      expect(codes).not.toContain(other.code);
    });
  });
});
