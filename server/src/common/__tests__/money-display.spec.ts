import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { rupees } from '../money';

/**
 * Money as a person reads it.
 *
 * `fromMinor` returns a bare Number, and eleven notifications interpolated one
 * straight into a sentence: "5700 is now held in escrow". To the reader that is
 * ₹5,700, ₹57 and 5700 paise at once. The receipt page had already solved it
 * and kept the fix as a closure one function deep.
 */
describe('rupees', () => {
  it('groups the Indian way, not the American one', () => {
    // ₹12,50,000 — the lakh break is the whole reason for en-IN here.
    expect(rupees(125_000_000n)).toBe('₹12,50,000');
    expect(rupees(570_000n)).toBe('₹5,700');
  });

  it('carries the symbol even at zero', () => {
    // A refund of nothing is still an amount, and "0 returned" reads as an error.
    expect(rupees(0n)).toBe('₹0');
  });

  it('takes paise as a number as well as a BigInt', () => {
    expect(rupees(570_000)).toBe('₹5,700');
  });
});

/**
 * The guard. Fixing eleven call sites is worth nothing if the twelfth is
 * written tomorrow, so this reads the source rather than the behaviour.
 */
describe('user-facing money', () => {
  function walk(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const full = join(dir, e.name);
      if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(full);
      return e.name.endsWith('.ts') && !e.name.endsWith('.spec.ts') ? [full] : [];
    });
  }

  it('never puts a bare amount into something a person reads', () => {
    const offenders: string[] = [];
    for (const file of walk('src')) {
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          // A notification title, body or email subject, with an amount in it
          // that carries no currency.
          if (!/\b(body|title|subject):/.test(line)) return;
          if (!/\$\{fromMinor\(/.test(line)) return;
          offenders.push(`${file}:${i + 1} ${line.trim().slice(0, 70)}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});
