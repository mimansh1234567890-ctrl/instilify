import { BadRequestException } from '@nestjs/common';
import { CommissionStatus } from '@prisma/client';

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

  const service = new AffiliateService(
    prisma as never,
    audit as never,
    {} as never,
    {} as never,
  );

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
