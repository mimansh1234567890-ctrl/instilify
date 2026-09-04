import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * When a seeded product does not arrive, or comes back.
 *
 * `ShipmentStatus` had seven values and the service wrote five. RETURNED and
 * LOST were declared and unreachable, so a parcel that went astray sat at
 * SHIPPED forever — and a creator was expected to produce work for a product
 * they never received, with nothing on the record either way.
 */
describe('shipment outcomes (e2e)', () => {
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

  const setUp = async (tag: string, status: string) => {
    const brand = await register(`so-b-${tag}@test.local`, 'BRAND');
    const creator = await register(`so-c-${tag}@test.local`, 'CREATOR');
    const campaign = await prisma.campaign.create({
      data: {
        brandId: brand.id, title: `Seeding ${tag}`, description: 'x',
        budgetTotal: 100_000n, status: 'ACTIVE',
      },
    });
    const shipment = await prisma.shipment.create({
      data: {
        campaignId: campaign.id, creatorId: creator.id,
        productName: 'Serum, 30ml', declaredValueMinor: 1_500_000n,
        status: status as never,
        ...(status === 'SHIPPED' || status === 'DELIVERED' || status === 'CONFIRMED'
          ? { shippedAt: new Date() }
          : {}),
      },
    });
    return { brand, creator, shipmentId: shipment.id };
  };

  const lost = (token: string, id: string, reason = 'Nothing arrived, tracking stopped in transit.') =>
    http.post(`/seeding/shipments/${id}/lost`).set(auth(token)).send({ reason });
  const returned = (token: string, id: string, notes = 'Back in the warehouse.') =>
    http.post(`/seeding/shipments/${id}/returned`).set(auth(token)).send({ notes });

  describe('reporting it lost', () => {
    it('lets the creator say nothing arrived', async () => {
      const { creator, shipmentId } = await setUp('1', 'SHIPPED');
      const res = await lost(creator.token, shipmentId).expect(201);

      expect(res.body.status).toBe('LOST');
      expect(res.body.lostAt).toBeTruthy();
      expect(res.body.lostReportedById).toBe(creator.id);
    });

    it('lets the brand say it too', async () => {
      // Each knows something the other cannot — the creator that nothing came,
      // the brand what the courier said.
      const { brand, shipmentId } = await setUp('2', 'SHIPPED');
      const res = await lost(brand.token, shipmentId).expect(201);
      expect(res.body.lostReportedById).toBe(brand.id);
    });

    it('allows it from DELIVERED, which is the case worth having', async () => {
      // The courier says delivered and the creator says nothing came. That
      // disagreement is the whole substance of the case.
      const { creator, shipmentId } = await setUp('3', 'DELIVERED');
      await lost(creator.token, shipmentId).expect(201);
    });

    it('says plainly that no money moved, and where money is decided', async () => {
      const { creator, shipmentId } = await setUp('4', 'SHIPPED');
      const res = await lost(creator.token, shipmentId).expect(201);

      expect(res.body.notice).toMatch(/Nothing has been charged or refunded/);
      expect(res.body.notice).toMatch(/raise a dispute/);
      expect(res.body.notice).toContain('₹15,000');
    });

    it('refuses before anything was sent', async () => {
      const { creator, shipmentId } = await setUp('5', 'REQUESTED');
      const res = await lost(creator.token, shipmentId).expect(400);
      expect(String(res.body.message)).toMatch(/has not been sent/i);
    });

    it('refuses after the creator confirmed receipt, and points at disputes', async () => {
      // Calling it lost would erase their own confirmation.
      const { creator, shipmentId } = await setUp('6', 'CONFIRMED');
      const res = await lost(creator.token, shipmentId).expect(400);
      expect(String(res.body.message)).toMatch(/raise a dispute/i);
    });

    it('refuses to report the same loss twice', async () => {
      const { creator, shipmentId } = await setUp('7', 'SHIPPED');
      await lost(creator.token, shipmentId).expect(201);
      await lost(creator.token, shipmentId).expect(400);
    });

    it('is closed to a stranger, as a 404 rather than a 403', async () => {
      const { shipmentId } = await setUp('8', 'SHIPPED');
      const stranger = await register('so-str@test.local', 'CREATOR');
      await lost(stranger.token, shipmentId).expect(404);
    });

    it('refuses a report with nothing in it', async () => {
      const { creator, shipmentId } = await setUp('9', 'SHIPPED');
      await http.post(`/seeding/shipments/${shipmentId}/lost`)
        .set(auth(creator.token)).send({ reason: '' }).expect(400);
    });
  });

  describe('marking it returned', () => {
    it('is the brand’s to say', async () => {
      const { brand, shipmentId } = await setUp('10', 'SHIPPED');
      const res = await returned(brand.token, shipmentId).expect(201);

      expect(res.body.status).toBe('RETURNED');
      expect(res.body.returnedAt).toBeTruthy();
      expect(res.body.notice).toMatch(/changes nothing about the deal/);
    });

    it('refuses a creator, with the reason rather than a bare 403', async () => {
      // A creator cannot know a parcel reached somebody else's warehouse — and
      // one who could mark it returned could close a shipment they had kept.
      const { creator, shipmentId } = await setUp('11', 'SHIPPED');
      const res = await returned(creator.token, shipmentId).expect(400);
      expect(String(res.body.message)).toMatch(/Only the brand/);
    });

    it('is allowed after the creator confirmed receipt', async () => {
      // A loaned product received, used and sent back is the ordinary ending
      // for a loan.
      const { brand, shipmentId } = await setUp('12', 'CONFIRMED');
      await returned(brand.token, shipmentId).expect(201);
    });

    it('refuses before anything was sent', async () => {
      const { brand, shipmentId } = await setUp('13', 'ADDRESS_PROVIDED');
      const res = await returned(brand.token, shipmentId).expect(400);
      expect(String(res.body.message)).toMatch(/has not been sent/i);
    });

    it('is closed to a stranger', async () => {
      const { shipmentId } = await setUp('14', 'SHIPPED');
      const stranger = await register('so-str2@test.local', 'BRAND');
      await returned(stranger.token, shipmentId).expect(404);
    });
  });

  describe('the two endings do not overwrite each other', () => {
    it('will not call a returned shipment lost', async () => {
      const { brand, creator, shipmentId } = await setUp('15', 'SHIPPED');
      await returned(brand.token, shipmentId).expect(201);

      const res = await lost(creator.token, shipmentId).expect(400);
      expect(String(res.body.message)).toMatch(/not lost/);
    });

    it('records the loss reason apart from the creator’s receipt note', async () => {
      // `notes` is what the creator wrote on receipt; `resolutionNotes` is
      // what was said when it ended badly. Merging them would let one
      // overwrite the other.
      const { creator, shipmentId } = await setUp('16', 'SHIPPED');
      await prisma.shipment.update({ where: { id: shipmentId }, data: { notes: 'Left with security' } });

      await lost(creator.token, shipmentId, 'Security has no record of it.').expect(201);

      const row = await prisma.shipment.findUnique({ where: { id: shipmentId } });
      expect(row!.notes).toBe('Left with security');
      expect(row!.resolutionNotes).toBe('Security has no record of it.');
    });
  });
});
