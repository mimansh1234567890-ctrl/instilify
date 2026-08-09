import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { EscrowStatus } from '@prisma/client';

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
  escrow?: unknown;
  wallet?: unknown;
  ledgerBalance?: number;
} = {}) {
  const prisma = {
    escrow: {
      findUnique: jest.fn().mockResolvedValue(overrides.escrow ?? null),
      update: jest.fn(),
    },
    wallet: {
      findUnique: jest.fn().mockResolvedValue(overrides.wallet ?? null),
      upsert: jest.fn().mockResolvedValue({ id: 'w1' }),
      update: jest.fn(),
    },
    transaction: { create: jest.fn(), createMany: jest.fn() },
    withdrawal: { create: jest.fn().mockResolvedValue({ id: 'wd-1' }) },
    $transaction: jest.fn().mockResolvedValue([]),
  };
  // The interface, not the Stripe SDK — which is the point of the change.
  const stripe = {
    createTransfer: jest.fn().mockResolvedValue({ providerRef: 'tr_1', status: 'pending' }),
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
  const service = new WalletService(prisma as never, stripe as never, ledger as never);
  return { service, prisma, stripe, ledger };
}

const heldEscrow = {
  id: 'esc-1',
  brandId: BRAND,
  creatorId: CREATOR,
  creatorAmount: 10000,
  status: EscrowStatus.FUNDED,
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
    await expect(service.releaseEscrow(BRAND, 'esc-1', CREATOR, 10001)).rejects.toThrow(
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
    await service.releaseEscrow(BRAND, 'esc-1', CREATOR, 10000);
    expect(prisma.$transaction).toHaveBeenCalled();
  });

  it('posts the release to the ledger, balanced', async () => {
    const { service, ledger } = makeService({ escrow: heldEscrow });
    await service.releaseEscrow(BRAND, 'esc-1', CREATOR, 10000);

    const posting = ledger.post.mock.calls[0][0];
    const debits = posting.legs.filter((l: any) => l.direction === 'DEBIT')
      .reduce((s: bigint, l: any) => s + l.amount, 0n);
    const credits = posting.legs.filter((l: any) => l.direction === 'CREDIT')
      .reduce((s: bigint, l: any) => s + l.amount, 0n);
    expect(debits).toBe(credits);
    expect(debits).toBe(10000n);
  });

  it('keys the ledger posting so a retried release cannot post twice', async () => {
    const { service, ledger } = makeService({ escrow: heldEscrow });
    await service.releaseEscrow(BRAND, 'esc-1', CREATOR, 10000);
    expect(ledger.post.mock.calls[0][0].idempotencyKey).toBe('escrow-release:esc-1:10000');
  });

  it('takes the 5% platform fee out of the release, not on top of it', async () => {
    const { service, prisma } = makeService({ escrow: heldEscrow });
    await service.releaseEscrow(BRAND, 'esc-1', CREATOR, 10000);

    // $transaction receives Prisma promises, so read the data off the calls
    // that produced them.
    const credit = prisma.transaction.create.mock.calls[0][0].data;
    expect(credit.amount).toBe(9500n);
    expect(credit.fee).toBe(500n);
    // Creator payout plus fee equals what was held — never more.
    expect(credit.amount + credit.fee).toBe(10000n);

    const walletWrite = prisma.wallet.update.mock.calls[0][0].data;
    expect(walletWrite.balance).toEqual({ increment: 9500n });
  });
});

describe('requestPayout', () => {
  it('refuses a payout larger than the balance', async () => {
    // The balance now comes from the ledger, checked under a row lock.
    const { service } = makeService({
      wallet: { id: 'w1', balance: 1000, stripeAccountId: 'acct_1' },
      ledgerBalance: 1000,
    });
    await expect(service.requestPayout(CREATOR, 5000)).rejects.toThrow(/Insufficient balance/);
  });

  it('checks the balance and debits it in one locked posting', async () => {
    // Read-then-write let two concurrent payouts both pass the check and
    // spend the same money.
    const { service, ledger } = makeService({
      wallet: { id: 'w1', balance: 50000, stripeAccountId: 'acct_1' },
    });
    await service.requestPayout(CREATOR, 5000);
    expect(ledger.postIfSufficient).toHaveBeenCalled();
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('keys the posting by the withdrawal, so a retry cannot pay twice', async () => {
    // The key used to include Date.now(), so every retry looked new.
    const { service, ledger } = makeService({
      wallet: { id: 'w1', balance: 50000, stripeAccountId: 'acct_1' },
    });
    await service.requestPayout(CREATOR, 5000);
    expect(ledger.postIfSufficient.mock.calls[0][0].idempotencyKey).toBe('withdrawal:wd-1');
  });

  it('refuses zero, negative and non-finite amounts', async () => {
    // A negative payout would have *credited* the wallet.
    const { service } = makeService({ wallet: { id: 'w1', balance: 10000, stripeAccountId: 'acct_1' } });
    for (const bad of [0, -1000, NaN, Infinity]) {
      await expect(service.requestPayout(CREATOR, bad)).rejects.toThrow(BadRequestException);
    }
  });

  it('still requires a connected payout account', async () => {
    const { service } = makeService({ wallet: { id: 'w1', balance: 100, stripeAccountId: null } });
    await expect(service.requestPayout(CREATOR, 5000)).rejects.toThrow(/not connected/);
  });

  it('404s when the user has no wallet', async () => {
    const { service } = makeService({ wallet: null });
    await expect(service.requestPayout(CREATOR, 100)).rejects.toThrow(NotFoundException);
  });

  it('pays out when the balance covers it', async () => {
    const { service, stripe } = makeService({
      wallet: { id: 'w1', balance: 50000, stripeAccountId: 'acct_1' },
    });
    await service.requestPayout(CREATOR, 5000);
    expect(stripe.createTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ destinationAccountId: 'acct_1', idempotencyKey: 'withdrawal:wd-1' }),
    );
  });
});
