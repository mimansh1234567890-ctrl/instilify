import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');
import { InvoiceStatus } from '@prisma/client';

import { PrismaService } from '../src/common/prisma.service';
import { assertTestDatabase, bootE2E, closeE2E, resetDb } from './app.e2e';

assertTestDatabase();

/**
 * A tax screen that reports the wrong side of an invoice is worse than one
 * that reports nothing.
 *
 * `getTaxSummary` matched invoices on `toUserId` — the party an invoice is
 * billed TO, who pays it — and returned that as `totalIncome`. A creator who
 * had issued fifty invoices and been paid on all of them saw whatever they
 * had been charged, which for most creators is zero.
 *
 * It also totalled January to December under a badge reading "FY 2026-27".
 * Indian financial years run 1 April to 31 March, so the boundary tests
 * below are the point of this file as much as the direction is.
 */
describe('tax summary (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await bootE2E();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);
  });

  afterAll(async () => await closeE2E(app));
  beforeEach(async () => await resetDb(app));

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  const user = async (email: string, role: 'CREATOR' | 'BRAND') => {
    const res = await http.post('/auth/register')
      .send({ name: 't', email, password: 'password123', role }).expect(201);
    const id = JSON.parse(
      Buffer.from(res.body.accessToken.split('.')[1], 'base64').toString(),
    ).sub as string;
    return { token: res.body.accessToken as string, id };
  };

  let seq = 0;
  const paidInvoice = async (fromUserId: string, toUserId: string, total: bigint, tax: bigint, paidAt: Date) =>
    prisma.invoice.create({
      data: {
        number: `INV-TEST-${++seq}`,
        fromUserId,
        toUserId,
        status: InvoiceStatus.PAID,
        subtotal: total - tax,
        taxAmount: tax,
        total,
        paidAt,
      },
    });

  it('counts invoices the user issued as income, not the ones they were sent', async () => {
    const creator = await user('tax-a@test.com', 'CREATOR');
    const brand = await user('tax-b@test.com', 'BRAND');

    // The creator billed the brand 1,00,000 paise with 18,000 GST.
    await paidInvoice(creator.id, brand.id, 100000n, 18000n, new Date(2026, 5, 1));
    // And was billed 7,000 paise by the brand for something.
    await paidInvoice(brand.id, creator.id, 7000n, 0n, new Date(2026, 5, 2));


    const res = await http.get('/tax/summary?year=2026').set(auth(creator.token)).expect(200);
    expect(res.body.totalIncome).toBe(100000);
    expect(res.body.taxCollected).toBe(18000);
    expect(res.body.invoiceCount).toBe(1);
    expect(res.body.totalPaid).toBe(7000);
  });

  it('reads zero for a user who has issued nothing', async () => {
    const creator = await user('tax-c@test.com', 'CREATOR');
    const res = await http.get('/tax/summary?year=2026').set(auth(creator.token)).expect(200);
    expect(res.body.totalIncome).toBe(0);
    expect(res.body.taxCollected).toBe(0);
    expect(res.body.invoiceCount).toBe(0);
  });

  it('does not count another year, or an unpaid invoice', async () => {
    const creator = await user('tax-d@test.com', 'CREATOR');
    const brand = await user('tax-e@test.com', 'BRAND');

    await paidInvoice(creator.id, brand.id, 50000n, 0n, new Date(2025, 5, 1));
    await prisma.invoice.create({
      data: {
        number: 'INV-TEST-UNPAID',
        fromUserId: creator.id,
        toUserId: brand.id,
        status: InvoiceStatus.SENT,
        subtotal: 90000n,
        taxAmount: 0n,
        total: 90000n,
      },
    });
    await paidInvoice(creator.id, brand.id, 30000n, 0n, new Date(2026, 8, 1));

    const res = await http.get('/tax/summary?year=2026').set(auth(creator.token)).expect(200);
    expect(res.body.totalIncome).toBe(30000);
    expect(res.body.invoiceCount).toBe(1);
  });

  it('spans April to March, not January to December', async () => {
    const creator = await user('tax-f@test.com', 'CREATOR');
    const brand = await user('tax-g@test.com', 'BRAND');

    // The day before FY 2026-27 opens — belongs to 2025-26.
    await paidInvoice(creator.id, brand.id, 1000n, 0n, new Date(2026, 2, 31, 12));
    // First and last days of FY 2026-27.
    await paidInvoice(creator.id, brand.id, 2000n, 0n, new Date(2026, 3, 1, 0, 30));
    await paidInvoice(creator.id, brand.id, 4000n, 0n, new Date(2027, 2, 31, 23, 0));
    // The day after it closes — belongs to 2027-28.
    await paidInvoice(creator.id, brand.id, 8000n, 0n, new Date(2027, 3, 1, 12));

    const res = await http.get('/tax/summary?year=2026').set(auth(creator.token)).expect(200);
    expect(res.body.totalIncome).toBe(6000);
    expect(res.body.invoiceCount).toBe(2);
    expect(res.body.fy).toBe('2026-27');
  });

  it('labels a financial year that crosses a century boundary', async () => {
    const creator = await user('tax-h@test.com', 'CREATOR');
    const res = await http.get('/tax/summary?year=2099').set(auth(creator.token)).expect(200);
    expect(res.body.fy).toBe('2099-00');
  });

  it('needs a token', async () => {
    await http.get('/tax/summary?year=2026').expect(401);
  });
});
