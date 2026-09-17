import type { NestExpressApplication } from '@nestjs/platform-express';
import request = require('supertest');

import { PrismaService } from '../src/common/prisma.service';
import { LedgerService } from '../src/ledger/ledger.service';
import { LedgerAccountType } from '@prisma/client';
import { assertTestDatabase, bootE2E, mockProvider, resetDb } from './app.e2e';
import { paymentWebhook, signWebhook, transferWebhook } from './payment-provider.mock';
import { IntegrityService } from '../src/integrity/integrity.service';
import { pendingOfferId } from './fixtures';

assertTestDatabase();

/**
 * Money out: the other half of the loop, and the half where a mistake is
 * unrecoverable.
 *
 * A funding bug leaves an escrow wrong and a brand annoyed. A payout bug takes
 * money out of a creator's balance and does not put it back — which is exactly
 * what `payout.failed` did before it was fixed, and the fix had only unit tests
 * with a mocked Prisma behind it.
 *
 * This runs the whole thing over HTTP: fund by signed webhook, approve, release,
 * connect a payout account, withdraw, and settle by signed webhook. The ledger
 * is asserted to balance after every one of them, because that is the property
 * that catches money appearing or vanishing regardless of which step did it.
 */
describe('payout lifecycle (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let ledger: LedgerService;

  const AGREED = 300_000; // ₹3,000.

  beforeAll(async () => {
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
    mockProvider.reset();
  });

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const idOf = (token: string) =>
    JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString()).sub as string;

  const register = async (email: string, role: 'BRAND' | 'CREATOR') => {
    const res = await http
      .post('/auth/register')
      .send({ name: email.split('@')[0], email, password: 'password123', role })
      .expect(201);
    const token = res.body.accessToken as string;
    if (role === 'BRAND') {
      await http.put('/users/me').set(auth(token)).send({ phone: '9999999999' });
    }
    return token;
  };

  const deliver = (payload: unknown) => {
    const { body, signature, timestamp } = signWebhook(payload);
    return http
      .post('/webhooks/cashfree')
      .set('Content-Type', 'application/json')
      .set('x-webhook-signature', signature)
      .set('x-webhook-timestamp', timestamp)
      .send(body);
  };

  const availableFor = async (userId: string) =>
    ledger.balanceOf(await ledger.accountFor({ type: LedgerAccountType.USER_AVAILABLE, userId }));

  /**
   * A creator with money they have actually earned.
   *
   * Every step is a real request by the right actor — no seeded balance,
   * because a seeded balance would skip the release arithmetic that decides how
   * much there is to withdraw in the first place.
   */
  async function creatorWithBalance(suffix: string) {
    const brand = await register(`brand-${suffix}@instilify.com`, 'BRAND');
    const creator = await register(`creator-${suffix}@instilify.com`, 'CREATOR');
    const creatorId = idOf(creator);

    const campaign = await http
      .post('/campaigns')
      .set(auth(brand))
      .send({ title: `Payout ${suffix}`, description: 'one reel', budgetTotal: 1_000_000, maxCreators: 1 })
      .expect(201);
    const campaignId = campaign.body.id as string;
    await http.put(`/campaigns/${campaignId}`).set(auth(brand)).send({ status: 'ACTIVE' }).expect(200);

    await http
      .post(`/campaigns/${campaignId}/invite`)
      .set(auth(brand))
      .send({ creatorId, message: 'One 30s reel for our launch, please.', amount: AGREED })
      .expect(201);
    const offerId = await pendingOfferId(http, creator, campaignId);
    await http.post(`/offers/${offerId}/accept`).set(auth(creator)).expect(201);

    // Fund it for real: order, then signed webhook.
    const funded = await http
      .post('/wallet/escrow/fund')
      .set(auth(brand))
      .send({ campaignId, creatorUserId: creatorId, amount: AGREED })
      .expect(201);
    const escrowId = funded.body.escrow.id as string;
    await deliver(paymentWebhook(mockProvider.orderForEscrow(escrowId)!, 'success')).expect(201);

    // Release the whole escrow — no milestones on this campaign, so it is a
    // one-shot deal and the release names none.
    const releasable = await http.get(`/wallet/escrow/${escrowId}/releasable`).set(auth(brand)).expect(200);
    const amount = Number(releasable.body.remaining ?? releasable.body.releasable ?? 0);
    expect(amount).toBeGreaterThan(0);
    await http
      .post('/wallet/escrow/release')
      .set(auth(brand))
      .send({ escrowId, creatorUserId: creatorId, amount })
      .expect(201);

    // Connect somewhere to be paid.
    //
    // This now needs a fresh step-up proof: the route decides where money
    // lands, and a stolen access token alone must not be able to move it.
    // These creators have no second factor, so the password is the factor.
    const proof = await http
      .post('/auth/step-up')
      .set(auth(creator))
      .send({ action: 'CHANGE_PAYOUT_ACCOUNT', password: 'password123' })
      .expect(200);

    await http
      .post('/wallet/payout/account')
      .set(auth(creator))
      .send({
        phone: '9888888888',
        name: 'A Creator',
        vpa: 'creator@upi',
        stepUpToken: proof.body.stepUpToken,
      })
      .expect(201);

    return { brand, creator, creatorId, campaignId, escrowId, earned: BigInt(amount) };
  }

  it('runs release → withdraw → settled, and the creator is paid exactly once', async () => {
    const { creator, creatorId, earned } = await creatorWithBalance('happy');

    // Net of the platform fee withheld at funding — asserted rather than
    // assumed, because this is the number the creator actually receives.
    expect(await availableFor(creatorId)).toBe(earned);
    expect(earned).toBeLessThan(BigInt(AGREED));

    const payout = await http
      .post('/wallet/payout')
      .set(auth(creator))
      .send({ amount: Number(earned) })
      .expect(201);
    expect(payout.status).toBe(201);

    // Requesting reserves the money: it leaves the creator's balance now, and
    // comes back if the transfer never happens.
    expect(await availableFor(creatorId)).toBe(0n);
    const withdrawal = await prisma.withdrawal.findFirst({ where: { userId: creatorId } });
    expect(withdrawal?.status).toBe('PENDING');
    expect(withdrawal?.amount).toBe(earned);

    // A queued transfer is not a settled one, so neither row says COMPLETED.
    const txnBefore = await prisma.transaction.findFirst({
      where: { userId: creatorId, type: 'PAYOUT' },
    });
    expect(txnBefore?.status).toBe('PENDING');

    const transfer = mockProvider.transfers.at(-1)!;
    expect(transfer.amount).toBe(earned);

    const res = await deliver(transferWebhook(transfer, 'success')).expect(201);
    expect(res.body.status).toBe('processed');

    const settled = await prisma.withdrawal.findFirst({ where: { userId: creatorId } });
    expect(settled?.status).toBe('COMPLETED');
    expect(settled?.completedAt).not.toBeNull();
    const txnAfter = await prisma.transaction.findFirst({
      where: { userId: creatorId, type: 'PAYOUT' },
    });
    expect(txnAfter?.status).toBe('COMPLETED');

    // Settling moves nothing: the reservation at request time was the movement.
    expect(await availableFor(creatorId)).toBe(0n);
    expect((await ledger.reconcile()).balanced).toBe(true);

    // Distinct from the "you have been paid" sent when escrow was released:
    // that was money reaching their Instilify balance, this is money reaching
    // their bank.
    const note = await prisma.notification.findFirst({
      where: { userId: creatorId, title: 'Your payout has landed' },
    });
    expect(note).not.toBeNull();
  });

  it('does not pay twice when the settlement webhook is redelivered', async () => {
    const { creator, creatorId, earned } = await creatorWithBalance('dup');
    await http.post('/wallet/payout').set(auth(creator)).send({ amount: Number(earned) }).expect(201);
    const payload = transferWebhook(mockProvider.transfers.at(-1)!, 'success');

    await deliver(payload).expect(201);
    const postings = await prisma.ledgerPosting.count();

    for (let i = 0; i < 5; i++) {
      const again = await deliver(payload).expect(201);
      expect(again.body.status).toBe('duplicate');
    }

    expect(await prisma.ledgerPosting.count()).toBe(postings);
    expect(await availableFor(creatorId)).toBe(0n);
    expect((await ledger.reconcile()).balanced).toBe(true);
  });

  describe('when the transfer fails at the provider', () => {
    it('gives the creator their money back', async () => {
      // The bug this replaced: the debit at request time was a reservation, an
      // asynchronous failure undid nothing, and the creator's money was simply
      // gone — out of their balance, into platform cash, with no payout to
      // explain either.
      const { creator, creatorId, earned } = await creatorWithBalance('failed');
      await http.post('/wallet/payout').set(auth(creator)).send({ amount: Number(earned) }).expect(201);
      expect(await availableFor(creatorId)).toBe(0n);

      await deliver(transferWebhook(mockProvider.transfers.at(-1)!, 'failed')).expect(201);

      expect(await availableFor(creatorId)).toBe(earned);
      expect((await ledger.reconcile()).balanced).toBe(true);
    });

    it('marks both rows failed, with a reason the creator can read', async () => {
      const { creator, creatorId, earned } = await creatorWithBalance('rows');
      await http.post('/wallet/payout').set(auth(creator)).send({ amount: Number(earned) }).expect(201);
      await deliver(transferWebhook(mockProvider.transfers.at(-1)!, 'failed')).expect(201);

      const withdrawal = await prisma.withdrawal.findFirst({ where: { userId: creatorId } });
      expect(withdrawal?.status).toBe('FAILED');
      expect(withdrawal?.failedReason).toMatch(/back in your balance/i);
      const txn = await prisma.transaction.findFirst({ where: { userId: creatorId, type: 'PAYOUT' } });
      expect(txn?.status).toBe('FAILED');
    });

    it('puts the wallet cache back too, so the screen agrees with the ledger', async () => {
      const { creator, creatorId, earned } = await creatorWithBalance('cache');
      await http.post('/wallet/payout').set(auth(creator)).send({ amount: Number(earned) }).expect(201);
      await deliver(transferWebhook(mockProvider.transfers.at(-1)!, 'failed')).expect(201);

      const balance = await http.get('/wallet/balance').set(auth(creator)).expect(200);
      expect(String(balance.body.available)).toBe(String(earned));
    });

    it('credits back exactly once when the failure is redelivered', async () => {
      const { creator, creatorId, earned } = await creatorWithBalance('failtwice');
      await http.post('/wallet/payout').set(auth(creator)).send({ amount: Number(earned) }).expect(201);
      const payload = transferWebhook(mockProvider.transfers.at(-1)!, 'failed');

      await deliver(payload).expect(201);
      for (let i = 0; i < 5; i++) await deliver(payload).expect(201);

      // Not five times the money.
      expect(await availableFor(creatorId)).toBe(earned);
      expect((await ledger.reconcile()).balanced).toBe(true);
    });

    /**
     * Two different ways of saying the payout did not happen, at the same
     * moment.
     *
     * Redelivering one payload is stopped by the webhook table's unique
     * `(provider, eventId)` — which is what the test above proves. This is the
     * other shape: Cashfree has more than one event for a transfer that did not
     * land, they carry different ids, and the handler read the withdrawal's
     * status at the top and credited the wallet at the bottom. The reversal
     * posting is keyed on the withdrawal, so the loser's `ledger.post` returned
     * the winner's row without complaint and carried straight on to credit the
     * balance a second time.
     *
     * The claim on the withdrawal row is what stops it, and this is what
     * measures that.
     */
    it('credits back once when two different failure events arrive together', async () => {
      const { creator, creatorId, earned } = await creatorWithBalance('twoevents');
      await http.post('/wallet/payout').set(auth(creator)).send({ amount: Number(earned) }).expect(201);
      const transfer = mockProvider.transfers.at(-1)!;

      const results = await Promise.all([
        deliver(transferWebhook(transfer, 'failed', { eventId: 'fail_a' })),
        deliver(transferWebhook(transfer, 'rejected', { eventId: 'reject_b' })),
      ]);

      // Both are accepted deliveries; only one may move money.
      for (const r of results) expect(r.status).toBe(201);

      expect(await availableFor(creatorId)).toBe(earned);

      const wallet = await prisma.wallet.findUnique({ where: { userId: creatorId } });
      expect(wallet?.balance).toBe(earned);
      // Credited back once means withdrawn came back to zero, not below it.
      expect(wallet?.totalWithdrawn).toBe(0n);

      expect((await ledger.reconcile()).balanced).toBe(true);
    });

    it('reverses a rejection, which used to be an unmapped event', async () => {
      // TRANSFER_REJECTED normalised to 'unknown' and was IGNORED, so a
      // rejected payout left the creator's balance debited with nothing in
      // flight and no failure reason anywhere.
      const { creator, creatorId, earned } = await creatorWithBalance('rejected');
      await http.post('/wallet/payout').set(auth(creator)).send({ amount: Number(earned) }).expect(201);

      const res = await deliver(transferWebhook(mockProvider.transfers.at(-1)!, 'rejected')).expect(201);
      expect(res.body.status).toBe('processed');

      expect(await availableFor(creatorId)).toBe(earned);
      const withdrawal = await prisma.withdrawal.findFirst({ where: { userId: creatorId } });
      expect(withdrawal?.status).toBe('FAILED');
      expect((await ledger.reconcile()).balanced).toBe(true);
    });

    it('lets the creator withdraw again afterwards', async () => {
      const { creator, creatorId, earned } = await creatorWithBalance('again');
      await http.post('/wallet/payout').set(auth(creator)).send({ amount: Number(earned) }).expect(201);
      await deliver(transferWebhook(mockProvider.transfers.at(-1)!, 'failed')).expect(201);

      await http.post('/wallet/payout').set(auth(creator)).send({ amount: Number(earned) }).expect(201);
      await deliver(transferWebhook(mockProvider.transfers.at(-1)!, 'success')).expect(201);

      expect(await availableFor(creatorId)).toBe(0n);
      expect(
        await prisma.withdrawal.count({ where: { userId: creatorId, status: 'COMPLETED' } }),
      ).toBe(1);
      expect((await ledger.reconcile()).balanced).toBe(true);
    });
  });

  describe('refusals', () => {
    it('pays once when two withdrawals of the whole balance arrive together', async () => {
      /**
       * The double-spend this path exists to make impossible.
       *
       * Two requests for the entire balance, fired at the same moment. A
       * read-then-write balance check passes both: each reads the same figure
       * before either has written. What stops it is `postIfSufficient` taking
       * `SELECT ... FOR UPDATE` on the account before it sums the entries, so
       * the second request queues behind the first's commit and then sees a
       * balance of zero.
       *
       * Releases already prove this shape with two and with five simultaneous
       * requests. Withdrawals had only a *sequential* test — the honest amount
       * after a refused one — and this is the direction where money leaves the
       * platform rather than moving inside it.
       */
      const { creator, creatorId, earned } = await creatorWithBalance('race');

      const results = await Promise.all([
        http.post('/wallet/payout').set(auth(creator)).send({ amount: Number(earned) }),
        http.post('/wallet/payout').set(auth(creator)).send({ amount: Number(earned) }),
      ]);

      const accepted = results.filter((r) => r.status < 400);
      const refused = results.filter((r) => r.status >= 400);
      expect(accepted).toHaveLength(1);
      expect(refused).toHaveLength(1);
      expect(JSON.stringify(refused[0].body)).toMatch(/insufficient/i);

      /**
       * Two rows, and that is correct — one PENDING, one FAILED.
       *
       * The loser's row is kept rather than deleted: its id **is** the
       * idempotency key for the ledger posting, so reusing it later has to stay
       * impossible. It is marked FAILED with the reason, which is what keeps a
       * refused request from looking like a payout still in flight.
       *
       * What must be exactly one is the *reservation*. The balance is spent
       * once, not twice, and not left untouched because both were refused.
       */
      expect(
        await prisma.withdrawal.count({ where: { userId: creatorId, status: 'PENDING' } }),
      ).toBe(1);
      expect(
        await prisma.withdrawal.count({ where: { userId: creatorId, status: 'FAILED' } }),
      ).toBe(1);
      expect(await availableFor(creatorId)).toBe(0n);
    });

    it('refuses to withdraw more than has been earned', async () => {
      const { creator, creatorId, earned } = await creatorWithBalance('greedy');
      const res = await http
        .post('/wallet/payout')
        .set(auth(creator))
        .send({ amount: Number(earned) + 100_000 })
        .expect(400);
      expect(res.body.message).toMatch(/insufficient/i);

      // And the refusal leaves nothing behind: no reservation, no phantom
      // pending payout.
      expect(await availableFor(creatorId)).toBe(earned);
      expect(await prisma.withdrawal.count({ where: { status: 'PENDING' } })).toBe(0);
    });

    it('refuses a brand trying to withdraw', async () => {
      const { brand } = await creatorWithBalance('brand');
      await http.post('/wallet/payout').set(auth(brand)).send({ amount: 1000 }).expect(403);
    });

    it('ignores a settlement for a transfer it does not know', async () => {
      await creatorWithBalance('ghost');
      const res = await deliver(
        transferWebhook({ transferId: 'no_such_transfer', amount: 100_000n }, 'success'),
      ).expect(201);
      expect(res.body.status).toBe('ignored');
      expect((await ledger.reconcile()).balanced).toBe(true);
    });

    /**
     * This asserted that a settled payout's reversal was ignored, on the
     * reasoning that the money had genuinely left.
     *
     * It had, and then it came back. Cashfree sends TRANSFER_REVERSED when the
     * bank returns a transfer — a closed account, a wrong IFSC — and ignoring
     * it left the withdrawal COMPLETED, the ledger showing the money as no
     * longer the creator's, and the money itself sitting back at the provider
     * belonging to nobody. The creator lost it.
     *
     * A reversal is a new financial event, not a re-reading of the settlement.
     */
    describe('a settled payout the bank returned', () => {
      const reversal = (transfer: { transferId: string; amount: bigint }, eventId: string) =>
        transferWebhook(transfer, 'failed', { eventId });

      async function settledThenReversed(suffix: string) {
        const { creator, creatorId, earned } = await creatorWithBalance(suffix);
        await http.post('/wallet/payout').set(auth(creator)).send({ amount: Number(earned) }).expect(201);
        const transfer = mockProvider.transfers.at(-1)!;
        await deliver(transferWebhook(transfer, 'success')).expect(201);
        expect(await availableFor(creatorId)).toBe(0n);
        return { creator, creatorId, earned, transfer };
      }

      it('gives the money back to the creator', async () => {
        const { creatorId, earned, transfer } = await settledThenReversed('reversed');
        const res = await deliver(reversal(transfer, 'cftr_reversal_1')).expect(201);
        expect(res.body.status).toBe('processed');
        expect(await availableFor(creatorId)).toBe(earned);
        expect((await ledger.reconcile()).balanced).toBe(true);
      });

      it('records it as REVERSED, keeping the settlement in the history', async () => {
        const { transfer } = await settledThenReversed('reversed2');
        await deliver(reversal(transfer, 'cftr_reversal_2')).expect(201);
        const withdrawal = await prisma.withdrawal.findFirst({ where: { providerTxId: transfer.transferId } });
        expect(withdrawal!.status).toBe('REVERSED');
        expect(withdrawal!.reversedAt).toBeInstanceOf(Date);
        // The moment it settled is still on the row. Nothing was rewritten.
        expect(withdrawal!.completedAt).toBeInstanceOf(Date);
      });

      it('posts a new entry rather than editing the original', async () => {
        const { transfer } = await settledThenReversed('reversed3');
        const before = await prisma.ledgerPosting.count();
        await deliver(reversal(transfer, 'cftr_reversal_3')).expect(201);
        expect(await prisma.ledgerPosting.count()).toBe(before + 1);
        const posting = await prisma.ledgerPosting.findFirst({
          where: { idempotencyKey: { startsWith: 'withdrawal-settled-reversal:' } },
        });
        expect(posting).not.toBeNull();
      });

      it('has one effect no matter how many times it is delivered', async () => {
        const { creatorId, earned, transfer } = await settledThenReversed('reversed10');
        for (let i = 0; i < 10; i++) {
          await deliver(reversal(transfer, `cftr_reversal_dup_${i}`)).expect(201);
        }
        expect(await availableFor(creatorId)).toBe(earned);
        expect((await ledger.reconcile()).balanced).toBe(true);
        expect(
          await prisma.ledgerPosting.count({
            where: { idempotencyKey: { startsWith: 'withdrawal-settled-reversal:' } },
          }),
        ).toBe(1);
      });

      it('leaves the money invariants intact', async () => {
        const { transfer } = await settledThenReversed('reversedok');
        await deliver(reversal(transfer, 'cftr_reversal_ok')).expect(201);
        const result = await app.get(IntegrityService).check();
        expect(result.violations.filter((v) => v.severity === 'CRITICAL')).toEqual([]);
      });
    });

    it('ignores a reversal for a withdrawal it has never seen', async () => {
      const res = await deliver(
        transferWebhook({ transferId: 'never_existed', amount: 1_000n }, 'failed', {
          eventId: 'cftr_unknown',
        }),
      ).expect(201);
      expect(res.body.status).toBe('ignored');
      expect((await ledger.reconcile()).balanced).toBe(true);
    });

    it('does not reverse twice when a payout failed before settling', async () => {
      const { creator, creatorId, earned } = await creatorWithBalance('failtwice');
      await http.post('/wallet/payout').set(auth(creator)).send({ amount: Number(earned) }).expect(201);
      const transfer = mockProvider.transfers.at(-1)!;

      await deliver(transferWebhook(transfer, 'failed', { eventId: 'cftr_f1' })).expect(201);
      await deliver(transferWebhook(transfer, 'failed', { eventId: 'cftr_f2' })).expect(201);

      expect(await availableFor(creatorId)).toBe(earned);
      expect((await ledger.reconcile()).balanced).toBe(true);
    });
  });
});
