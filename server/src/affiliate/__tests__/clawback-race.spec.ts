import { BadRequestException } from '@nestjs/common';
import { CommissionStatus, PromoCodeStatus } from '@prisma/client';

import { AffiliateService } from '../affiliate.service';

/**
 * A commission that was paid while the brand was reversing the sale.
 *
 * ── The window ─────────────────────────────────────────────────────────
 *
 * `clawBack` refuses a RELEASED commission on purpose — recovering money that
 * has already reached a creator is a refund through the escrow it came from,
 * not a reversal of an accrual. The e2e suite asserts that refusal.
 *
 * It was enforced by reading the row, deciding, and then writing
 * unconditionally. `settleForEscrow` moves CONFIRMED to RELEASED and pays the
 * creator; if it committed between that read and that write, the clawback
 * overwrote RELEASED with CLAWED_BACK and decremented the pool by money that
 * had already left it. The accrual then read "reversed" while the payment
 * stood, and `accruedMinor` was short by the same amount.
 *
 * Settlement had the guard and says so in its own comment — *"guarded on status
 * inside the write, not only in the read above"*. Clawback is the other half of
 * the same pair and did not.
 *
 * ── Why a double rather than an e2e ────────────────────────────────────
 *
 * The defect lives in the gap between two statements. Over HTTP there is no way
 * to commit a settlement inside that gap on purpose, so an e2e test of this
 * would be a race nobody can lose reliably — green whether or not the bug is
 * there. Returning `count: 0` from the guarded write is precisely what the
 * database does when another transaction got there first, and it is
 * deterministic.
 */

const ACCRUAL_ID = 'acc-1';
const CAMPAIGN_ID = 'camp-1';
const BRAND_ID = 'brand-1';

function makeService(opts: { statusAtRead: CommissionStatus; claimed: number }) {
  const tx = {
    commissionAccrual: {
      updateMany: jest.fn().mockResolvedValue({ count: opts.claimed }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        id: ACCRUAL_ID,
        status: CommissionStatus.CLAWED_BACK,
      }),
    },
    affiliateTerms: {
      findUnique: jest.fn().mockResolvedValue({ id: 'terms-1', accruedMinor: 10_000n }),
      update: jest.fn().mockResolvedValue({}),
    },
  };

  const prisma = {
    conversion: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'conv-1',
        commission: {
          id: ACCRUAL_ID,
          campaignId: CAMPAIGN_ID,
          commissionMinor: 10_000n,
          // What the read sees. The race is that this is already stale.
          status: opts.statusAtRead,
        },
        promoCode: { campaign: { brandId: BRAND_ID } },
      }),
    },
    $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(tx)),
  };

  const audit = { record: jest.fn().mockResolvedValue(undefined) };

  const service = new AffiliateService(prisma as never, audit as never);

  return { service, prisma, tx };
}

describe('clawing back a commission that is being settled at the same moment', () => {
  it('refuses, rather than reversing a payment that already went out', async () => {
    // The read still says CONFIRMED; by the time the write runs the row is
    // RELEASED, so the guarded update matches nothing.
    const { service, tx } = makeService({
      statusAtRead: CommissionStatus.CONFIRMED,
      claimed: 0,
    });

    await expect(
      service.clawBack('CODE', 'order-1', BRAND_ID, 'Buyer returned it'),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.clawBack('CODE', 'order-1', BRAND_ID, 'Buyer returned it'),
    ).rejects.toThrow(/already been paid/i);

    // And the pool is not handed back money that has already left it — this is
    // the half that would have gone unnoticed, because the accrual row would
    // have looked reversed.
    expect(tx.affiliateTerms.update).not.toHaveBeenCalled();
  });

  it('pins the status inside the write, not only in the read', async () => {
    const { service, tx } = makeService({
      statusAtRead: CommissionStatus.CONFIRMED,
      claimed: 1,
    });

    await service.clawBack('CODE', 'order-1', BRAND_ID, 'Buyer returned it');

    const where = tx.commissionAccrual.updateMany.mock.calls[0][0].where;
    expect(where.id).toBe(ACCRUAL_ID);
    // Without this the refusal above is a read-then-write check, which is no
    // refusal at all under concurrency.
    expect(where.status).toEqual({
      in: [CommissionStatus.PENDING, CommissionStatus.CONFIRMED],
    });
  });

  it('still gives the pool back when the claim is won', async () => {
    // The ordinary path has to keep working: the guard must refuse a race, not
    // every clawback.
    const { service, tx } = makeService({
      statusAtRead: CommissionStatus.PENDING,
      claimed: 1,
    });

    await service.clawBack('CODE', 'order-1', BRAND_ID, 'Buyer returned it');

    expect(tx.affiliateTerms.update).toHaveBeenCalledWith({
      where: { id: 'terms-1' },
      data: { accruedMinor: { decrement: 10_000n } },
    });
  });
});

/**
 * Two sales landing together must not accrue past the brand's ceiling.
 *
 * `accrualFor` decides there is headroom from an `AffiliateTerms` row read
 * before the transaction opens. Two conversions arriving at once both read the
 * same `accruedMinor`, both find the same room, and — while the increment was
 * unconditional — both took it. A campaign could then owe commissions beyond
 * what its brand had committed, which `poolHeadroom` describes exactly: it
 * "would let a campaign accrue commissions it has no money behind, and the
 * creator would find out at payout".
 *
 * The claim is now conditional and comes before the accrual is written, so a
 * sale that loses the race is still recorded and simply earns nothing — the
 * behaviour a dry pool already had.
 */
describe('two sales racing for the last of the pool', () => {
  const TERMS = {
    id: 'terms-1',
    committedPoolMinor: 100_000n,
    accruedMinor: 90_000n,
    releasedMinor: 0n,
    holdDays: 7,
    commissionBps: 1_000,
    attributionWindowDays: 30,
    overrides: [],
  };

  function makeRedeem(poolClaimed: number) {
    const tx = {
      conversion: { create: jest.fn().mockResolvedValue({ id: 'conv-1' }) },
      // The redemption limit is claimed the same way the pool is: a guarded
      // write whose count says whether this sale got in under the cap.
      promoCode: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      affiliateTerms: {
        updateMany: jest.fn().mockResolvedValue({ count: poolClaimed }),
      },
      commissionAccrual: { create: jest.fn().mockResolvedValue({ id: 'acc-1' }) },
    };
    const prisma = {
      promoCode: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'promo-1',
          creatorId: 'creator-1',
          campaignId: 'camp-1',
          status: PromoCodeStatus.ACTIVE,
          expiresAt: null,
          maxRedemptions: null,
          redemptionCount: 0,
          createdAt: new Date(),
          campaign: { id: 'camp-1', brandId: BRAND_ID, affiliateTerms: TERMS },
        }),
      },
      conversion: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(tx)),
    };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    return {
      service: new AffiliateService(prisma as never, audit as never),
      tx,
    };
  }

  it('re-tests the ceiling against the row as it stands, not as it was read', async () => {
    const { service, tx } = makeRedeem(1);
    await service.redeem('CODE', BRAND_ID, { externalId: 'order-1', revenueMinor: 100_000n });

    const where = tx.affiliateTerms.updateMany.mock.calls[0][0].where;
    expect(where.id).toBe('terms-1');
    // Only grow while what is already claimed plus this accrual still fits.
    expect(where.accruedMinor).toHaveProperty('lte');
  });

  it('records the sale but accrues nothing when the pool filled underneath', async () => {
    const { service, tx } = makeRedeem(0);
    const result = await service.redeem('CODE', BRAND_ID, {
      externalId: 'order-2',
      revenueMinor: 100_000n,
    });

    // `redeem` returns a union — a repeated sale carries no `poolEmpty` — so
    // this narrows rather than reaching past the type.
    expect('poolEmpty' in result && result.poolEmpty).toBe(true);
    expect(result.accrual).toBeNull();
    // The brand still needs to see the sale it is not paying for.
    expect(tx.conversion.create).toHaveBeenCalled();
    // And nothing is promised against money that is no longer there.
    expect(tx.commissionAccrual.create).not.toHaveBeenCalled();
  });

  it('writes the accrual only after the pool is claimed', async () => {
    // Order matters: an accrual written first and then abandoned would leave a
    // promise behind on the losing side of the race.
    const { service, tx } = makeRedeem(1);
    await service.redeem('CODE', BRAND_ID, { externalId: 'order-3', revenueMinor: 100_000n });

    const claimOrder = tx.affiliateTerms.updateMany.mock.invocationCallOrder[0];
    const accrualOrder = tx.commissionAccrual.create.mock.invocationCallOrder[0];
    expect(claimOrder).toBeLessThan(accrualOrder);
  });
});

describe('two sales racing for the last redemption of a capped code', () => {
  /**
   * The cap is a promise to the brand about how many times it will pay. It was
   * checked against `promo.redemptionCount` read before the transaction, then
   * incremented unconditionally — so a code limited to one use could be
   * redeemed twice by two sales arriving together. The e2e suite covers the
   * sequential refusal; this is the one that needed the write to say no.
   */
  function makeCapped(redemptionClaimed: number, maxRedemptions: number | null = 1) {
    const tx = {
      conversion: { create: jest.fn().mockResolvedValue({ id: 'conv-1' }) },
      promoCode: { updateMany: jest.fn().mockResolvedValue({ count: redemptionClaimed }) },
      affiliateTerms: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      commissionAccrual: { create: jest.fn().mockResolvedValue({ id: 'acc-1' }) },
    };
    const prisma = {
      promoCode: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'promo-1',
          creatorId: 'creator-1',
          campaignId: 'camp-1',
          status: PromoCodeStatus.ACTIVE,
          expiresAt: null,
          maxRedemptions,
          redemptionCount: 0,
          createdAt: new Date(),
          campaign: {
            id: 'camp-1',
            brandId: BRAND_ID,
            affiliateTerms: {
              id: 'terms-1',
              committedPoolMinor: 1_000_000n,
              accruedMinor: 0n,
              releasedMinor: 0n,
              holdDays: 7,
              commissionBps: 1_000,
              attributionWindowDays: 30,
              overrides: [],
            },
          },
        }),
      },
      conversion: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(tx)),
    };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    return { service: new AffiliateService(prisma as never, audit as never), tx };
  }

  it('refuses the one that arrived second, rather than redeeming twice', async () => {
    const { service, tx } = makeCapped(0);

    await expect(
      service.redeem('CODE', BRAND_ID, { externalId: 'order-1', revenueMinor: 100_000n }),
    ).rejects.toThrow(/redemption limit/i);

    // No commission is promised against a redemption that did not happen.
    expect(tx.commissionAccrual.create).not.toHaveBeenCalled();
  });

  it('pins the cap inside the write, using the limit read above', async () => {
    // The cap itself does not race — only the count does — so comparing against
    // the literal is correct, and the `where` is what stops the count passing it.
    const { service, tx } = makeCapped(1);
    await service.redeem('CODE', BRAND_ID, { externalId: 'order-2', revenueMinor: 100_000n });

    expect(tx.promoCode.updateMany.mock.calls[0][0].where).toEqual({
      id: 'promo-1',
      redemptionCount: { lt: 1 },
    });
  });

  it('places no cap on a code that has none', async () => {
    /**
     * An uncapped code must not acquire a ceiling of `undefined` — a `where`
     * of `{ redemptionCount: { lt: undefined } }` would be a filter nobody
     * wrote, and the safest reading of it is the one that refuses every sale.
     */
    const { service, tx } = makeCapped(1, null);
    await service.redeem('CODE', BRAND_ID, { externalId: 'order-3', revenueMinor: 100_000n });

    expect(tx.promoCode.updateMany.mock.calls[0][0].where).toEqual({ id: 'promo-1' });
  });
});
