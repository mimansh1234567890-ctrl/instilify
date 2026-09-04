import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * Paying an affiliate commission.
 *
 * `CommissionStatus.RELEASED` is documented on the enum as "included in a
 * release; the money moved through escrow", and nothing anywhere wrote it. A
 * commission reached CONFIRMED — which the enum calls payable — and stopped
 * there permanently. A creator could watch it become payable and never be
 * paid.
 *
 * Settlement moves no money: the brand funds and releases an escrow the
 * ordinary way, and this records which commissions that release paid off. So
 * the tests below are mostly about refusing to record a payment nobody made.
 */
describe('affiliate settlement (e2e)', () => {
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

  const register = async (email: string, role: 'BRAND' | 'CREATOR') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role }).expect(201);
    const token = res.body.accessToken as string;
    const me = await http.get('/users/me').set(auth(token)).expect(200);
    return { token, id: me.body.id as string };
  };

  /**
   * A campaign with confirmed commissions and an escrow in whatever state the
   * test needs. Rows are written directly because the path under test starts
   * after the sale, and driving redemption through the API would be testing
   * `redeem` again.
   */
  const setUp = async (
    tag: string,
    opts: { commissions: bigint[]; escrowStatus?: string; released?: bigint },
  ) => {
    const brand = await register(`as-b-${tag}@test.local`, 'BRAND');
    const creator = await register(`as-c-${tag}@test.local`, 'CREATOR');

    const campaign = await prisma.campaign.create({
      data: {
        brandId: brand.id, title: `Affiliate ${tag}`, description: 'x',
        budgetTotal: 500_000n, status: 'ACTIVE', type: 'AFFILIATE',
      },
    });

    const escrow = await prisma.escrow.create({
      data: {
        campaignId: campaign.id, brandId: brand.id, creatorId: creator.id,
        amount: 500_000n, platformFee: 25_000n, feeBps: 500, creatorAmount: 475_000n,
        status: (opts.escrowStatus ?? 'RELEASED') as never,
        releasedAmount: opts.released ?? 0n,
        fundingKey: `as-${tag}-${Date.now()}`,
      },
    });

    // A conversion hangs off a promo code, not off a campaign directly — one
    // table, two channels, and exactly one of the two ids set.
    const promoCode = await prisma.promoCode.create({
      data: { campaignId: campaign.id, creatorId: creator.id, code: `AS${tag}${Date.now()}` },
    });

    let i = 0;
    for (const minor of opts.commissions) {
      i += 1;
      const conversion = await prisma.conversion.create({
        data: {
          promoCodeId: promoCode.id,
          externalId: `order-${tag}-${i}`,
          revenuePaise: minor * 10n,
        },
      });
      await prisma.commissionAccrual.create({
        data: {
          conversionId: conversion.id, campaignId: campaign.id, creatorId: creator.id,
          saleRevenueMinor: minor * 10n, commissionBps: 1000, commissionMinor: minor,
          status: 'CONFIRMED',
          // Oldest first, so the ordering rule is observable.
          payableAt: new Date(Date.now() - (opts.commissions.length - i) * 86_400_000),
        },
      });
    }

    return { brand, creator, campaignId: campaign.id, escrowId: escrow.id };
  };

  const settle = (token: string, escrowId: string, creatorId: string) =>
    http.post('/affiliate/payouts/settle').set(auth(token)).send({ escrowId, creatorId });

  describe('what the brand owes', () => {
    it('totals confirmed commissions per creator and campaign', async () => {
      const { brand, creator } = await setUp('1', { commissions: [30_000n, 20_000n] });
      const due = await http.get('/affiliate/payouts/due').set(auth(brand.token)).expect(200);

      expect(due.body).toHaveLength(1);
      expect(due.body[0].creator.id).toBe(creator.id);
      expect(due.body[0].totalMinor).toBe('50000');
      expect(due.body[0].count).toBe(2);
    });

    it('is closed to a creator', async () => {
      const { creator } = await setUp('2', { commissions: [10_000n] });
      await http.get('/affiliate/payouts/due').set(auth(creator.token)).expect(403);
    });
  });

  describe('settling', () => {
    it('closes what the release covers, oldest first', async () => {
      const { brand, creator, escrowId } = await setUp('3', {
        commissions: [30_000n, 20_000n, 50_000n],
        released: 55_000n,
        escrowStatus: 'PARTIAL_RELEASE',
      });

      const res = await settle(brand.token, escrowId, creator.id).expect(201);
      expect(res.body.settled).toBe(2);
      expect(res.body.settledMinor).toBe('50000');
      expect(res.body.remainingMinor).toBe('50000');
      expect(res.body.note).toMatch(/2 of 3/);

      // And the rows actually moved — the status nothing used to write.
      const released = await prisma.commissionAccrual.count({
        where: { creatorId: creator.id, status: 'RELEASED', escrowId },
      });
      expect(released).toBe(2);
    });

    it('refuses an escrow that still holds its money', async () => {
      // The condition that matters most: closing commissions against a FUNDED
      // escrow records a payment nobody made.
      const { brand, creator, escrowId } = await setUp('4', {
        commissions: [10_000n], escrowStatus: 'FUNDED', released: 0n,
      });
      const res = await settle(brand.token, escrowId, creator.id).expect(400);
      expect(String(res.body.message)).toMatch(/still holds its money/i);
    });

    it('refuses an escrow paying a different creator', async () => {
      const { brand, escrowId } = await setUp('5', { commissions: [10_000n], released: 50_000n });
      const other = await register('as-other@test.local', 'CREATOR');
      const res = await settle(brand.token, escrowId, other.id).expect(400);
      expect(String(res.body.message)).toMatch(/different creator/i);
    });

    it('answers 404 for another brand’s escrow, as for a missing one', async () => {
      const { creator, escrowId } = await setUp('6', { commissions: [10_000n], released: 50_000n });
      const stranger = await register('as-str@test.local', 'BRAND');
      await settle(stranger.token, escrowId, creator.id).expect(404);
    });

    it('is closed to a creator', async () => {
      const { creator, escrowId } = await setUp('7', { commissions: [10_000n], released: 50_000n });
      await settle(creator.token, escrowId, creator.id).expect(403);
    });

    /**
     * The one that would cost real money if it were wrong.
     */
    it('cannot settle the same release twice', async () => {
      const { brand, creator, escrowId } = await setUp('8', {
        commissions: [30_000n, 20_000n], released: 50_000n,
      });

      const first = await settle(brand.token, escrowId, creator.id).expect(201);
      expect(first.body.settled).toBe(2);

      // Nothing is left to settle, and it says so rather than silently
      // marking a second set of commissions paid by one payment.
      const second = await settle(brand.token, escrowId, creator.id).expect(400);
      expect(String(second.body.message)).toMatch(/no confirmed commissions|already been settled/i);
    });

    it('uses only the headroom left after an earlier settlement', async () => {
      const { brand, creator, escrowId, campaignId } = await setUp('9', {
        commissions: [30_000n], released: 50_000n,
      });

      await settle(brand.token, escrowId, creator.id).expect(201);

      // A later sale confirms. The same release has 20,000 of headroom left,
      // so it can close a 20,000 commission and no more.
      const late = await prisma.promoCode.create({
        data: { campaignId, creatorId: creator.id, code: `AS9LATE${Date.now()}` },
      });
      const conversion = await prisma.conversion.create({
        data: { promoCodeId: late.id, externalId: 'order-9-late', revenuePaise: 200_000n },
      });
      await prisma.commissionAccrual.create({
        data: {
          conversionId: conversion.id, campaignId, creatorId: creator.id,
          saleRevenueMinor: 200_000n, commissionBps: 1000, commissionMinor: 20_000n,
          status: 'CONFIRMED', payableAt: new Date(),
        },
      });

      const res = await settle(brand.token, escrowId, creator.id).expect(201);
      expect(res.body.settled).toBe(1);
      expect(res.body.settledMinor).toBe('20000');
    });

    it('refuses when the release is smaller than the next commission owed', async () => {
      const { brand, creator, escrowId } = await setUp('10', {
        commissions: [100_000n], released: 10_000n, escrowStatus: 'PARTIAL_RELEASE',
      });
      const res = await settle(brand.token, escrowId, creator.id).expect(400);
      expect(String(res.body.message)).toMatch(/smaller than the next commission/i);
    });
  });

  describe('what the creator sees afterwards', () => {
    it('moves the money from confirmed to released', async () => {
      const { brand, creator, escrowId } = await setUp('11', {
        commissions: [30_000n], released: 50_000n,
      });

      const before = await http.get('/affiliate/me/earnings').set(auth(creator.token)).expect(200);
      expect(String(before.body.confirmedMinor)).toBe('30000');
      expect(String(before.body.releasedMinor)).toBe('0');

      await settle(brand.token, escrowId, creator.id).expect(201);

      const after = await http.get('/affiliate/me/earnings').set(auth(creator.token)).expect(200);
      expect(String(after.body.confirmedMinor)).toBe('0');
      expect(String(after.body.releasedMinor)).toBe('30000');
    });
  });
});
