import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import { IntegrityService } from './integrity.service';

/**
 * Whether the books balance, said out loud.
 *
 * ── Why this is public ─────────────────────────────────────────────────
 *
 * The product's whole claim is that money held here is safe. Every marketplace
 * makes that claim; almost none of them can be checked. This one can: there is
 * a double-entry ledger under every rupee and eighteen invariants over it, and
 * since the nightly sweep landed they are actually run.
 *
 * So the result is published. No account, no token — a brand deciding whether
 * to put ₹2,00,000 into escrow should not have to sign up to find out whether
 * the last reconciliation passed.
 *
 * ── What it deliberately does not say ──────────────────────────────────
 *
 * Not the size of an imbalance: `difference` is a fact about somebody's money.
 * Not which escrow, wallet or account is involved — the violations carry those
 * and they stay in the operations console. What goes out is a time, two
 * booleans and the names of the rules, all properties of the system rather
 * than of any person.
 *
 * And `healthy: false` goes out exactly as readily as `true`. A proof you only
 * publish when it flatters you is not a proof, and the first time this shows a
 * failure is the moment it earns anything.
 */
@ApiTags('trust')
@Controller()
export class ReconciliationController {
  constructor(private integrity: IntegrityService) {}

  @Get('reconciliation')
  @ApiOperation({
    summary: 'Whether the ledger last reconciled, and against what rules',
    description:
      'Reads the last nightly sweep. Never runs the check: eighteen invariants across every escrow is not something an unauthenticated route should be able to start.',
  })
  async latest() {
    return this.integrity.lastSweep();
  }
}
