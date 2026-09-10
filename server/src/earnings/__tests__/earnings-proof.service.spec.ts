import { BadRequestException, NotFoundException } from '@nestjs/common';
import { LedgerDirection } from '@prisma/client';

import { EarningsProofService } from '../earnings-proof.service';

/**
 * A document someone hands to a landlord, a bank, or a visa officer.
 *
 * Which is why most of these tests are about what it refuses to say and what it
 * refuses to count. A trust artefact that overstates by one rupee is worse than
 * none, and the terminology matters as much as the arithmetic: this is verified
 * *Instilify* earnings, never income verification.
 */

const CREATOR = 'creator-1';
const start = new Date('2026-04-01T00:00:00.000Z');
const end = new Date('2026-06-30T00:00:00.000Z');

const entry = (amount: bigint, escrowId: string) => ({
  amount,
  posting: { refId: escrowId },
});

function makeService(
  opts: {
    account?: unknown;
    entries?: unknown[];
    escrows?: { id?: string; brandId: string; tdsAmount?: bigint; creatorAmount?: bigint }[];
    proof?: unknown;
  } = {},
) {
  const prisma = {
    ledgerAccount: { findFirst: jest.fn().mockResolvedValue(opts.account === undefined ? { id: 'acct-1' } : opts.account) },
    ledgerEntry: { findMany: jest.fn().mockResolvedValue(opts.entries ?? []) },
    escrow: {
      findMany: jest.fn().mockResolvedValue(
        (opts.escrows ?? []).map((e, i) => ({
          id: e.id ?? `e-${i + 1}`,
          tdsAmount: e.tdsAmount ?? 0n,
          creatorAmount: e.creatorAmount ?? 0n,
          ...e,
        })),
      ),
    },
    earningsProof: {
      findUnique: jest.fn().mockResolvedValue(opts.proof ?? null),
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockImplementation(({ create }) => Promise.resolve({ id: 'p-1', ...create })),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'p-1', ...(opts.proof as object), ...data })),
    },
  };
  const config = { get: jest.fn(() => 'a-test-secret-of-sufficient-length-here') };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  return { service: new EarningsProofService(prisma as never, config as never, audit as never), prisma, audit };
}

describe('what counts as earnings', () => {
  it('sums escrow releases into the creator available account', async () => {
    const { service } = makeService({
      entries: [entry(100_000n, 'e-1'), entry(200_000n, 'e-2')],
      escrows: [{ brandId: 'b-1' }, { brandId: 'b-2' }],
    });
    const totals = await service.compute(CREATOR, start, end);
    expect(totals.receivedPaise).toBe(300_000n);
    expect(totals.dealCount).toBe(2);
  });

  it('asks only for credits from escrow releases', async () => {
    // Not payouts — moving your own balance to your own bank is not earning —
    // and not dispute awards, which post under a different description.
    const { service, prisma } = makeService();
    await service.compute(CREATOR, start, end);
    const where = prisma.ledgerEntry.findMany.mock.calls[0][0].where;
    expect(where.direction).toBe(LedgerDirection.CREDIT);
    expect(where.posting).toMatchObject({ refType: 'escrow' });
    expect(where.posting.description.startsWith).toMatch(/Escrow released/);
  });

  it('counts distinct brands, not deals', async () => {
    // "₹4L from one brand" and "₹4L from nine" are different facts about a
    // career, and the person reading the proof is judging exactly that.
    const { service } = makeService({
      entries: [entry(100_000n, 'e-1'), entry(100_000n, 'e-2'), entry(100_000n, 'e-3')],
      escrows: [{ brandId: 'b-1' }, { brandId: 'b-1' }, { brandId: 'b-2' }],
    });
    const totals = await service.compute(CREATOR, start, end);
    expect(totals.dealCount).toBe(3);
    expect(totals.brandCount).toBe(2);
  });

  it('returns zero for a creator who has never been paid', async () => {
    const { service } = makeService({ account: null });
    const totals = await service.compute(CREATOR, start, end);
    expect(totals.receivedPaise).toBe(0n);
    expect(totals.dealCount).toBe(0);
  });

  it('refuses a period that runs into the future', async () => {
    const { service } = makeService();
    const future = new Date(Date.now() + 86_400_000);
    await expect(service.compute(CREATOR, start, future)).rejects.toThrow(BadRequestException);
  });

  it('refuses a period that ends before it starts', async () => {
    const { service } = makeService();
    await expect(service.compute(CREATOR, end, start)).rejects.toThrow(BadRequestException);
  });
});

describe('issuing', () => {
  const paid = {
    entries: [entry(100_000n, 'e-1'), entry(200_000n, 'e-2')],
    escrows: [{ brandId: 'b-1' }, { brandId: 'b-2' }],
  };

  it('refuses to issue a proof of nothing', async () => {
    // An empty document with a signature on it is worse than no document.
    const { service } = makeService();
    await expect(service.issue(CREATOR, start, end)).rejects.toThrow(/no settled payments/i);
  });

  it('freezes the figures at issue', async () => {
    const { service, prisma } = makeService(paid);
    await service.issue(CREATOR, start, end);
    expect(prisma.earningsProof.upsert.mock.calls[0][0].create).toMatchObject({
      receivedPaise: 300_000n, tdsWithheldPaise: 0n,
      dealCount: 2,
      brandCount: 2,
    });
  });

  it('returns the existing proof rather than issuing a second', async () => {
    const { service, prisma } = makeService({
      ...paid,
      proof: { id: 'p-old', periodStart: start, periodEnd: end, receivedPaise: 300_000n, tdsWithheldPaise: 0n, dealCount: 2, brandCount: 2, signature: 'sig', issuedAt: new Date(), revokedAt: null },
    });
    const result = await service.issue(CREATOR, start, end);
    expect(result.id).toBe('p-old');
    expect(prisma.earningsProof.upsert).not.toHaveBeenCalled();
  });

  it('audits it', async () => {
    const { service, audit } = makeService(paid);
    await service.issue(CREATOR, start, end);
    expect(audit.record.mock.calls[0][0].action).toBe('earnings_proof.issued');
  });

  it('hands back a link carrying the signature', async () => {
    const { service } = makeService(paid);
    const result = await service.issue(CREATOR, start, end);
    expect(result.sharePath).toMatch(/^\/proof\/p-1\?s=[0-9a-f]{64}$/);
  });
});

describe('the signature', () => {
  const proofRow = {
    id: 'p-1',
    creatorId: CREATOR,
    periodStart: start,
    periodEnd: end,
    receivedPaise: 300_000n, tdsWithheldPaise: 0n,
    dealCount: 2,
    brandCount: 2,
    issuedAt: new Date(),
    revokedAt: null,
    creator: { name: 'A Creator', handle: 'creator' },
  };

  /**
   * A signature over exactly the figures `proofRow` carries.
   *
   * Issued through the real path rather than hand-computed, so the test cannot
   * drift from the implementation — but the inputs have to match the row it is
   * later verified against, or the mismatch is the fixture's fault rather than
   * the code's.
   */
  const signedService = async () => {
    const { service } = makeService({
      entries: [entry(100_000n, 'e-1'), entry(200_000n, 'e-2')],
      escrows: [{ brandId: 'b-1' }, { brandId: 'b-2' }],
    });
    const issued = await service.issue(CREATOR, start, end);
    return { service, signature: issued.sharePath.split('s=')[1] };
  };

  it('opens with the right signature', async () => {
    const { signature } = await signedService();
    const { service } = makeService({ proof: proofRow });
    const verified = await service.verify('p-1', signature);
    expect(verified.grossPaise).toBe(300_000n);
  });

  it('does not open when a figure in the link was edited', async () => {
    // The amount is inside the signature, so a link claiming more does not
    // resolve — which is the entire reason for signing rather than publishing
    // an id.
    const { service } = makeService({ proof: { ...proofRow, receivedPaise: 9_000_000n } });
    const { signature } = await signedService();
    await expect(service.verify('p-1', signature)).rejects.toThrow(NotFoundException);
  });

  it('does not open with no signature at all', async () => {
    const { service } = makeService({ proof: proofRow });
    await expect(service.verify('p-1', '')).rejects.toThrow(NotFoundException);
  });

  it('tells a reader when it was withdrawn', async () => {
    const { signature } = await signedService();
    const { service } = makeService({ proof: { ...proofRow, revokedAt: new Date() } });
    const verified = await service.verify('p-1', signature);
    expect(verified.valid).toBe(false);
    expect(verified.revoked).toBe(true);
  });
});

describe('revoking', () => {
  const row = { id: 'p-1', creatorId: CREATOR, periodStart: start, periodEnd: end, receivedPaise: 1n, tdsWithheldPaise: 0n, dealCount: 1, brandCount: 1, signature: 's', issuedAt: new Date(), revokedAt: null };

  it('is the creator’s to do', async () => {
    const { service } = makeService({ proof: row });
    const result = await service.revoke('p-1', CREATOR);
    expect(result.revokedAt).toBeTruthy();
  });

  it('cannot be done by anyone else', async () => {
    const { service } = makeService({ proof: row });
    await expect(service.revoke('p-1', 'someone-else')).rejects.toThrow(NotFoundException);
  });

  it('keeps the row, so the document stays answerable', async () => {
    // Someone may already have been shown it. Deleting would make "was this
    // ever real?" unanswerable.
    const { service, prisma } = makeService({ proof: row });
    await service.revoke('p-1', CREATOR);
    expect(prisma.earningsProof.update).toHaveBeenCalled();
    expect(prisma.earningsProof).not.toHaveProperty('delete');
  });
});

describe('the words on the page', () => {
  const data = {
    valid: true, revoked: false,
    creator: { name: 'A Creator', handle: 'creator' },
    periodStart: start, periodEnd: end,
    dealCount: 4, brandCount: 3, receivedPaise: 400_000n, tdsWithheldPaise: 0n, issuedAt: new Date(),
    verificationCode: '9F2A-C4E1-70BD',
  };

  it('says verified Instilify earnings, never verified income', async () => {
    // "Income verification" carries a regulatory meaning in lending and visa
    // contexts that this data does not support.
    const { service } = makeService();
    const html = service.html(data as never, 'https://instilify.com');
    expect(html).toMatch(/Verified Instilify earnings/);
    expect(html).not.toMatch(/verified income|income verification/i);
  });

  it('states what it excludes above the number, not in small print', async () => {
    const { service } = makeService();
    const html = service.html(data as never, 'https://instilify.com');
    expect(html).toMatch(/not a statement of total income/i);
    expect(html.indexOf('not a statement of total income')).toBeLessThan(html.indexOf('class="amount"'));
  });

  it('says plainly when it has been withdrawn', async () => {
    const { service } = makeService();
    const html = service.html({ ...data, valid: false, revoked: true } as never, 'https://x');
    expect(html).toMatch(/withdrawn/i);
  });
});

/**
 * The deduction belongs on the document.
 *
 * These credits are release postings, so what they sum to is what actually
 * reached the balance — the fee, the GST on it and the s.194-O deduction were
 * all taken at funding. The column was called `grossPaise` and never held a
 * gross figure, which understated the creator's own tax position by exactly the
 * TDS: their money, already paid to the department against their PAN, and
 * theirs to claim.
 */
describe('the tax deducted at source', () => {
  it('apportions an escrow’s deduction by what was released inside the period', async () => {
    // TDS is withheld once, at funding, against the whole escrow — never again
    // at each release. So a period statement cannot add up deductions that
    // happened inside it; it takes the share of the pool that moved.
    const { service } = makeService({
      entries: [entry(400_000n, 'e-1')],
      escrows: [{ id: 'e-1', brandId: 'b-1', tdsAmount: 100_000n, creatorAmount: 1_000_000n }],
    });

    const totals = await service.compute(CREATOR, start, end);

    expect(totals.receivedPaise).toBe(400_000n);
    expect(totals.tdsWithheldPaise).toBe(40_000n);
  });

  it('accounts for the whole deduction once an escrow is fully released', async () => {
    const { service } = makeService({
      entries: [entry(600_000n, 'e-1'), entry(400_000n, 'e-1')],
      escrows: [{ id: 'e-1', brandId: 'b-1', tdsAmount: 100_000n, creatorAmount: 1_000_000n }],
    });

    const totals = await service.compute(CREATOR, start, end);
    expect(totals.tdsWithheldPaise).toBe(100_000n);
  });

  it('rounds the deduction DOWN', async () => {
    // Everything on this document errs the same way: a proof must never
    // overstate a credit somebody is going to claim.
    const { service } = makeService({
      entries: [entry(1n, 'e-1')],
      escrows: [{ id: 'e-1', brandId: 'b-1', tdsAmount: 1n, creatorAmount: 3n }],
    });

    const totals = await service.compute(CREATOR, start, end);
    expect(totals.tdsWithheldPaise).toBe(0n);
  });

  it('claims nothing for an escrow with no creator pool to apportion by', async () => {
    // Dividing by it would throw, and inventing a figure would be worse.
    const { service } = makeService({
      entries: [entry(100_000n, 'e-1')],
      escrows: [{ id: 'e-1', brandId: 'b-1', tdsAmount: 5_000n, creatorAmount: 0n }],
    });

    await expect(service.compute(CREATOR, start, end)).resolves.toMatchObject({
      tdsWithheldPaise: 0n,
    });
  });

  it('adds up across escrows deducted at different rates', async () => {
    // 0.1% where a PAN is on file, 5% where it is not — both appear in one
    // quarter for a creator who supplied theirs partway through.
    const { service } = makeService({
      entries: [entry(1_000_000n, 'e-1'), entry(1_000_000n, 'e-2')],
      escrows: [
        { id: 'e-1', brandId: 'b-1', tdsAmount: 50_000n, creatorAmount: 1_000_000n },
        { id: 'e-2', brandId: 'b-2', tdsAmount: 1_000n, creatorAmount: 1_000_000n },
      ],
    });

    const totals = await service.compute(CREATOR, start, end);
    expect(totals.tdsWithheldPaise).toBe(51_000n);
    expect(totals.receivedPaise).toBe(2_000_000n);
  });
});

/**
 * A proof only a customer can check is not a proof.
 *
 * A signed URL works when the document arrives as a link. It does not when a
 * landlord is holding a printed page or a bank has the PDF in a folder — which
 * is the case this document exists for. So the page carries a code a person can
 * type, and anyone can resolve it without an account.
 */
describe('the code printed on the page', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: 'p-1',
    creatorId: CREATOR,
    periodStart: start,
    periodEnd: end,
    dealCount: 2,
    brandCount: 2,
    receivedPaise: 300_000n,
    tdsWithheldPaise: 15_000n,
    signature: '9f2ac4e170bd0000000000000000000000000000000000000000000000000000',
    issuedAt: new Date('2026-07-01T00:00:00.000Z'),
    revokedAt: null,
    creator: { name: 'A Creator', handle: 'creator' },
    ...over,
  });

  it('is the signature, grouped so a person can transcribe it', async () => {
    const { service } = makeService();
    expect((service.constructor as any).codeFrom(row().signature)).toBe('9F2A-C4E1-70BD');
  });

  it('resolves to the figures, so a reader can check the copy in their hand', async () => {
    // Withholding them would only stop somebody checking that their copy was
    // not altered, which is the entire point.
    const { service, prisma } = makeService();
    prisma.earningsProof.findMany.mockResolvedValue([row()]);

    await expect(service.verifyByCode('9F2A-C4E1-70BD')).resolves.toMatchObject({
      valid: true,
      revoked: false,
      issuer: 'Instilify',
      receivedPaise: 300_000n,
      tdsWithheldPaise: 15_000n,
      grossPaise: 315_000n,
    });
  });

  it('does not mind separators or case', async () => {
    const { service, prisma } = makeService();
    prisma.earningsProof.findMany.mockResolvedValue([row()]);
    await expect(service.verifyByCode('9f2ac4e170bd')).resolves.toMatchObject({ valid: true });
  });

  it('says a withdrawn document is withdrawn', async () => {
    const { service, prisma } = makeService();
    prisma.earningsProof.findMany.mockResolvedValue([row({ revokedAt: new Date() })]);
    await expect(service.verifyByCode('9F2A-C4E1-70BD')).resolves.toMatchObject({
      valid: false,
      revoked: true,
    });
  });

  it('REFUSES A CODE THAT MATCHES MORE THAN ONE', async () => {
    // An ambiguous answer about somebody's income is worse than none.
    const { service, prisma } = makeService();
    prisma.earningsProof.findMany.mockResolvedValue([row(), row({ id: 'p-2' })]);
    await expect(service.verifyByCode('9F2A-C4E1-70BD')).rejects.toThrow(NotFoundException);
  });

  it('refuses a code of the wrong shape without going to the database', async () => {
    const { service, prisma } = makeService();
    await expect(service.verifyByCode('nope')).rejects.toThrow(NotFoundException);
    expect(prisma.earningsProof.findMany).not.toHaveBeenCalled();
  });
});
