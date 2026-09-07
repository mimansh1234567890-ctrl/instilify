import { EscrowStatus, TaxEntityType } from '@prisma/client';

import { WithholdingService } from '../withholding.service';
import { GST_ON_COMMISSION_BPS, TDS_194O_BPS, TDS_NO_PAN_BPS } from '../withholding';

function makeService(opts: {
  env?: Record<string, string>;
  profile?: { panLast4: string | null; entityType: TaxEntityType } | null;
  ytdGross?: bigint;
}) {
  const env = opts.env ?? {};
  const prisma = {
    taxProfile: { findUnique: jest.fn().mockResolvedValue(opts.profile ?? null) },
    escrow: {
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: opts.ytdGross ?? 0n } }),
    },
  };
  const config = { get: jest.fn((k: string) => env[k]) };
  return {
    service: new WithholdingService(prisma as never, config as never),
    prisma,
  };
}

/** A fully registered platform: GSTIN, its state, and a TAN. */
const REGISTERED = {
  PLATFORM_GSTIN: '29ABCDE1234F1Z5',
  PLATFORM_STATE_CODE: '29',
  PLATFORM_TAN: 'BLRI12345A',
};

describe('rates for a deal', () => {
  it('withholds nothing but the fee when the platform is not registered', async () => {
    /**
     * The safety property. An unconfigured deployment produces exactly the
     * split it produced before withholding existed, so this work can ship
     * before the company has a GSTIN or a TAN.
     */
    const { service, prisma } = makeService({});
    await expect(service.ratesFor('creator', 100_000n, 500)).resolves.toEqual({
      feeBps: 500,
      gstBps: 0,
      tdsBps: 0,
    });
    // No TAN means no reason to look anyone up.
    expect(prisma.taxProfile.findUnique).not.toHaveBeenCalled();
  });

  it('charges GST on the commission once a GSTIN exists, without a TAN', async () => {
    // The two registrations are independent: a company can be registered for
    // GST months before it has a TAN, and each should start working alone.
    const { service } = makeService({ env: { PLATFORM_GSTIN: REGISTERED.PLATFORM_GSTIN } });
    const rates = await service.ratesFor('creator', 100_000n, 500);
    expect(rates.gstBps).toBe(GST_ON_COMMISSION_BPS);
    expect(rates.tdsBps).toBe(0);
  });

  it('deducts at 5% from a creator with no PAN on file', async () => {
    const { service } = makeService({ env: REGISTERED, profile: null });
    const rates = await service.ratesFor('creator', 100_000n, 500);
    expect(rates.tdsBps).toBe(TDS_NO_PAN_BPS);
  });

  it('deducts at 1% once the creator crosses the threshold', async () => {
    const { service } = makeService({
      env: REGISTERED,
      profile: { panLast4: '234F', entityType: TaxEntityType.INDIVIDUAL },
      ytdGross: 600_000_00n,
    });
    const rates = await service.ratesFor('creator', 100_000n, 500);
    expect(rates.tdsBps).toBe(TDS_194O_BPS);
  });

  it('leaves a small individual with a PAN untouched', async () => {
    const { service } = makeService({
      env: REGISTERED,
      profile: { panLast4: '234F', entityType: TaxEntityType.INDIVIDUAL },
      ytdGross: 1_000_00n,
    });
    const rates = await service.ratesFor('creator', 100_000n, 500);
    expect(rates.tdsBps).toBe(0);
  });

  it('deducts from a company below the threshold', async () => {
    // The exemption is for individuals and HUFs only.
    const { service } = makeService({
      env: REGISTERED,
      profile: { panLast4: '234F', entityType: TaxEntityType.COMPANY },
      ytdGross: 0n,
    });
    const rates = await service.ratesFor('creator', 1_000n, 500);
    expect(rates.tdsBps).toBe(TDS_194O_BPS);
  });

  it('passes the fee rate straight through', async () => {
    // The fee is the wallet's decision and is already snapshotted by the
    // caller; this service only decides the two tax rates beside it.
    const { service } = makeService({ env: REGISTERED });
    await expect(service.ratesFor('creator', 1_000n, 750)).resolves.toMatchObject({ feeBps: 750 });
  });
});

describe('gross credited this financial year', () => {
  it('counts only escrows that were actually paid for', async () => {
    /**
     * A PENDING_PAYMENT row is an intention. Counting it would push a creator
     * over the threshold on the strength of a deal that never funded, and
     * cancelled or refunded escrows credited nothing either.
     */
    const { service, prisma } = makeService({ ytdGross: 500n });
    await service.grossCreditedThisYear('creator');
    const where = prisma.escrow.aggregate.mock.calls[0][0].where;
    expect(where.status.in).toEqual([
      EscrowStatus.FUNDED,
      EscrowStatus.PARTIAL_RELEASE,
      EscrowStatus.RELEASED,
    ]);
  });

  it('windows on the Indian financial year, in UTC', async () => {
    const { service, prisma } = makeService({});
    await service.grossCreditedThisYear('creator', new Date('2026-09-04T00:00:00Z'));
    const where = prisma.escrow.aggregate.mock.calls[0][0].where;
    // 1 April 00:00 IST is 31 March 18:30 UTC.
    expect(where.fundedAt.gte.toISOString()).toBe('2026-03-31T18:30:00.000Z');
    expect(where.fundedAt.lt.toISOString()).toBe('2027-03-31T18:30:00.000Z');
  });

  it('reads zero rather than null when a creator has been paid nothing', async () => {
    const prisma = {
      taxProfile: { findUnique: jest.fn() },
      escrow: { aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }) },
    };
    const service = new WithholdingService(prisma as never, { get: () => undefined } as never);
    await expect(service.grossCreditedThisYear('creator')).resolves.toBe(0n);
  });
});
