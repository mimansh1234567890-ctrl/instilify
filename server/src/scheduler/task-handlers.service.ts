import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ApplicationStatus,
  ContractStatus,
  EscrowStatus,
  MilestoneStatus,
  NotificationType,
  OutcomeWindow,
  TransactionStatus,
} from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../common/prisma.service';
import { fromMinor, rupees } from '../common/money';
import { DealNotifier } from '../notifications/deal-notifier.service';
import { OffersService } from '../offers/offers.service';
import { SocialSyncService } from '../social/social-sync.service';
import { DataExportService } from '../account/data-export.service';
import { CampaignMetricsService } from '../analytics/campaign-metrics.service';
import { SavedReportsService } from '../analytics/saved-reports.service';
import { MagicLinkService } from '../auth/magic-link.service';
import { SubscriptionsService } from '../account/subscriptions.service';
import { AffiliateService } from '../affiliate/affiliate.service';
import { PartnershipsService } from '../partnerships/partnerships.service';
import { CommerceWebhooksService } from '../commerce/commerce-webhooks.service';
import { IntegrityService } from '../integrity/integrity.service';
import { ERROR_REPORTER, type ErrorReporter } from '../observability/error-reporter.interface';
import { ScheduledTaskService } from './scheduled-task.service';
import { key } from './task-registry';
import { THRESHOLDS, type TaskKind, type TaskPayload } from './task-registry';

/**
 * The jobs.
 *
 * Every one of these is orchestration. Not one of them contains a domain rule:
 * offer expiry is `OffersService.expireIfDue`, escrow arithmetic is untouched,
 * and no handler moves money or invents a state the model does not already
 * have. The scheduler's job is to decide *when something should be looked at*.
 *
 * Two rules hold across all of them:
 *
 * **Idempotent.** A handler may run twice — a retry, a stale lock reclaimed —
 * and the second run must change nothing. Every write is conditional on the
 * state it expects to find.
 *
 * **The actor is the system.** `AuditLog.userId` is nullable and null already
 * means "not a person" in this codebase. Attributing an automated expiry to the
 * brand who happened to create the offer would be a lie in the one record
 * written to be believed.
 */

/** Nothing to do is a success, not a failure. */
type Outcome = 'done' | 'skipped';

@Injectable()
export class TaskHandlersService {
  private readonly log = new Logger(TaskHandlersService.name);

  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private notifier: DealNotifier,
    private offers: OffersService,
    private socialSync: SocialSyncService,
    private exports: DataExportService,
    private metrics: CampaignMetricsService,
    private subscriptions: SubscriptionsService,
    private reports: SavedReportsService,
    private magic: MagicLinkService,
    private affiliate: AffiliateService,
    private partnerships: PartnershipsService,
    private integrity: IntegrityService,
    private commerce: CommerceWebhooksService,
    @Inject(ERROR_REPORTER) private reporter: ErrorReporter,
    private tasks: ScheduledTaskService,
  ) {}

  async run(kind: TaskKind, payload: TaskPayload): Promise<Outcome> {
    switch (kind) {
      case 'data-export':
        return this.dataExport(payload.id);
      case 'campaign-metrics-daily':
        return this.daily(kind, payload.id, () => this.metrics.rollUpYesterday());
      case 'subscription-reconcile':
        return this.daily(kind, payload.id, () => this.subscriptions.reconcile());
      case 'saved-report-digest':
        return this.daily(kind, payload.id, () => this.reports.sendDue());
      case 'magic-link-purge':
        return this.daily(kind, payload.id, () => this.magic.purgeExpired());
      case 'commerce-refund-purge':
        return this.daily(kind, payload.id, () => this.commerce.purgeStale());
      /* Both domain methods report what they touched as a named count; `daily`
         wants the bare number, and the name is what makes the call readable. */
      case 'commission-maturity':
        return this.daily(kind, payload.id, async () => {
          const { confirmed } = await this.affiliate.confirmMatured();
          return confirmed;
        });
      case 'ad-permission-expiry':
        return this.daily(kind, payload.id, async () => {
          const { expired } = await this.partnerships.expireMatured();
          return expired;
        });
      case 'integrity-sweep':
        return this.daily(kind, payload.id, () => this.integritySweep());
      case 'offer-expiry':
        return this.offerExpiry(payload.id);
      case 'invitation-expiry':
        return this.invitationExpiry(payload.id);
      case 'milestone-due-soon':
        return this.milestoneDueSoon(payload.id);
      case 'milestone-overdue':
        return this.milestoneOverdue(payload.id);
      case 'review-nudge':
        return this.reviewNudge(payload.id);
      case 'contract-expiry':
        return this.contractExpiry(payload.id);
      case 'escrow-ageing':
        return this.escrowAgeing(payload.id);
      case 'payout-reconciliation':
        return this.payoutReconciliation(payload.id);
      case 'licence-expiry':
        return this.licenceExpiry(payload.id);
      case 'content-outcome-t7':
        return this.outcomeReminder(payload.id, OutcomeWindow.DAY_7);
      case 'content-outcome-t30':
        return this.outcomeReminder(payload.id, OutcomeWindow.DAY_30);
      case 'audience-sync':
        return this.audienceSync(payload.id);
    }
  }

  // ── 1 ──────────────────────────────────────────────────────────────
  /**
   * The rule lives in `OffersService`; this only asks it to run.
   *
   * An accepted or rejected offer is never touched — the underlying write is
   * conditional on PENDING, so a decision landing in the same instant wins.
   */
  /**
   * A data export, built off the request thread.
   *
   * The service owns every rule about who may see what; this only decides
   * *when* the work happens, like every other handler here.
   */
  /**
   * A nightly job, and the enqueueing of tomorrow's.
   *
   * There is no cron in this deployment, so each daily run is responsible for
   * scheduling the next one. **Tomorrow is queued before the work runs**: a job
   * that throws still leaves its successor in place, and a chain that stops
   * because one night failed is a feature that quietly dies.
   *
   * The idempotency key is the day, so a retry, a second instance, or a manual
   * seed all collapse into the one task.
   */
  private async daily(
    kind: TaskKind,
    day: string,
    work: () => Promise<number>,
  ): Promise<Outcome> {
    const next = new Date(new Date(`${day}T00:00:00Z`).getTime() + 86_400_000);
    const nextDay = next.toISOString().slice(0, 10);
    await this.tasks.schedule({
      kind,
      payload: { id: nextDay },
      idempotencyKey: key.daily(kind, nextDay),
      // Small hours IST, when nothing else is happening.
      runAt: new Date(`${nextDay}T20:00:00Z`),
      /*
       * Tomorrow's run matters more than today's work.
       *
       * There is no cron behind any of this: today's task queueing tomorrow's
       * is the only thing that creates the next one while the process is up.
       * `schedule` used to swallow a write failure and return null — correct
       * for a one-off, and quietly wrong here, because a single transient
       * error stopped the job until someone restarted the server and
       * `seedDaily` seeded it again.
       *
       * `required` makes it throw instead, and the task machinery retries with
       * backoff. This runs before the work, so a retry re-queues and then
       * works rather than doing anything twice.
       */
      required: true,
    });

    const done = await work();
    return done > 0 ? 'done' : 'skipped';
  }

  /**
   * Run the money invariants and leave a record either way.
   *
   * **Reports, never repairs.** Every violation here means the books and the
   * world disagree, and a job that "fixed" one at 3am would be writing money
   * decisions with nobody watching — which is the same objection that keeps
   * automations away from escrow. The detector's own note says a wallet cache
   * can be rebuilt from the ledger because it is derived; whether to do that is
   * still a person's call.
   *
   * A clean night returns 0, so `daily` records it as `skipped` — nothing to
   * do, which is exactly right. The audit row is written regardless, because
   * "we checked and it was fine" is the claim worth being able to prove.
   */
  private async integritySweep(): Promise<number> {
    const result = await this.integrity.check();

    await this.audit.record({
      // The system, not a person: nobody asked for this one.
      userId: null,
      action: 'ops.integrity_swept',
      resourceType: 'ledger',
      resourceId: 'all',
      metadata: {
        by: 'scheduler',
        healthy: result.healthy,
        critical: result.counts.critical,
        warning: result.counts.warning,
        globalBalanced: result.global.balanced,
        difference: result.global.difference,
      },
    });

    /*
     * Reported, not only logged.
     *
     * The comment here used to say this was "the one log line that should page
     * somebody" — an intention, not a fact. `log.error` writes to stdout and
     * stops there; only `ErrorReporter` leaves the process, and the
     * observability module warns in as many words that container logs are lost
     * on restart. So the single detector watching the money was announcing its
     * findings to nobody.
     *
     * Names of broken invariants, never the violations themselves: those carry
     * per-escrow amounts, and an error report is not the place to keep a second
     * copy of the books.
     */
    if (result.counts.critical > 0) {
      const broken = [
        ...new Set(
          result.violations.filter((v) => v.severity === 'CRITICAL').map((v) => v.invariant),
        ),
      ];
      this.reporter.captureMessage(
        `Integrity sweep found ${result.counts.critical} critical violation(s)`,
        { extra: { invariants: broken, critical: result.counts.critical, warning: result.counts.warning } },
      );
      this.log.error(`Integrity sweep found ${result.counts.critical} critical violation(s): ${broken.join(', ')}`);
    } else if (!result.global.balanced) {
      this.reporter.captureMessage('The ledger does not balance globally', {
        extra: { difference: String(result.global.difference) },
      });
      this.log.error(`The ledger does not balance globally: difference ${result.global.difference}`);
    }

    return result.counts.critical + result.counts.warning;
  }

  private async dataExport(id: string): Promise<Outcome> {
    const outcome = await this.exports.build(id);
    return outcome === 'built' ? 'done' : 'skipped';
  }

  private async offerExpiry(offerId: string): Promise<Outcome> {
    const result = await this.offers.expireIfDue(offerId);
    if (result !== 'expired') return 'skipped';

    const offer = await this.prisma.offer.findUnique({
      where: { id: offerId },
      select: { applicationId: true, proposedById: true, application: { select: { creatorId: true, campaignId: true } } },
    });
    if (!offer) return 'done';

    await this.audit.record({
      userId: null,
      action: 'offer.expired',
      resourceType: 'offer',
      resourceId: offerId,
      metadata: { by: 'scheduler' },
    });

    // The side who was waiting on an answer is the side that needs telling.
    const waitingOn =
      offer.proposedById === offer.application.creatorId
        ? offer.proposedById
        : offer.application.creatorId;
    await this.notifier.notify({
      userId: waitingOn,
      key: `offer.expired:${offerId}`,
      type: NotificationType.APPLICATION,
      title: 'An offer expired',
      body: 'The deadline passed without an answer. Either side can make a new offer.',
      data: { applicationId: offer.applicationId, campaignId: offer.application.campaignId },
    });
    return 'done';
  }

  // ── 2 ──────────────────────────────────────────────────────────────
  /**
   * An invitation nobody answered.
   *
   * Conditional on NEGOTIATING with no live offer left — an invitation whose
   * offer was accepted is a deal, and one that was countered is a live
   * negotiation. Neither expires.
   */
  private async invitationExpiry(applicationId: string): Promise<Outcome> {
    const application = await this.prisma.campaignApplication.findUnique({
      where: { id: applicationId },
      select: {
        id: true,
        status: true,
        invitedById: true,
        creatorId: true,
        campaignId: true,
        offers: { where: { status: 'PENDING' }, select: { id: true } },
      },
    });
    if (!application || !application.invitedById) return 'skipped';
    if (application.status !== ApplicationStatus.NEGOTIATING) return 'skipped';
    // A live offer means the invitation is still doing its job.
    if (application.offers.length > 0) return 'skipped';

    const changed = await this.prisma.campaignApplication.updateMany({
      where: { id: applicationId, status: ApplicationStatus.NEGOTIATING },
      data: { status: ApplicationStatus.WITHDRAWN },
    });
    if (changed.count === 0) return 'skipped';

    await this.audit.record({
      userId: null,
      action: 'application.invitation_expired',
      resourceType: 'application',
      resourceId: applicationId,
      metadata: { by: 'scheduler' },
    });
    await this.notifier.notify({
      userId: application.invitedById,
      key: `invitation.expired:${applicationId}`,
      type: NotificationType.APPLICATION,
      title: 'Your invitation lapsed',
      body: 'They did not respond before the offer expired. You can approach them again.',
      data: { applicationId, campaignId: application.campaignId },
    });
    return 'done';
  }

  // ── 3 ──────────────────────────────────────────────────────────────
  /** A nudge before the deadline, once. */
  private async milestoneDueSoon(milestoneId: string): Promise<Outcome> {
    const m = await this.load(milestoneId);
    if (!m || !m.creatorId || !m.dueDate) return 'skipped';
    if (this.isFinished(m.status)) return 'skipped';
    // Already past it — the overdue job owns this now.
    if (m.dueDate.getTime() <= Date.now()) return 'skipped';

    await this.notifier.notify({
      userId: m.creatorId,
      key: `milestone.due_soon:${milestoneId}`,
      type: NotificationType.MILESTONE,
      title: 'Due soon',
      body: `"${m.title}" is due on ${m.dueDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}.`,
      data: { milestoneId, campaignId: m.campaignId },
    });
    return 'done';
  }

  // ── 4 ──────────────────────────────────────────────────────────────
  /**
   * Late, and said so — without inventing a state.
   *
   * `MilestoneStatus` has no OVERDUE, and adding one would collide with the
   * transition matrix that governs real work. Overdue is not a state anyway:
   * it is a *derived fact* about a date and a status, and it is emphatically
   * not a breach. Nobody is declared in default here; the two parties are told
   * a date has passed, which is all the platform actually knows.
   */
  private async milestoneOverdue(milestoneId: string): Promise<Outcome> {
    const m = await this.load(milestoneId);
    if (!m || !m.dueDate) return 'skipped';
    if (this.isFinished(m.status)) return 'skipped';
    if (m.dueDate.getTime() > Date.now()) return 'skipped';

    await this.audit.record({
      userId: null,
      action: 'milestone.overdue',
      resourceType: 'milestone',
      resourceId: milestoneId,
      metadata: { by: 'scheduler', dueDate: m.dueDate.toISOString(), status: m.status },
    });

    if (m.creatorId) {
      await this.notifier.notify({
        userId: m.creatorId,
        key: `milestone.overdue:${milestoneId}`,
        type: NotificationType.MILESTONE,
        title: 'This is past its date',
        body: `"${m.title}" was due on ${m.dueDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}. Submitting late is usually fine — telling them is what matters.`,
        data: { milestoneId, campaignId: m.campaignId },
      });
    }
    await this.notifier.notify({
      userId: m.campaign.brandId,
      key: `milestone.overdue.brand:${milestoneId}`,
      type: NotificationType.MILESTONE,
      title: 'Work is past its date',
      body: `"${m.title}" was due on ${m.dueDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}.`,
      data: { milestoneId, campaignId: m.campaignId },
    });
    return 'done';
  }

  // ── 5 ──────────────────────────────────────────────────────────────
  /**
   * Work waiting on a brand.
   *
   * The creator has done their part and the money is held; a brand who forgets
   * to look is the most common way a deal stalls. Only while it is still
   * SUBMITTED — approved, sent back, or disputed work needs no nudge.
   */
  private async reviewNudge(milestoneId: string): Promise<Outcome> {
    const m = await this.load(milestoneId);
    if (!m || m.status !== MilestoneStatus.SUBMITTED) return 'skipped';

    await this.notifier.notify({
      userId: m.campaign.brandId,
      key: `milestone.review_nudge:${milestoneId}:${new Date().toISOString().slice(0, 10)}`,
      type: NotificationType.MILESTONE,
      title: 'Work is waiting for you',
      body: `"${m.title}" was submitted ${THRESHOLDS.reviewNudgeHours} hours ago and has not been reviewed. Nothing is released until you approve it.`,
      data: { milestoneId, campaignId: m.campaignId },
    });
    return 'done';
  }

  // ── 6 ──────────────────────────────────────────────────────────────
  /**
   * A contract nobody signed.
   *
   * Only from PENDING_SIGNATURE. A SIGNED or ACTIVE contract is *not* torn up
   * because a date passed — money may be held against it, and terminating a
   * live agreement is a decision with consequences that belongs to a person.
   */
  private async contractExpiry(contractId: string): Promise<Outcome> {
    const contract = await this.prisma.contract.findUnique({
      where: { id: contractId },
      select: { id: true, status: true, expiresAt: true, brandId: true, creatorId: true },
    });
    if (!contract || !contract.expiresAt) return 'skipped';
    if (contract.status !== ContractStatus.PENDING_SIGNATURE) return 'skipped';
    if (contract.expiresAt.getTime() > Date.now()) return 'skipped';

    const changed = await this.prisma.contract.updateMany({
      where: { id: contractId, status: ContractStatus.PENDING_SIGNATURE },
      data: { status: ContractStatus.TERMINATED },
    });
    if (changed.count === 0) return 'skipped';

    await this.audit.record({
      userId: null,
      action: 'contract.expired',
      resourceType: 'contract',
      resourceId: contractId,
      metadata: { by: 'scheduler' },
    });
    for (const userId of [contract.brandId, contract.creatorId]) {
      await this.notifier.notify({
        userId,
        key: `contract.expired:${contractId}:${userId}`,
        type: NotificationType.CONTRACT,
        title: 'A contract expired unsigned',
        body: 'It passed its deadline without both sides accepting. Draw up a new one if the deal is still on.',
        data: { contractId },
      });
    }
    return 'done';
  }

  // ── 7 ──────────────────────────────────────────────────────────────
  /**
   * Money that has sat still.
   *
   * **This job moves nothing.** It does not release, refund or cancel; it
   * raises a hand. An escrow funded a fortnight ago with nothing released is
   * either a deal quietly dying or a creator waiting on a brand, and both need
   * a person to look. A scheduler that could move money on a timer would be a
   * scheduler that could empty an escrow because of a clock bug.
   */
  private async escrowAgeing(escrowId: string): Promise<Outcome> {
    const escrow = await this.prisma.escrow.findUnique({
      where: { id: escrowId },
      select: {
        id: true,
        status: true,
        amount: true,
        releasedAmount: true,
        fundedAt: true,
        brandId: true,
        campaignId: true,
      },
    });
    if (!escrow) return 'skipped';
    // Only money actually held and actually still open.
    if (escrow.status !== EscrowStatus.FUNDED && escrow.status !== EscrowStatus.PARTIAL_RELEASE) {
      return 'skipped';
    }

    await this.audit.record({
      userId: null,
      action: 'escrow.ageing_flagged',
      resourceType: 'escrow',
      resourceId: escrowId,
      metadata: {
        by: 'scheduler',
        status: escrow.status,
        held: (escrow.amount - escrow.releasedAmount).toString(),
        fundedAt: escrow.fundedAt?.toISOString() ?? null,
      },
    });

    await this.notifier.notify({
      userId: escrow.brandId,
      key: `escrow.ageing:${escrowId}:${new Date().toISOString().slice(0, 10)}`,
      type: NotificationType.ESCROW,
      title: 'Money still held',
      body: `${rupees(escrow.amount - escrow.releasedAmount)} has been in escrow for over ${THRESHOLDS.escrowAgeingDays} days. Release it against approved work, or resolve the deal.`,
      data: { escrowId, campaignId: escrow.campaignId },
    });
    return 'done';
  }

  // ── 8 ──────────────────────────────────────────────────────────────
  /**
   * A payout that has not settled, flagged for a human.
   *
   * **This job settles nothing.** There is no reconciliation service to call —
   * settlement happens when the provider's webhook says so, and no credentials
   * exist to ask the provider anything. Marking a withdrawal COMPLETED because
   * a timer fired would be exactly the defect already removed from this
   * codebase twice: treating a queue acknowledgement as a settlement.
   *
   * So this identifies withdrawals stuck in PENDING past the threshold and
   * raises them. The creator's money is reserved and neither settled nor
   * returned, which is the state that most needs a person. When credentials
   * exist, this handler gains a provider status query — and nothing else about
   * it changes.
   */
  private async payoutReconciliation(withdrawalId: string): Promise<Outcome> {
    const withdrawal = await this.prisma.withdrawal.findUnique({
      where: { id: withdrawalId },
      select: { id: true, status: true, userId: true, amount: true, providerTxId: true, requestedAt: true },
    });
    if (!withdrawal) return 'skipped';
    // Settled or already failed: the webhook did its job.
    if (
      withdrawal.status !== TransactionStatus.PENDING &&
      withdrawal.status !== TransactionStatus.PROCESSING
    ) {
      return 'skipped';
    }

    await this.audit.record({
      userId: null,
      action: 'payout.reconciliation_needed',
      resourceType: 'withdrawal',
      resourceId: withdrawalId,
      metadata: {
        by: 'scheduler',
        status: withdrawal.status,
        amount: withdrawal.amount.toString(),
        providerTxId: withdrawal.providerTxId,
        requestedAt: withdrawal.requestedAt.toISOString(),
      },
    });
    this.log.warn(
      `Withdrawal ${withdrawalId} has been ${withdrawal.status} for over ${THRESHOLDS.payoutStuckHours}h — no settlement webhook received`,
    );
    return 'done';
  }

  // ── 9 ──────────────────────────────────────────────────────────────
  /**
   * A licence term that has run out.
   *
   * Nothing is mutated. The licence row *is* the historical record of what was
   * agreed, and `expiresAt` already says when it ended — rewriting it to say
   * "expired" would destroy the fact it exists to preserve. A renewal is a
   * separate row pointing back at this one, and if one exists the brand still
   * holds rights, so nobody is told anything.
   */
  private async licenceExpiry(licenceId: string): Promise<Outcome> {
    const licence = await this.prisma.contentLicence.findUnique({
      where: { id: licenceId },
      select: {
        id: true,
        expiresAt: true,
        scope: true,
        renewedBy: { select: { id: true } },
        content: { select: { id: true, brandId: true, creatorId: true, campaignId: true } },
      },
    });
    if (!licence || !licence.expiresAt) return 'skipped';
    if (licence.expiresAt.getTime() > Date.now()) return 'skipped';
    // Renewed: the rights continue, so this is not an expiry anyone needs told.
    if (licence.renewedBy) return 'skipped';

    await this.audit.record({
      userId: null,
      action: 'content.licence_expired',
      resourceType: 'content',
      resourceId: licence.content.id,
      metadata: { by: 'scheduler', licenceId, scope: licence.scope },
    });

    await this.notifier.notify({
      userId: licence.content.brandId,
      key: `licence.expired:${licenceId}`,
      type: NotificationType.CONTRACT,
      title: 'Usage rights have ended',
      body: `Your ${licence.scope.toLowerCase()} rights on this content have expired. Renew them before using it again.`,
      data: { contentId: licence.content.id, campaignId: licence.content.campaignId },
    });
    return 'done';
  }

  // ── 10 & 11 ────────────────────────────────────────────────────────
  /**
   * Asks the creator how the post did. **It never answers for them.**
   *
   * This is the rule the whole outcome layer rests on: if nobody reports a
   * figure, no row is written. A `views = 0` invented because a timer fired
   * would be indistinguishable from a post that genuinely got no views, and
   * every benchmark built on top of it later would be quietly poisoned by
   * silence recorded as failure. **Missing data is not zero performance.**
   *
   * Idempotent by the same rule everything else here uses: if the snapshot
   * already exists the creator has answered and there is nothing to ask.
   */
  private async outcomeReminder(publicationId: string, window: OutcomeWindow): Promise<Outcome> {
    const publication = await this.prisma.contentPublication.findUnique({
      where: { id: publicationId },
      select: {
        id: true,
        platform: true,
        url: true,
        content: { select: { id: true, creatorId: true, campaignId: true } },
      },
    });
    if (!publication) return 'skipped';

    /*
     * `findFirst`, because the pair is no longer unique across every window.
     *
     * It still is for these two: `ContentOutcome_one_scheduled_per_window` is a
     * partial unique index excluding MANUAL, and `window` here is only ever
     * DAY_7 or DAY_30 — the line below picks between exactly those. MANUAL is
     * outside the constraint on purpose, so that a creator can correct a figure
     * by recording another beside it.
     */
    const already = await this.prisma.contentOutcome.findFirst({
      where: { publicationId, window },
      select: { id: true },
    });
    if (already) return 'skipped';

    const days = window === OutcomeWindow.DAY_7 ? 7 : 30;
    await this.notifier.notify({
      userId: publication.content.creatorId,
      key: `content.outcome_due:${publicationId}:${window}`,
      type: NotificationType.MILESTONE,
      title: `How did your ${publication.platform.toLowerCase()} post do?`,
      body: `It has been ${days} days. Adding the numbers takes a minute and it is what builds your record on Instilify — nothing is filled in for you.`,
      data: { contentId: publication.content.id, publicationId, campaignId: publication.content.campaignId },
    });

    // Deliberately no audit row and deliberately no outcome row. Asking a
    // question is not an event about the content, and it is certainly not a
    // measurement of it.
    return 'done';
  }

  // ── helpers ────────────────────────────────────────────────────────

  private load(milestoneId: string) {
    return this.prisma.milestone.findUnique({
      where: { id: milestoneId },
      select: {
        id: true,
        title: true,
        status: true,
        dueDate: true,
        creatorId: true,
        campaignId: true,
        campaign: { select: { brandId: true } },
      },
    });
  }

  /** Approved or paid work is finished; a date passing means nothing to it. */
  private isFinished(status: MilestoneStatus): boolean {
    return status === MilestoneStatus.APPROVED || status === MilestoneStatus.PAID;
  }

  // ── 12 ──────────────────────────────────────────────────────────────
  /**
   * Sync a creator's connected social account.
   *
   * Like every other handler, this is orchestration only — the actual API
   * call, token refresh, and snapshot write live in `SocialSyncService`.
   */
  private async audienceSync(socialAccountId: string): Promise<Outcome> {
    await this.socialSync.syncAccount(socialAccountId);
    return 'done';
  }
}
