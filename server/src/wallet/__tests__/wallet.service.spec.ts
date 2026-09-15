import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { EscrowStatus, MilestoneStatus } from '@prisma/client';

import { WalletService } from '../wallet.service';

/**
 * Guards the money paths.
 *
 * Every case here is a bug that was live: escrow could be released by anyone
 * to anyone, payouts could overdraw a wallet, and a negative amount would have
 * *credited* the wallet because the write is a `decrement`. None of it was
 * covered, so a refactor could quietly put any of it back.
 *
 * Prisma and Stripe are stubbed — these assert the decisions the service
 * makes, not the database.
 */

const BRAND = 'brand-1';
const CREATOR = 'creator-1';
const OTHER = 'someone-else';

function makeService(overrides: {
  /** MIN_PAYOUT_PAISE, as an operator would have set it. */
  systemConfigFloor?: number;
  escrow?: unknown;
  wallet?: unknown;
  ledgerBalance?: number;
  claimed?: number;
  /** Milestones on the campaign. Empty = a campaign that does not use them. */
  milestones?: { id: string; status: MilestoneStatus; amount: bigint; title?: string }[];
  /** An accepted price on the application, if the two sides negotiated one. */
  agreedAmount?: bigint | null;
  /** The campaign being funded. Defaults to one this brand owns. */
  campaign?: { brandId: string } | null;
  /** The paying brand's own record; the provider needs their phone. */
  brandUser?: { phone: string | null; email: string; name: string } | null;
  /** The payee's application, or null if they never applied. */
  application?: { status: string } | null;
  /** An escrow already funded for this pair, which blocks a second one. */
  existingEscrow?: { id: string } | null;
  /** A deal for this pair that already finished. */
  settledEscrow?: { id: string; status: string; createdAt: Date } | null;
  /** An offer accepted after that deal — evidence they agreed again. */
  newAgreement?: { id: string } | null;
  /** Every funding attempt already made for this campaign+creator+amount. */
  escrowAttempts?: { id: string; status: string; fundingKey: string }[];
  /** Milestones assigned to the payee, for the ready-to-fund sum. */
  fundMilestones?: { amount: bigint }[];
} = {}) {
  const prisma: any = {
    // Reported on readiness, never a gate — funding does not require one.
    contract: { findFirst: jest.fn().mockResolvedValue((overrides as any).contract ?? null) },
    escrow: {
      /**
       * Two callers ask this two different questions: releases look an escrow
       * up by id, funding looks for a previous attempt by fundingKey. Answering
       * both with one value made the funding tests pass vacuously.
       */
      findUnique: jest.fn().mockImplementation(({ where }: any) =>
        Promise.resolve(
          where?.fundingKey !== undefined
            ? ((overrides as any).escrowAttempts ?? []).find((e: any) => e.fundingKey === where.fundingKey) ?? null
            : (overrides.escrow ?? null),
        ),
      ),
      /** Every attempt already made for this campaign + creator + amount. */
      findMany: jest.fn().mockResolvedValue((overrides as any).escrowAttempts ?? []),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'esc-new', ...data })),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'esc-new', ...data })),
      // The conditional claim. `count: 0` means someone else got there first.
      updateMany: jest.fn().mockResolvedValue({ count: overrides.claimed ?? 1 }),
      /**
       * Two readiness questions, asked of the same table.
       *
       * One looks for an escrow still live for this pair; the other for one
       * that already settled. They are told apart by the statuses asked for,
       * because answering both with one value made the settled-deal guard
       * untestable.
       */
      findFirst: jest.fn().mockImplementation(({ where }: any) => {
        const wanted: string[] = where?.status?.in ?? [];
        const settledStates = ['RELEASED', 'REFUNDED', 'CANCELLED'];
        if (wanted.some((w) => settledStates.includes(w))) {
          return Promise.resolve((overrides as any).settledEscrow ?? null);
        }
        return Promise.resolve(overrides.existingEscrow ?? null);
      }),
    },
    /** The "was this agreed again" lookup the settled-deal guard makes. */
    offer: { findFirst: jest.fn().mockResolvedValue((overrides as any).newAgreement ?? null) },
    wallet: {
      findUnique: jest.fn().mockResolvedValue(overrides.wallet ?? null),
      upsert: jest.fn().mockResolvedValue(overrides.wallet ?? { id: 'w1' }),
      update: jest.fn(),
    },
    user: {
      findUnique: jest.fn().mockImplementation(({ where }: any) =>
        Promise.resolve(
          where?.id === BRAND
            ? overrides.brandUser === undefined
              ? { phone: '9999999999', email: 'b@x.com', name: 'B' }
              : overrides.brandUser
            : { id: 'creator-1', email: 'c@x.com', name: 'C' },
        ),
      ),
    },
    campaign: {
      findUnique: jest
        .fn()
        .mockResolvedValue(overrides.campaign === undefined ? { brandId: BRAND } : overrides.campaign),
    },
    milestone: {
      // `readyToFund` sums these; `releaseEscrow` reads status and amount.
      findMany: jest.fn().mockImplementation(({ select }: any) =>
        Promise.resolve(
          select && Object.keys(select).length === 1 && select.amount
            ? (overrides.fundMilestones ?? [])
            : (overrides.milestones ?? []),
        ),
      ),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    campaignApplication: {
      // Funding now requires the payee to be an accepted applicant, so the
      // default is a creator who is genuinely on the campaign.
      findFirst: jest.fn().mockResolvedValue(
        overrides.application === null
          ? null
          : {
              agreedAmount:
                overrides.agreedAmount === undefined ? 10000n : overrides.agreedAmount,
              status: overrides.application?.status ?? 'ACCEPTED',
            },
      ),
    },
    transaction: { create: jest.fn(), createMany: jest.fn() },
    withdrawal: {
      create: jest.fn().mockResolvedValue({ id: 'wd-1' }),
      update: jest.fn().mockResolvedValue({}),
    },
    /**
     * Both forms Prisma supports.
     *
     * `releaseEscrow` now runs its claim, its ledger postings and its
     * bookkeeping inside one interactive transaction, so the callback form has
     * to hand back a client. Handing back `prisma` itself means every
     * assertion below still inspects the same mocks — the transaction is a
     * boundary, not a different database.
     */
    $transaction: jest.fn().mockImplementation((arg: unknown) =>
      typeof arg === 'function' ? (arg as (tx: unknown) => unknown)(prisma) : Promise.resolve([]),
    ),
  };
  // The interface, not the Stripe SDK — which is the point of the change.
  const stripe = {
    createTransfer: jest.fn().mockResolvedValue({ providerRef: 'tr_1', status: 'pending' }),
    // The id the caller stores *before* calling out, so a crash mid-transfer
    // still leaves a withdrawal the webhook can find.
    transferRefFor: jest.fn().mockImplementation((k: string) => k.replace(/[^a-zA-Z0-9_-]/g, '_')),
    createIntent: jest.fn().mockResolvedValue({ providerRef: 'pi_1', clientSecret: 'cs_1', status: 'processing' }),
    refund: jest.fn(),
    verifyWebhook: jest.fn(),
    isConfigured: () => true,
    name: 'stripe',
  };
  // The ledger is stubbed: these tests assert the wallet's decisions. The
  // ledger's own rules are pinned in ledger.service.spec.
  const ledger = {
    accountFor: jest.fn().mockImplementation(({ type }) => Promise.resolve(`acct-${type}`)),
    post: jest.fn().mockResolvedValue({ id: 'post-1' }),
    // Mirrors the real behaviour: refuses when the balance cannot cover it.
    postIfSufficient: jest.fn().mockImplementation(({ required }) => {
      const balance = BigInt(overrides.ledgerBalance ?? 5_000_000);
      if (balance < required) return Promise.reject(new BadRequestException('Insufficient balance'));
      return Promise.resolve({ id: 'post-1' });
    }),
  };
  // Beneficiary registration is provider-specific account setup, kept off the
  // payment interface, so the service takes it separately.
  const payouts = { createBeneficiary: jest.fn().mockResolvedValue('creator_beneficiary') };
  const audit = { record: jest.fn().mockResolvedValue(undefined), recordIn: jest.fn().mockResolvedValue(undefined) };
  const notifier = { notify: jest.fn().mockResolvedValue(undefined), counterpartyOf: jest.fn() };
  // The fee rate is configuration now, so the service takes a ConfigService.
  // Returning undefined exercises the documented fallback to the rate these
  // tests were written against.
  const config = { get: jest.fn().mockReturnValue(undefined) };
  /**
   * No GSTIN and no TAN, which is the unregistered default.
   *
   * These tests assert the fee-only split they were written against, and that
   * is exactly what an unregistered deployment still produces — so the tax work
   * is proved not to have changed the existing behaviour. The withholding maths
   * itself is tested in `tax/__tests__/withholding.spec.ts`, against numbers
   * rather than against a mocked database.
   */
  const withholding = {
    ratesFor: jest.fn(async (_creator: string, _gross: bigint, feeBps: number) => ({
      feeBps,
      gstBps: 0,
      tdsBps: 0,
    })),
    grossCreditedThisYear: jest.fn().mockResolvedValue(0n),
    gstin: () => null,
    tan: () => null,
    stateCode: () => '',
  };
  /** Records the call without doing anything: the loop has its own tests. */
  const referralConversion = { onDealCompleted: jest.fn().mockResolvedValue({ converted: false }) };

  const service = new WalletService(
    prisma as never,
    stripe as never,
    ledger as never,
    withholding as never,
    audit as never,
    notifier as never,
    payouts as never,
    config as never,
    // The referral loop's conversion: a release closes an invitation.
    referralConversion as never,
    // The floor an operator can set. 100 paise is its legal minimum, so these
    // specs exercise every other rule without tripping it.
    { get: jest.fn().mockResolvedValue(overrides.systemConfigFloor ?? 100) } as never,
  );
  return { service, prisma, stripe, ledger, payouts, audit, notifier, withholding };
}

/**
 * A funded escrow of 10,000 paise: 500 to the platform, 9,500 payable to the
 * creator, none of it released yet. The fee is withheld here, at funding —
 * release pays out of `creatorAmount` and must not charge again.
 */
const heldEscrow = {
  id: 'esc-1',
  brandId: BRAND,
  creatorId: CREATOR,
  amount: 10000n,
  platformFee: 500n,
  // An escrow funded by an unregistered platform: no GSTIN and no TAN, so both
  // tax columns are zero and the split is fee-only. They are present rather
  // than absent because the columns are NOT NULL DEFAULT 0 in the database --
  // a fixture missing them would be testing a row that cannot exist.
  gstOnFee: 0n,
  gstBps: 0,
  tdsAmount: 0n,
  tdsBps: 0,
  currency: 'INR',
  creatorAmount: 9500n,
  releasedAmount: 0n,
  status: EscrowStatus.FUNDED,
  campaignId: 'c1',
  campaign: { id: 'c1' },
};

describe('releaseEscrow', () => {
  it('refuses a release from anyone but the brand that funded it', async () => {
    const { service } = makeService({ escrow: heldEscrow });
    await expect(service.releaseEscrow(OTHER, 'esc-1', CREATOR, 5000)).rejects.toThrow(
      ForbiddenException
    );
  });

  it('refuses to redirect the payout to a different creator', async () => {
    // The payee is fixed at funding time; it used to be read from the body.
    const { service } = makeService({ escrow: heldEscrow });
    await expect(service.releaseEscrow(BRAND, 'esc-1', OTHER, 5000)).rejects.toThrow(
      BadRequestException
    );
  });

  it('refuses to release more than is held', async () => {
    const { service } = makeService({ escrow: heldEscrow });
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 9501)).rejects.toThrow(
      BadRequestException
    );
  });

  it('refuses zero, negative and non-finite amounts', async () => {
    const { service } = makeService({ escrow: heldEscrow });
    for (const bad of [0, -5000, NaN, Infinity]) {
      await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, bad)).rejects.toThrow(
        BadRequestException
      );
    }
  });

  it('refuses an escrow that is already settled', async () => {
    for (const status of [EscrowStatus.RELEASED, EscrowStatus.REFUNDED]) {
      const { service } = makeService({ escrow: { ...heldEscrow, status } });
      await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 5000)).rejects.toThrow(
        BadRequestException
      );
    }
  });

  it('404s on a missing escrow rather than throwing a raw error', async () => {
    const { service } = makeService({ escrow: null });
    await expect(service.releaseEscrow(BRAND, 'nope', CREATOR, 5000)).rejects.toThrow(
      NotFoundException
    );
  });

  it('releases when the brand, payee, amount and status all line up', async () => {
    const { service, prisma } = makeService({ escrow: heldEscrow });
    await service.releaseEscrow(BRAND, 'esc-1', CREATOR, 9500);
    expect(prisma.$transaction).toHaveBeenCalled();
  });

  it('posts the release to the ledger, balanced', async () => {
    const { service, ledger } = makeService({ escrow: heldEscrow });
    await service.releaseEscrow(BRAND, 'esc-1', CREATOR, 9500);

    const posting = ledger.post.mock.calls[0][0];
    const debits = posting.legs.filter((l: any) => l.direction === 'DEBIT')
      .reduce((s: bigint, l: any) => s + l.amount, 0n);
    const credits = posting.legs.filter((l: any) => l.direction === 'CREDIT')
      .reduce((s: bigint, l: any) => s + l.amount, 0n);
    expect(debits).toBe(credits);
    expect(debits).toBe(9500n);
  });

  it('keys the ledger posting so a retried release cannot post twice', async () => {
    const { service, ledger } = makeService({ escrow: heldEscrow });
    await service.releaseEscrow(BRAND, 'esc-1', CREATOR, 9500);
    expect(ledger.post.mock.calls[0][0].idempotencyKey).toBe('escrow-release:esc-1:9500');
  });

  it('does not charge the fee a second time on the way out', async () => {
    // The fee was withheld at funding — creatorAmount is already net of it.
    // Release used to split again, taking ~9.75% in total and stranding the
    // difference in the pooled escrow account.
    const { service, prisma } = makeService({ escrow: heldEscrow });
    await service.releaseEscrow(BRAND, 'esc-1', CREATOR, 9500);

    // $transaction receives Prisma promises, so read the data off the calls
    // that produced them.
    const credit = prisma.transaction.create.mock.calls[0][0].data;
    expect(credit.amount).toBe(9500n);
    const walletWrite = prisma.wallet.update.mock.calls[0][0].data;
    expect(walletWrite.balance).toEqual({ increment: 9500n });
  });

  it('settles the fee once, when the escrow finishes', async () => {
    const { service, ledger } = makeService({ escrow: heldEscrow });
    await service.releaseEscrow(BRAND, 'esc-1', CREATOR, 9500);

    const fee = ledger.post.mock.calls.find(
      (c: any) => c[0].idempotencyKey === 'escrow-fee:esc-1',
    );
    expect(fee).toBeDefined();
    expect(fee[0].legs.find((l: any) => l.direction === 'CREDIT').amount).toBe(500n);

    // Everything the escrow held has now left it: 9,500 + 500 = 10,000.
    const debited = ledger.post.mock.calls
      .flatMap((c: any) => c[0].legs)
      .filter((l: any) => l.accountId === 'acct-ESCROW_HELD' && l.direction === 'DEBIT')
      .reduce((s: bigint, l: any) => s + l.amount, 0n);
    expect(debited).toBe(10000n);
  });

  it('does not settle the fee on a partial release', async () => {
    const { service, ledger } = makeService({ escrow: heldEscrow });
    await service.releaseEscrow(BRAND, 'esc-1', CREATOR, 4000);
    expect(ledger.post.mock.calls.some((c: any) => c[0].idempotencyKey === 'escrow-fee:esc-1')).toBe(false);
  });

  it('measures the request against what is left, not the original amount', async () => {
    // 6,000 of 9,500 already out, so 4,000 is too much. The old check compared
    // every request to creatorAmount and nothing decremented, so a brand could
    // release the full amount repeatedly.
    const { service } = makeService({ escrow: { ...heldEscrow, releasedAmount: 6000n } });
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 4000)).rejects.toThrow('35 is left');
  });

  it('refuses an escrow that has already paid out in full', async () => {
    const { service } = makeService({ escrow: { ...heldEscrow, releasedAmount: 9500n } });
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 1)).rejects.toThrow('paid out in full');
  });

  it('claims the amount before moving anything, and stops if the claim is lost', async () => {
    // The ledger posting was idempotent but the rows after it were not, so a
    // retry credited wallet.balance twice and wrote a duplicate transaction.
    const { service, prisma, ledger } = makeService({ escrow: heldEscrow, claimed: 0 });
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 9500)).rejects.toThrow(BadRequestException);
    // The claim now happens *inside* the transaction, so the transaction is
    // entered and then rolled back. What must not happen is any money moving.
    expect(ledger.post).not.toHaveBeenCalled();
    expect(prisma.wallet.update).not.toHaveBeenCalled();
    expect(prisma.transaction.create).not.toHaveBeenCalled();
  });

  it('moves nothing at all if the ledger refuses mid-release', async () => {
    // The defect this closes: claim, then post, were separate commits. A ledger
    // failure after the claim left releasedAmount already advanced — the money
    // recorded as released and never moved — and the retry then matched nothing
    // and answered "this escrow changed", with no way to complete or undo it.
    const { service, prisma, ledger } = makeService({ escrow: heldEscrow });
    ledger.post.mockRejectedValueOnce(new Error('posting does not balance'));

    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 9500)).rejects.toThrow(
      'posting does not balance',
    );

    // The claim is inside the same transaction, so it rolls back with it.
    expect(prisma.wallet.update).not.toHaveBeenCalled();
    expect(prisma.transaction.create).not.toHaveBeenCalled();
    expect(prisma.milestone.updateMany).not.toHaveBeenCalled();
  });

  it('claims against the balance it read, so two concurrent releases cannot both win', async () => {
    const { service, prisma } = makeService({ escrow: { ...heldEscrow, releasedAmount: 2000n } });
    await service.releaseEscrow(BRAND, 'esc-1', CREATOR, 3000);
    const claim = prisma.escrow.updateMany.mock.calls[0][0];
    expect(claim.where).toEqual({
      id: 'esc-1',
      releasedAmount: 2000n,
      /*
       * The status too, and it is not decoration.
       *
       * The status checks in this method are a non-transactional read several
       * statements earlier. `CancellationsService.accept` claims on the status
       * and not the amount; this claimed on the amount and not the status — so
       * each pinned the column the other did not write, both matched, and a
       * deal could be cancelled and refunded in full while the creator kept
       * what had just been released. Neither claim alone closes it.
       */
      status: { in: [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE] },
    });
    expect(claim.data.releasedAmount).toBe(5000n);
    expect(claim.data.status).toBe(EscrowStatus.PARTIAL_RELEASE);
  });

  it('will not land on an escrow that was cancelled or disputed while it worked', async () => {
    // The mirror of the test above: a release must not win against a
    // cancellation or a dispute that committed after its status read.
    const { service, prisma } = makeService({ escrow: { ...heldEscrow, releasedAmount: 2000n } });
    prisma.escrow.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 3000)).rejects.toThrow();
  });

  it('refuses to release an escrow the brand has not paid for yet', async () => {
    const { service } = makeService({ escrow: { ...heldEscrow, status: EscrowStatus.PENDING_PAYMENT } });
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 1000)).rejects.toThrow('not been paid for');
  });
});

describe('requestPayout', () => {
  it('refuses a payout larger than the balance', async () => {
    // The balance now comes from the ledger, checked under a row lock.
    const { service } = makeService({
      wallet: { id: 'w1', balance: 1000, payoutAccountId: 'acct_1' },
      ledgerBalance: 1000,
    });
    await expect(service.requestPayout(CREATOR, 5000)).rejects.toThrow(/Insufficient balance/);
  });

  it('checks the balance and debits it in one locked posting', async () => {
    // Read-then-write let two concurrent payouts both pass the check and
    // spend the same money.
    const { service, ledger } = makeService({
      wallet: { id: 'w1', balance: 50000, payoutAccountId: 'acct_1' },
    });
    await service.requestPayout(CREATOR, 5000);
    expect(ledger.postIfSufficient).toHaveBeenCalled();
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('keys the posting by the withdrawal, so a retry cannot pay twice', async () => {
    // The key used to include Date.now(), so every retry looked new.
    const { service, ledger } = makeService({
      wallet: { id: 'w1', balance: 50000, payoutAccountId: 'acct_1' },
    });
    await service.requestPayout(CREATOR, 5000);
    expect(ledger.postIfSufficient.mock.calls[0][0].idempotencyKey).toBe('withdrawal:wd-1');
  });

  it('refuses zero, negative and non-finite amounts', async () => {
    // A negative payout would have *credited* the wallet.
    const { service } = makeService({ wallet: { id: 'w1', balance: 10000, payoutAccountId: 'acct_1' } });
    for (const bad of [0, -1000, NaN, Infinity]) {
      await expect(service.requestPayout(CREATOR, bad)).rejects.toThrow(BadRequestException);
    }
  });

  it('still requires a connected payout account', async () => {
    const { service } = makeService({ wallet: { id: 'w1', balance: 100, payoutAccountId: null } });
    await expect(service.requestPayout(CREATOR, 5000)).rejects.toThrow(/not connected/);
  });

  it('refuses anything under the floor an operator has set', async () => {
    const { service } = makeService({
      wallet: { id: 'w1', balance: 5_000_000, payoutAccountId: 'acct_1' },
      ledgerBalance: 5_000_000,
      systemConfigFloor: 50_000,
    });
    /*
      MIN_PAYOUT_PAISE lived in SystemConfig with nothing reading it — a setting
      somebody could change, get an audit record for, and change nothing. Below
      the floor a provider's per-transfer fee is a meaningful share of the
      transfer.
    */
    await expect(service.requestPayout(CREATOR, 5_000)).rejects.toThrow(/smallest withdrawal is ₹500/);
  });

  it('never leaves a PENDING withdrawal when the balance is refused', async () => {
    // Red team RT-P1-1: the row was created before the balance check, so a
    // refusal left a payout that looks in flight and never was. One user
    // typing too large a number fabricated one.
    const { service, prisma } = makeService({
      wallet: { id: 'w1', payoutAccountId: 'benef_1' },
      ledgerBalance: 1000,
    });
    await expect(service.requestPayout(CREATOR, 999_999)).rejects.toThrow(/Insufficient/);

    const marked = prisma.withdrawal.update.mock.calls[0][0];
    expect(marked.data.status).toBe('FAILED');
    expect(marked.data.failedReason).toMatch(/Insufficient/);
  });

  it('rejects sub-paise amounts instead of rounding them up', async () => {
    // RT-P3-1: 0.5 passed the > 0 guard and Math.round made it 1 paise.
    const { service, prisma } = makeService({ wallet: { id: 'w1', payoutAccountId: 'benef_1' } });
    for (const bad of [0.5, 0.1, 0.99, 1.005]) {
      await expect(service.requestPayout(CREATOR, bad)).rejects.toThrow(/whole number of paise/);
    }
    // Refused before anything is written.
    expect(prisma.withdrawal.create).not.toHaveBeenCalled();
  });

  it('still accepts every whole-paise amount the product charges', async () => {
    for (const good of [1, 10, 100, 5000, 500_000]) {
      const { service, prisma } = makeService({
        wallet: { id: 'w1', payoutAccountId: 'benef_1' },
        ledgerBalance: 5_000_000,
        // This test is about integer validation, not the floor — which is a
        // separate rule with its own test above.
        systemConfigFloor: 1,
      });
      await service.requestPayout(CREATOR, good).catch(() => {});
      expect(prisma.withdrawal.create).toHaveBeenCalled();
    }
  });

  it('tells a walletless creator to connect an account, not that the wallet is missing', async () => {
    // A creator who has never received money has no wallet row. 404 "Wallet
    // not found" is a confusing answer to "why can't I withdraw"; the real
    // reason is no connected payout account. requestPayout get-or-creates the
    // wallet so that meaningful check runs.
    const { service } = makeService({ wallet: null });
    await expect(service.requestPayout(CREATOR, 100)).rejects.toThrow(/not connected/i);
  });

  it('pays out when the balance covers it', async () => {
    const { service, stripe } = makeService({
      wallet: { id: 'w1', balance: 50000, payoutAccountId: 'acct_1' },
    });
    await service.requestPayout(CREATOR, 5000);
    expect(stripe.createTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ destinationAccountId: 'acct_1', idempotencyKey: 'withdrawal:wd-1' }),
    );
  });
});

describe('fundEscrow', () => {
  function fundService(existing: unknown = null) {
    const { service, prisma, stripe, ledger } = makeService();
    // Previous attempts on this deal, which is what funding now looks up.
    prisma.escrow.findMany.mockResolvedValue(existing ? [existing] : []);
    (prisma.escrow as any).create = jest.fn().mockResolvedValue({ id: 'esc-new' });
    (prisma.escrow as any).update = jest.fn().mockImplementation(({ data }: any) =>
      Promise.resolve({ id: 'esc-new', ...data }),
    );
    return { service, prisma, stripe, ledger };
  }

  it('does not call it funded before the brand has paid', async () => {
    // It wrote FUNDED and COMPLETED up front, so an abandoned checkout left an
    // escrow that looked payable and a brand ledger showing money never sent.
    const { service, prisma } = fundService();
    await service.fundEscrow('camp-1', BRAND, CREATOR, 10000);
    expect(prisma.escrow.create.mock.calls[0][0].data.status).toBe(EscrowStatus.PENDING_PAYMENT);
    expect(prisma.transaction.create.mock.calls[0][0].data.status).toBe('PENDING');
  });

  it('withholds the platform fee once, at funding', async () => {
    const { service, prisma } = fundService();
    await service.fundEscrow('camp-1', BRAND, CREATOR, 10000);
    const data = prisma.escrow.create.mock.calls[0][0].data;
    expect(data.amount).toBe(10000n);
    expect(data.platformFee).toBe(500n);
    expect(data.creatorAmount).toBe(9500n);
    expect(data.platformFee + data.creatorAmount).toBe(data.amount);
  });

  it('returns the existing escrow on a retry instead of creating a second one', async () => {
    // The PaymentIntent was already idempotent; escrow.create was not, so a
    // retry deduplicated the charge and wrote another escrow against it.
    // Still open, so it is genuinely the same attempt and reusable.
    const existing = {
      id: 'esc-old',
      status: EscrowStatus.PENDING_PAYMENT,
      fundingKey: 'escrow-fund:camp-1:creator-1:10000',
    };
    const { service, prisma } = fundService(existing);
    const result = await service.fundEscrow('camp-1', BRAND, CREATOR, 10000);
    expect(result.escrow).toBe(existing);
    expect(prisma.escrow.create).not.toHaveBeenCalled();
  });

  it('tells the webhook which escrow was paid for', async () => {
    const { service, stripe } = fundService();
    await service.fundEscrow('camp-1', BRAND, CREATOR, 10000);
    expect(stripe.createIntent.mock.calls[0][0].metadata.escrowId).toBe('esc-new');
  });
});

describe('requestPayout when the transfer fails', () => {
  it('gives the reservation back instead of stranding it', async () => {
    // The debit stood, the money sat in platform cash with no payout to
    // explain it, and the withdrawal stayed PENDING forever.
    const { service, prisma, stripe, ledger } = makeService({
      wallet: { id: 'w1', balance: 500000, payoutAccountId: 'acct_1' },
    });
    stripe.createTransfer.mockRejectedValue(new Error('provider unavailable'));

    await expect(service.requestPayout(CREATOR, 5000)).rejects.toThrow('provider unavailable');

    const reversal = ledger.post.mock.calls.find(
      (c: any) => c[0].idempotencyKey === 'withdrawal-reversal:wd-1',
    );
    expect(reversal).toBeDefined();
    const credited = reversal[0].legs.find((l: any) => l.direction === 'CREDIT');
    expect(credited.accountId).toBe('acct-USER_AVAILABLE');
    expect(credited.amount).toBe(5000n);
    // Found rather than indexed: the first update now writes providerTxId,
    // before the provider is called at all.
    const marked = prisma.withdrawal.update.mock.calls.find((c: any) => c[0].data.status);
    expect(marked[0].data.status).toBe('FAILED');
  });

  it('writes the matching key before calling the provider, not after', async () => {
    // A crash between "Cashfree accepted the transfer" and "we stored its id"
    // left a withdrawal with no providerTxId — unmatchable by the settlement
    // webhook and by the failure webhook alike, with the money already gone.
    const { service, prisma, stripe } = makeService({
      wallet: { id: 'w1', balance: 500000, payoutAccountId: 'acct_1' },
    });
    let refAtCallTime: unknown;
    stripe.createTransfer.mockImplementation(async () => {
      refAtCallTime = prisma.withdrawal.update.mock.calls[0]?.[0]?.data?.providerTxId;
      return { providerRef: 'tr_1', status: 'pending' };
    });

    await service.requestPayout(CREATOR, 5000);
    expect(refAtCallTime).toBe('withdrawal_wd-1');
  });

  it('reverses a refusal that arrives as a successful HTTP response', async () => {
    // Cashfree answers { status: "REJECTED" } with HTTP 200, so the adapter
    // returns 'failed' without throwing — and only the catch block reversed
    // anything. The reservation stayed debited and the row sat PENDING waiting
    // for a settlement that was never coming.
    const { service, prisma, stripe, ledger } = makeService({
      wallet: { id: 'w1', balance: 500000, payoutAccountId: 'acct_1' },
    });
    stripe.createTransfer.mockResolvedValue({ providerRef: 'tr_1', status: 'failed' });

    await expect(service.requestPayout(CREATOR, 5000)).rejects.toThrow(/refused/i);

    const reversal = ledger.post.mock.calls.find(
      (c: any) => c[0].idempotencyKey === 'withdrawal-reversal:wd-1',
    );
    expect(reversal).toBeDefined();
    const marked = prisma.withdrawal.update.mock.calls.find((c: any) => c[0].data.status);
    expect(marked[0].data.status).toBe('FAILED');
    // And the wallet cache is never decremented for money that did not move.
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('payout account registration', () => {
  // Cashfree has no hosted onboarding page — the app registers a beneficiary
  // and payouts are addressed to the id that comes back.
  const bank = { phone: '9876543210', bankAccount: '000123456789', ifsc: 'HDFC0001234' };

  it('registers a beneficiary and stores the id it is given', async () => {
    const { service, prisma, payouts } = makeService({ wallet: { id: 'w1', payoutAccountId: null } });
    const result = await service.registerPayoutAccount(CREATOR, bank);

    expect(payouts.createBeneficiary).toHaveBeenCalled();
    const written = prisma.wallet.update.mock.calls[0][0].data;
    expect(written.payoutAccountId).toBe('creator_beneficiary');
    expect(written.payoutOnboarded).toBe(true);
    expect(result.connected).toBe(true);
  });

  it('derives the beneficiary id from the user, never from the request', async () => {
    // A client-supplied id would let one creator address another's payouts.
    const { service, payouts } = makeService({ wallet: { id: 'w1', payoutAccountId: null } });
    await service.registerPayoutAccount(CREATOR, bank);
    expect(payouts.createBeneficiary.mock.calls[0][0]).toBe(CREATOR);
  });

  it('falls back to the account name and email when none are given', async () => {
    const { service, payouts } = makeService({ wallet: { id: 'w1', payoutAccountId: null } });
    await service.registerPayoutAccount(CREATOR, bank);
    const details = payouts.createBeneficiary.mock.calls[0][1];
    expect(details.email).toBe('c@x.com');
    expect(details.name).toBe('C');
  });

  it('reports whether payouts are possible yet', async () => {
    const off = makeService({ wallet: { id: 'w1', payoutAccountId: null } });
    await expect(off.service.payoutStatus(CREATOR)).resolves.toEqual({ connected: false, accountId: null });
    const on = makeService({ wallet: { id: 'w1', payoutAccountId: 'creator_x' } });
    await expect(on.service.payoutStatus(CREATOR)).resolves.toEqual({ connected: true, accountId: 'creator_x' });
  });
});

/**
 * Reconciliation — the deal and the money have to agree.
 *
 * Escrow, milestones and the negotiated price used to be three unrelated
 * numbers. Nothing here creates or destroys money; each rule stops the records
 * from telling two different stories about the same deal.
 */
describe('a release pays for one named piece of accepted work', () => {
  const approved = [{ id: 'ms-1', status: MilestoneStatus.APPROVED, amount: 5000n }];
  const submitted = [{ id: 'ms-1', status: MilestoneStatus.SUBMITTED, amount: 5000n }];

  it('refuses a release that does not say what it is paying for', async () => {
    // One approval used to justify every release on the campaign.
    const { service } = makeService({ escrow: heldEscrow, milestones: approved });
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 9500)).rejects.toThrow(
      'Name the milestone',
    );
  });

  it('refuses a milestone from outside this deal', async () => {
    const { service } = makeService({ escrow: heldEscrow, milestones: approved });
    await expect(
      service.releaseEscrow(BRAND, 'esc-1', CREATOR, 5000, 'ms-from-another-campaign'),
    ).rejects.toThrow('not part of this deal');
  });

  it('refuses while the work is still unapproved', async () => {
    const { service } = makeService({ escrow: heldEscrow, milestones: submitted });
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 9500, 'ms-1')).rejects.toThrow(
      'Approve the milestone before releasing',
    );
  });

  it('moves nothing when the gate refuses', async () => {
    const { service, prisma, ledger } = makeService({ escrow: heldEscrow, milestones: submitted });
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 5000, 'ms-1')).rejects.toThrow();
    expect(prisma.escrow.updateMany).not.toHaveBeenCalled();
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('refuses to pay a milestone twice', async () => {
    const { service } = makeService({
      escrow: { ...heldEscrow, releasedAmount: 5000n },
      milestones: [{ id: 'ms-1', status: MilestoneStatus.PAID, amount: 5000n }],
    });
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 1000, 'ms-1')).rejects.toThrow(
      'already been paid',
    );
  });

  it('refuses an amount that is not what the milestone pays', async () => {
    const { service } = makeService({ escrow: heldEscrow, milestones: approved });
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 4000, 'ms-1')).rejects.toThrow(
      'after the platform fee',
    );
  });

  it('pays the milestone net of the fee already withheld at funding', async () => {
    // ms-1 is worth 5,000 of a 10,000 deal; the creator's pool is 9,500 after
    // the 5% fee, so this milestone pays 4,750 — not its gross 5,000.
    const { service } = makeService({
      escrow: heldEscrow,
      milestones: [...approved, { id: 'ms-2', status: MilestoneStatus.APPROVED, amount: 5000n }],
    });
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 4750, 'ms-1')).resolves.toEqual({
      released: 4750n,
      fee: 0n,
      gst: 0n,
      tds: 0n,
    });
  });

  it('lets the last unpaid milestone sweep the remainder, so no paise is stranded', async () => {
    // Integer division can leave a paise behind; the final release takes what
    // is actually left rather than its computed share.
    const { service } = makeService({ escrow: heldEscrow, milestones: approved });
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 9500, 'ms-1')).resolves.toEqual({
      released: 9500n,
      fee: 500n,
      gst: 0n,
      tds: 0n,
    });
  });

  it('will not release more than the escrow still holds, so the work must be funded', async () => {
    const { service } = makeService({
      escrow: { ...heldEscrow, releasedAmount: 9000n },
      milestones: [
        { id: 'ms-1', status: MilestoneStatus.APPROVED, amount: 5000n },
        { id: 'ms-2', status: MilestoneStatus.APPROVED, amount: 5000n },
      ],
    });
    // ms-1's share is 4,750 but only 500 is left — the escrow cannot cover it.
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 4750, 'ms-1')).rejects.toThrow(
      'is left in this escrow',
    );
  });

  it('still releases on a campaign that does not use milestones at all', async () => {
    // A one-shot deal has none. Gating on a milestone that will never exist
    // would strand the escrow with no way to pay the creator.
    const { service } = makeService({ escrow: heldEscrow, milestones: [] });
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 5000)).resolves.toBeDefined();
  });

  it('closes the milestone it just paid for', async () => {
    const { service, prisma } = makeService({ escrow: heldEscrow, milestones: approved });
    await service.releaseEscrow(BRAND, 'esc-1', CREATOR, 9500, 'ms-1');
    expect(prisma.milestone.updateMany).toHaveBeenCalledWith({
      // Conditional on APPROVED so this can never run twice on one row.
      where: { id: 'ms-1', status: MilestoneStatus.APPROVED },
      data: { status: MilestoneStatus.PAID, paidAt: expect.any(Date) },
    });
  });

  /**
   * `milestone.paid` is a registered timeline event labelled "Milestone paid",
   * and the only thing that ever wrote it was a method no route called. So the
   * money moved, the status changed, and the deal history said nothing about
   * it — and that method has since been removed, leaving this the only writer.
   */
  it('records the payment in the deal history, not just in the ledger', async () => {
    const { service, prisma, audit } = makeService({ escrow: heldEscrow, milestones: approved });
    prisma.milestone.updateMany.mockResolvedValue({ count: 1 });

    await service.releaseEscrow(BRAND, 'esc-1', CREATOR, 9500, 'ms-1');

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'milestone.paid',
        resourceType: 'milestone',
        resourceId: 'ms-1',
      }),
    );
  });

  it('writes no second history entry when the row was already PAID', async () => {
    // A retry finds nothing to close. `escrow.released` still belongs on the
    // escrow; a duplicate `milestone.paid` would show the work paid twice.
    const { service, audit } = makeService({ escrow: heldEscrow, milestones: approved });
    // updateMany keeps its default count of 0 — the row did not change.
    await service.releaseEscrow(BRAND, 'esc-1', CREATOR, 9500, 'ms-1');

    const paid = audit.record.mock.calls.filter((c: any[]) => c[0].action === 'milestone.paid');
    expect(paid).toHaveLength(0);
  });

  it('rejects a sub-paise release instead of rounding it up', async () => {
    const { service } = makeService({ escrow: heldEscrow });
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 0.5)).rejects.toThrow(
      'whole number of paise',
    );
  });
});

describe('escrow honours the agreed price', () => {
  it('refuses to fund below what the two sides accepted', async () => {
    const { service } = makeService({ agreedAmount: 500_000n });
    await expect(service.fundEscrow('c1', BRAND, CREATOR, 400_000)).rejects.toThrow(
      'fund exactly that',
    );
  });

  it('allows funding at the agreed price', async () => {
    const { service } = makeService({ agreedAmount: 500_000n });
    await expect(service.fundEscrow('c1', BRAND, CREATOR, 500_000)).resolves.toBeDefined();
  });

  it('refuses funding above it too — the deal is worth one number', async () => {
    // Overfunding was allowed on the reasoning that a brand may pay more than
    // it promised. That leaves the surplus in escrow against no milestone.
    const { service } = makeService({ agreedAmount: 500_000n });
    await expect(service.fundEscrow('c1', BRAND, CREATOR, 600_000)).rejects.toThrow(
      'fund exactly that',
    );
  });

  it('refuses a deal where no price was ever agreed', async () => {
    // §9: funding verifies an accepted offer exists. Without one the brand is
    // picking an arbitrary number, which is the thing the offer flow replaced.
    const { service } = makeService({ agreedAmount: null });
    await expect(service.fundEscrow('c1', BRAND, CREATOR, 10000)).rejects.toThrow('Agree a price');
  });

  it('rejects a sub-paise funding amount', async () => {
    const { service } = makeService();
    await expect(service.fundEscrow('c1', BRAND, CREATOR, 100.5)).rejects.toThrow(
      'whole number of paise',
    );
  });
});

/**
 * What the app is allowed to ask for.
 *
 * The client used to compute the release amount itself, which meant the fee
 * split existed in two places. It also could not know which milestone to name,
 * so every release from the UI failed once the server started requiring one.
 */
describe('what this escrow can pay out', () => {
  it('names each approved milestone and what it pays, net of the fee', async () => {
    const { service } = makeService({
      escrow: heldEscrow,
      milestones: [
        { id: 'ms-1', status: MilestoneStatus.APPROVED, amount: 5000n, title: 'First cut' },
        { id: 'ms-2', status: MilestoneStatus.SUBMITTED, amount: 5000n, title: 'Final' },
      ],
    });
    const result = await service.releasableFor('esc-1', BRAND);
    // 5,000 of a 10,000 deal, from a 9,500 creator pool.
    expect(result.items).toEqual([{ milestoneId: 'ms-1', title: 'First cut', payable: 4750n }]);
  });

  it('leaves out work that has not been approved', async () => {
    const { service } = makeService({
      escrow: heldEscrow,
      milestones: [{ id: 'ms-1', status: MilestoneStatus.SUBMITTED, amount: 5000n }],
    });
    await expect(service.releasableFor('esc-1', BRAND)).resolves.toMatchObject({ items: [] });
  });

  it('offers the whole remainder on a deal with no milestones', async () => {
    const { service } = makeService({ escrow: heldEscrow, milestones: [] });
    const result = await service.releasableFor('esc-1', BRAND);
    expect(result.usesMilestones).toBe(false);
    expect(result.items).toEqual([{ milestoneId: null, title: expect.any(String), payable: 9500n }]);
  });

  it('says why nothing can move when the escrow is disputed', async () => {
    const { service } = makeService({
      escrow: { ...heldEscrow, status: EscrowStatus.DISPUTED },
      milestones: [{ id: 'ms-1', status: MilestoneStatus.APPROVED, amount: 5000n }],
    });
    const result = await service.releasableFor('esc-1', BRAND);
    expect(result.blocked).toMatch(/disputed/);
    expect(result.items).toEqual([]);
  });

  it('says so when the escrow is already empty', async () => {
    const { service } = makeService({
      escrow: { ...heldEscrow, releasedAmount: 9500n },
      milestones: [],
    });
    await expect(service.releasableFor('esc-1', BRAND)).resolves.toMatchObject({
      blocked: expect.stringMatching(/paid out in full/),
    });
  });

  it('lets the creator see it too', async () => {
    const { service } = makeService({ escrow: heldEscrow, milestones: [] });
    await expect(service.releasableFor('esc-1', CREATOR)).resolves.toBeDefined();
  });

  it('hides it from anyone who is not a party', async () => {
    const { service } = makeService({ escrow: heldEscrow, milestones: [] });
    await expect(service.releasableFor('esc-1', OTHER)).rejects.toThrow(NotFoundException);
  });

  it('agrees with what releaseEscrow will actually accept', async () => {
    // The point of the endpoint: whatever it offers must be releasable.
    const milestones = [
      { id: 'ms-1', status: MilestoneStatus.APPROVED, amount: 5000n },
      { id: 'ms-2', status: MilestoneStatus.APPROVED, amount: 5000n },
    ];
    const { service } = makeService({ escrow: heldEscrow, milestones });
    const { items } = await service.releasableFor('esc-1', BRAND);
    const first = items[0];
    await expect(
      service.releaseEscrow(BRAND, 'esc-1', CREATOR, Number(first.payable), first.milestoneId!),
    ).resolves.toBeDefined();
  });
});

/**
 * Funding is a brand acting on its own campaign.
 *
 * `releaseEscrow` and `addMilestone` both checked ownership; funding did not,
 * so any BRAND account could open an escrow against a campaign it had nothing
 * to do with. Nothing was stolen — the payer's own money goes in — but it
 * plants a deal on someone else's campaign that every downstream rule then
 * reasons about.
 */
describe('only the owning brand can fund a campaign', () => {
  it('refuses a brand that does not own the campaign', async () => {
    const { service } = makeService({ campaign: { brandId: 'another-brand' } });
    await expect(service.fundEscrow('c1', BRAND, CREATOR, 10000)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('creates nothing when it refuses', async () => {
    const { service, prisma } = makeService({ campaign: { brandId: 'another-brand' } });
    await expect(service.fundEscrow('c1', BRAND, CREATOR, 10000)).rejects.toThrow();
    expect(prisma.escrow.create).not.toHaveBeenCalled();
  });

  it('404s a campaign that does not exist', async () => {
    const { service } = makeService({ campaign: null });
    await expect(service.fundEscrow('c1', BRAND, CREATOR, 10000)).rejects.toThrow(NotFoundException);
  });

  it('allows the owner', async () => {
    const { service } = makeService();
    await expect(service.fundEscrow('c1', BRAND, CREATOR, 10000)).resolves.toBeDefined();
  });
});

describe('the provider needs a phone before it will take money', () => {
  it('refuses when the brand has no phone on file', async () => {
    // Cashfree throws without customer_phone, so this would have failed on the
    // first real call and could not surface locally without credentials.
    const { service } = makeService({ brandUser: { phone: null, email: 'b@x.com', name: 'B' } });
    await expect(service.fundEscrow('c1', BRAND, CREATOR, 10000)).rejects.toThrow('phone number');
  });

  it('passes the phone through to the payment intent', async () => {
    const { service, stripe } = makeService();
    await service.fundEscrow('c1', BRAND, CREATOR, 10000);
    expect(stripe.createIntent.mock.calls[0][0].metadata).toMatchObject({
      customerPhone: '9999999999',
    });
  });

  it('creates no escrow when the phone is missing', async () => {
    const { service, prisma } = makeService({ brandUser: { phone: null, email: 'b@x.com', name: 'B' } });
    await expect(service.fundEscrow('c1', BRAND, CREATOR, 10000)).rejects.toThrow();
    expect(prisma.escrow.create).not.toHaveBeenCalled();
  });
});

/**
 * The payee has to be on the campaign.
 *
 * The application was looked up only to read `agreedAmount`, and a missing one
 * skipped the price check — so a brand could name any user id at all as the
 * creator. It is the brand's own money, but it puts someone who never applied
 * into a deal every downstream rule then treats as real.
 */
describe('funding requires an accepted applicant', () => {
  it('refuses a creator who never applied', async () => {
    const { service } = makeService({ application: null });
    await expect(service.fundEscrow('c1', BRAND, CREATOR, 10000)).rejects.toThrow('has not applied');
  });

  it.each(['PENDING', 'VIEWED', 'SHORTLISTED', 'NEGOTIATING', 'REJECTED'])(
    'refuses an application still at %s',
    async (status) => {
      const { service } = makeService({ application: { status } });
      await expect(service.fundEscrow('c1', BRAND, CREATOR, 10000)).rejects.toThrow('Accept this creator');
    },
  );

  it('creates nothing when it refuses', async () => {
    const { service, prisma } = makeService({ application: null });
    await expect(service.fundEscrow('c1', BRAND, CREATOR, 10000)).rejects.toThrow();
    expect(prisma.escrow.create).not.toHaveBeenCalled();
  });

  it('allows an accepted applicant', async () => {
    const { service } = makeService({ application: { status: 'ACCEPTED' } });
    await expect(service.fundEscrow('c1', BRAND, CREATOR, 10000)).resolves.toBeDefined();
  });
});

/**
 * Ready to fund.
 *
 * §4 wants milestone amounts to sum to the agreed amount. Enforcing that on
 * every save would refuse to store a campaign halfway through being planned,
 * so it is enforced where it starts mattering: money about to move. The
 * endpoint returns reasons rather than a boolean, because "not ready" is a
 * puzzle and "₹1,000 of the ₹3,000 is unassigned" is an instruction.
 */
describe('ready to fund', () => {
  it('is ready when everything lines up', async () => {
    const { service } = makeService({ agreedAmount: 300_000n, fundMilestones: [{ amount: 300_000n }] });
    await expect(service.readyToFund('c1', BRAND, CREATOR)).resolves.toMatchObject({ ready: true });
  });

  it('is ready with no milestones — a one-shot deal has none', async () => {
    const { service } = makeService({ agreedAmount: 300_000n, fundMilestones: [] });
    await expect(service.readyToFund('c1', BRAND, CREATOR)).resolves.toMatchObject({ ready: true });
  });

  it('says how much is unassigned when milestones fall short', async () => {
    const { service } = makeService({
      agreedAmount: 300_000n,
      fundMilestones: [{ amount: 200_000n }],
    });
    const r = await service.readyToFund('c1', BRAND, CREATOR);
    expect(r.ready).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/assign the remaining 1000/);
  });

  it('catches milestones that overrun the agreed amount', async () => {
    const { service } = makeService({
      agreedAmount: 300_000n,
      fundMilestones: [{ amount: 400_000n }],
    });
    const r = await service.readyToFund('c1', BRAND, CREATOR);
    expect(r.reasons.join(' ')).toMatch(/more than the/);
  });

  it('names a missing phone', async () => {
    const { service } = makeService({ brandUser: { phone: null, email: 'b@x.com', name: 'B' } });
    const r = await service.readyToFund('c1', BRAND, CREATOR);
    expect(r.reasons.join(' ')).toMatch(/phone number/);
  });

  it('names a missing agreement', async () => {
    const { service } = makeService({ agreedAmount: null });
    const r = await service.readyToFund('c1', BRAND, CREATOR);
    expect(r.reasons.join(' ')).toMatch(/Agree a price/);
  });

  it('refuses a second escrow for the same pair', async () => {
    const { service } = makeService({ agreedAmount: 300_000n, existingEscrow: { id: 'esc-old' } });
    const r = await service.readyToFund('c1', BRAND, CREATOR);
    expect(r.reasons.join(' ')).toMatch(/already has a funded escrow/);
  });

  it('reports every reason at once, not one at a time', async () => {
    // A brand fixing one thing only to be told about the next is the worst
    // version of this.
    const { service } = makeService({
      brandUser: { phone: null, email: 'b@x.com', name: 'B' },
      agreedAmount: null,
    });
    const r = await service.readyToFund('c1', BRAND, CREATOR);
    expect(r.reasons.length).toBeGreaterThan(1);
  });

  it('refuses a brand that does not own the campaign', async () => {
    const { service } = makeService({ campaign: { brandId: 'someone-else' } });
    await expect(service.readyToFund('c1', BRAND, CREATOR)).rejects.toThrow(ForbiddenException);
  });

  it('funding enforces exactly what the endpoint reports', async () => {
    // One implementation, so the button and the guard cannot disagree.
    const { service } = makeService({
      agreedAmount: 300_000n,
      fundMilestones: [{ amount: 200_000n }],
    });
    await expect(service.fundEscrow('c1', BRAND, CREATOR, 300_000)).rejects.toThrow(
      /assign the remaining/,
    );
  });
});

/**
 * A cancelled deal must never become the target of a new payment.
 *
 * The stranded-money path this closes: fundingKey is
 * `escrow-fund:{campaign}:{creator}:{amount}`, so a brand who cancels a deal
 * and then goes ahead again *at the same price* produced the identical key. The
 * lookup returned the CANCELLED escrow with a fresh payment session, and when
 * the payment succeeded the webhook posted to ESCROW_HELD and then failed to
 * claim the row — because the claim is scoped to PENDING_PAYMENT and the escrow
 * was CANCELLED. Money credited, escrow terminal, and no path could move it:
 * release refuses CANCELLED and cancellation refuses it too.
 */
describe('funding a deal that was cancelled at the same price', () => {
  const base = { wallet: { id: 'w1', balance: 0 }, agreedAmount: 300_000n };

  it('does not hand back the cancelled escrow', async () => {
    const { service } = makeService({
      ...base,
      escrowAttempts: [
        { id: 'esc-cancelled', status: EscrowStatus.CANCELLED, fundingKey: 'escrow-fund:camp-1:creator-1:300000' },
      ],
    } as never);

    const result = await service.fundEscrow('camp-1', BRAND, CREATOR, 300_000);
    expect(result.escrow.id).not.toBe('esc-cancelled');
  });

  it('gives the new attempt its own funding identity', async () => {
    // A second attempt is a new financial object. Reusing the key would make
    // the provider treat it as the same order and the webhook ambiguous.
    const { service, prisma } = makeService({
      ...base,
      escrowAttempts: [
        { id: 'esc-cancelled', status: EscrowStatus.CANCELLED, fundingKey: 'escrow-fund:camp-1:creator-1:300000' },
      ],
    } as never);

    await service.fundEscrow('camp-1', BRAND, CREATOR, 300_000);
    const created = prisma.escrow.create.mock.calls[0][0].data;
    expect(created.fundingKey).not.toBe('escrow-fund:camp-1:creator-1:300000');
    expect(created.fundingKey).toMatch(/^escrow-fund:camp-1:creator-1:300000#2$/);
  });

  it('leaves the cancelled escrow exactly as it was', async () => {
    // The old deal remains historically true. Nothing about it is rewritten.
    const { service, prisma } = makeService({
      ...base,
      escrowAttempts: [
        { id: 'esc-cancelled', status: EscrowStatus.CANCELLED, fundingKey: 'escrow-fund:camp-1:creator-1:300000' },
      ],
    } as never);

    await service.fundEscrow('camp-1', BRAND, CREATOR, 300_000);
    expect(prisma.escrow.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'esc-cancelled' } }),
    );
  });

  it('never reuses a released escrow either', async () => {
    const { service } = makeService({
      ...base,
      escrowAttempts: [{ id: 'esc-done', status: EscrowStatus.RELEASED, fundingKey: 'escrow-fund:camp-1:creator-1:300000' }],
    } as never);
    const result = await service.fundEscrow('camp-1', BRAND, CREATOR, 300_000);
    expect(result.escrow.id).not.toBe('esc-done');
  });

  it('never reuses a refunded escrow either', async () => {
    const { service } = makeService({
      ...base,
      escrowAttempts: [{ id: 'esc-back', status: EscrowStatus.REFUNDED, fundingKey: 'escrow-fund:camp-1:creator-1:300000' }],
    } as never);
    const result = await service.fundEscrow('camp-1', BRAND, CREATOR, 300_000);
    expect(result.escrow.id).not.toBe('esc-back');
  });

  it('still reuses a genuinely open payment attempt', async () => {
    // The idempotency that already worked must not be weakened: tapping Fund
    // twice on a live checkout is one order, not two.
    const { service, prisma } = makeService({
      ...base,
      escrowAttempts: [
        { id: 'esc-open', status: EscrowStatus.PENDING_PAYMENT, fundingKey: 'escrow-fund:camp-1:creator-1:300000' },
      ],
    } as never);

    const result = await service.fundEscrow('camp-1', BRAND, CREATOR, 300_000);
    expect(result.escrow.id).toBe('esc-open');
    expect(prisma.escrow.create).not.toHaveBeenCalled();
  });
});

/**
 * Funding a pair who have already done a deal.
 *
 * `bc584e0` made funding reuse an attempt only while it is PENDING_PAYMENT,
 * which was right — but it also meant a *settled* deal no longer blocked a new
 * escrow. The accepted application and its agreed price do not change when a
 * deal completes, so tapping Fund again passed every gate and produced a second
 * Cashfree order: a second real charge for work already paid for.
 *
 * Repeat business is legitimate and is not refused. A repeat with no new
 * agreement behind it is a mis-tap, and that is what this closes.
 */
describe('funding a pair who already finished a deal', () => {
  const earlier = new Date('2026-01-01');

  it('refuses a repeat with no new agreement', async () => {
    const { service } = makeService({
      settledEscrow: { id: 'esc-old', status: 'RELEASED', createdAt: earlier },
      newAgreement: null,
    } as never);
    const r = await service.readyToFund('c1', BRAND, CREATOR);
    expect(r.ready).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/already been paid and settled/i);
  });

  it('refuses a repeat after a refunded deal too', async () => {
    const { service } = makeService({
      settledEscrow: { id: 'esc-old', status: 'REFUNDED', createdAt: earlier },
      newAgreement: null,
    } as never);
    const r = await service.readyToFund('c1', BRAND, CREATOR);
    expect(r.ready).toBe(false);
  });

  it('allows a repeat once they have agreed again', async () => {
    // The domain's own evidence that this is a new deal, not a stray tap.
    const { service } = makeService({
      settledEscrow: { id: 'esc-old', status: 'RELEASED', createdAt: earlier },
      newAgreement: { id: 'offer-2' },
    } as never);
    const r = await service.readyToFund('c1', BRAND, CREATOR);
    expect(r.ready).toBe(true);
  });

  it('still allows funding again after a cancellation', async () => {
    // Nobody was paid and nothing was delivered, so this is the brand resuming
    // the deal they already agreed — the flow bc584e0 exists to support.
    const { service } = makeService({
      settledEscrow: { id: 'esc-old', status: 'CANCELLED', createdAt: earlier },
      newAgreement: null,
    } as never);
    const r = await service.readyToFund('c1', BRAND, CREATOR);
    expect(r.ready).toBe(true);
  });

  it('only looks for agreements made since that deal', async () => {
    // An offer accepted before the settled escrow is the agreement that deal
    // was funded on — reusing it would let the same handshake pay twice.
    const { service, prisma } = makeService({
      settledEscrow: { id: 'esc-old', status: 'RELEASED', createdAt: earlier },
    } as never);
    await service.readyToFund('c1', BRAND, CREATOR);
    expect(prisma.offer.findFirst.mock.calls[0][0].where.createdAt).toEqual({ gt: earlier });
  });

  it('says nothing about repeats when there is no settled deal', async () => {
    const { service } = makeService();
    const r = await service.readyToFund('c1', BRAND, CREATOR);
    expect(r.reasons.join(' ')).not.toMatch(/already been paid/i);
  });
});
