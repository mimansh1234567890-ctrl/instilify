import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * No delete may reach a record of money that moved.
 *
 * A row is only destroyed by a parent's delete if its *own* relation says
 * `onDelete: Cascade` — a cascade stops the moment it meets a restrict. So the
 * property is checkable one model at a time: a financial table must not declare
 * a cascading relation, whatever happens above it.
 *
 * `CommissionAccrual` was the single exception. It linked to `Conversion` and
 * `Campaign` with `Cascade`, and `Conversion` links to `PromoCode` and
 * `TrackingLink` the same way — so a hard delete of a promo code would have
 * taken RELEASED accruals with it, which are records of commission that reached
 * a creator through an escrow. Nothing hard-deletes those today, which is why it
 * was latent rather than a loss, and why it is worth pinning before something
 * adds the delete.
 */
const SCHEMA = readFileSync(join(__dirname, '..', '..', '..', 'prisma', 'schema.prisma'), 'utf8');

/** Tables whose rows say money moved, or say who moved it. */
const FINANCIAL = [
  'LedgerEntry',
  'LedgerPosting',
  'LedgerAccount',
  'Transaction',
  'Escrow',
  'Refund',
  'Withdrawal',
  'TdsRecord',
  'CommissionAccrual',
  'AuditLog',
];

function modelBody(name: string): string {
  const start = SCHEMA.indexOf(`model ${name} {`);
  if (start < 0) throw new Error(`${name} is not in the schema — rename it here too`);
  return SCHEMA.slice(start, SCHEMA.indexOf('\n}', start));
}

describe('records of money that moved', () => {
  it.each(FINANCIAL)('%s cannot be destroyed by deleting something else', (model) => {
    const cascading = modelBody(model)
      .split('\n')
      .filter((line) => !line.trim().startsWith('///'))
      .filter((line) => /onDelete:\s*Cascade/.test(line));

    expect(cascading).toEqual([]);
  });

  it('names every table it means to protect', () => {
    // A financial table renamed or added without being listed here would pass
    // this file by saying nothing, which is the failure mode of a list.
    for (const model of FINANCIAL) {
      expect(() => modelBody(model)).not.toThrow();
    }
    expect(FINANCIAL.length).toBeGreaterThanOrEqual(10);
  });
});
