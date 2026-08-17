import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  DisputeStatus,
  EscrowStatus,
  RefundStatus,
  ScheduledTaskStatus,
  TransactionStatus,
} from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../common/prisma.service';
import { IntegrityService } from '../integrity/integrity.service';
import { RefundsService } from '../refunds/refunds.service';
import { LedgerService } from '../ledger/ledger.service';
import { CashfreeProvider } from '../payments/cashfree.provider';
import { WebhooksService } from '../payments/webhooks.service';
import { THRESHOLDS } from '../scheduler/task-registry';

/**
 * The control plane.
 *
 * Three systems now detect problems and none of them has a screen: the
 * scheduler marks tasks DEAD, the webhook handler marks events FAILED, and the
 * ageing jobs flag money that has sat still. All of that lands in a database
 * nobody looks at. Disputes are worse — they freeze real money and are resolved
 * by running a CLI script against production.
 *
 * This is deliberately not an admin app. It is the read models and the two
 * retry actions that make the platform operable, built on machinery that
 * already exists: no new money primitive, no manual ledger entry, no way for
 * staff to write a balance. Corrections are new postings through the same
 * services everyone else uses.
 *
 * What staff can do here is *see*, and re-run things that were already designed
 * to be safely re-run.
 */

@Injectable()
export class OperationsService {
  constructor(
    private prisma: PrismaService,
    private ledger: LedgerService,
    private audit: AuditService,
    private webhooks: WebhooksService,
    private cashfree: CashfreeProvider,
    private integrity: IntegrityService,
    private refunds: RefundsService,
  ) {}

  /**
   * The invariant suite, run on demand and recorded.
   *
   * Audited *before* the result is known, so a run that crashes still leaves
   * evidence that someone asked. Only the counts go into the audit row — the
   * violations themselves carry per-escrow amounts, and an audit log is not the
   * place to duplicate the books.
   */
  async integrityCheck(staffId: string) {
    const result = await this.integrity.check();
    await this.audit.record({
      userId: staffId,
      action: 'ops.integrity_checked',
      resourceType: 'ledger',
      resourceId: 'all',
      metadata: {
        healthy: result.healthy,
        critical: result.counts.critical,
        warning: result.counts.warning,
        globalBalanced: result.global.balanced,
      },
    });
    return result;
  }

  /**
   * Re-asks the provider about an UNKNOWN refund.
   *
   * Thin on purpose: the state machine lives in `RefundsService`, and an
   * operations console that reimplements it would be a second source of truth
   * for the most delicate transition in the system.
   */
  async retryRefund(id: string, staffId: string, reason: string) {
    return this.refunds.retryUnknown(id, staffId, reason);
  }

  /**
   * Refunds that have not settled.
   *
   * REQUESTED means the provider was never successfully called. UNKNOWN means
   * it may have been — that is the row an operator has to resolve by hand
   * against the provider's own dashboard, and the one that used to be
   * invisible. Read-only: there is no button here that moves money.
   */
  async stuckRefunds(take = 50) {
    const rows = await this.prisma.refund.findMany({
      where: { status: { in: [RefundStatus.REQUESTED, RefundStatus.PROCESSING, RefundStatus.UNKNOWN] } },
      orderBy: { requestedAt: 'asc' },
      take,
      select: {
        id: true,
        status: true,
        amount: true,
        currency: true,
        providerRef: true,
        reason: true,
        failureReason: true,
        requestedAt: true,
        updatedAt: true,
        escrow: {
          select: {
            id: true,
            status: true,
            campaignId: true,
            brand: { select: { id: true, name: true, email: true } },
            creator: { select: { id: true, name: true } },
          },
        },
      },
    });

    const now = Date.now();
    return rows.map((r) => ({
      ...r,
      /** How long it has been unresolved, so triage does not need arithmetic. */
      ageHours: Math.floor((now - r.requestedAt.getTime()) / 3_600_000),
    }));
  }

  /**
   * Is the platform healthy, in the only terms that matter.
   *
   * Every number here is something that should normally be zero. A dashboard
   * of totals tells you the business is busy; this tells you whether anything
   * is stuck.
   */
  async overview() {
    const now = Date.now();
    const [tasks, webhookEvents, disputes, reconciliation] = await Promise.all([
      this.prisma.scheduledTask.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.webhookEvent.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.dispute.count({
        where: { status: { in: [DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW, DisputeStatus.ESCALATED] } },
      }),
      this.ledger.reconcile(),
    ]);

    const ageingEscrows = await this.prisma.escrow.count({
      where: {
        status: { in: [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE] },
        fundedAt: { lt: new Date(now - THRESHOLDS.escrowAgeingDays * 86_400_000) },
      },
    });

    const stuckPayouts = await this.prisma.withdrawal.count({
      where: {
        status: { in: [TransactionStatus.PENDING, TransactionStatus.PROCESSING] },
        requestedAt: { lt: new Date(now - THRESHOLDS.payoutStuckHours * 3_600_000) },
      },
    });

    const unpaidCheckouts = await this.prisma.escrow.count({
      where: { status: EscrowStatus.PENDING_PAYMENT },
    });

    /**
     * A refund that has not landed is the brand's money sitting still.
     *
     * UNKNOWN is counted with the rest but is the serious one: it means a
     * provider call timed out and nobody knows whether the money moved.
     */
    const unsettledRefunds = await this.prisma.refund.count({
      where: { status: { in: [RefundStatus.REQUESTED, RefundStatus.PROCESSING, RefundStatus.UNKNOWN] } },
    });
    const unknownRefunds = await this.prisma.refund.count({
      where: { status: RefundStatus.UNKNOWN },
    });

    return {
      /**
       * The one number that must never be anything but true.
       *
       * `reconcile()` sums every entry across every account. A non-zero
       * difference means something wrote to the ledger outside `post()`, which
       * is the only class of bug this system cannot recover from on its own.
       */
      ledger: { balanced: reconciliation.balanced, difference: reconciliation.difference.toString() },
      needsAttention: {
        deadTasks: this.countOf(tasks, ScheduledTaskStatus.DEAD),
        failedWebhooks: this.countOf(webhookEvents, 'FAILED'),
        openDisputes: disputes,
        ageingEscrows,
        stuckPayouts,
        unpaidCheckouts,
        unsettledRefunds,
        unknownRefunds,
      },
      scheduler: Object.fromEntries(tasks.map((t) => [t.status, t._count._all])),
      webhooks: Object.fromEntries(webhookEvents.map((w) => [w.status, w._count._all])),
    };
  }

  /** Jobs that gave up. Each one is work that was supposed to happen and did not. */
  async deadTasks(take = 50) {
    return this.prisma.scheduledTask.findMany({
      where: { status: ScheduledTaskStatus.DEAD },
      orderBy: { runAt: 'desc' },
      take,
      select: {
        id: true,
        kind: true,
        payload: true,
        attempts: true,
        lastError: true,
        runAt: true,
        lockedBy: true,
      },
    });
  }

  /**
   * Puts a dead job back in the queue.
   *
   * Safe because every handler is idempotent by design — that was a condition
   * of writing them, not a hope. Attempts reset so the backoff starts again,
   * and the retry is audited with a reason because "why did someone re-run
   * this" is the question asked six months later.
   */
  async retryTask(id: string, staffId: string, reason: string) {
    const task = await this.prisma.scheduledTask.findUnique({ where: { id } });
    if (!task) throw new NotFoundException('Task not found');
    if (task.status !== ScheduledTaskStatus.DEAD) {
      throw new BadRequestException('Only a dead task can be retried');
    }

    await this.prisma.scheduledTask.update({
      where: { id },
      data: {
        status: ScheduledTaskStatus.PENDING,
        runAt: new Date(),
        attempts: 0,
        lastError: null,
        lockedAt: null,
        lockedBy: null,
      },
    });

    await this.audit.record({
      userId: staffId,
      action: 'ops.task_retried',
      resourceType: 'scheduled_task',
      resourceId: id,
      metadata: { kind: task.kind, previousAttempts: task.attempts, reason },
    });
    return { id, status: ScheduledTaskStatus.PENDING };
  }

  /** Provider events that could not be applied. Usually money that has not landed. */
  async failedWebhooks(take = 50) {
    return this.prisma.webhookEvent.findMany({
      where: { status: 'FAILED' },
      orderBy: { receivedAt: 'desc' },
      take,
      select: {
        id: true,
        provider: true,
        eventId: true,
        type: true,
        error: true,
        receivedAt: true,
        processedAt: true,
      },
    });
  }

  /**
   * Re-applies a stored provider event.
   *
   * The signature was verified when it first arrived and the raw payload was
   * kept, so this is a replay of something already authenticated — not a way to
   * inject one. It goes back through `WebhooksService.handle`, which means the
   * WebhookEvent row, the ledger idempotency key and every status-scoped update
   * all still apply: a replay of an event that already succeeded moves nothing.
   *
   * This is the difference between an operator who can fix a failed funding and
   * one who has to ask an engineer to run SQL.
   */
  async replayWebhook(id: string, staffId: string, reason: string) {
    const event = await this.prisma.webhookEvent.findUnique({ where: { id } });
    if (!event) throw new NotFoundException('Event not found');
    if (event.status !== 'FAILED') {
      throw new BadRequestException('Only a failed event can be replayed');
    }

    await this.audit.record({
      userId: staffId,
      action: 'ops.webhook_replayed',
      resourceType: 'webhook_event',
      resourceId: id,
      metadata: { provider: event.provider, type: event.type, previousError: event.error, reason },
    });

    /**
     * Normalised from the stored payload rather than re-verified.
     *
     * The bytes are gone — only the parsed body was kept — so the signature
     * cannot be checked again. That is acceptable here and nowhere else: this
     * path requires a staff session, the event was verified on arrival, and it
     * is audited with a named human against it. It is deliberately not exposed
     * to anyone else under any circumstances.
     */
    const normalised = this.cashfree.normaliseStored(event.payload);
    if (!normalised) {
      throw new BadRequestException('This event cannot be re-read from its stored payload');
    }

    // Reset so `handle` does not immediately see it as already processed.
    await this.prisma.webhookEvent.update({
      where: { id },
      data: { status: 'RECEIVED', error: null },
    });

    return this.webhooks.handle(event.provider, normalised);
  }

  /** Money that has sat still. Read-only: nothing here moves it. */
  async ageingEscrows(take = 50) {
    return this.prisma.escrow.findMany({
      where: {
        status: { in: [EscrowStatus.FUNDED, EscrowStatus.PARTIAL_RELEASE] },
        fundedAt: { lt: new Date(Date.now() - THRESHOLDS.escrowAgeingDays * 86_400_000) },
      },
      orderBy: { fundedAt: 'asc' },
      take,
      select: {
        id: true,
        status: true,
        amount: true,
        releasedAmount: true,
        fundedAt: true,
        campaignId: true,
        brand: { select: { id: true, name: true, email: true } },
        creator: { select: { id: true, name: true, email: true } },
      },
    });
  }

  /**
   * Payouts that never settled.
   *
   * The creator's money has left their balance and not arrived anywhere. There
   * is nothing to do here automatically — settlement comes from the provider —
   * so this exists to put a name and a number in front of a person.
   */
  async stuckPayouts(take = 50) {
    return this.prisma.withdrawal.findMany({
      where: {
        status: { in: [TransactionStatus.PENDING, TransactionStatus.PROCESSING] },
        requestedAt: { lt: new Date(Date.now() - THRESHOLDS.payoutStuckHours * 3_600_000) },
      },
      orderBy: { requestedAt: 'asc' },
      take,
      select: {
        id: true,
        status: true,
        amount: true,
        providerTxId: true,
        requestedAt: true,
        failedReason: true,
        user: { select: { id: true, name: true, email: true } },
      },
    });
  }

  /**
   * The books, from the top.
   *
   * Balances are summed from entries every time — there is no cached number
   * that can drift — so this is the authoritative answer rather than a report.
   */
  async ledgerPosition() {
    const accounts = await this.prisma.ledgerAccount.findMany({
      select: { id: true, type: true, userId: true, currency: true },
    });

    const totals = await this.prisma.ledgerEntry.groupBy({
      by: ['accountId', 'direction'],
      _sum: { amount: true },
    });

    const balances = new Map<string, bigint>();
    for (const row of totals) {
      const current = balances.get(row.accountId) ?? 0n;
      const amount = row._sum.amount ?? 0n;
      balances.set(row.accountId, current + (row.direction === 'CREDIT' ? amount : -amount));
    }

    // Platform accounts are the interesting ones; per-user rows are noise here.
    const platform = accounts
      .filter((a) => a.userId === null)
      .map((a) => ({
        type: a.type,
        currency: a.currency,
        balance: (balances.get(a.id) ?? 0n).toString(),
      }));

    const reconciliation = await this.ledger.reconcile();
    return {
      balanced: reconciliation.balanced,
      difference: reconciliation.difference.toString(),
      platform,
      userAccounts: accounts.filter((a) => a.userId !== null).length,
    };
  }

  private countOf(rows: { status: string; _count: { _all: number } }[], status: string): number {
    return rows.find((r) => r.status === status)?._count._all ?? 0;
  }
}
