import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import request = require('supertest');

import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * Product seeding: getting a thing to a creator, and knowing it arrived.
 *
 * The assertions that matter here are about the address. It is where a
 * person lives, so: it is unreadable in the database, it never appears in a
 * list, and it is returned only to the two parties to the shipment. The
 * rest of this suite is the lifecycle around it.
 */
describe('product seeding (e2e)', () => {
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

  const register = async (email: string, role: 'CREATOR' | 'BRAND') => {
    const res = await http.post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role })
      .expect(201);
    return res.body.accessToken as string;
  };

  const idOf = (token: string) =>
    JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sub as string;

  const ADDRESS = {
    name: 'Priya Sharma',
    line1: '14 Turner Road',
    line2: 'Flat 3B',
    city: 'Mumbai',
    state: 'Maharashtra',
    postalCode: '400050',
    phone: '9820011223',
  };

  const setUp = async () => {
    const seed = `${Date.now()}-${Math.random()}`;
    const brand = await register(`brand-${seed}@test.local`, 'BRAND');
    const creator = await register(`creator-${seed}@test.local`, 'CREATOR');
    const campaign = await prisma.campaign.create({
      data: {
        brandId: idOf(brand), title: 'Winter kit seeding', description: 'Send the kit',
        budgetTotal: 0n, type: 'PRODUCT_SEEDING', status: 'ACTIVE',
      },
    });
    /*
     * The creator is actually on the campaign.
     *
     * This fixture used to create a campaign and nothing else, and every
     * shipment below was requested against a creator who had never applied —
     * which is exactly the hole `requestAddress` now refuses. Asking for a
     * shipment is asking somebody where they live, so it takes an agreement,
     * and the suite has to model one.
     */
    await prisma.campaignApplication.create({
      data: { campaignId: campaign.id, creatorId: idOf(creator), status: 'ACCEPTED' },
    });
    return { brand, creator, campaign };
  };

  describe('an address', () => {
    it('is unreadable in the database', async () => {
      const { creator } = await setUp();
      await http.post('/seeding/addresses').set(auth(creator)).send(ADDRESS).expect(201);

      const row = await prisma.shippingAddress.findFirst();
      const stored = JSON.stringify(row);

      // The assertion the whole design turns on. Not "a field is named Enc" —
      // the actual values must not be there.
      expect(stored).not.toContain('Priya Sharma');
      expect(stored).not.toContain('Turner Road');
      expect(stored).not.toContain('400050');
      expect(stored).not.toContain('9820011223');
      expect(row?.line1Enc).toMatch(/^v1:/);
    });

    it('keeps state and country readable, because logistics group by them', async () => {
      const { creator } = await setUp();
      await http.post('/seeding/addresses').set(auth(creator)).send(ADDRESS).expect(201);
      const row = await prisma.shippingAddress.findFirst();
      expect(row?.state).toBe('Maharashtra');
      expect(row?.country).toBe('IN');
    });

    it('comes back readable to the person who owns it', async () => {
      const { creator } = await setUp();
      await http.post('/seeding/addresses').set(auth(creator)).send(ADDRESS).expect(201);

      const res = await http.get('/seeding/addresses').set(auth(creator)).expect(200);
      expect(res.body[0]).toMatchObject({ name: 'Priya Sharma', line1: '14 Turner Road', city: 'Mumbai' });
    });

    it('belongs to one account and is invisible to another', async () => {
      const { creator } = await setUp();
      const other = await register(`other-${Date.now()}@test.local`, 'CREATOR');
      await http.post('/seeding/addresses').set(auth(creator)).send(ADDRESS).expect(201);

      const res = await http.get('/seeding/addresses').set(auth(other)).expect(200);
      expect(res.body).toEqual([]);
    });

    it('makes the first one the default without being asked', async () => {
      const { creator } = await setUp();
      const res = await http.post('/seeding/addresses').set(auth(creator)).send(ADDRESS).expect(201);
      expect(res.body.isDefault).toBe(true);
    });

    it('moves the default rather than having two', async () => {
      const { creator } = await setUp();
      await http.post('/seeding/addresses').set(auth(creator)).send(ADDRESS).expect(201);
      const second = await http.post('/seeding/addresses').set(auth(creator))
        .send({ ...ADDRESS, line1: '9 Hill Road' }).expect(201);

      await http.post(`/seeding/addresses/${second.body.id}/default`).set(auth(creator)).expect(201);

      const list = await http.get('/seeding/addresses').set(auth(creator)).expect(200);
      expect(list.body.filter((a: { isDefault: boolean }) => a.isDefault)).toHaveLength(1);
      expect(list.body[0].line1).toBe('9 Hill Road');
    });

    it('refuses one that could not be delivered to', async () => {
      const { creator } = await setUp();
      await http.post('/seeding/addresses').set(auth(creator))
        .send({ ...ADDRESS, postalCode: '' }).expect(400);
    });
  });

  describe('who may be asked for an address', () => {
    /*
     * This endpoint puts "where do you live?" in front of somebody. It checked
     * that the campaign belonged to the caller and then wrote whatever
     * creatorId the body carried — so a brand account could name any user on
     * the platform and prompt them, under a campaign they had never heard of.
     */
    it('REFUSES A CREATOR WHO NEVER APPLIED TO THE CAMPAIGN', async () => {
      const { brand, campaign } = await setUp();
      const stranger = await register(`stranger-${Date.now()}@test.local`, 'CREATOR');

      await http.post(`/seeding/campaigns/${campaign.id}/shipments`)
        .set(auth(brand))
        .send({ creatorId: idOf(stranger), name: 'A winter kit' })
        .expect(400);

      expect(await prisma.shipment.count()).toBe(0);
    });

    it('refuses one who applied but was never accepted', async () => {
      const { brand, campaign } = await setUp();
      const applicant = await register(`applicant-${Date.now()}@test.local`, 'CREATOR');
      await prisma.campaignApplication.create({
        // Pending is not agreement, and seeding is the case where the parcel
        // follows the deal.
        data: { campaignId: campaign.id, creatorId: idOf(applicant), status: 'PENDING' },
      });

      await http.post(`/seeding/campaigns/${campaign.id}/shipments`)
        .set(auth(brand))
        .send({ creatorId: idOf(applicant), name: 'A winter kit' })
        .expect(400);

      expect(await prisma.shipment.count()).toBe(0);
    });

    it('allows the creator who was accepted onto it', async () => {
      const { brand, creator, campaign } = await setUp();

      const res = await http.post(`/seeding/campaigns/${campaign.id}/shipments`)
        .set(auth(brand))
        .send({ creatorId: idOf(creator), name: 'A winter kit' })
        .expect(201);

      expect(res.body.creatorId).toBe(idOf(creator));
    });
  });

  describe('the shipment lifecycle', () => {
    const walkToShipped = async () => {
      const { brand, creator, campaign } = await setUp();
      const addr = await http.post('/seeding/addresses').set(auth(creator)).send(ADDRESS).expect(201);

      const shipment = await http.post(`/seeding/campaigns/${campaign.id}/shipments`)
        .set(auth(brand)).send({ creatorId: idOf(creator), name: 'Winter kit', quantity: 1 })
        .expect(201);

      await http.post(`/seeding/shipments/${shipment.body.id}/address`)
        .set(auth(creator)).send({ addressId: addr.body.id }).expect(201);

      await http.post(`/seeding/shipments/${shipment.body.id}/shipped`)
        .set(auth(brand)).send({ carrier: 'Bluedart', trackingNumber: 'BD123' }).expect(201);

      return { brand, creator, campaign, shipmentId: shipment.body.id as string };
    };

    it('runs requested → address → shipped → confirmed', async () => {
      const { creator, shipmentId } = await walkToShipped();

      const confirmed = await http.post(`/seeding/shipments/${shipmentId}/confirm`)
        .set(auth(creator)).send({ notes: 'Arrived, box intact' }).expect(201);

      expect(confirmed.body.status).toBe('CONFIRMED');
      expect(confirmed.body.confirmedAt).toBeTruthy();
    });

    it('will not ship before the creator has given an address', async () => {
      const { brand, creator, campaign } = await setUp();
      const shipment = await http.post(`/seeding/campaigns/${campaign.id}/shipments`)
        .set(auth(brand)).send({ creatorId: idOf(creator), name: 'Winter kit' }).expect(201);

      const res = await http.post(`/seeding/shipments/${shipment.body.id}/shipped`)
        .set(auth(brand)).send({ carrier: 'Bluedart', trackingNumber: 'BD1' }).expect(400);
      expect(String(res.body.message)).toMatch(/not given an address/i);
    });

    it('will not confirm something that was never sent', async () => {
      const { brand, creator, campaign } = await setUp();
      const shipment = await http.post(`/seeding/campaigns/${campaign.id}/shipments`)
        .set(auth(brand)).send({ creatorId: idOf(creator), name: 'Winter kit' }).expect(201);

      await http.post(`/seeding/shipments/${shipment.body.id}/confirm`)
        .set(auth(creator)).send({}).expect(400);
    });

    it('confirms once, however many times it is told', async () => {
      const { creator, shipmentId } = await walkToShipped();
      const first = await http.post(`/seeding/shipments/${shipmentId}/confirm`)
        .set(auth(creator)).send({}).expect(201);
      const again = await http.post(`/seeding/shipments/${shipmentId}/confirm`)
        .set(auth(creator)).send({}).expect(201);
      expect(again.body.confirmedAt).toBe(first.body.confirmedAt);
    });

    it('only ships from a seeding campaign', async () => {
      const brand = await register(`fixed-${Date.now()}@test.local`, 'BRAND');
      const creator = await register(`c-${Date.now()}@test.local`, 'CREATOR');
      const campaign = await prisma.campaign.create({
        data: {
          brandId: idOf(brand), title: 'Fixed fee', description: 'x',
          budgetTotal: 100_000n, status: 'ACTIVE',
        },
      });
      await http.post(`/seeding/campaigns/${campaign.id}/shipments`)
        .set(auth(brand)).send({ creatorId: idOf(creator), name: 'Something' }).expect(400);
    });
  });

  describe('who can read the address it went to', () => {
    it('gives it to the creator and the brand', async () => {
      const { brand, creator, campaign } = await setUp();
      const addr = await http.post('/seeding/addresses').set(auth(creator)).send(ADDRESS).expect(201);
      const shipment = await http.post(`/seeding/campaigns/${campaign.id}/shipments`)
        .set(auth(brand)).send({ creatorId: idOf(creator), name: 'Winter kit' }).expect(201);
      await http.post(`/seeding/shipments/${shipment.body.id}/address`)
        .set(auth(creator)).send({ addressId: addr.body.id }).expect(201);

      for (const token of [brand, creator]) {
        const res = await http.get(`/seeding/shipments/${shipment.body.id}`)
          .set(auth(token)).expect(200);
        expect(res.body.address.line1).toBe('14 Turner Road');
        // The stored ciphertext never leaves.
        expect(JSON.stringify(res.body)).not.toContain('addressSnapshotEnc');
      }
    });

    it('gives it to nobody else, and does not admit the shipment exists', async () => {
      const { brand, creator, campaign } = await setUp();
      const stranger = await register(`nosy-${Date.now()}@test.local`, 'BRAND');
      const addr = await http.post('/seeding/addresses').set(auth(creator)).send(ADDRESS).expect(201);
      const shipment = await http.post(`/seeding/campaigns/${campaign.id}/shipments`)
        .set(auth(brand)).send({ creatorId: idOf(creator), name: 'Winter kit' }).expect(201);
      await http.post(`/seeding/shipments/${shipment.body.id}/address`)
        .set(auth(creator)).send({ addressId: addr.body.id }).expect(201);

      await http.get(`/seeding/shipments/${shipment.body.id}`).set(auth(stranger)).expect(404);
    });

    it('never puts an address in a list', async () => {
      const { brand, creator, campaign } = await setUp();
      const addr = await http.post('/seeding/addresses').set(auth(creator)).send(ADDRESS).expect(201);
      const shipment = await http.post(`/seeding/campaigns/${campaign.id}/shipments`)
        .set(auth(brand)).send({ creatorId: idOf(creator), name: 'Winter kit' }).expect(201);
      await http.post(`/seeding/shipments/${shipment.body.id}/address`)
        .set(auth(creator)).send({ addressId: addr.body.id }).expect(201);

      for (const [token, as] of [[brand, 'brand'], [creator, 'creator']] as const) {
        const res = await http.get(`/seeding/shipments?as=${as}`).set(auth(token)).expect(200);
        expect(res.body.length).toBeGreaterThan(0);
        const body = JSON.stringify(res.body);
        expect(body).not.toContain('Turner Road');
        expect(body).not.toContain('addressSnapshot');
      }
    });
  });

  describe('the snapshot', () => {
    it('does not change when the creator moves house', async () => {
      const { brand, creator, campaign } = await setUp();
      const addr = await http.post('/seeding/addresses').set(auth(creator)).send(ADDRESS).expect(201);
      const shipment = await http.post(`/seeding/campaigns/${campaign.id}/shipments`)
        .set(auth(brand)).send({ creatorId: idOf(creator), name: 'Winter kit' }).expect(201);
      await http.post(`/seeding/shipments/${shipment.body.id}/address`)
        .set(auth(creator)).send({ addressId: addr.body.id }).expect(201);

      // They move, and delete the old address entirely.
      await http.delete(`/seeding/addresses/${addr.body.id}`).set(auth(creator)).expect(200);
      await http.post('/seeding/addresses').set(auth(creator))
        .send({ ...ADDRESS, line1: '77 New Street', city: 'Pune' }).expect(201);

      // Where last month's parcel went has not moved with them.
      const res = await http.get(`/seeding/shipments/${shipment.body.id}`)
        .set(auth(creator)).expect(200);
      expect(res.body.address.line1).toBe('14 Turner Road');
      expect(res.body.address.city).toBe('Mumbai');
    });

    it('cannot be replaced once given', async () => {
      const { brand, creator, campaign } = await setUp();
      const a1 = await http.post('/seeding/addresses').set(auth(creator)).send(ADDRESS).expect(201);
      const a2 = await http.post('/seeding/addresses').set(auth(creator))
        .send({ ...ADDRESS, line1: '9 Hill Road' }).expect(201);
      const shipment = await http.post(`/seeding/campaigns/${campaign.id}/shipments`)
        .set(auth(brand)).send({ creatorId: idOf(creator), name: 'Winter kit' }).expect(201);

      await http.post(`/seeding/shipments/${shipment.body.id}/address`)
        .set(auth(creator)).send({ addressId: a1.body.id }).expect(201);
      await http.post(`/seeding/shipments/${shipment.body.id}/address`)
        .set(auth(creator)).send({ addressId: a2.body.id }).expect(400);
    });

    it('refuses somebody else\'s address', async () => {
      const { brand, creator, campaign } = await setUp();
      const other = await register(`other-${Date.now()}@test.local`, 'CREATOR');
      const theirs = await http.post('/seeding/addresses').set(auth(other)).send(ADDRESS).expect(201);
      const shipment = await http.post(`/seeding/campaigns/${campaign.id}/shipments`)
        .set(auth(brand)).send({ creatorId: idOf(creator), name: 'Winter kit' }).expect(201);

      await http.post(`/seeding/shipments/${shipment.body.id}/address`)
        .set(auth(creator)).send({ addressId: theirs.body.id }).expect(404);
    });
  });
});

/**
 * `declaredValueMinor` is a string that reaches `BigInt()`.
 *
 * A string so a large paise figure survives JSON intact — but the DTO only
 * said `@IsString()`, and `BigInt('abc')` raises a SyntaxError rather than
 * returning anything. A mistyped declared value on a parcel therefore answered
 * 500, and a negative one would have been stored as written.
 *
 * Same defect as the campaign budget filter and the conversion postback: a
 * client number reaching `BigInt()` with nothing between them.
 */
describe('the declared value on a shipment (e2e)', () => {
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
  const idOf = (token: string) =>
    JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sub as string;

  async function setUp() {
    const seed = `${Date.now()}-${Math.random()}`;
    const reg = async (email: string, role: 'CREATOR' | 'BRAND') =>
      (await http.post('/auth/register')
        .send({ name: 'x', email, password: 'password123', role })
        .expect(201)).body.accessToken as string;

    const brand = await reg(`dv-brand-${seed}@test.local`, 'BRAND');
    const creator = await reg(`dv-creator-${seed}@test.local`, 'CREATOR');
    const campaign = await prisma.campaign.create({
      data: {
        brandId: idOf(brand), title: 'Declared value', description: 'kit',
        budgetTotal: 0n, type: 'PRODUCT_SEEDING', status: 'ACTIVE',
      },
    });
    await prisma.campaignApplication.create({
      data: { campaignId: campaign.id, creatorId: idOf(creator), status: 'ACCEPTED' },
    });
    return { brand, creatorId: idOf(creator), campaignId: campaign.id };
  }

  const ship = (brand: string, campaignId: string, creatorId: string, extra: object) =>
    http.post(`/seeding/campaigns/${campaignId}/shipments`)
      .set(auth(brand))
      .send({ creatorId, name: 'Winter kit', ...extra });

  it('refuses anything that is not a whole number of paise', async () => {
    const { brand, creatorId, campaignId } = await setUp();

    for (const declaredValueMinor of ['abc', '1.5', '-500', '', '1e5', ' 100']) {
      const res = await ship(brand, campaignId, creatorId, { declaredValueMinor });
      expect(res.status).toBe(400);
    }
  });

  it('still takes a real one', async () => {
    const { brand, creatorId, campaignId } = await setUp();
    const res = await ship(brand, campaignId, creatorId, { declaredValueMinor: '250000' });
    expect(res.status).toBe(201);
  });

  it('is optional, as it always was', async () => {
    const { brand, creatorId, campaignId } = await setUp();
    expect((await ship(brand, campaignId, creatorId, {})).status).toBe(201);
  });
});
