import { Injectable } from '@nestjs/common';
import { LedgerAccountType, LedgerDirection, RefundStatus, TransactionStatus } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import {
  MUST_BE_EMPTY,
  NON_NEGATIVE_ACCOUNTS,
  expectedHeld,
  violation,
  type Violation,
} from './money-invariants';

/**
 * Does the money say what the domain says?
 *
 * Six independent questions, each answerable from rows the application already
 * writes. None of them mutates anything: a detector that repairs is a detector
 * nobody can trust, because a green result then means "no problem *now*" rather
 * than "no problem happened".
 *
 * Read `money-invariants.ts` first — it explains why the existing
 * `reconcile()` cannot answer any of these.
 */
@Injectable()
export class IntegrityService {
  constructor(
    private prisma: PrismaService,
    private ledger: LedgerService,
  ) {}

  /**
   * Everything, in one pass.
   *
   * Deliberately not parallelised across invariants: this runs against a live
   * database and being slow and gentle is better than being fast and adding
   * load to the thing an operator is already worried about.
   */
  async check(): Promise<{
    healthy: boolean;
    checkedAt: string;
    global: { balanced: boolean; difference: string };
    counts: { critical: number; warning: number };
    violations: Violation[];
  }> {
    const global = await this.ledger.reconcile();

    const violations: Violation[] = [
      ...(await this.accountsNonNegative()),
      ...(await this.escrowHeldMatches()),
      ...(await this.terminalEscrowsEmpty()),
      ...(await this.walletCacheMatchesLedger()),
      ...(await this.withdrawalReservations()),
      ...(await this.platformFees()),
    ];

    /**
     * The global check is folded in rather than replaced.
     *
     * It answers a narrow question — did anything write entries outside
     * `post()` — and that question is still worth asking. It is simply not the
     * only one, which is what this class exists to fix.
     */
    if (!global.balanced) {
      violations.unshift(
        violation(
          'global-double-entry',
          'CRITICAL',
          'ledger',
          'all',
          0n,
          global.difference,
          'The sum of every entry is not zero, which means something wrote to LedgerEntry outside LedgerService.post().',
        ),
      );
    }

    const critical = violations.filter((v) => v.severity === 'CRITICAL').length;
    return {
      healthy: violations.length === 0,
      checkedAt: new Date().toISOString(),
      global: { balanced: global.balanced, difference: global.difference.toString() },
      counts: { critical, warning: violations.length - critical },
      violations,
    };
  }

  // ── A. No account may be negative ────────────────────────────────────

  /**
   * A negative balance is money the platform does not have.
   *
   * `postIfSufficient` guards the one path that checks a balance before
   * spending it — payouts. Nothing guards the others, so a refund larger than
   * what is held, or a release against an escrow that was never funded, drives
   * an account below zero and the global reconciliation still reports balanced.
   */
  private async accountsNonNegative(): Promise<Violation[]> {
    const balances = await this.balancesByAccount();
    const accounts = await this.prisma.ledgerAccount.findMany({
      where: { type: { in: NON_NEGATIVE_ACCOUNTS } },
      select: { id: true, type: true, userId: true, currency: true },
    });

    return accounts
      .map((a) => ({ a, balance: balances.get(a.id) ?? 0n }))
      .filter(({ balance }) => balance < 0n)
      .map(({ a, balance }) =>
        violation(
          'account-non-negative',
          'CRITICAL',
          'ledger_account',
          a.id,
          0n,
          balance,
          `${a.type}${a.userId ? ` for user ${a.userId}` : ''} in ${a.currency} is negative. More has been paid out of it than ever went in.`,
        ),
      );
  }

  // ── B. ESCROW_HELD must match what each escrow says is left ──────────

  /**
   * Two independent answers to "how much is still held", compared.
   *
   * The escrow's own columns say `amount − releasedAmount − settled refunds`.
   * The ledger says the net of every ESCROW_HELD entry attributable to it. They
   * are written by different code at different times, so agreement is evidence
   * and disagreement is a real defect — money attributed to the wrong escrow,
   * a release that moved the column but not the ledger, or the reverse.
   *
   * Refunds reach an escrow through the `Refund` row rather than the posting
   * reference, which is exactly why that row had to exist: before it, a refund
   * posting carried a provider reference and could not be attributed to any
   * escrow at all, so this invariant was not computable.
   */
  private async escrowHeldMatches(): Promise<Violation[]> {
    const escrows = await this.prisma.escrow.findMany({
      select: {
        id: true,
        status: true,
        amount: true,
        creatorAmount: true,
        platformFee: true,
        releasedAmount: true,
      },
    });
    if (escrows.length === 0) return [];

    const held = await this.escrowHeldByEscrow();
    const refunded = await this.settledRefundsByEscrow();
    const out: Violation[] = [];

    for (const escrow of escrows) {
      const actual = held.get(escrow.id) ?? 0n;
      /**
       * The fee is not subtracted here, and that is on purpose.
       *
       * `releaseEscrow` takes the whole `platformFee` out of ESCROW_HELD when
       * the last milestone pays, and cancellation takes a pro-rata share. So
       * `amount − releasedAmount` overstates what is left by exactly the fee
       * already taken — which is read from the ledger rather than recomputed,
       * because re-deriving `splitOnCancellation` here would create the second
       * source of truth this whole file exists to catch.
       */
      const feeTaken = await this.feeTakenFor(escrow.id);
      const expected = expectedHeld(escrow, refunded.get(escrow.id) ?? 0n) - feeTaken;

      if (expected !== actual) {
        out.push(
          violation(
            'escrow-held-attribution',
            'CRITICAL',
            'escrow',
            escrow.id,
            expected,
            actual,
            `Escrow is ${escrow.status}. Its columns imply ${expected} still held; the ledger has ${actual} attributed to it.`,
          ),
        );
      }
    }
    return out;
  }

  // ── C. A settled escrow must hold nothing ────────────────────────────

  /**
   * Terminal and non-empty is the definition of stranded money.
   *
   * RELEASED and REFUNDED are final — no path exists that moves money on them
   * again, so anything left is unreachable by construction. CANCELLED is
   * checked differently: it legitimately holds the brand's money until the
   * provider confirms the refund, so what matters there is whether a refund
   * exists and is progressing.
   */
  private async terminalEscrowsEmpty(): Promise<Violation[]> {
    const escrows = await this.prisma.escrow.findMany({
      where: { status: { in: MUST_BE_EMPTY as never[] } },
      select: { id: true, status: true },
    });
    const held = await this.escrowHeldByEscrow();
    const out: Violation[] = [];

    for (const escrow of escrows) {
      const actual = held.get(escrow.id) ?? 0n;
      if (actual !== 0n) {
        out.push(
          violation(
            'terminal-escrow-empty',
            'CRITICAL',
            'escrow',
            escrow.id,
            0n,
            actual,
            `Escrow is ${escrow.status} but ${actual} is still held against it. No path can move it.`,
          ),
        );
      }
    }

    /**
     * A cancelled deal with money still held and no refund to explain it.
     *
     * This is the shape the cancellation rollback used to produce: the escrow
     * was put back to FUNDED while a refund was in flight, or the refund was
     * never recorded at all. Either way the money sits with nothing owning it.
     */
    const cancelled = await this.prisma.escrow.findMany({
      where: { status: 'CANCELLED' },
      select: { id: true, refunds: { select: { id: true, status: true } } },
    });
    for (const escrow of cancelled) {
      const actual = held.get(escrow.id) ?? 0n;
      if (actual === 0n) continue;
      const live = escrow.refunds.filter((r) => r.status !== RefundStatus.FAILED);
      if (live.length === 0) {
        out.push(
          violation(
            'cancelled-escrow-has-refund',
            'CRITICAL',
            'escrow',
            escrow.id,
            0n,
            actual,
            `Escrow is CANCELLED holding ${actual}, and no refund exists to return it.`,
          ),
        );
      }
    }
    return out;
  }

  // ── D. The wallet cache must match the ledger it caches ──────────────

  /**
   * `wallet.balance` is a cache and the ledger is authoritative — but four
   * different places increment it, three of them outside the ledger's own
   * transaction. Drift here is silent: `getBalance` returns the ledger figure,
   * so a creator sees the right number while every other reader of the column
   * sees a wrong one.
   *
   * Reported as a WARNING rather than CRITICAL: no money is lost or created by
   * drift, and treating it as critical would mask the invariants that mean it.
   */
  private async walletCacheMatchesLedger(): Promise<Violation[]> {
    const wallets = await this.prisma.wallet.findMany({
      select: { id: true, userId: true, balance: true },
    });
    const out: Violation[] = [];

    for (const wallet of wallets) {
      const ledgerBalance = await this.ledger.availableBalance(wallet.userId);
      if (ledgerBalance !== wallet.balance) {
        out.push(
          violation(
            'wallet-cache-drift',
            'WARNING',
            'wallet',
            wallet.id,
            ledgerBalance,
            wallet.balance,
            `Cached balance for user ${wallet.userId} disagrees with the ledger by ${wallet.balance - ledgerBalance}.`,
          ),
        );
      }
    }
    return out;
  }

  // ── E. Every payout reservation must have its matching effect ────────

  /**
   * A payout debits the creator before the provider is called. That debit is a
   * reservation, and every terminal outcome has to dispose of it exactly once:
   * a settled payout keeps it, a failed or reversed one gives it back.
   *
   * The failure this catches is the one that cost the most to find: a transfer
   * the provider accepted and then failed asynchronously left the reservation
   * in place and nothing to explain it.
   */
  private async withdrawalReservations(): Promise<Violation[]> {
    const withdrawals = await this.prisma.withdrawal.findMany({
      select: { id: true, userId: true, amount: true, status: true },
    });
    if (withdrawals.length === 0) return [];

    const postings = await this.prisma.ledgerPosting.findMany({
      where: { refType: 'withdrawal', refId: { in: withdrawals.map((w) => w.id) } },
      select: { idempotencyKey: true, refId: true, entries: { select: { direction: true, amount: true } } },
    });

    const reserved = new Map<string, bigint>();
    const returned = new Map<string, bigint>();
    for (const p of postings) {
      const amount = p.entries[0]?.amount ?? 0n;
      /**
       * Two reversal keys, both of which give the reservation back.
       *
       * `withdrawal-reversal:` is a payout that failed before it settled.
       * `withdrawal-settled-reversal:` is one the bank returned afterwards.
       * They are deliberately distinct keys — a shared one would let either
       * swallow the other — and both count as the money coming back.
       */
      const isReversal =
        p.idempotencyKey.startsWith('withdrawal-reversal') ||
        p.idempotencyKey.startsWith('withdrawal-settled-reversal');
      const bucket = isReversal ? returned : reserved;
      bucket.set(p.refId!, (bucket.get(p.refId!) ?? 0n) + amount);
    }

    const out: Violation[] = [];
    for (const w of withdrawals) {
      const held = reserved.get(w.id) ?? 0n;
      const back = returned.get(w.id) ?? 0n;

      // A row that never got past the balance check posts nothing at all.
      if (held === 0n && w.status === TransactionStatus.FAILED) continue;

      if (held !== w.amount) {
        out.push(
          violation(
            'withdrawal-reservation',
            'CRITICAL',
            'withdrawal',
            w.id,
            w.amount,
            held,
            `Withdrawal is ${w.status} for ${w.amount} but the ledger reserved ${held}.`,
          ),
        );
        continue;
      }

      const shouldBeReturned =
        w.status === TransactionStatus.FAILED || w.status === TransactionStatus.REVERSED;
      const expectedBack = shouldBeReturned ? w.amount : 0n;
      if (back !== expectedBack) {
        out.push(
          violation(
            'withdrawal-reservation-release',
            'CRITICAL',
            'withdrawal',
            w.id,
            expectedBack,
            back,
            w.status === TransactionStatus.COMPLETED
              ? `A settled payout returned ${back} to the creator; a settled payout returns nothing.`
              : `Withdrawal is ${w.status} but ${back} of ${w.amount} was returned to the creator.`,
          ),
        );
      }
    }
    return out;
  }

  // ── F. Platform fees ─────────────────────────────────────────────────

  /**
   * A fee is earned on money that actually moved, once.
   *
   * Two failures are possible and neither is visible to the global check: the
   * same escrow's fee posted twice under two different keys, and a fee taken on
   * an escrow where nothing was ever released. The second is the one that
   * matters commercially — it is the platform charging for work it did not
   * broker.
   */
  private async platformFees(): Promise<Violation[]> {
    const feeAccount = await this.prisma.ledgerAccount.findFirst({
      where: { type: LedgerAccountType.PLATFORM_FEE, userId: null },
      select: { id: true },
    });
    if (!feeAccount) return [];

    const entries = await this.prisma.ledgerEntry.findMany({
      where: { accountId: feeAccount.id },
      select: {
        direction: true,
        amount: true,
        posting: { select: { refType: true, refId: true, idempotencyKey: true } },
      },
    });

    const byEscrow = new Map<string, bigint>();
    for (const e of entries) {
      if (e.posting.refType !== 'escrow' || !e.posting.refId) continue;
      const delta = e.direction === LedgerDirection.CREDIT ? e.amount : -e.amount;
      byEscrow.set(e.posting.refId, (byEscrow.get(e.posting.refId) ?? 0n) + delta);
    }
    if (byEscrow.size === 0) return [];

    const escrows = await this.prisma.escrow.findMany({
      where: { id: { in: [...byEscrow.keys()] } },
      select: { id: true, status: true, platformFee: true, releasedAmount: true },
    });

    const out: Violation[] = [];
    for (const escrow of escrows) {
      const taken = byEscrow.get(escrow.id) ?? 0n;

      if (taken < 0n) {
        out.push(
          violation('platform-fee-negative', 'CRITICAL', 'escrow', escrow.id, 0n, taken,
            'Platform fee on this escrow is negative.'),
        );
        continue;
      }
      if (taken > escrow.platformFee) {
        out.push(
          violation('platform-fee-overcharged', 'CRITICAL', 'escrow', escrow.id, escrow.platformFee, taken,
            `More fee was taken than this escrow ever withheld — most likely posted twice under different keys.`),
        );
        continue;
      }
      if (taken > 0n && escrow.releasedAmount === 0n) {
        out.push(
          violation('platform-fee-unearned', 'CRITICAL', 'escrow', escrow.id, 0n, taken,
            'A fee was earned on an escrow where nothing was ever released to the creator.'),
        );
        continue;
      }
      if (escrow.status === 'RELEASED' && taken !== escrow.platformFee) {
        out.push(
          violation('platform-fee-missing', 'CRITICAL', 'escrow', escrow.id, escrow.platformFee, taken,
            'This escrow is fully released but its platform fee was never taken out of ESCROW_HELD.'),
        );
      }
    }
    return out;
  }

  // ── shared reads ─────────────────────────────────────────────────────

  private async balancesByAccount(): Promise<Map<string, bigint>> {
    const rows = await this.prisma.ledgerEntry.groupBy({
      by: ['accountId', 'direction'],
      _sum: { amount: true },
    });
    const balances = new Map<string, bigint>();
    for (const row of rows) {
      const amount = row._sum.amount ?? 0n;
      const current = balances.get(row.accountId) ?? 0n;
      balances.set(row.accountId, current + (row.direction === LedgerDirection.CREDIT ? amount : -amount));
    }
    return balances;
  }

  /** Net ESCROW_HELD attributable to each escrow, from postings and refunds. */
  private async escrowHeldByEscrow(): Promise<Map<string, bigint>> {
    const entries = await this.prisma.ledgerEntry.findMany({
      where: { account: { type: LedgerAccountType.ESCROW_HELD } },
      select: {
        direction: true,
        amount: true,
        posting: { select: { refType: true, refId: true } },
      },
    });

    // Refund postings reference the Refund row, which knows its escrow.
    const refundIds = entries
      .filter((e) => e.posting.refType === 'refund' && e.posting.refId)
      .map((e) => e.posting.refId!);
    const refundToEscrow = new Map<string, string>();
    if (refundIds.length > 0) {
      const refunds = await this.prisma.refund.findMany({
        where: { id: { in: refundIds } },
        select: { id: true, escrowId: true },
      });
      for (const r of refunds) refundToEscrow.set(r.id, r.escrowId);
    }

    const held = new Map<string, bigint>();
    for (const e of entries) {
      const { refType, refId } = e.posting;
      if (!refId) continue;
      const escrowId = refType === 'escrow' ? refId : refType === 'refund' ? refundToEscrow.get(refId) : undefined;
      if (!escrowId) continue;
      const delta = e.direction === LedgerDirection.CREDIT ? e.amount : -e.amount;
      held.set(escrowId, (held.get(escrowId) ?? 0n) + delta);
    }
    return held;
  }

  private async settledRefundsByEscrow(): Promise<Map<string, bigint>> {
    const rows = await this.prisma.refund.groupBy({
      by: ['escrowId'],
      where: { status: RefundStatus.SUCCEEDED },
      _sum: { amount: true },
    });
    return new Map(rows.map((r) => [r.escrowId, r._sum.amount ?? 0n]));
  }

  /** Fee actually moved out of ESCROW_HELD for one escrow, read not recomputed. */
  private async feeTakenFor(escrowId: string): Promise<bigint> {
    const entries = await this.prisma.ledgerEntry.findMany({
      where: {
        account: { type: LedgerAccountType.PLATFORM_FEE },
        posting: { refType: 'escrow', refId: escrowId },
      },
      select: { direction: true, amount: true },
    });
    return entries.reduce(
      (sum, e) => sum + (e.direction === LedgerDirection.CREDIT ? e.amount : -e.amount),
      0n,
    );
  }
}
