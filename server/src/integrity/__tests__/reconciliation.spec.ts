import { readFileSync } from 'fs';
import { join } from 'path';

import { INVARIANTS } from '../money-invariants';
import { IntegrityService } from '../integrity.service';

/**
 * The published claim has to be derived from the thing it describes.
 *
 * `GET /reconciliation` says how many invariants were checked and names them.
 * That number is now a public statement about the platform, so it cannot be a
 * constant somebody typed: if a nineteenth rule is added and the registry is
 * not, the endpoint quietly under-claims, and if a rule is deleted it
 * over-claims. Both are the same defect this codebase keeps removing — a
 * sentence that describes an intention rather than the code.
 */
const SERVICE = readFileSync(join(__dirname, '..', 'integrity.service.ts'), 'utf8');

/** Every name the detector can actually attach to a violation. */
function emitted(): Map<string, string> {
  const found = new Map<string, string>();
  for (const m of SERVICE.matchAll(/violation\(\s*'([a-z-]+)',\s*'(CRITICAL|WARNING)'/g)) {
    found.set(m[1], m[2]);
  }
  // Two are built with the arguments on their own lines.
  for (const m of SERVICE.matchAll(/'([a-z-]+)',\s*\n\s*'(CRITICAL|WARNING)',/g)) {
    if (!found.has(m[1])) found.set(m[1], m[2]);
  }
  return found;
}

describe('the invariant registry', () => {
  const real = emitted();

  it('names every rule the detector can report', () => {
    const missing = [...real.keys()].filter((n) => !(n in INVARIANTS));
    expect(missing).toEqual([]);
  });

  it('claims no rule the detector cannot report', () => {
    const invented = Object.keys(INVARIANTS).filter((n) => !real.has(n));
    expect(invented).toEqual([]);
  });

  it('agrees with the detector about how loud each one is', () => {
    const disagreements = [...real.entries()]
      .filter(([n, sev]) => (INVARIANTS as Record<string, string>)[n] !== sev)
      .map(([n, sev]) => `${n}: registry says ${(INVARIANTS as Record<string, string>)[n]}, detector says ${sev}`);
    expect(disagreements).toEqual([]);
  });
});

function makeService(sweep?: unknown) {
  const prisma = { auditLog: { findFirst: jest.fn().mockResolvedValue(sweep ?? null) } };
  return {
    service: new IntegrityService(prisma as never, {} as never, {} as never),
    prisma,
  };
}

describe('what the reconciliation endpoint says', () => {
  const row = (metadata: Record<string, unknown>) => ({
    createdAt: new Date('2026-09-11T20:00:00.000Z'),
    metadata,
  });

  it('does not invent a clean sweep when none has ever run', async () => {
    // Saying so is the honest answer; a fabricated pass is exactly the lie this
    // endpoint exists to make impossible.
    const { service } = makeService(null);
    const out = await service.lastSweep();

    expect(out.checkedAt).toBeNull();
    expect(out.healthy).toBeNull();
    expect(out.balanced).toBeNull();
    expect(out.invariants.checked).toBe(Object.keys(INVARIANTS).length);
  });

  it('reports a night that passed', async () => {
    const { service } = makeService(row({ healthy: true, globalBalanced: true, critical: 0 }));
    await expect(service.lastSweep()).resolves.toMatchObject({
      checkedAt: '2026-09-11T20:00:00.000Z',
      healthy: true,
      balanced: true,
    });
  });

  it('reports a night that did not, just as readily', async () => {
    // A proof you only publish when it flatters you is not a proof.
    const { service } = makeService(row({ healthy: false, globalBalanced: false, critical: 3 }));
    await expect(service.lastSweep()).resolves.toMatchObject({ healthy: false, balanced: false });
  });

  it('NEVER PUBLISHES THE SIZE OF AN IMBALANCE', async () => {
    // How much the books are out by is a fact about somebody's money.
    const { service } = makeService(
      row({ healthy: false, globalBalanced: false, critical: 1, difference: '-450000' }),
    );
    const out = await service.lastSweep();
    expect(JSON.stringify(out)).not.toContain('450000');
  });

  it('reads the last sweep rather than running the check', async () => {
    // Eighteen invariants across every escrow is not something an
    // unauthenticated route should be able to start.
    const { service, prisma } = makeService(row({ healthy: true, globalBalanced: true }));
    await service.lastSweep();
    expect(prisma.auditLog.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { action: 'ops.integrity_swept' } }),
    );
  });
});
