import { fromMinor, toMinor, money, moneyShort } from '../money';

/**
 * One conversion between paise and rupees, in one place.
 *
 * Every amount on the wire is BigInt paise: escrow, invoices, deals,
 * contracts, milestones, transactions, campaign budgets. A screen that hands
 * one of those straight to `money()` prints it a hundred times too large, and
 * it has happened twice — `milestones.tsx` parsed `m.amount` as rupees, and
 * `analytics.tsx` passed `dash.spend` (which the server builds with
 * `absMinor`) to money() untouched, turning ₹1,800 of spend into ₹1,80,000.
 *
 * Neither was a rounding error a reader would spot: both produced a
 * plausible, wrong, larger number.
 */

const fs = jest.requireActual<{
  readFileSync(p: string, encoding: string): string;
  readdirSync(p: string, o: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
}>('fs');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = `${dir}/${e.name}`;
    if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(full);
    return /\.tsx?$/.test(e.name) ? [full] : [];
  });
}

describe('minor units', () => {
  it('round-trips at the magnitudes this product handles', () => {
    for (const rupees of [1, 10, 100, 1_000, 100_000, 10_000_000]) {
      expect(fromMinor(toMinor(rupees))).toBe(rupees);
    }
  });

  it('keeps paise, and does not silently floor them', () => {
    expect(fromMinor(150)).toBe(1.5);
    expect(toMinor(1.5)).toBe(150);
    // A half paisa cannot exist; rounding is the only honest option.
    expect(toMinor(0.005)).toBe(1);
  });

  it('formats what it is given, in rupees', () => {
    expect(money(1500)).toContain('1,500');
    expect(moneyShort(150_000)).toBe('₹1.5L');
    expect(moneyShort(15_000_000)).toBe('₹1.5Cr');
  });

  it('survives what an API can actually send', () => {
    expect(fromMinor(Number(undefined))).toBe(0);
    expect(fromMinor(Number(null))).toBe(0);
    expect(fromMinor(Number('150'))).toBe(1.5);
    expect(moneyShort(0)).toBe('₹0');
  });

  it('is the only place that hand-rolls a conversion by 100', () => {
    /*
     * Screens legitimately use `* 100` for percentages and `/ 100` for score
     * ratios, so this looks for the conversion in the company of a money
     * word. It catches a WRONG conversion — `amount * 100` written out
     * instead of toMinor — and by construction cannot catch a MISSING one,
     * which is what the next test is for.
     */
    const suspects: string[] = [];
    for (const file of [...walk('app'), ...walk('components')]) {
      const src = fs
        .readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/[^\n]*/g, '$1');

      src.split('\n').forEach((line, i) => {
        if (!/[\/*]\s*100\b/.test(line)) return;
        if (!/paise|amount|value|total|budget|balance|earned|spend|price|fee|rupee/i.test(line)) return;
        // A percentage is not a unit conversion.
        if (/probability|taxRate|percent|pct|rate\s*\/\s*100/i.test(line)) return;
        if (/\)\s*\*\s*100|\/\s*\w*[Tt]otal\b|length\s*\)\s*\*\s*100/.test(line)) return;
        suspects.push(`${file}:${i + 1} ${line.trim().slice(0, 80)}`);
      });
    }
    expect(suspects).toEqual([]);
  });

  /**
   * Fields the server sends in paise. Taken from the Prisma schema, where each
   * is BigInt, plus the derived ones the services build with `absMinor`.
   */
  const MINOR_FIELDS = [
    'amount', 'totalAmount', 'netAmount', 'grossPaise', 'creatorAmount',
    'releasedAmount', 'platformFee', 'subtotal', 'taxAmount', 'budgetTotal',
    'budgetRangeMin', 'budgetRangeMax', 'ratePerPost', 'totalEarned',
    'heldInEscrow', 'upcomingObligations', 'totalSpent', 'platformFees',
    'spend', 'earned', 'lifetimeEarnings', 'totalIncome', 'taxCollected',
    'totalPaid',
  ];

  it('never formats a paise field without converting it', () => {
    /*
     * The bug this exists for has no `100` in it at all. `money(dash.spend)`
     * looks correct, typechecks, and prints ₹1,800 of spend as ₹1,80,000
     * because `spend` is minor units. Same shape as milestones parsing
     * `m.amount` as rupees.
     */
    const suspects: string[] = [];
    for (const file of [...walk('app'), ...walk('components')]) {
      const src = fs
        .readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/[^\n]*/g, '$1');

      const call = /\b(?:money|moneyShort)\(\s*([^);]{0,80})\)/g;
      let m: RegExpExecArray | null;
      while ((m = call.exec(src)) !== null) {
        const arg = m[1];
        if (/fromMinor|rupees\(/.test(arg)) continue;

        // `obj.field` where field is a known minor-unit name.
        const hit = MINOR_FIELDS.find((f) => new RegExp(`\\.${f}\\b`).test(arg));
        if (!hit) continue;

        /*
         * Several screens normalise on the way in — `amount:
         * fromMinor(Number(c.totalAmount))` — and then format the local by the
         * same name. That is converted, once, in the right place.
         */
        if (new RegExp(`${hit}:\\s*[^,\\n]*fromMinor`).test(src)) continue;

        suspects.push(`${file}:${src.slice(0, m.index).split('\n').length} ${m[0].slice(0, 70)}`);
      }
    }
    expect(suspects).toEqual([]);
  });
});

describe('percentFromBps', () => {
  /**
   * A rate is not an amount. This exists because writing `bps / 100` inline
   * reads exactly like the rupee/paise conversion above and the guard in this
   * file flags it as one — correctly, since it cannot tell them apart.
   */
  const { percentFromBps } = require('../money') as typeof import('../money');

  it.each([
    [500, '5%'],
    [0, '0%'],
    [1000, '10%'],
    [250, '2.50%'],
    [3000, '30%'],
    [1, '0.01%'],
  ])('reads %d basis points as %s', (bps, expected) => {
    expect(percentFromBps(bps)).toBe(expected);
  });

  it('does not invent a rate it was not given', () => {
    expect(percentFromBps(NaN)).toBe('—');
    expect(percentFromBps(Infinity)).toBe('—');
  });
});
