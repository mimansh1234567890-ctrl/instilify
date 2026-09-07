import {
  GST_ON_COMMISSION_BPS,
  TDS_194O_BPS,
  TDS_194O_EXEMPTION_LIMIT,
  TDS_NO_PAN_BPS,
  financialYearLabelUtc,
  financialYearRangeUtc,
  gstComponents,
  quarterLabelUtc,
  splitWithholdings,
  tdsBpsFor,
  type Deductee,
} from '../withholding';

const individual = (over: Partial<Deductee> = {}): Deductee => ({
  hasPan: true,
  isIndividualOrHuf: true,
  grossCreditedThisYear: 0n,
  ...over,
});

describe('the rate a deal attracts', () => {
  it('deducts nothing from a small individual who has given a PAN', () => {
    expect(tdsBpsFor(individual(), 100_000n)).toBe(0);
  });

  it('deducts 5% when no PAN is on file, however small the deal', () => {
    // s.206AA. Not a penalty Instilify chooses: without a PAN the deduction
    // cannot be credited to anyone, and deducting 1% leaves the deductor
    // carrying the difference.
    expect(tdsBpsFor(individual({ hasPan: false }), 1n)).toBe(TDS_NO_PAN_BPS);
  });

  it('ignores the threshold entirely when no PAN is on file', () => {
    // The exemption is conditional on having furnished a PAN, so a creator
    // below the limit without one is still deducted -- at the higher rate.
    const tiny = individual({ hasPan: false, grossCreditedThisYear: 0n });
    expect(tdsBpsFor(tiny, 1_000_00n)).toBe(TDS_NO_PAN_BPS);
  });

  it('deducts from a company on the first rupee', () => {
    expect(tdsBpsFor(individual({ isIndividualOrHuf: false }), 100n)).toBe(TDS_194O_BPS);
  });

  it('deducts on the deal that crosses the threshold, not the one after it', () => {
    /**
     * The limit is a point past which the creator is deducted, not an
     * allowance each deal is measured against. Testing year-to-date alone
     * would let the crossing deal through untouched and start deducting on
     * the next one -- so the largest deal of the year escapes.
     */
    const justUnder = individual({ grossCreditedThisYear: TDS_194O_EXEMPTION_LIMIT - 1_000n });
    expect(tdsBpsFor(justUnder, 999n)).toBe(0);
    expect(tdsBpsFor(justUnder, 1_001n)).toBe(TDS_194O_BPS);
  });

  it('treats the threshold as inclusive', () => {
    const exact = individual({ grossCreditedThisYear: 0n });
    expect(tdsBpsFor(exact, TDS_194O_EXEMPTION_LIMIT)).toBe(0);
    expect(tdsBpsFor(exact, TDS_194O_EXEMPTION_LIMIT + 1n)).toBe(TDS_194O_BPS);
  });
});

describe('splitting a funded amount', () => {
  const registered = { feeBps: 500, gstBps: GST_ON_COMMISSION_BPS, tdsBps: TDS_194O_BPS };
  const unregistered = { feeBps: 500, gstBps: 0, tdsBps: 0 };

  it('behaves exactly as the old fee-only split when the platform is unregistered', () => {
    // The safety property of the whole change: a deployment with no GSTIN and
    // no TAN produces the split it produced before any of this existed.
    const split = splitWithholdings(10_000n, unregistered);
    expect(split).toEqual({
      platformFee: 500n,
      gstOnFee: 0n,
      tds: 0n,
      creatorAmount: 9_500n,
    });
  });

  it('computes TDS on the gross, not on what the creator takes home', () => {
    // The section taxes the sale. Computing it on `creatorAmount` under-deducts
    // on every deal, which is the most natural mistake available here.
    const split = splitWithholdings(100_000n, registered);
    expect(split.tds).toBe(100n); // 0.1% of 100,000 -- not of 94,100
  });

  it('charges GST on the commission and not on the deal', () => {
    const split = splitWithholdings(100_000n, registered);
    expect(split.platformFee).toBe(5_000n);
    expect(split.gstOnFee).toBe(900n); // 18% of 5,000
  });

  it('always sums back to the funded amount', () => {
    /**
     * This is what keeps ESCROW_HELD emptying to zero. Awkward numbers on
     * purpose: every component floors independently, so the remainders have to
     * land somewhere and `creatorAmount` is that somewhere by construction.
     */
    for (const gross of [1n, 7n, 99n, 333n, 9_999n, 100_001n, 123_457n, 999_999_999n]) {
      for (const rates of [registered, unregistered, { feeBps: 1_000, gstBps: 1_800, tdsBps: 2_000 }]) {
        const s = splitWithholdings(gross, rates);
        expect(s.platformFee + s.gstOnFee + s.tds + s.creatorAmount).toBe(gross);
      }
    }
  });

  it('rounds every deduction down, so the remainder stays with the creator', () => {
    // 1% of 199 paise is 1.99. The creator keeps the 0.99.
    const split = splitWithholdings(199n, { feeBps: 0, gstBps: 0, tdsBps: 100 });
    expect(split.tds).toBe(1n);
    expect(split.creatorAmount).toBe(198n);
  });

  it('handles a zero amount without dividing by anything', () => {
    expect(splitWithholdings(0n, registered)).toEqual({
      platformFee: 0n,
      gstOnFee: 0n,
      tds: 0n,
      creatorAmount: 0n,
    });
  });

  it('refuses a negative amount', () => {
    expect(() => splitWithholdings(-1n, registered)).toThrow(/negative/i);
  });

  it('refuses rates that would leave the creator owing money', () => {
    // Unreachable at any sane configuration, and the last place the arithmetic
    // is still recoverable: failing here refuses a funding, failing later is a
    // negative balance in a ledger.
    expect(() => splitWithholdings(100n, { feeBps: 9_000, gstBps: 10_000, tdsBps: 2_000 })).toThrow(
      /exceed/i,
    );
  });
});

describe('which government the GST belongs to', () => {
  it('splits within the platform state, half each', () => {
    expect(gstComponents(900n, '29', '29')).toEqual({ cgst: 450n, sgst: 450n, igst: 0n });
  });

  it('gives the odd paisa to CGST so the halves still sum', () => {
    const c = gstComponents(901n, '29', '29');
    expect(c.cgst + c.sgst).toBe(901n);
    expect(c.cgst).toBe(451n);
  });

  it('is a single integrated tax across a state line', () => {
    expect(gstComponents(900n, '29', '27')).toEqual({ cgst: 0n, sgst: 0n, igst: 900n });
  });

  it('treats an unknown counterparty state as inter-state', () => {
    // Guessing "same state" would be the wrong way to be wrong: it splits a
    // liability across two returns that never claimed it.
    expect(gstComponents(900n, '29', null).igst).toBe(900n);
    expect(gstComponents(900n, '29', '').igst).toBe(900n);
  });
});

describe('the Indian financial year, from UTC timestamps', () => {
  it('starts on 1 April IST, not 1 April UTC', () => {
    /**
     * Every timestamp in the database is UTC and the year boundary is Indian,
     * so 1 April 00:00 IST is 31 March 18:30 UTC. Five and a half hours of
     * deals sit between those two instants, on the two days an accountant
     * looks at hardest.
     */
    const justBefore = new Date('2026-03-31T18:29:59Z');
    const justAfter = new Date('2026-03-31T18:30:00Z');
    expect(financialYearLabelUtc(justBefore)).toBe('2025-26');
    expect(financialYearLabelUtc(justAfter)).toBe('2026-27');
  });

  it('puts January into the year that began the previous April', () => {
    expect(financialYearLabelUtc(new Date('2027-01-15T00:00:00Z'))).toBe('2026-27');
  });

  it('numbers quarters from April, not from January', () => {
    // Calendar quarters are off by one from these, which is how a whole
    // quarter of deductions gets filed against the wrong return.
    expect(quarterLabelUtc(new Date('2026-04-02T00:00:00Z'))).toBe('Q1');
    expect(quarterLabelUtc(new Date('2026-08-02T00:00:00Z'))).toBe('Q2');
    expect(quarterLabelUtc(new Date('2026-11-02T00:00:00Z'))).toBe('Q3');
    expect(quarterLabelUtc(new Date('2027-02-02T00:00:00Z'))).toBe('Q4');
  });

  it('returns a half-open range, so a boundary instant belongs to one year', () => {
    const { start, end } = financialYearRangeUtc(new Date('2026-09-04T00:00:00Z'));
    expect(start.toISOString()).toBe('2026-03-31T18:30:00.000Z');
    expect(end.toISOString()).toBe('2027-03-31T18:30:00.000Z');

    // The instant that ends one year opens the next, and is counted once.
    expect(financialYearRangeUtc(end).start.getTime()).toBe(end.getTime());
  });
});
