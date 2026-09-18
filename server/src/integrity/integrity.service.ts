import { Injectable } from '@nestjs/common';
import {
  EscrowStatus,
  LedgerAccountType,
  LedgerDirection,
  RefundStatus,
  TransactionStatus,
} from '@prisma/client';

import { PrismaService } from '../common/prisma.service';
import { rupees } from '../common/money';
import { LedgerService } from '../ledger/ledger.service';
import { WithholdingService } from '../tax/withholding.service';
import { TDS_194O_BPS, TDS_194O_EXEMPTION_LIMIT, financialYearRangeUtc } from '../tax/withholding';
import {
  MUST_BE_EMPTY,
  NON_NEGATIVE_ACCOUNTS,
  classify,
  signed,
  violation,
  type MovementKind,
  type Violation,
  INVARIANTS,
} from './money-invariants';

/**
 * One ESCROW_HELD movement, with enough context to say what it was.
 *
 * Since `escrowMovements` aggregates, most of these stand for every posting of
 * one kind and one sign against one escrow rather than for a single row —
 * which is exactly what every consumer here sums. `postingId` and
 * `idempotencyKey` then name the first posting that landed in that bucket, so
 * they still point at something real.
 *
 * Unclassified movements are the exception and are kept one by one, because
 * each is a violation that has to name its own posting.
 */
type Movement = {
  escrowId: string;
  kind: MovementKind;
  /** Signed: positive puts money into escrow, negative takes it out. */
  delta: bigint;
  postingId: string;
  idempotencyKey: string;
  /** Set only on the marker row that stands for unlisted unclassified postings. */
  overflow?: number;
};

/** Ledger entries read per round trip, so peak memory does not follow the ledger. */
const MOVEMENT_PAGE = 5_000;

/**
 * How many unclassified postings are reported individually.
 *
 * Each is a CRITICAL violation, so in a healthy system this is zero and the cap
 * never applies. It exists so that a catastrophe cannot turn the sweep that is
 * meant to report it into an out-of-memory crash.
 */
const UNCLASSIFIED_KEPT = 1_000;

/**
 * Does the money say what the domain says?
 *
 * Seven independent questions, every one answered from ledger postings rather
 * than from convenience columns. Read `money-invariants.ts` first — it explains
 * why `reconcile()` cannot answer any of them, and why the first version of
 * this file was wrong to derive expected balances from `releasedAmount`.
 *
 * Nothing here mutates. A detector that repairs is a detector nobody can trust,
 * because a green result then means "no problem *now*" rather than "no problem
 * happened".
 */
@Injectable()
export class IntegrityService {
  constructor(
    private prisma: PrismaService,
    private ledger: LedgerService,
    // Only for `tan()`: there is nothing to check where the company cannot
    // deposit a deduction in the first place.
    private withholding: WithholdingService,
  ) {}

  /**
   * The last sweep, as much of it as is safe to say out loud.
   *
   * Published rather than kept for operations, because "your money is safe" is
   * the whole product and an unverifiable claim is marketing. What goes out is
   * the time it was checked, whether the ledger balanced, whether anything
   * fired, and the names of the rules — all of which are properties of the
   * system rather than of any person.
   *
   * What deliberately does not go out is `difference`: the size of an imbalance
   * is a fact about somebody's money. And `healthy: false` is published as
   * readily as `true`, because a proof you only show when it flatters you is
   * not a proof.
   *
   * Reads the audit row the nightly sweep leaves rather than running the check.
   * Eighteen invariants across every escrow is not something an unauthenticated
   * route should be able to start.
   */
  async lastSweep() {
    const row = await this.prisma.auditLog.findFirst({
      where: { action: 'ops.integrity_swept' },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, metadata: true },
    });

    const invariants = { checked: Object.keys(INVARIANTS).length, names: Object.keys(INVARIANTS) };
    if (!row) {
      // Never swept. Saying so is the honest answer; inventing a clean one is
      // exactly the lie this endpoint exists to make impossible.
      return { checkedAt: null, balanced: null, healthy: null, invariants };
    }

    const m = (row.metadata ?? {}) as Record<string, unknown>;
    return {
      checkedAt: row.createdAt.toISOString(),
      balanced: m.globalBalanced === true,
      healthy: m.healthy === true,
      invariants,
    };
  }

  async check(): Promise<{
    healthy: boolean;
    checkedAt: string;
    global: { balanced: boolean; difference: string };
    counts: { critical: number; warning: number };
    violations: Violation[];
  }> {
    const global = await this.ledger.reconcile();
    const movements = await this.escrowMovements();

    const violations: Violation[] = [
      ...(await this.accountsNonNegative()),
      ...(await this.escrowHeldSound(movements)),
      ...(await this.terminalEscrowsEmpty(movements)),
      ...(await this.releasedAmountMatchesLedger(movements)),
      ...(await this.creatorCreditsBelongToTheirEscrow()),
      ...(await this.walletCacheMatchesLedger()),
      ...(await this.withdrawalReservations()),
      ...(await this.platformFees(movements)),
      ...(await this.taxWithheld(movements)),
      ...(await this.thresholdCrossings()),
      ...this.unclassified(movements),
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

  // ── B. Per-escrow soundness, from the ledger alone ───────────────────

  /**
   * An escrow can never hold less than nothing, or more than went in.
   *
   * Both bounds come from the postings themselves, so every terminal outcome —
   * release, partial release, cancellation, refund, dispute in either direction
   * — satisfies them without the checker needing to know which happened. That
   * is the point: the previous version asked "what should this hold, given
   * `releasedAmount`" and got dispute awards wrong, because dispute awards do
   * not touch that column.
   *
   * The upper bound is the one that catches misattribution: money debited
   * against an escrow that was never credited to it shows up as a negative
   * balance on that escrow while the global sum stays perfectly zero.
   */
  private async escrowHeldSound(movements: Movement[]): Promise<Violation[]> {
    const byEscrow = new Map<string, { held: bigint; funded: bigint }>();
    for (const m of movements) {
      const row = byEscrow.get(m.escrowId) ?? { held: 0n, funded: 0n };
      row.held += m.delta;
      if (m.kind === 'funding' && m.delta > 0n) row.funded += m.delta;
      byEscrow.set(m.escrowId, row);
    }

    const out: Violation[] = [];
    for (const [escrowId, { held, funded }] of byEscrow) {
      if (held < 0n) {
        out.push(
          violation('escrow-held-negative', 'CRITICAL', 'escrow', escrowId, 0n, held,
            `More has been taken out of escrow ${escrowId} than was ever put in. Money debited against it was credited elsewhere.`),
        );
        continue;
      }
      if (held > funded) {
        out.push(
          violation('escrow-held-exceeds-funding', 'CRITICAL', 'escrow', escrowId, funded, held,
            `Escrow ${escrowId} holds more than was ever funded into it.`),
        );
      }
    }
    return out;
  }

  // ── C. A settled escrow must hold nothing ────────────────────────────

  /**
   * Terminal and non-empty is the definition of stranded money.
   *
   * RELEASED and REFUNDED are final — no path moves money on them again, so
   * anything left is unreachable by construction. CANCELLED and DISPUTED
   * legitimately hold money while a refund is in flight, and are checked for a
   * live refund instead.
   */
  private async terminalEscrowsEmpty(movements: Movement[]): Promise<Violation[]> {
    const held = this.heldByEscrow(movements);
    const out: Violation[] = [];

    const terminal = await this.prisma.escrow.findMany({
      where: { status: { in: MUST_BE_EMPTY as never[] } },
      select: { id: true, status: true },
    });
    for (const escrow of terminal) {
      const actual = held.get(escrow.id) ?? 0n;
      if (actual !== 0n) {
        out.push(
          violation('terminal-escrow-empty', 'CRITICAL', 'escrow', escrow.id, 0n, actual,
            `Escrow is ${escrow.status} but ${actual} is still held against it. No path can move it.`),
        );
      }
    }

    /**
     * A closed deal with money held and no refund to explain it.
     *
     * This is the shape the cancellation rollback used to produce, and the shape
     * a dispute refund produced before it was given a durable row: the money is
     * sitting there and nothing on record is going to return it.
     */
    const awaiting = await this.prisma.escrow.findMany({
      where: { status: { in: ['CANCELLED', 'DISPUTED'] as never[] } },
      select: { id: true, status: true, refunds: { select: { status: true } } },
    });
    for (const escrow of awaiting) {
      const actual = held.get(escrow.id) ?? 0n;
      if (actual === 0n) continue;
      // A DISPUTED escrow with money and no refund is simply an open dispute.
      if (escrow.status === 'DISPUTED' && escrow.refunds.length === 0) continue;
      const live = escrow.refunds.filter((r) => r.status !== RefundStatus.FAILED);
      if (live.length === 0) {
        out.push(
          violation('closed-escrow-has-refund', 'CRITICAL', 'escrow', escrow.id, 0n, actual,
            `Escrow is ${escrow.status} holding ${actual}, and no refund exists to return it.`),
        );
      }
    }
    return out;
  }

  // ── D. The column must agree with the ledger it summarises ───────────

  /**
   * `releasedAmount` is a claim, and this is where it gets checked.
   *
   * It is not the source of truth — that mistake is what made the previous
   * version reject healthy dispute outcomes — but it *is* consumed by
   * cancellation arithmetic, receipts and the financial read models, so a drift
   * between it and the release postings would quietly misprice a cancellation.
   *
   * Compared only against `escrow-release:` movements, because that is the only
   * path that writes it. Dispute awards deliberately do not.
   */
  private async releasedAmountMatchesLedger(movements: Movement[]): Promise<Violation[]> {
    const released = new Map<string, bigint>();
    for (const m of movements) {
      if (m.kind !== 'release') continue;
      released.set(m.escrowId, (released.get(m.escrowId) ?? 0n) - m.delta); // delta is negative
    }

    const escrows = await this.prisma.escrow.findMany({
      select: { id: true, releasedAmount: true },
    });
    return escrows
      .map((e) => ({ e, ledger: released.get(e.id) ?? 0n }))
      .filter(({ e, ledger }) => e.releasedAmount !== ledger)
      .map(({ e, ledger }) =>
        violation('released-amount-matches-ledger', 'CRITICAL', 'escrow', e.id, ledger, e.releasedAmount,
          `The escrow says ${e.releasedAmount} has been released; the ledger records ${ledger} in release postings.`),
      );
  }

  // ── E. The money must reach the creator it was owed to ───────────────

  /**
   * Right amount, right account, **wrong person** — the gap nothing else sees.
   *
   * A release that debits ESCROW_HELD correctly and credits USER_AVAILABLE of
   * the wrong creator balances perfectly. The global sum is zero, the escrow
   * balance is right, no account is negative, and if the wallet cache was
   * incremented for the same wrong creator there is not even any drift. Every
   * other invariant here passes while a creator has been paid someone else's
   * money.
   *
   * The only thing that catches it is asking who the escrow said should be
   * paid. That is what this does.
   */
  private async creatorCreditsBelongToTheirEscrow(): Promise<Violation[]> {
    const entries = await this.prisma.ledgerEntry.findMany({
      where: {
        direction: LedgerDirection.CREDIT,
        account: { type: LedgerAccountType.USER_AVAILABLE },
        posting: { refType: 'escrow' },
      },
      select: {
        amount: true,
        account: { select: { userId: true } },
        posting: { select: { id: true, refId: true, idempotencyKey: true } },
      },
    });
    if (entries.length === 0) return [];

    const escrows = await this.prisma.escrow.findMany({
      where: { id: { in: [...new Set(entries.map((e) => e.posting.refId!).filter(Boolean))] } },
      select: { id: true, creatorId: true },
    });
    const owedTo = new Map(escrows.map((e) => [e.id, e.creatorId]));

    const out: Violation[] = [];
    for (const entry of entries) {
      const escrowId = entry.posting.refId;
      if (!escrowId) continue;
      const creator = owedTo.get(escrowId);
      if (!creator) {
        out.push(
          violation('escrow-credit-unattributable', 'CRITICAL', 'ledger_posting', entry.posting.id, 0n, entry.amount,
            `A posting credits a creator against escrow ${escrowId}, which does not exist.`),
        );
        continue;
      }
      if (entry.account.userId !== creator) {
        out.push(
          violation('escrow-credit-wrong-creator', 'CRITICAL', 'escrow', escrowId, 0n, entry.amount,
            `${entry.amount} from escrow ${escrowId} was credited to user ${entry.account.userId}, but the escrow is owed to ${creator}. Posting ${entry.posting.idempotencyKey}.`),
        );
      }
    }
    return out;
  }

  // ── F. The wallet cache must match the ledger it caches ──────────────

  /**
   * `wallet.balance` is a cache and the ledger is authoritative — but several
   * places increment it, some outside the ledger's own transaction. Drift is
   * silent: `getBalance` returns the ledger figure, so a creator sees the right
   * number while every other reader of the column sees a wrong one.
   *
   * WARNING rather than CRITICAL: no money is lost or created by drift, and
   * treating it as critical would drown the invariants that mean it. Note that
   * a wrong-creator credit is caught by `escrow-credit-wrong-creator` above,
   * precisely because it may leave no drift at all.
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
          violation('wallet-cache-drift', 'WARNING', 'wallet', wallet.id, ledgerBalance, wallet.balance,
            `Cached balance for user ${wallet.userId} disagrees with the ledger by ${wallet.balance - ledgerBalance}.`),
        );
      }
    }
    return out;
  }

  // ── G. Every payout reservation must have its matching effect ────────

  /**
   * A payout debits the creator before the provider is called. That debit is a
   * reservation, and every terminal outcome disposes of it exactly once: a
   * settled payout keeps it, a failed or reversed one gives it back.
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
          violation('withdrawal-reservation', 'CRITICAL', 'withdrawal', w.id, w.amount, held,
            `Withdrawal is ${w.status} for ${w.amount} but the ledger reserved ${held}.`),
        );
        continue;
      }

      const shouldBeReturned =
        w.status === TransactionStatus.FAILED || w.status === TransactionStatus.REVERSED;
      const expectedBack = shouldBeReturned ? w.amount : 0n;
      if (back !== expectedBack) {
        out.push(
          violation('withdrawal-reservation-release', 'CRITICAL', 'withdrawal', w.id, expectedBack, back,
            w.status === TransactionStatus.COMPLETED
              ? `A settled payout returned ${back} to the creator; a settled payout returns nothing.`
              : `Withdrawal is ${w.status} but ${back} of ${w.amount} was returned to the creator.`),
        );
      }
    }
    return out;
  }

  // ── H. Platform fees ─────────────────────────────────────────────────

  /**
   * A fee is earned on money that actually moved, once.
   *
   * Driven from every escrow that has *had any movement at all*, not from the
   * set that already has a fee posting — the previous version queried only the
   * latter, which meant "fee missing" could never fire, because an escrow with
   * no fee entries was never in the collection being checked.
   */
  private async platformFees(movements: Movement[]): Promise<Violation[]> {
    const feeTaken = new Map<string, bigint>();
    const releasedOut = new Map<string, bigint>();
    for (const m of movements) {
      if (m.kind === 'completion-fee' || m.kind === 'cancellation-fee') {
        feeTaken.set(m.escrowId, (feeTaken.get(m.escrowId) ?? 0n) - m.delta);
      }
      if (m.kind === 'release' || m.kind === 'dispute-award') {
        releasedOut.set(m.escrowId, (releasedOut.get(m.escrowId) ?? 0n) - m.delta);
      }
    }

    const ids = [...new Set(movements.map((m) => m.escrowId))];
    if (ids.length === 0) return [];
    const escrows = await this.prisma.escrow.findMany({
      where: { id: { in: ids } },
      select: { id: true, status: true, platformFee: true },
    });

    const out: Violation[] = [];
    for (const escrow of escrows) {
      const taken = feeTaken.get(escrow.id) ?? 0n;
      const paidOut = releasedOut.get(escrow.id) ?? 0n;

      if (taken < 0n) {
        out.push(violation('platform-fee-negative', 'CRITICAL', 'escrow', escrow.id, 0n, taken,
          'Platform fee on this escrow is negative.'));
        continue;
      }
      if (taken > escrow.platformFee) {
        out.push(violation('platform-fee-overcharged', 'CRITICAL', 'escrow', escrow.id, escrow.platformFee, taken,
          'More fee was taken than this escrow ever withheld — most likely posted twice under different keys.'));
        continue;
      }
      if (taken > 0n && paidOut === 0n) {
        out.push(violation('platform-fee-unearned', 'CRITICAL', 'escrow', escrow.id, 0n, taken,
          'A fee was earned on an escrow where nothing ever reached the creator.'));
        continue;
      }
      /**
       * A fully released escrow has taken its whole fee.
       *
       * Scoped to RELEASED reached by the release path — an escrow that got
       * there through a dispute award never had a fee posted, by design, and
       * `paidOut` distinguishes the two without this needing to know about
       * disputes.
       */
      if (escrow.status === 'RELEASED' && (releasedOut.get(escrow.id) ?? 0n) > 0n) {
        const viaRelease = movements.some((m) => m.escrowId === escrow.id && m.kind === 'release');
        if (viaRelease && taken !== escrow.platformFee) {
          out.push(violation('platform-fee-missing', 'CRITICAL', 'escrow', escrow.id, escrow.platformFee, taken,
            'This escrow is fully released but its platform fee was never taken out of ESCROW_HELD.'));
        }
      }
    }
    return out;
  }

  // ── H. Tax withheld matches tax accrued ──────────────────────────────

  /**
   * GST and TDS left ESCROW_HELD in exactly the amounts the escrow withheld.
   *
   * The same shape as the platform-fee check, and separate from it on purpose.
   * These two are liabilities: an escrow that under-posts its TDS has paid a
   * creator money that was supposed to go to the department, and an escrow that
   * over-posts has taken money from a creator that nothing will ever deposit.
   * Both are silent — the ledger still balances, because the missing amount
   * simply stays in or leaves ESCROW_HELD — so the only way either surfaces is
   * a check that knows what the escrow said it would withhold.
   *
   * A dispute award ends an escrow without any of this, exactly as it ends one
   * without a fee, so the completeness test is scoped the same way.
   */
  private async taxWithheld(movements: Movement[]): Promise<Violation[]> {
    const posted = new Map<string, { gst: bigint; tds: bigint }>();
    for (const m of movements) {
      if (m.kind !== 'gst-accrual' && m.kind !== 'tds-withheld') continue;
      const row = posted.get(m.escrowId) ?? { gst: 0n, tds: 0n };
      // Movements out of ESCROW_HELD are negative; the amount withheld is
      // their magnitude.
      if (m.kind === 'gst-accrual') row.gst -= m.delta;
      else row.tds -= m.delta;
      posted.set(m.escrowId, row);
    }

    const ids = [...new Set(movements.map((m) => m.escrowId))];
    if (ids.length === 0) return [];
    const escrows = await this.prisma.escrow.findMany({
      where: { id: { in: ids } },
      select: { id: true, status: true, gstOnFee: true, tdsAmount: true },
    });

    const out: Violation[] = [];
    for (const escrow of escrows) {
      const row = posted.get(escrow.id) ?? { gst: 0n, tds: 0n };
      const expected: [string, bigint, bigint][] = [
        ['gst', escrow.gstOnFee, row.gst],
        ['tds', escrow.tdsAmount, row.tds],
      ];

      for (const [label, accrued, taken] of expected) {
        if (taken < 0n) {
          out.push(violation(`${label}-negative`, 'CRITICAL', 'escrow', escrow.id, 0n, taken,
            `${label.toUpperCase()} on this escrow is negative.`));
          continue;
        }
        if (taken > accrued) {
          out.push(violation(`${label}-overwithheld`, 'CRITICAL', 'escrow', escrow.id, accrued, taken,
            `More ${label.toUpperCase()} left ESCROW_HELD than this escrow withheld at funding.`));
          continue;
        }
        const viaRelease = movements.some((m) => m.escrowId === escrow.id && m.kind === 'release');
        if (escrow.status === 'RELEASED' && viaRelease && taken !== accrued) {
          out.push(violation(`${label}-missing`, 'CRITICAL', 'escrow', escrow.id, accrued, taken,
            `This escrow is fully released but its ${label.toUpperCase()} was never taken out of ESCROW_HELD.`));
        }
      }
    }
    return out;
  }

  // ── H2. A creator past the threshold who was not deducted ────────────

  /**
   * Creators whose year crossed ₹5,00,000 while some of it went undeducted.
   *
   * ── Why this is a checker and not a fix ────────────────────────────────
   *
   * The s.194-O rate is chosen when a deal is **funded**, against that
   * creator's gross for the year so far — and "so far" counts only escrows a
   * webhook has already confirmed, because a `PENDING_PAYMENT` row is an
   * intention and counting one would deduct on the strength of a deal that
   * never funded. That is a deliberate choice and this file is not the place
   * to reverse it.
   *
   * It does leave a gap that nothing else would notice. Six deals funded in the
   * same few minutes each price against a year-to-date of zero, so six confirm
   * to ₹6,00,000 with nothing deducted from any of them. And even in the slow
   * sequential case, only the deal that crosses the limit is deducted: whether
   * s.194-O then wants the earlier ₹5,00,000 deducted too is a question for an
   * accountant, not for whoever last edited `withholding.ts`.
   *
   * Both answers are the owner's. What is not in question is that an
   * under-deduction is Instilify's liability, with interest, and that today
   * nothing anywhere would say it had happened. So this reports the shortfall
   * and leaves the pricing alone.
   *
   * A WARNING, not a CRITICAL: no money is missing from the ledger and nothing
   * is stranded. It is a debt to the department that the books do not yet show.
   */
  private async thresholdCrossings(): Promise<Violation[]> {
    // Nothing to check where the company cannot deposit a deduction anyway.
    if (!this.withholding.tan()) return [];

    const { start, end } = financialYearRangeUtc(new Date());

    const funded = await this.prisma.escrow.groupBy({
      by: ['creatorId'],
      where: {
        fundedAt: { gte: start, lt: end },
        currency: 'INR',
        status: {
          in: [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE, EscrowStatus.RELEASED],
        },
      },
      _sum: { amount: true, tdsAmount: true },
    });

    const out: Violation[] = [];
    for (const row of funded) {
      const gross = row._sum.amount ?? 0n;
      if (gross <= TDS_194O_EXEMPTION_LIMIT) continue;

      const withheld = row._sum.tdsAmount ?? 0n;
      /**
       * What the year would attract if it were priced as one amount.
       *
       * Deliberately the simple reading — the whole gross at the standard
       * rate — because that is the interpretation under which a shortfall is
       * largest, and a checker that under-reports a tax liability is worse
       * than one that asks a question with an easy answer. A creator with no
       * PAN is not modelled here: their 5% applies from the first rupee and
       * the threshold never entered into it.
       */
      const expected = (gross * BigInt(TDS_194O_BPS)) / 10_000n;
      if (withheld >= expected) continue;

      out.push(
        violation(
          'tds-under-threshold',
          'WARNING',
          'user',
          row.creatorId,
          expected,
          withheld,
          `This creator has been credited ${rupees(gross)} this financial year, past the ` +
            `${rupees(TDS_194O_EXEMPTION_LIMIT)} threshold, but only ${rupees(withheld)} of TDS was ` +
            `withheld against a full-year figure of ${rupees(expected)}. Deals priced before the ` +
            `threshold was crossed are not repriced; the difference is a liability with interest.`,
        ),
      );
    }
    return out;
  }

  // ── I. A posting nobody can explain ──────────────────────────────────

  /**
   * Reported rather than ignored.
   *
   * Every ESCROW_HELD movement should be one of six known kinds. One that is
   * not means a new financial writer appeared without this file being told —
   * which is the exact circumstance in which every expectation above silently
   * stops meaning anything.
   */
  private unclassified(movements: Movement[]): Violation[] {
    return movements
      .filter((m) => m.kind === 'unclassified')
      .map((m) =>
        m.overflow
          ? violation('escrow-movement-unclassified', 'CRITICAL', 'ledger_posting', 'many', 0n,
              BigInt(m.overflow),
              `${m.overflow} further ESCROW_HELD postings match no known movement kind and are not listed individually.`)
          : violation('escrow-movement-unclassified', 'CRITICAL', 'ledger_posting', m.postingId, 0n, m.delta,
              `Posting ${m.idempotencyKey} moves ESCROW_HELD but matches no known movement kind.`),
      );
  }

  // ── shared reads ─────────────────────────────────────────────────────

  /**
   * Every ESCROW_HELD movement, attributed to an escrow and classified.
   *
   * Refund postings reference the `Refund` row rather than the escrow — that
   * indirection is deliberate, and it is what made per-escrow attribution
   * possible at all, since a refund posting used to carry only a provider
   * reference belonging to no local object.
   */
  private async escrowMovements(): Promise<Movement[]> {
    /*
     * Read in pages, kept as buckets.
     *
     * This used to `findMany` every ESCROW_HELD entry at once and keep one
     * object per row. The ledger is append-only, so that grew with every
     * release, fee and refund the platform ever posted and had no ceiling at
     * all — it worked until the nightly sweep ran out of heap, which is the
     * worst moment for the thing that checks the money to stop running.
     *
     * Two bounds replace it. Rows are read a page at a time, so no more than
     * `MOVEMENT_PAGE` of them are ever in hand. And they are summed into one
     * bucket per (escrow, kind, sign) rather than kept, so what survives the
     * scan is proportional to the escrows that have moved money rather than to
     * the number of times they moved it.
     *
     * Splitting on the SIGN as well as the kind is what makes this exactly
     * equivalent to the version that kept every row: `escrowHeldSound` counts
     * only funding movements whose delta is positive, and a signed bucket
     * answers that identically to a list. Every other consumer sums, and a sum
     * does not care how its terms were grouped.
     */
    const buckets = new Map<string, Movement>();
    const unclassified: Movement[] = [];
    let unclassifiedSeen = 0;

    // Refund postings name the `Refund` row, not the escrow. Misses are
    // remembered as null so a refund that does not exist is looked up once.
    const refundToEscrow = new Map<string, string | null>();

    let cursor: string | undefined;
    for (;;) {
      const page = await this.prisma.ledgerEntry.findMany({
        where: { account: { type: LedgerAccountType.ESCROW_HELD } },
        select: {
          id: true,
          direction: true,
          amount: true,
          posting: { select: { id: true, refType: true, refId: true, idempotencyKey: true } },
        },
        // By id, which is unique — an ordering by a non-unique column would
        // let a cursor skip or repeat rows across pages.
        orderBy: { id: 'asc' },
        take: MOVEMENT_PAGE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (page.length === 0) break;
      cursor = page[page.length - 1].id;

      const needed = [
        ...new Set(
          page
            .filter((e) => e.posting.refType === 'refund' && e.posting.refId)
            .map((e) => e.posting.refId!)
            .filter((id) => !refundToEscrow.has(id)),
        ),
      ];
      if (needed.length > 0) {
        for (const id of needed) refundToEscrow.set(id, null);
        const refunds = await this.prisma.refund.findMany({
          where: { id: { in: needed } },
          select: { id: true, escrowId: true },
        });
        for (const r of refunds) refundToEscrow.set(r.id, r.escrowId);
      }

      for (const e of page) {
        const { refType, refId, id, idempotencyKey } = e.posting;
        if (!refId) continue;
        const escrowId =
          refType === 'escrow' ? refId : refType === 'refund' ? refundToEscrow.get(refId) : undefined;
        if (!escrowId) continue;

        const delta = signed(e.direction, e.amount);
        const kind = classify(idempotencyKey, refType, delta);

        if (kind === 'unclassified') {
          unclassifiedSeen++;
          if (unclassified.length < UNCLASSIFIED_KEPT) {
            unclassified.push({ escrowId, kind, delta, postingId: id, idempotencyKey });
          }
          continue;
        }

        const sign = delta > 0n ? '+' : delta < 0n ? '-' : '0';
        const key = `${escrowId}\u0000${kind}\u0000${sign}`;
        const at = buckets.get(key);
        if (at) at.delta += delta;
        else buckets.set(key, { escrowId, kind, delta, postingId: id, idempotencyKey });
      }

      if (page.length < MOVEMENT_PAGE) break;
    }

    if (unclassifiedSeen > unclassified.length) {
      // Truncated, and said so. A silently shortened list of critical
      // violations is worse than a long one.
      unclassified.push({
        escrowId: '',
        kind: 'unclassified',
        delta: 0n,
        postingId: 'many',
        idempotencyKey: 'many',
        overflow: unclassifiedSeen - unclassified.length,
      });
    }

    return [...buckets.values(), ...unclassified];
  }

  private heldByEscrow(movements: Movement[]): Map<string, bigint> {
    const held = new Map<string, bigint>();
    for (const m of movements) held.set(m.escrowId, (held.get(m.escrowId) ?? 0n) + m.delta);
    return held;
  }

  private async balancesByAccount(): Promise<Map<string, bigint>> {
    const rows = await this.prisma.ledgerEntry.groupBy({
      by: ['accountId', 'direction'],
      _sum: { amount: true },
    });
    const balances = new Map<string, bigint>();
    for (const row of rows) {
      const amount = row._sum.amount ?? 0n;
      const current = balances.get(row.accountId) ?? 0n;
      balances.set(row.accountId, current + signed(row.direction, amount));
    }
    return balances;
  }
}
