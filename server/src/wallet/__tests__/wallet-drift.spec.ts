import { Logger } from '@nestjs/common';

import { WalletService } from '../wallet.service';

/**
 * The wallet cache against the ledger.
 *
 * `getBalance` reads the ledger for the authoritative figure and keeps
 * `wallet.balance` as a cache beside it. The difference between the two is the
 * only signal that a ledger write was missed, and it was being computed into a
 * local variable and dropped — the comment above it said this made drift
 * "visible instead of silent", and with `noUnusedLocals` off nothing objected.
 *
 * These tests are the reason that comment can now say what the code does.
 */
describe('wallet balance drift', () => {
  const USER = 'creator-1';

  /** Only what `getBalance` actually touches. */
  function makeService(cached: bigint, ledgerAvailable: bigint) {
    const empty = { _sum: {} };
    const prisma = {
      wallet: {
        upsert: jest.fn().mockResolvedValue({
          balance: cached,
          totalEarned: 0n,
          totalWithdrawn: 0n,
        }),
      },
      transaction: { aggregate: jest.fn().mockResolvedValue(empty) },
      escrow: { aggregate: jest.fn().mockResolvedValue(empty) },
    };
    const ledger = { availableBalance: jest.fn().mockResolvedValue(ledgerAvailable) };
    const service = new WalletService(
      prisma as never, {} as never, ledger as never, {} as never,
      {} as never, {} as never, {} as never, { get: jest.fn() } as never,
      {} as never,
      // The floor an operator can set. 100 paise is its legal minimum, so these
      // specs exercise every other rule without tripping it.
      { get: jest.fn().mockResolvedValue(100) } as never,
    );
    return { service, ledger };
  }

  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  it('says nothing while the cache and the ledger agree', async () => {
    const { service } = makeService(9_500n, 9_500n);
    const balance = await service.getBalance(USER);

    expect(warn).not.toHaveBeenCalled();
    expect(balance.available).toBe(9_500n);
  });

  it('reports the account, both figures and the difference when they disagree', async () => {
    // A missed ledger write is the shape this exists to catch: the cache moved
    // and the entries it should have been derived from did not.
    const { service } = makeService(9_500n, 4_500n);
    await service.getBalance(USER);

    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0][0]);
    expect(message).toContain(USER);
    expect(message).toContain('4500');
    expect(message).toContain('9500');
    // Signed, so the direction of the mismatch is readable without arithmetic.
    expect(message).toContain('-5000');
  });

  it('still answers with the ledger, not the cache, when they disagree', async () => {
    // The warning must not become a way of quietly preferring the cached number.
    const { service } = makeService(9_500n, 4_500n);
    const balance = await service.getBalance(USER);

    expect(balance.available).toBe(4_500n);
  });
});
