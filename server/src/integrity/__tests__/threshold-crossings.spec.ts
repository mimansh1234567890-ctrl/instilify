import { IntegrityService } from '../integrity.service';
import { TDS_194O_EXEMPTION_LIMIT } from '../../tax/withholding';

/**
 * The under-deduction nothing else would notice.
 *
 * The s.194-O rate is chosen when a deal is funded, against the creator's gross
 * for the year *so far* — and "so far" counts only escrows a webhook has
 * already confirmed. Six deals funded in the same few minutes therefore price
 * against a year-to-date of zero and confirm to ₹6,00,000 with nothing
 * deducted from any of them.
 *
 * Whether the pricing rule should change is a question for an accountant. That
 * an under-deduction is Instilify's liability with interest is not, and until
 * this check existed nothing anywhere would have said one had happened.
 */

function makeService(rows: { creatorId: string; amount: bigint; tds: bigint }[], tan: string | null = 'BLRI12345F') {
  const prisma = {
    escrow: {
      groupBy: jest.fn().mockResolvedValue(
        rows.map((r) => ({ creatorId: r.creatorId, _sum: { amount: r.amount, tdsAmount: r.tds } })),
      ),
    },
  };
  const withholding = { tan: () => tan };
  const service = new IntegrityService(
    prisma as never,
    {} as never,
    withholding as never,
  );
  // The check is private because it is one of ten that `check()` composes;
  // reaching it directly is what lets it be tested without a database.
  return {
    run: () => (service as unknown as { thresholdCrossings(): Promise<unknown[]> }).thresholdCrossings(),
    prisma,
  };
}

const OVER = TDS_194O_EXEMPTION_LIMIT + 100_000_00n; // ₹6,00,000

describe('creators whose year crossed the threshold', () => {
  it('says nothing where the company cannot deposit a deduction anyway', async () => {
    // No TAN means no deductions are being made at all, by design. Reporting a
    // shortfall against a rule that is switched off would be noise on every run.
    const { run, prisma } = makeService([{ creatorId: 'c1', amount: OVER, tds: 0n }], null);
    expect(await run()).toEqual([]);
    expect(prisma.escrow.groupBy).not.toHaveBeenCalled();
  });

  it('ignores a creator still under the limit', async () => {
    const under = TDS_194O_EXEMPTION_LIMIT - 1n;
    const { run } = makeService([{ creatorId: 'c1', amount: under, tds: 0n }]);
    expect(await run()).toEqual([]);
  });

  it('treats the limit itself as still exempt', async () => {
    // Inclusive, matching `tdsBpsFor`: the threshold is a point past which a
    // creator is deducted, and landing exactly on it is not past it.
    const { run } = makeService([{ creatorId: 'c1', amount: TDS_194O_EXEMPTION_LIMIT, tds: 0n }]);
    expect(await run()).toEqual([]);
  });

  it('reports the shortfall on a creator deducted for none of their year', async () => {
    const { run } = makeService([{ creatorId: 'c1', amount: OVER, tds: 0n }]);
    const [v] = (await run()) as { invariant: string; severity: string; resourceId: string; expected: string; actual: string }[];

    expect(v.invariant).toBe('tds-under-threshold');
    // A WARNING: no money is missing from the ledger and nothing is stranded.
    // It is a debt to the department that the books do not yet show.
    expect(v.severity).toBe('WARNING');
    expect(v.resourceId).toBe('c1');
    expect(v.expected).toBe('60000'); // 0.1% of ₹6,00,000, in paise
    expect(v.actual).toBe('0');
  });

  it('reports the remainder when only the crossing deal was deducted', async () => {
    // The sequential case: five ₹1,00,000 deals passed untouched and the sixth
    // was deducted at 0.1%, so ₹100 was withheld against a full-year ₹600.
    const { run } = makeService([{ creatorId: 'c1', amount: OVER, tds: 10_000n }]);
    const [v] = (await run()) as { actual: string; expected: string; detail: string }[];
    expect(v.actual).toBe('10000');
    expect(v.expected).toBe('60000');
    expect(v.detail).toContain('not repriced');
    /**
     * Formatted, not interpolated raw.
     *
     * The first run of this check against real data printed "credited 650000
     * ... past the 500000 threshold", which is ₹6,50,000, ₹6,500 and 650000
     * paise all at once as far as the reader can tell. `rupees()` exists
     * because eleven user-facing messages had already made exactly that
     * mistake; an operator alert is no less a message someone has to read.
     */
    expect(v.detail).toContain('₹6,00,000');
    expect(v.detail).toContain('₹5,00,000');
  });

  it('says nothing once the whole year has been deducted', async () => {
    const { run } = makeService([{ creatorId: 'c1', amount: OVER, tds: 60_000n }]);
    expect(await run()).toEqual([]);
  });

  it('says nothing when more was withheld than the simple reading expects', async () => {
    // A creator with no PAN is deducted at 5% from the first rupee, so they are
    // over the standard-rate figure and are not a shortfall.
    const { run } = makeService([{ creatorId: 'c1', amount: OVER, tds: 3_000_000n }]);
    expect(await run()).toEqual([]);
  });

  it('reports each creator separately', async () => {
    const { run } = makeService([
      { creatorId: 'c1', amount: OVER, tds: 0n },
      { creatorId: 'c2', amount: OVER, tds: 60_000n },
      { creatorId: 'c3', amount: OVER, tds: 10_000n },
    ]);
    const ids = ((await run()) as { resourceId: string }[]).map((v) => v.resourceId);
    expect(ids).toEqual(['c1', 'c3']);
  });
});
