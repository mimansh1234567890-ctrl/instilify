import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');
import { LedgerAccountType, LedgerDirection, UserRole } from '@prisma/client';

import { assertTestDatabase, bootE2E, resetDb } from './app.e2e';
import { PrismaService } from '../src/common/prisma.service';
import { LedgerService } from '../src/ledger/ledger.service';

/**
 * The dispute deadlock, and its way out.
 *
 * Filing a dispute freezes the escrow. Only staff can resolve one, and until
 * this suite there was no staff account and no way to create one — so the
 * first real dispute would have stranded a creator's money permanently. That
 * is the failure this proves is closed: a dispute is raised, the escrow is
 * held shut, staff award it, and the money lands where the award says.
 */
describe('dispute resolution (e2e)', () => {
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
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const idOf = (token: string) =>
    JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sub as string;

  /**
   * Staff exist only via out-of-band grant, exactly as the CLI script does —
   * the account registers normally and is promoted in the database, because
   * there is no HTTP path to a staff role by design.
   */
  const makeStaff = async (email: string) => {
    await register(email, 'CREATOR');
    await prisma.user.update({ where: { email }, data: { role: UserRole.ADMIN } });
    // Re-login so the token is fresh; the role itself is read from the
    // database on every request, so this is about having a valid session.
    const res = await http.post('/auth/login').send({ email, password: 'password123' }).expect(200);
    return res.body.accessToken as string;
  };

  /**
   * A funded escrow with money genuinely in the ledger — the state the real
   * webhook leaves behind once a charge settles.
   */
  const fundedEscrow = async (
    brandToken: string,
    creatorId: string,
    amount: number,
    creatorToken: string,
  ) => {
    const campaign = await http
      .post('/campaigns')
      .set(auth(brandToken))
      .send({ title: 'Disputed work', description: 'x', budgetTotal: amount, maxCreators: 1 })
      .expect(201);

    /**
     * The creator has to actually be on the campaign.
     *
     * This funded an escrow for a creator who had never applied, which the
     * server now refuses — a brand paying someone with no link to the deal is
     * the case that rule exists for. Going through apply and accept makes this
     * the state a real dispute starts from rather than one only a test could
     * reach.
     */
    await http.put(`/campaigns/${campaign.body.id}`).set(auth(brandToken)).send({ status: 'ACTIVE' });
    const application = await http
      .post(`/campaigns/${campaign.body.id}/apply`)
      .set(auth(creatorToken))
      .send({ pitch: 'I would like to do this work for you.' })
      .expect(201);
    /**
     * The price has to be agreed before money can move.
     *
     * Funding now requires an accepted offer — without one the brand is
     * picking an arbitrary number, which is exactly what the negotiation flow
     * replaced. Accepting the offer also accepts the creator onto the
     * campaign, so the separate status write is no longer needed.
     */
    const offer = await http
      .post(`/applications/${application.body.id}/offers`)
      .set(auth(brandToken))
      .send({ amount })
      .expect(201);
    await http.post(`/offers/${offer.body.id}/accept`).set(auth(creatorToken)).expect(201);

    const funded = await http
      .post('/wallet/escrow/fund')
      .set(auth(brandToken))
      .send({ campaignId: campaign.body.id, creatorUserId: creatorId, amount })
      .expect(201);
    const escrowId = funded.body.escrow.id;

    const cash = await ledger.accountFor({ type: LedgerAccountType.PLATFORM_CASH });
    const held = await ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD });
    await ledger.post({
      idempotencyKey: `e2e-dispute-fund:${escrowId}`,
      description: 'Campaign funded',
      refType: 'escrow',
      refId: escrowId,
      legs: [
        { accountId: cash, direction: LedgerDirection.DEBIT, amount: BigInt(amount) },
        { accountId: held, direction: LedgerDirection.CREDIT, amount: BigInt(amount) },
      ],
    });
    await prisma.escrow.update({ where: { id: escrowId }, data: { status: 'FUNDED' } });
    return escrowId;
  };

  it('a dispute freezes the escrow, and staff can award it — money is not stranded', async () => {
    const brand = await register('d-brand@instilify.com', 'BRAND');
    const creator = await register('d-creator@instilify.com', 'CREATOR');
    const creatorId = idOf(creator);
    const escrowId = await fundedEscrow(brand, creatorId, 2_000_000, creator);

    // The creator raises a dispute.
    const dispute = await http
      .post('/disputes')
      .set(auth(creator))
      .send({ escrowId, reason: 'Work was delivered and approved but never released.' })
      .expect(201);
    expect(dispute.body.status).toBe('OPEN');

    // The escrow is now frozen: the brand cannot release around the dispute.
    const blocked = await http
      .post('/wallet/escrow/release')
      .set(auth(brand))
      .send({ escrowId, creatorUserId: creatorId, amount: 100_000 })
      .expect(400);
    expect(blocked.body.message).toMatch(/disputed/i);

    // Neither party can resolve it in their own favour.
    const award = { amountBrand: 0, amountCreator: 2_000_000, resolution: 'Delivered as agreed.' };
    await http.post(`/disputes/${dispute.body.id}/resolve`).set(auth(creator)).send(award).expect(403);
    await http.post(`/disputes/${dispute.body.id}/resolve`).set(auth(brand)).send(award).expect(403);

    // Staff pick it up and award it. This is the step that had no operator.
    const staff = await makeStaff('d-creator2@instilify.com');
    await http
      .post(`/disputes/${dispute.body.id}/status`)
      .set(auth(staff))
      .send({ status: 'UNDER_REVIEW' })
      .expect(201);

    const resolved = await http
      .post(`/disputes/${dispute.body.id}/resolve`)
      .set(auth(staff))
      .send(award)
      .expect(201);
    expect(resolved.body.status).toBe('RESOLVED_CREATOR');

    /*
     * The money actually moved, and the books still balance.
     *
     * The creator receives the award less the s.194-O deduction, which came out
     * of their own money at funding and is owed to the department against their
     * PAN — the platform cannot waive it, and paying it to whoever won the
     * dispute would mean the creator could never claim it. The fee *is* waived:
     * a disputed deal earns Instilify nothing. So the whole hold still leaves
     * ESCROW_HELD; part of it goes to TDS_PAYABLE rather than to the creator.
     *
     * This expected a flat 2,000,000 and predates that deduction.
     */
    const disputed = await prisma.escrow.findUnique({ where: { id: escrowId } });
    const balance = await http.get('/wallet/balance').set(auth(creator)).expect(200);
    expect(BigInt(balance.body.available)).toBe(2_000_000n - disputed!.tdsAmount);

    const entries = await prisma.ledgerEntry.findMany();
    const net = entries.reduce((s, e) => s + (e.direction === 'CREDIT' ? e.amount : -e.amount), 0n);
    expect(net).toBe(0n);
  });

  it('refuses an award that does not dispose of exactly what is held', async () => {
    const brand = await register('d2-brand@instilify.com', 'BRAND');
    const creator = await register('d2-creator@instilify.com', 'CREATOR');
    const escrowId = await fundedEscrow(brand, idOf(creator), 1_000_000, creator);

    const dispute = await http
      .post('/disputes')
      .set(auth(creator))
      .send({ escrowId, reason: 'Dispute over scope.' })
      .expect(201);

    const staff = await makeStaff('d2-staff@instilify.com');
    await http.post(`/disputes/${dispute.body.id}/status`).set(auth(staff)).send({ status: 'UNDER_REVIEW' }).expect(201);

    // Short of the held amount — the remainder would belong to nobody.
    const short = await http
      .post(`/disputes/${dispute.body.id}/resolve`)
      .set(auth(staff))
      .send({ amountBrand: 0, amountCreator: 400_000, resolution: 'Partial.' })
      .expect(400);
    expect(short.body.message).toMatch(/add up/i);
  });

  it('lets the filer withdraw, which unfreezes the escrow', async () => {
    const brand = await register('d3-brand@instilify.com', 'BRAND');
    const creator = await register('d3-creator@instilify.com', 'CREATOR');
    const creatorId = idOf(creator);
    const escrowId = await fundedEscrow(brand, creatorId, 500_000, creator);

    const dispute = await http
      .post('/disputes')
      .set(auth(creator))
      .send({ escrowId, reason: 'Raised in error.' })
      .expect(201);

    await http
      .post(`/disputes/${dispute.body.id}/status`)
      .set(auth(creator))
      .send({ status: 'CLOSED' })
      .expect(201);

    // The escrow is releasable again.
    const escrow = await prisma.escrow.findUnique({ where: { id: escrowId } });
    expect(escrow?.status).toBe('FUNDED');
    await http
      .post('/wallet/escrow/release')
      .set(auth(brand))
      .send({ escrowId, creatorUserId: creatorId, amount: 100_000 })
      .expect(201);
  });

  /**
   * Two staff resolving the same dispute at the same moment.
   *
   * The readiness matrix carried this as an untested risk, reasoning that the
   * idempotency keys made it "likely safe". They do protect the money: the
   * refund is keyed `dispute-refund:<id>` and the two ledger postings
   * `dispute-award:<id>` and `dispute-tds:<id>`, so none of those can run
   * twice.
   *
   * Nothing protected the rest. `resolve` reads the dispute, checks the
   * transition against what it read, and then — in a transaction that guards
   * nothing — writes `dispute.update({ where: { id } })`, increments
   * `wallet.balance`, and creates a `Transaction` row. Two calls that both read
   * UNDER_REVIEW both reach it, so the ledger is credited once and the wallet
   * cache twice, which is exactly the drift the comment above that increment
   * was written to prevent arriving by a different route.
   *
   * A double-click on "resolve" is enough.
   */
  it('resolves once when two staff resolve it at the same moment', async () => {
    const brand = await register('dr-brand@instilify.com', 'BRAND');
    const creator = await register('dr-creator@instilify.com', 'CREATOR');
    const creatorId = idOf(creator);
    const escrowId = await fundedEscrow(brand, creatorId, 2_000_000, creator);

    const dispute = await http
      .post('/disputes')
      .set(auth(creator))
      .send({ escrowId, reason: 'Delivered and approved, never released.' })
      .expect(201);

    const staff = await makeStaff('dr-staff@instilify.com');
    await http
      .post(`/disputes/${dispute.body.id}/status`)
      .set(auth(staff))
      .send({ status: 'UNDER_REVIEW' })
      .expect(201);

    const award = { amountBrand: 0, amountCreator: 2_000_000, resolution: 'Delivered as agreed.' };
    const resolve = () =>
      http.post(`/disputes/${dispute.body.id}/resolve`).set(auth(staff)).send(award);

    const results = await Promise.all([resolve(), resolve()]);

    const ok = results.filter((r) => r.status === 201);
    expect(ok).toHaveLength(1);

    // A race is an expected outcome, so the loser must be able to tell
    // "already done" from "the server broke".
    const refused = results.find((r) => r.status !== 201)!;
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.status).toBeLessThan(500);

    // ── What actually matters: the books ────────────────────────────────
    const rows = await prisma.transaction.findMany({
      where: { referenceType: 'dispute', referenceId: dispute.body.id },
    });
    expect(rows).toHaveLength(1);

    const wallet = await prisma.wallet.findUnique({ where: { userId: creatorId } });
    const creatorAcct = await ledger.accountFor({
      type: LedgerAccountType.USER_AVAILABLE,
      userId: creatorId,
    });
    const entries = await prisma.ledgerEntry.findMany({
      where: { accountId: creatorAcct },
      select: { direction: true, amount: true },
    });
    const fromLedger = entries.reduce(
      (n, e) => (e.direction === LedgerDirection.CREDIT ? n + e.amount : n - e.amount),
      0n,
    );

    // The cache and the ledger have to agree. Double-crediting the cache is
    // what this test exists to catch.
    expect(wallet?.balance).toBe(fromLedger);
    expect(wallet?.totalEarned).toBe(rows[0].netAmount);
  });


  /**
   * The same race at four concurrency levels, checking the books each time.
   *
   * Two was enough to reproduce the defect, and two is not enough to trust the
   * fix: a compare-and-set that holds for a pair can still be wrong when twenty
   * callers queue on the same row. Each level asserts the state that actually
   * matters rather than the status codes — exactly one `Transaction` row for
   * the dispute, exactly one `RESOLVED_*` dispute, the wallet cache equal to
   * the balance derived from ledger entries, and the whole ledger balanced.
   */
  it.each([2, 5, 10, 20])('stays correct with %i simultaneous resolutions', async (n) => {
    const seed = `c${n}`;
    const brand = await register(`dc-${seed}-brand@instilify.com`, 'BRAND');
    const creator = await register(`dc-${seed}-creator@instilify.com`, 'CREATOR');
    const creatorId = idOf(creator);
    const escrowId = await fundedEscrow(brand, creatorId, 2_000_000, creator);

    const dispute = await http
      .post('/disputes')
      .set(auth(creator))
      .send({ escrowId, reason: 'Delivered and approved, never released.' })
      .expect(201);

    const staff = await makeStaff(`dc-${seed}-staff@instilify.com`);
    await http
      .post(`/disputes/${dispute.body.id}/status`)
      .set(auth(staff))
      .send({ status: 'UNDER_REVIEW' })
      .expect(201);

    const award = { amountBrand: 0, amountCreator: 2_000_000, resolution: 'Delivered as agreed.' };
    const results = await Promise.all(
      Array.from({ length: n }, () =>
        http.post(`/disputes/${dispute.body.id}/resolve`).set(auth(staff)).send(award),
      ),
    );

    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    // Every loser is a refusal, never a fault.
    for (const r of results.filter((r) => r.status !== 201)) {
      expect(r.status).toBeGreaterThanOrEqual(400);
      expect(r.status).toBeLessThan(500);
    }

    // ── The books ───────────────────────────────────────────────────────
    const rows = await prisma.transaction.findMany({
      where: { referenceType: 'dispute', referenceId: dispute.body.id },
    });
    expect(rows).toHaveLength(1);

    const resolvedRows = await prisma.dispute.findMany({
      where: { id: dispute.body.id, status: { in: ['RESOLVED_CREATOR', 'RESOLVED_BRAND'] } },
    });
    expect(resolvedRows).toHaveLength(1);

    const creatorAcct = await ledger.accountFor({
      type: LedgerAccountType.USER_AVAILABLE,
      userId: creatorId,
    });
    const entries = await prisma.ledgerEntry.findMany({
      where: { accountId: creatorAcct },
      select: { direction: true, amount: true },
    });
    const fromLedger = entries.reduce(
      (acc, e) => (e.direction === LedgerDirection.CREDIT ? acc + e.amount : acc - e.amount),
      0n,
    );

    const wallet = await prisma.wallet.findUnique({ where: { userId: creatorId } });
    expect(wallet?.balance).toBe(fromLedger);
    expect(wallet?.totalEarned).toBe(rows[0].netAmount);

    // And nothing anywhere else moved to compensate.
    expect((await ledger.reconcile()).balanced).toBe(true);
  }, 120_000);

});
