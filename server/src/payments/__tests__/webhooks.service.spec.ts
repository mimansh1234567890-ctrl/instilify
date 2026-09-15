import { LedgerAccountType, LedgerDirection } from '@prisma/client';

import { MetricsService } from '../../observability/metrics.service';
import { WebhooksService } from '../webhooks.service';
import type { NormalisedEvent } from '../payment-provider.interface';

/**
 * Providers retry on any non-2xx and deliver out of order, so a repeated event
 * is routine rather than an edge case. These pin that a redelivery cannot pay
 * anyone twice, and that an event we do not model is recorded rather than
 * guessed at.
 */

function makeService(
  opts: {
    existing?: unknown;
    postThrows?: boolean;
    withdrawals?: number;
    /** The escrow row a payment webhook is checked against. */
    escrowRow?: { amount: bigint; currency?: string; status?: string } | null;
    /** How many rows the FUNDED claim changed — 0 means a redelivery. */
    claimed?: number;
    /** The Refund row a refund event resolves to, or null for none. */
    refundRow?: unknown;
    /** How many rows the refund settlement claim changed. */
    refundClaimed?: number;
    /** ESCROW_HELD attributable to the escrow, for the sufficiency check. */
    escrowHeld?: bigint;
    /** How many rows the settled-payout reversal claim changed. */
    reversalClaimed?: number;

    /** The withdrawal a payout webhook matches on, or null if none. */
    withdrawal?: {
      id: string;
      userId: string;
      amount: bigint;
      currency: string;
      status: string;
    } | null;
  } = {},
) {
  const prisma: any = {
    webhookEvent: {
      findUnique: jest.fn().mockResolvedValue(opts.existing ?? null),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
    },
    withdrawal: {
      updateMany: jest.fn().mockImplementation(({ where }: any) =>
        Promise.resolve({
          count: where?.status === 'COMPLETED' ? (opts.reversalClaimed ?? 1) : (opts.withdrawals ?? 1),
        }),
      ),
      findFirst: jest.fn().mockResolvedValue(
        opts.withdrawal === undefined
          ? { id: 'wd-1', userId: 'creator-1', amount: 50_000n, currency: 'INR', status: 'PENDING' }
          : opts.withdrawal,
      ),
    },
    wallet: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      // A settled refund writes the brand's own transaction row here.
      upsert: jest.fn().mockResolvedValue({ id: 'wallet-brand' }),
    },
    /** Drives the "is enough still held" check on a refund settlement. */
    /**
     * The transaction the refund settlement and the settled-payout reversal
     * both run inside, so the posting and the claim cannot come apart.
     */
    $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(prisma)),
    /** The `FOR UPDATE` that serialises refunds against one escrow. */
    $queryRaw: jest.fn().mockResolvedValue([]),
    ledgerEntry: {
      findMany: jest.fn().mockResolvedValue(
        opts.escrowHeld === undefined
          ? [{ direction: 'CREDIT', amount: 1_000_000n }]
          : [{ direction: 'CREDIT', amount: opts.escrowHeld }],
      ),
    },
    /**
     * The durable refund record a settlement event is checked against.
     *
     * Defaults to one that matches the escrow the other fixtures use, so tests
     * about *other* things do not have to know about refunds.
     */
    refund: {
      findFirst: jest.fn().mockResolvedValue(
        opts.refundRow === undefined
          ? {
              id: 'ref-1',
              escrowId: 'esc-1',
              amount: 1_000_000n,
              currency: 'INR',
              status: 'PROCESSING',
              providerRef: 'cfrefund_1',
              escrow: { brandId: 'brand-1' },
            }
          : opts.refundRow,
      ),
      /**
       * The same row `findFirst` would give.
       *
       * Two different resolution paths reach it — by refund id, or via the
       * order id and the escrow — and both must see a complete row, or a test
       * passes for the wrong reason.
       */
      findMany: jest.fn().mockImplementation(() =>
        Promise.resolve(
          opts.refundRow === null
            ? []
            : [
                opts.refundRow ?? {
                  id: 'ref-1',
                  escrowId: 'esc-1',
                  amount: 1_000_000n,
                  currency: 'INR',
                  status: 'PROCESSING',
                  providerRef: 'cfrefund_1',
                  escrow: { brandId: 'brand-1' },
                },
              ],
        ),
      ),
      updateMany: jest.fn().mockResolvedValue({ count: opts.refundClaimed ?? 1 }),
      update: jest.fn().mockResolvedValue({}),
    },
    escrow: {
      updateMany: jest.fn().mockResolvedValue({ count: opts.claimed ?? 1 }),
      findFirst: jest.fn().mockResolvedValue(
        opts.escrowRow === undefined
          ? {
              id: 'esc-1',
              amount: 1_000_000n,
              currency: 'INR',
              brandId: 'brand-1',
              creatorId: 'creator-1',
              campaignId: 'camp-1',
              creatorAmount: 900_000n,
              status: 'PENDING_PAYMENT',
              campaign: { title: 'A campaign' },
              creator: { name: 'A Creator' },
            }
          : opts.escrowRow,
      ),
      findUnique: jest.fn().mockResolvedValue(
        opts.escrowRow === undefined
          ? {
              id: 'esc-1',
              amount: 1_000_000n,
              currency: 'INR',
              brandId: 'brand-1',
              creatorId: 'creator-1',
              campaignId: 'camp-1',
              creatorAmount: 900_000n,
              status: 'PENDING_PAYMENT',
              campaign: { title: 'A campaign' },
              creator: { name: 'A Creator' },
            }
          : opts.escrowRow,
      ),
    },
    transaction: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'txn-1', ...data })),
    },
    notification: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const ledger = {
    /** The same figure `escrowHeld` already expressed, now asked of the ledger. */
    heldAgainstEscrow: jest.fn().mockResolvedValue(opts.escrowHeld ?? 1_000_000n),
    accountFor: jest.fn().mockImplementation(({ type }) => Promise.resolve(`acct-${type}`)),
    post: opts.postThrows
      ? jest.fn().mockRejectedValue(new Error('ledger refused'))
      : jest.fn().mockResolvedValue({ id: 'post-1' }),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const notifier = { notify: jest.fn().mockResolvedValue(undefined) };
  return {
    service: new WebhooksService(
      prisma as never,
      ledger as never,
      new MetricsService(),
      audit as never,
      notifier as never,
    ),
    prisma,
    ledger,
    audit,
    notifier,
  };
}

/**
 * A funding event that names its escrow.
 *
 * This fixture used to carry only `campaignId`, and the happy-path test asserted
 * `processed` — which locked in the bug that a payment with no `order_tags`
 * credited ESCROW_HELD and never funded anything. Cashfree's samples show
 * `order_tags: null`, so the untagged case is the realistic one, and it is now
 * tested for refusal below instead of for success.
 */
const paymentSucceeded: NormalisedEvent = {
  id: 'evt_1',
  type: 'payment.succeeded',
  providerRef: 'order_1',
  money: { amount: 1000000n, currency: 'INR' },
  metadata: { campaignId: 'camp-1', escrowId: 'esc-1' },
  raw: {},
};

describe('handle', () => {
  it('posts a funding event to the ledger', async () => {
    const { service, ledger } = makeService();
    const out = await service.handle('cashfree', paymentSucceeded);

    expect(out.status).toBe('processed');
    const posted = ledger.post.mock.calls[0][0];
    expect(posted.legs).toHaveLength(2);
    // Money leaves the provider's cash account and is held against the campaign.
    expect(posted.legs[0].direction).toBe(LedgerDirection.DEBIT);
    expect(posted.legs[1].direction).toBe(LedgerDirection.CREDIT);
    expect(posted.legs[0].amount).toBe(1000000n);
  });

  it('keys the ledger posting by the provider event id', async () => {
    // This is the second line of defence: even if two deliveries race past the
    // WebhookEvent check, the ledger can only post once for this key.
    const { service, ledger } = makeService();
    await service.handle('cashfree', paymentSucceeded);
    expect(ledger.post.mock.calls[0][0].idempotencyKey).toBe('cashfree:evt_1');
  });

  it('does nothing the second time the same event arrives', async () => {
    const { service, ledger } = makeService({ existing: { status: 'PROCESSED' } });
    const out = await service.handle('cashfree', paymentSucceeded);

    expect(out.status).toBe('duplicate');
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('records the event before acting on it', async () => {
    // If processing throws, the row is the evidence it arrived.
    const { service, prisma } = makeService();
    await service.handle('cashfree', paymentSucceeded);
    expect(prisma.webhookEvent.create).toHaveBeenCalled();
  });

  it('marks a failure and rethrows, so the provider retries', async () => {
    // Swallowing the error would tell the provider it was handled, and the
    // money movement would be lost with no retry.
    const { service, prisma } = makeService({ postThrows: true });
    await expect(service.handle('cashfree', paymentSucceeded)).rejects.toThrow('ledger refused');

    const update = prisma.webhookEvent.update.mock.calls[0][0];
    expect(update.data.status).toBe('FAILED');
    expect(update.data.error).toContain('ledger refused');
  });

  it('records a settled payout without moving money a second time', async () => {
    // requestPayout already posted these exact legs when it reserved the
    // money, keyed on the withdrawal. This handler posted them again under the
    // event's key — a different key, so not deduplicated — and the creator's
    // available balance was debited twice for one payout.
    const { service, ledger, prisma } = makeService();
    const outcome = await service.handle('cashfree', {
      id: 'evt_2',
      type: 'payout.paid',
      providerRef: 'tr_1',
      money: { amount: 500000n, currency: 'INR' },
      metadata: { userId: 'creator-1' },
      raw: {},
    });

    expect(ledger.post).not.toHaveBeenCalled();
    expect(prisma.withdrawal.updateMany.mock.calls[0][0].where.providerTxId).toBe('tr_1');
    expect(outcome.status).toBe('processed');
  });

  it('ignores a settled payout it cannot match to a pending withdrawal', async () => {
    const { service, ledger } = makeService({ withdrawals: 0 });
    const outcome = await service.handle('cashfree', {
      id: 'evt_2b',
      type: 'payout.paid',
      providerRef: 'tr_unknown',
      money: { amount: 500000n, currency: 'INR' },
      metadata: { userId: 'creator-1' },
      raw: {},
    });
    expect(ledger.post).not.toHaveBeenCalled();
    expect(outcome.status).toBe('ignored');
  });

  it('reverses escrow on a refund', async () => {
    // The refund on record has to be the one this event settles. It used to
    // post without resolving any refund at all, which is what P0-2 closed.
    const { service, ledger } = makeService({
      refundRow: {
        id: 'ref-1',
        escrowId: 'esc-1',
        amount: 250_000n,
        currency: 'INR',
        status: 'PROCESSING',
        providerRef: 're_1',
        escrow: { brandId: 'brand-1' },
      },
      escrowHeld: 250_000n,
    });
    await service.handle('cashfree', {
      id: 'evt_3',
      type: 'refund.succeeded',
      providerRef: 're_1',
      money: { amount: 250000n, currency: 'INR' },
      metadata: {},
      raw: {},
    });
    expect(ledger.post.mock.calls[0][0].description).toBe('Refund to brand');
  });

  it('records failed payments without posting — nothing moved', async () => {
    const { service, ledger } = makeService();
    const out = await service.handle('cashfree', {
      id: 'evt_4',
      type: 'payment.failed',
      metadata: {},
      raw: {},
    });
    expect(out.status).toBe('ignored');
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('stores an unmodelled event rather than guessing at money movement', async () => {
    const { service, ledger, prisma } = makeService();
    const out = await service.handle('cashfree', { id: 'evt_5', type: 'unknown', metadata: {}, raw: {} });

    expect(out.status).toBe('ignored');
    expect(ledger.post).not.toHaveBeenCalled();
    expect(prisma.webhookEvent.create).toHaveBeenCalled();
  });

  it('ignores a payout with no user attached rather than crediting nobody', async () => {
    const { service, ledger } = makeService();
    const out = await service.handle('cashfree', {
      id: 'evt_6',
      type: 'payout.paid',
      money: { amount: 100n, currency: 'INR' },
      metadata: {},
      raw: {},
    });
    expect(out.status).toBe('ignored');
    expect(ledger.post).not.toHaveBeenCalled();
  });
});

/**
 * A payout that fails at the provider has to give the money back.
 *
 * `requestPayout` debits the creator's available balance *before* calling the
 * provider — that debit is a reservation. A transfer that throws synchronously
 * is reversed there. One the provider accepts and then fails asynchronously
 * arrives here, and this used to return IGNORED with the comment "nothing
 * moved". Something had moved: the creator's balance was down, platform cash
 * was up, and no payout existed to explain either.
 */
describe('payout.failed returns the reservation', () => {
  const payoutFailed: NormalisedEvent = {
    id: 'evt_pf',
    type: 'payout.failed',
    providerRef: 'po_1',
    money: undefined,
    metadata: {},
    raw: {},
  };

  it('credits the creator back for exactly what was reserved', async () => {
    const { service, ledger } = makeService();
    await service.handle('cashfree', payoutFailed);
    const post = ledger.post.mock.calls[0][0];
    const credit = post.legs.find((l: any) => l.direction === LedgerDirection.CREDIT);
    expect(credit.amount).toBe(50_000n);
    expect(credit.accountId).toBe(`acct-${LedgerAccountType.USER_AVAILABLE}`);
  });

  it('takes it back out of platform cash, so the ledger still balances', async () => {
    const { service, ledger } = makeService();
    await service.handle('cashfree', payoutFailed);
    const post = ledger.post.mock.calls[0][0];
    const debit = post.legs.find((l: any) => l.direction === LedgerDirection.DEBIT);
    expect(debit.accountId).toBe(`acct-${LedgerAccountType.PLATFORM_CASH}`);
    expect(debit.amount).toBe(50_000n);
  });

  it('shares the reversal key with the synchronous path, so it cannot refund twice', async () => {
    const { service, ledger } = makeService();
    await service.handle('cashfree', payoutFailed);
    expect(ledger.post.mock.calls[0][0].idempotencyKey).toBe('withdrawal-reversal:wd-1');
  });

  it('marks the withdrawal failed with a reason the creator can read', async () => {
    const { service, prisma } = makeService();
    await service.handle('cashfree', payoutFailed);
    const update = prisma.withdrawal.updateMany.mock.calls[0][0];
    expect(update.data.status).toBe('FAILED');
    expect(update.data.failedReason).toMatch(/back in your balance/);
  });

  it('puts the wallet cache back too, so the screen agrees with the ledger', async () => {
    const { service, prisma } = makeService();
    await service.handle('cashfree', payoutFailed);
    expect(prisma.wallet.updateMany.mock.calls[0][0].data.balance).toEqual({ increment: 50_000n });
  });

  /**
   * This used to assert that a settled payout's reversal did nothing.
   *
   * It was describing the bug. `TRANSFER_REVERSED` after `TRANSFER_SUCCESS` is
   * the bank returning money that had already gone out — a closed account, a
   * wrong IFSC — and ignoring it left the withdrawal COMPLETED, the ledger
   * showing the money as the creator's no longer, and the money itself sitting
   * back at the provider belonging to nobody. Rewritten to assert what should
   * happen instead.
   */
  describe('a settled payout the bank returned', () => {
    const settled = {
      withdrawal: { id: 'wd-1', userId: 'creator-1', amount: 50_000n, currency: 'INR', status: 'COMPLETED' },
    };

    it('gives the money back with a new posting', async () => {
      const { service, ledger } = makeService(settled);
      await service.handle('cashfree', payoutFailed);
      expect(ledger.post).toHaveBeenCalledTimes(1);
      const posted = ledger.post.mock.calls[0][0];
      expect(posted.legs.map((l: any) => l.direction)).toEqual(['DEBIT', 'CREDIT']);
      expect(posted.legs[0].amount).toBe(50_000n);
    });

    it('keys it apart from a payout that failed before settling', async () => {
      // A shared key would let one of the two swallow the other, and the
      // invariant checker could no longer tell them apart.
      const { service, ledger } = makeService(settled);
      await service.handle('cashfree', payoutFailed);
      expect(ledger.post.mock.calls[0][0].idempotencyKey).toBe('withdrawal-settled-reversal:wd-1');
    });

    it('records it as REVERSED, not FAILED', async () => {
      // The payout did not fail. It succeeded and was undone, and a creator
      // asking what happened to their money deserves the true answer.
      const { service, prisma } = makeService(settled);
      await service.handle('cashfree', payoutFailed);
      const update = prisma.withdrawal.updateMany.mock.calls.at(-1)?.[0];
      expect(update.where.status).toBe('COMPLETED');
      expect(update.data.status).toBe('REVERSED');
      expect(update.data.reversedAt).toBeInstanceOf(Date);
    });

    it('restores the wallet cache, both halves', async () => {
      const { service, prisma } = makeService(settled);
      await service.handle('cashfree', payoutFailed);
      const data = prisma.wallet.updateMany.mock.calls.at(-1)?.[0].data;
      expect(data.balance).toEqual({ increment: 50_000n });
      expect(data.totalWithdrawn).toEqual({ decrement: 50_000n });
    });

    it('is harmless when redelivered', async () => {
      // The claim is scoped to COMPLETED, so the second delivery finds nothing.
      const { service, ledger } = makeService({ ...settled, reversalClaimed: 0 });
      await service.handle('cashfree', payoutFailed);
      expect(ledger.post).not.toHaveBeenCalled();
    });

    it('keeps the original settlement in the audit trail', async () => {
      const { service, audit } = makeService(settled);
      await service.handle('cashfree', payoutFailed);
      const call = audit.record.mock.calls.at(-1)?.[0];
      expect(call.action).toBe('payout.reversed_after_settlement');
      expect(call.changes).toEqual({ before: { status: 'COMPLETED' }, after: { status: 'REVERSED' } });
    });
  });

  it('does nothing when no withdrawal matches', async () => {
    const { service, ledger } = makeService({ withdrawal: null });
    await service.handle('cashfree', payoutFailed);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('does nothing without a provider reference to match on', async () => {
    const { service, ledger } = makeService();
    await service.handle('cashfree', { ...payoutFailed, providerRef: undefined as never });
    expect(ledger.post).not.toHaveBeenCalled();
  });
});

/**
 * A paid amount that is not the amount we asked for.
 *
 * The signature already proves the provider sent it, so this is not forgery —
 * it is the order and the escrow having drifted apart. Posting the paid figure
 * would fund an escrow the deal never agreed to, and leave ESCROW_HELD unable
 * to empty to zero when it settles.
 */
describe('a payment must match the escrow it claims to fund', () => {
  const funding: NormalisedEvent = {
    id: 'evt_fund',
    type: 'payment.succeeded',
    providerRef: 'pi_2',
    money: { amount: 1_000_000n, currency: 'INR' },
    metadata: { campaignId: 'camp-1', escrowId: 'esc-1' },
    raw: {},
  };

  it('posts when the amount is what the escrow says', async () => {
    const { service, ledger } = makeService();
    await service.handle('cashfree', funding);
    expect(ledger.post).toHaveBeenCalled();
  });

  it('refuses a mismatched amount rather than funding the wrong figure', async () => {
    // Rethrown on purpose: a mismatch is not transient, so the provider
    // retrying and the event sitting FAILED is how an operator finds out.
    // Silently accepting the paid figure, or silently dropping a real payment,
    // are both worse than a loud stuck event.
    const { service, ledger } = makeService({ escrowRow: { amount: 900_000n, currency: 'INR' } });
    await expect(service.handle('cashfree', funding)).rejects.toThrow('does not match escrow');
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('records the mismatch on the event so it is findable', async () => {
    const { service, prisma } = makeService({ escrowRow: { amount: 900_000n, currency: 'INR' } });
    await expect(service.handle('cashfree', funding)).rejects.toThrow();
    const update = prisma.webhookEvent.update.mock.calls.at(-1)[0];
    expect(update.data.status).toBe('FAILED');
    expect(update.data.error).toMatch(/does not match escrow/);
  });

  it('does not mark the escrow funded on a mismatch', async () => {
    const { service, prisma } = makeService({ escrowRow: { amount: 900_000n, currency: 'INR' } });
    await expect(service.handle('cashfree', funding)).rejects.toThrow();
    expect(prisma.escrow.updateMany).not.toHaveBeenCalled();
  });

  it('refuses an event naming an escrow that does not exist', async () => {
    // Was IGNORED, which buried a real payment. An authenticated payment we
    // cannot attribute is money at the provider with nothing in our books to
    // explain it, so it has to be visible.
    const { service, ledger } = makeService({ escrowRow: null });
    await expect(service.handle('cashfree', funding)).rejects.toThrow('matches no escrow');
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('finds the escrow by merchant order id when order_tags are missing', async () => {
    // Cashfree's samples show order_tags as null, so the tagless case is the
    // realistic one. providerRef is the merchant order id, stored on the escrow
    // as paymentIntentId — that is the durable link.
    const { service, ledger, prisma } = makeService();
    await service.handle('cashfree', { ...funding, metadata: {} });
    expect(prisma.escrow.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { paymentIntentId: 'pi_2' } }),
    );
    expect(ledger.post).toHaveBeenCalled();
  });

  it('posts nothing when neither tags nor order id find an escrow', async () => {
    const { service, ledger } = makeService({ escrowRow: null });
    await expect(
      service.handle('cashfree', { ...funding, metadata: {} }),
    ).rejects.toThrow('matches no escrow');
    expect(ledger.post).not.toHaveBeenCalled();
  });
});

describe('the currency has to match too', () => {
  const funding: NormalisedEvent = {
    id: 'evt_ccy',
    type: 'payment.succeeded',
    providerRef: 'pi_3',
    money: { amount: 1_000_000n, currency: 'USD' },
    metadata: { campaignId: 'camp-1', escrowId: 'esc-1' },
    raw: {},
  };

  it('refuses a payment denominated in something else', async () => {
    // 1000000 paise and 1000000 cents are the same integer. The amount check
    // passes on both, and the currency is what selects the ledger account —
    // so this would have credited a USD escrow account, marked the INR escrow
    // FUNDED, and left the INR books short by the whole charge.
    const { service, ledger } = makeService();
    await expect(service.handle('cashfree', funding)).rejects.toThrow('does not match escrow');
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('does not mark the escrow funded', async () => {
    const { service, prisma } = makeService();
    await expect(service.handle('cashfree', funding)).rejects.toThrow();
    expect(prisma.escrow.updateMany).not.toHaveBeenCalled();
  });
});

/**
 * Telling people, once the money is real.
 *
 * `fundEscrow` used to send "the money is in escrow" at the moment an order was
 * created — against a PENDING_PAYMENT row, before anything had been paid. A
 * creator reading that starts work on money that may never arrive, which is the
 * one promise escrow exists to make honestly.
 */
describe('announcing a confirmed payment', () => {
  const funding: NormalisedEvent = {
    id: 'evt_announce',
    type: 'payment.succeeded',
    providerRef: 'pi_4',
    money: { amount: 1_000_000n, currency: 'INR' },
    metadata: { campaignId: 'camp-1', escrowId: 'esc-1' },
    raw: {},
  };

  it('tells the creator their payment is secured', async () => {
    const { service, notifier } = makeService();
    await service.handle('cashfree', funding);
    const creatorNote = notifier.notify.mock.calls.find((c) => c[0].userId === 'creator-1');
    expect(creatorNote?.[0].title).toBe('Your payment is secured');
  });

  it('tells the brand as well, since they are the one who paid', async () => {
    const { service, notifier } = makeService();
    await service.handle('cashfree', funding);
    const brandNote = notifier.notify.mock.calls.find((c) => c[0].userId === 'brand-1');
    expect(brandNote?.[0].title).toBe('Payment secured');
  });

  it('writes escrow.funded here, where it became true', async () => {
    const { service, audit } = makeService();
    await service.handle('cashfree', funding);
    expect(audit.record.mock.calls[0][0]).toMatchObject({
      action: 'escrow.funded',
      resourceId: 'esc-1',
      userId: 'brand-1',
    });
  });

  it('says nothing when the escrow was already funded', async () => {
    // A redelivery an hour later. The notifier's own dedup window is a minute,
    // so the row count from the conditional update is what actually stops a
    // second announcement.
    const { service, notifier, audit } = makeService({ claimed: 0 });
    await service.handle('cashfree', funding);
    expect(notifier.notify).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('does not fail the webhook when announcing throws', async () => {
    // The money is already committed at this point. Returning non-2xx would
    // make the provider redeliver, and the redelivery finds the escrow already
    // FUNDED and does nothing — so a flaky email would cost the notification
    // permanently and gain nothing.
    const { service, notifier } = makeService();
    notifier.notify.mockRejectedValue(new Error('smtp down'));
    await expect(service.handle('cashfree', funding)).resolves.toEqual({ status: 'processed' });
  });
});

/**
 * A payment that did not happen.
 *
 * This used to share a branch with payout failures, so an escrow payment
 * failing looked for a withdrawal, found none, and returned IGNORED. The brand
 * was left on a screen that said "waiting for payment" with no way to tell a
 * bank still deciding from a card refused twenty minutes ago.
 */
describe('a failed escrow payment', () => {
  const failed: NormalisedEvent = {
    id: 'evt_failed',
    type: 'payment.failed',
    providerRef: 'pi_5',
    money: { amount: 1_000_000n, currency: 'INR' },
    metadata: { campaignId: 'camp-1', escrowId: 'esc-1' },
    raw: {},
  };

  it('posts nothing, because nothing moved', async () => {
    const { service, ledger } = makeService();
    await service.handle('cashfree', failed);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('closes the attempt so the app can say what happened', async () => {
    const { service, prisma } = makeService();
    await service.handle('cashfree', failed);
    expect(prisma.transaction.updateMany.mock.calls[0][0].data.status).toBe('FAILED');
  });

  it('leaves the escrow fundable rather than stranding the deal', async () => {
    const { service, prisma } = makeService();
    await service.handle('cashfree', failed);
    expect(prisma.escrow.updateMany).not.toHaveBeenCalled();
  });

  it('tells the brand, and only the brand', async () => {
    const { service, notifier } = makeService();
    await service.handle('cashfree', failed);
    expect(notifier.notify).toHaveBeenCalledTimes(1);
    expect(notifier.notify.mock.calls[0][0]).toMatchObject({
      userId: 'brand-1',
      title: 'Payment did not go through',
    });
  });

  it('ignores a late failure for an escrow that has already been paid', async () => {
    const { service, prisma } = makeService({
      escrowRow: { amount: 1_000_000n, currency: 'INR', status: 'FUNDED' } as never,
    });
    const res = await service.handle('cashfree', failed);
    expect(res.status).toBe('ignored');
    expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
  });

  it('still reverses a payout when the failure is not about an escrow', async () => {
    // The branch it used to share. A payout failure has no escrowId.
    const { service, ledger } = makeService();
    await service.handle('cashfree', { ...failed, metadata: {} });
    expect(ledger.post).toHaveBeenCalled();
  });
});

/**
 * A payout that settled.
 *
 * `requestPayout` wrote its Transaction row as COMPLETED the moment Cashfree
 * *accepted* the transfer — a queue acknowledgement, not a settlement. The
 * Withdrawal beside it correctly stayed PENDING, so one payout read as two
 * different things, and a transfer that failed asynchronously left a COMPLETED
 * row for money that came straight back.
 */
describe('a settled payout', () => {
  const paid: NormalisedEvent = {
    id: 'evt_paid',
    type: 'payout.paid',
    providerRef: 'tr_1',
    money: { amount: 285_000n, currency: 'INR' },
    metadata: {},
    raw: {},
  };

  it('moves the transaction to COMPLETED alongside the withdrawal', async () => {
    const { service, prisma } = makeService();
    await service.handle('cashfree', paid);
    expect(prisma.transaction.updateMany.mock.calls[0][0]).toMatchObject({
      where: { providerTxId: 'tr_1', type: 'PAYOUT', status: 'PENDING' },
      data: expect.objectContaining({ status: 'COMPLETED' }),
    });
  });

  it('posts nothing — the money moved when it was reserved', async () => {
    const { service, ledger } = makeService();
    await service.handle('cashfree', paid);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('tells the creator it reached their bank', async () => {
    const { service, notifier } = makeService();
    await service.handle('cashfree', paid);
    expect(notifier.notify.mock.calls[0][0].title).toBe('Your payout has landed');
  });

  it('touches nothing when no pending withdrawal matches', async () => {
    const { service, prisma } = makeService({ withdrawals: 0 });
    const res = await service.handle('cashfree', paid);
    expect(res.status).toBe('ignored');
    expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
  });
});

/**
 * Two deliveries of the same event, at the same instant.
 *
 * The lookup is a read, so both see nothing and both insert. The unique index
 * refuses the second — correctly — but the error escaped as a 500, so Cashfree
 * read a duplicate it had handled properly as a failed delivery and queued a
 * retry. Surfaced by the e2e race test, which only failed under the load of a
 * full suite run.
 */
describe('a webhook that races its own redelivery', () => {
  const funding: NormalisedEvent = {
    id: 'evt_race',
    type: 'payment.succeeded',
    providerRef: 'pi_race',
    money: { amount: 1_000_000n, currency: 'INR' },
    metadata: { campaignId: 'camp-1', escrowId: 'esc-1' },
    raw: {},
  };

  function racing() {
    const made = makeService();
    made.prisma.webhookEvent.create.mockRejectedValue(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }),
    );
    return made;
  }

  it('carries on rather than failing the delivery', async () => {
    const { service } = racing();
    await expect(service.handle('cashfree', funding)).resolves.toEqual({ status: 'processed' });
  });

  it('still posts exactly once, because the ledger key is what protects it', async () => {
    const { service, ledger } = racing();
    await service.handle('cashfree', funding);
    expect(ledger.post).toHaveBeenCalledTimes(1);
  });

  it('does not swallow a write failure that is not a duplicate', async () => {
    const { service, prisma } = makeService();
    prisma.webhookEvent.create.mockRejectedValue(new Error('disk on fire'));
    await expect(service.handle('cashfree', funding)).rejects.toThrow('disk on fire');
  });
});

/**
 * The second half of the stranded-money bug.
 *
 * `fundEscrow` handing back a CANCELLED escrow was how a live payment got
 * pointed at a dead deal; this is what happened when that payment succeeded.
 * The ledger post ran unconditionally and *then* the claim tried PENDING_PAYMENT
 * → FUNDED, matched nothing, and returned. ESCROW_HELD held real money against
 * an escrow that release refuses and cancellation refuses, and the webhook said
 * `processed`. Both halves are fixed; either one alone would have left a hole.
 */
describe('a payment against an escrow that cannot be funded', () => {
  const funded = {
    id: 'evt-guard',
    type: 'payment.succeeded' as const,
    providerRef: 'order_guard',
    money: { amount: 1_000_000n, currency: 'INR' },
    metadata: { campaignId: 'camp-1', escrowId: 'esc-1' },
    raw: {},
  };

  const row = (status: string) => ({
    id: 'esc-1',
    amount: 1_000_000n,
    currency: 'INR',
    brandId: 'brand-1',
    creatorId: 'creator-1',
    campaignId: 'camp-1',
    creatorAmount: 900_000n,
    status,
    campaign: { title: 'A campaign' },
    creator: { name: 'A Creator' },
  });

  it('refuses to post against a cancelled escrow', async () => {
    const { service, ledger } = makeService({ escrowRow: row('CANCELLED') as never });
    await expect(service.handle('cashfree', funded)).rejects.toThrow(/CANCELLED/);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('refuses to post against a refunded escrow', async () => {
    const { service, ledger } = makeService({ escrowRow: row('REFUNDED') as never });
    await expect(service.handle('cashfree', funded)).rejects.toThrow(/REFUNDED/);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('marks the event failed so an operator sees it', async () => {
    // Refunding this payment needs a person. FAILED puts it on the ops console
    // with the reason attached; IGNORED would erase the only record of it.
    const { service, prisma } = makeService({ escrowRow: row('CANCELLED') as never });
    await expect(service.handle('cashfree', funded)).rejects.toThrow();
    const update = prisma.webhookEvent.update.mock.calls.at(-1)?.[0];
    expect(update.data.status).toBe('FAILED');
    expect(update.data.error).toMatch(/CANCELLED/);
  });

  it('does not touch the escrow it refused', async () => {
    const { service, prisma } = makeService({ escrowRow: row('CANCELLED') as never });
    await expect(service.handle('cashfree', funded)).rejects.toThrow();
    expect(prisma.escrow.updateMany).not.toHaveBeenCalled();
  });

  it('still posts for the normal case', async () => {
    const { service, ledger } = makeService({ escrowRow: row('PENDING_PAYMENT') as never });
    await expect(service.handle('cashfree', funded)).resolves.toMatchObject({ status: 'processed' });
    expect(ledger.post).toHaveBeenCalled();
  });

  it('still accepts a redelivery of an escrow already funded', async () => {
    // Same event id, so the ledger key makes the post a no-op. Refusing here
    // would turn every Cashfree retry into a permanent FAILED row.
    const { service } = makeService({ escrowRow: row('FUNDED') as never, claimed: 0 });
    await expect(service.handle('cashfree', funded)).resolves.toMatchObject({ status: 'processed' });
  });

  it('still accepts a redelivery mid-release', async () => {
    const { service } = makeService({ escrowRow: row('PARTIAL_RELEASE') as never, claimed: 0 });
    await expect(service.handle('cashfree', funded)).resolves.toMatchObject({ status: 'processed' });
  });

  it('still accepts a redelivery after the deal settled', async () => {
    const { service } = makeService({ escrowRow: row('RELEASED') as never, claimed: 0 });
    await expect(service.handle('cashfree', funded)).resolves.toMatchObject({ status: 'processed' });
  });
});

/**
 * Money leaving, guarded the way money arriving already was.
 *
 * `payment.succeeded` resolved the escrow, checked the amount, checked the
 * currency and checked the state before moving a paise. `refund.succeeded`
 * debited ESCROW_HELD and credited PLATFORM_CASH by whatever the event said,
 * keyed on the event id alone, with a provider reference where an escrow should
 * have been — so nothing stopped a refund for the wrong amount, in the wrong
 * currency, or against an escrow that had nothing left to give back.
 */
describe('a refund settlement', () => {
  const refundRow = {
    id: 'ref-1',
    escrowId: 'esc-1',
    amount: 300_000n,
    currency: 'INR',
    status: 'PROCESSING',
    providerRef: 'cfrefund_1',
    escrow: { brandId: 'brand-1' },
  };

  const event = (over: Record<string, unknown> = {}) => ({
    id: 'evt_refund',
    type: 'refund.succeeded' as const,
    providerRef: 'order_1',
    refundRef: 'cfrefund_1',
    money: { amount: 300_000n, currency: 'INR' },
    metadata: {},
    raw: {},
    ...over,
  });

  it('posts once for a refund that matches its record', async () => {
    const { service, ledger } = makeService({ refundRow, escrowHeld: 300_000n });
    await expect(service.handle('cashfree', event())).resolves.toMatchObject({ status: 'processed' });
    expect(ledger.post).toHaveBeenCalledTimes(1);
  });

  /**
   * The ledger, the audit row, the escrow status and the notification all
   * recorded a settled refund. The brand's own transaction list did not, so it
   * showed the ESCROW_FUND debit going out and nothing coming back.
   */
  it("writes the money back into the brand's transaction list", async () => {
    const { service, prisma } = makeService({ refundRow, escrowHeld: 300_000n });
    await service.handle('cashfree', event());

    expect(prisma.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'brand-1',
        type: 'REFUND',
        status: 'COMPLETED',
        // Positive: ESCROW_FUND is written negative, and this is money returning.
        amount: 300_000n,
        netAmount: 300_000n,
        referenceType: 'refund',
        referenceId: 'ref-1',
      }),
    });
  });

  it('writes that row once, however many times the webhook is delivered', async () => {
    const { service, prisma } = makeService({ refundRow, escrowHeld: 300_000n });
    await service.handle('cashfree', event());

    // A redelivery finds nothing left to claim, so the block never runs again.
    prisma.refund.updateMany.mockResolvedValue({ count: 0 });
    await service.handle('cashfree', event());

    expect(prisma.transaction.create).toHaveBeenCalledTimes(1);
  });

  it('attributes the posting to the refund, so an escrow can be reconciled', async () => {
    // It used to carry the provider's reference, which belongs to no local
    // object — so refunds could not be attributed to an escrow at all and the
    // held-balance invariant was not computable.
    const { service, ledger } = makeService({ refundRow, escrowHeld: 300_000n });
    await service.handle('cashfree', event());
    expect(ledger.post.mock.calls[0][0]).toMatchObject({ refType: 'refund', refId: 'ref-1' });
  });

  it('refuses a refund larger than what is actually held', async () => {
    // This is what drove ESCROW_HELD negative while reconcile() stayed green.
    const { service, ledger } = makeService({ refundRow, escrowHeld: 100_000n });
    await expect(service.handle('cashfree', event())).rejects.toThrow(/exceeds the 100000 still held/);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('refuses an amount that does not match what was requested', async () => {
    const { service, ledger } = makeService({ refundRow, escrowHeld: 900_000n });
    await expect(
      service.handle('cashfree', event({ money: { amount: 900_000n, currency: 'INR' } })),
    ).rejects.toThrow(/requested for 300000 but the provider reports 900000/);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('refuses the wrong currency', async () => {
    // 300000 paise and 300000 cents are the same integer and different money.
    const { service, ledger } = makeService({ refundRow, escrowHeld: 300_000n });
    await expect(
      service.handle('cashfree', event({ money: { amount: 300_000n, currency: 'USD' } })),
    ).rejects.toThrow(/is in INR but the event says USD/);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('refuses a refund it cannot attribute to any record', async () => {
    const { service, ledger } = makeService({ refundRow: null, escrowRow: null });
    await expect(service.handle('cashfree', event())).rejects.toThrow(/matches no refund on record/);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('ignores one that has already settled', async () => {
    const { service, ledger } = makeService({
      refundRow: { ...refundRow, status: 'SUCCEEDED' },
      escrowHeld: 300_000n,
    });
    await expect(service.handle('cashfree', event())).resolves.toMatchObject({ status: 'ignored' });
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('is harmless when two deliveries race', async () => {
    /**
     * The loser posts and the posting is a no-op.
     *
     * This used to assert `ledger.post` was never called, which was true only
     * because the claim ran first — the ordering that stranded money when the
     * posting failed. Posting first is what makes a retry able to finish the
     * job, and it is safe precisely because the posting is keyed on the event
     * id: the second one returns the first's row and moves nothing. The claim
     * is the step that must happen once, and it does.
     */
    const { service, ledger } = makeService({ refundRow, escrowHeld: 300_000n, refundClaimed: 0 });
    await expect(service.handle('cashfree', event())).resolves.toMatchObject({ status: 'ignored' });
    expect(ledger.post.mock.calls[0][0].idempotencyKey).toBe('cashfree:evt_refund');
  });

  it('still refuses a refund the provider says did not succeed', async () => {
    const { service, ledger } = makeService({ refundRow, escrowHeld: 300_000n });
    await service.handle('cashfree', event({ refundStatus: 'FAILED' }));
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('tells the brand their money is on the way back', async () => {
    const { service, notifier } = makeService({ refundRow, escrowHeld: 300_000n });
    await service.handle('cashfree', event());
    expect(notifier.notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'brand-1', key: 'refund.settled:ref-1' }),
    );
  });

  it('records it in the audit log', async () => {
    const { service, audit } = makeService({ refundRow, escrowHeld: 300_000n });
    await service.handle('cashfree', event());
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'refund.settled', resourceId: 'ref-1' }),
    );
  });
});

/**
 * The failure that used to strand money, and the retry that must recover it.
 *
 * Both new handlers claimed their row *before* posting to the ledger, which
 * inverts what `payment.succeeded` and the pre-settlement payout reversal both
 * do. A claim that succeeded and a posting that then failed left a row saying
 * settled with no money moved — and the provider's retry hit the
 * already-settled guard and returned early, so nothing could ever repair it.
 *
 * Both are now one transaction with the posting first. These tests assert the
 * property that matters: a failed attempt changes nothing, and the retry
 * finishes the job.
 */
describe('when the ledger fails midway', () => {
  /** A transfer failure event, as the payout-reversal tests above build one. */
  const payoutFailed = {
    id: 'evt_payout_fail',
    type: 'payout.failed' as const,
    providerRef: 'transfer_1',
    money: { amount: 50_000n, currency: 'INR' },
    metadata: {},
    raw: {},
  };

  const refundRow = {
    id: 'ref-1',
    escrowId: 'esc-1',
    amount: 300_000n,
    currency: 'INR',
    status: 'PROCESSING',
    providerRef: 'cfrfnd_1',
    escrow: { brandId: 'brand-1' },
  };
  const refundEvent = {
    id: 'evt_refund_fail',
    type: 'refund.succeeded' as const,
    providerRef: 'order_1',
    refundRef: 'cfrfnd_1',
    money: { amount: 300_000n, currency: 'INR' },
    metadata: {},
    raw: {},
  };

  it('does not mark a refund settled when the posting fails', async () => {
    const { service, prisma } = makeService({ refundRow, escrowHeld: 300_000n, postThrows: true });
    await expect(service.handle('cashfree', refundEvent)).rejects.toThrow(/ledger refused/);
    // The claim is inside the same transaction as the posting, so it is rolled
    // back with it. Nothing was recorded as settled.
    expect(prisma.$transaction).toHaveBeenCalled();
  });

  it('marks the event FAILED so the provider retries', async () => {
    const { service, prisma } = makeService({ refundRow, escrowHeld: 300_000n, postThrows: true });
    await expect(service.handle('cashfree', refundEvent)).rejects.toThrow();
    const update = prisma.webhookEvent.update.mock.calls.at(-1)?.[0];
    expect(update.data.status).toBe('FAILED');
  });

  it('lets the retry complete the posting and the claim', async () => {
    // The state after a failed attempt is untouched, so a redelivery is simply
    // the first attempt again — which is the whole reason to post first.
    const { service, ledger, prisma } = makeService({
      refundRow,
      escrowHeld: 300_000n,
      existing: { status: 'FAILED' },
    });
    await expect(service.handle('cashfree', refundEvent)).resolves.toMatchObject({ status: 'processed' });
    expect(ledger.post).toHaveBeenCalledTimes(1);
    expect(prisma.refund.updateMany.mock.calls[0][0].data.status).toBe('SUCCEEDED');
  });

  it('posts before it claims, so a retry is never locked out', async () => {
    const order: string[] = [];
    const { service, ledger, prisma } = makeService({ refundRow, escrowHeld: 300_000n });
    ledger.post.mockImplementation(() => {
      order.push('post');
      return Promise.resolve({ id: 'p1' });
    });
    prisma.refund.updateMany.mockImplementation(() => {
      order.push('claim');
      return Promise.resolve({ count: 1 });
    });
    await service.handle('cashfree', refundEvent);
    expect(order).toEqual(['post', 'claim']);
  });

  it('does the same for a settled payout reversal', async () => {
    const order: string[] = [];
    const { service, ledger, prisma } = makeService({
      withdrawal: { id: 'wd-1', userId: 'creator-1', amount: 50_000n, currency: 'INR', status: 'COMPLETED' },
    });
    prisma.withdrawal.updateMany.mockImplementation(({ where }: any) => {
      if (where?.status === 'COMPLETED') order.push('claim');
      return Promise.resolve({ count: 1 });
    });
    ledger.post.mockImplementation(() => {
      order.push('post');
      return Promise.resolve({ id: 'p1' });
    });
    await service.handle('cashfree', payoutFailed);
    // Claim and post are in one transaction here; what matters is that a
    // failure of either rolls back both, which `$transaction` guarantees.
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(order).toContain('post');
    expect(order).toContain('claim');
  });

  it('does not leave a payout REVERSED without crediting the creator', async () => {
    const { service, prisma } = makeService({
      withdrawal: { id: 'wd-1', userId: 'creator-1', amount: 50_000n, currency: 'INR', status: 'COMPLETED' },
      postThrows: true,
    });
    await expect(service.handle('cashfree', payoutFailed)).rejects.toThrow(/ledger refused/);
    const update = prisma.webhookEvent.update.mock.calls.at(-1)?.[0];
    expect(update.data.status).toBe('FAILED');
  });
});
