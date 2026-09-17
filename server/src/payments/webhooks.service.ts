import { Injectable, Logger } from '@nestjs/common';
import {
  EscrowStatus,
  LedgerAccountType,
  LedgerDirection,
  NotificationType,
  TransactionStatus,
  TransactionType,
  RefundStatus,
} from '@prisma/client';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../common/prisma.service';
import { fromMinor, rupees } from '../common/money';
import { LedgerService } from '../ledger/ledger.service';
import { DealNotifier } from '../notifications/deal-notifier.service';
import { MetricsService } from '../observability/metrics.service';
import type { NormalisedEvent } from './payment-provider.interface';

/**
 * Turns a verified provider event into ledger movement.
 *
 * Providers retry on any non-2xx and deliver out of order, so the same event
 * arrives more than once as a matter of routine — not as an edge case. Two
 * layers stop that becoming a second payment:
 *
 *   1. WebhookEvent has a unique (provider, eventId). A redelivery is
 *      recognised before any work happens.
 *   2. The ledger posting uses the same event id as its idempotency key, so
 *      even a race between two deliveries can only post once.
 *
 * Nothing here trusts the request body for amounts — the signature is what
 * makes the payload believable, and it is verified before this runs.
 */
/**
 * Escrow states a successful payment is allowed to post against.
 *
 * Named at module scope so the rule is one list rather than a condition inline
 * in a 200-line switch, and so a future state has to be considered explicitly.
 */
const FUNDABLE_ON_PAYMENT: EscrowStatus[] = [
  EscrowStatus.PENDING_PAYMENT,
  EscrowStatus.FUNDED,
  EscrowStatus.PARTIAL_RELEASE,
  EscrowStatus.RELEASED,
];

@Injectable()
export class WebhooksService {
  private readonly log = new Logger(WebhooksService.name);

  constructor(
    private prisma: PrismaService,
    private ledger: LedgerService,
    private metrics: MetricsService,
    private audit: AuditService,
    private notifier: DealNotifier,
  ) {}

  /** Counted by outcome: a rise in `failed` is money not moving. */
  private count(provider: string, event: NormalisedEvent, outcome: string) {
    // event.type is a fixed set, so it is safe as a label. The event *id*
    // never is — that would be one series per webhook.
    this.metrics.webhooksReceived.inc({ provider, type: event.type, outcome });
  }

  async handle(provider: string, event: NormalisedEvent): Promise<{ status: string }> {
    // Record first. If processing throws, the row is the evidence that it
    // arrived, and the provider's retry finds it.
    const existing = await this.prisma.webhookEvent.findUnique({
      where: { provider_eventId: { provider, eventId: event.id } },
    });

    if (existing?.status === 'PROCESSED' || existing?.status === 'IGNORED') {
      this.count(provider, event, 'duplicate');
      return { status: 'duplicate' };
    }

    if (!existing) {
      try {
        await this.prisma.webhookEvent.create({
          data: {
            provider,
            eventId: event.id,
            type: event.type,
            payload: event.raw as never,
          },
        });
      } catch (err) {
        /**
         * Another delivery of the same event got here first.
         *
         * The lookup above is a read, so two simultaneous deliveries both see
         * nothing and both insert; the unique index refuses the second. That
         * was never a money bug — the ledger key and the status-scoped updates
         * below make a concurrent `apply` idempotent, which is exactly what
         * already happens when the second delivery finds a RECEIVED row. But
         * the P2002 escaped as a 500, so Cashfree read a correctly-handled
         * duplicate as a delivery failure and queued a retry for it.
         *
         * Falling through is the same path the RECEIVED case takes.
         */
        if (
          typeof err === 'object' &&
          err !== null &&
          (err as { code?: string }).code !== 'P2002'
        ) {
          throw err;
        }
      }
    }

    try {
      const outcome = await this.apply(provider, event);
      this.count(provider, event, outcome.toLowerCase());
      await this.prisma.webhookEvent.update({
        where: { provider_eventId: { provider, eventId: event.id } },
        data: { status: outcome, processedAt: new Date() },
      });
      return { status: outcome.toLowerCase() };
    } catch (err) {
      this.count(provider, event, 'failed');
      const message = err instanceof Error ? err.message : String(err);
      await this.prisma.webhookEvent.update({
        where: { provider_eventId: { provider, eventId: event.id } },
        data: { status: 'FAILED', error: message },
      });
      // Rethrow so the provider retries rather than treating a failure as done.
      this.log.error(`Webhook ${provider}/${event.id} failed: ${message}`);
      throw err;
    }
  }

  /**
   * The audit row and the two messages that follow a confirmed payment.
   *
   * Separate from `apply` because none of it may break the handler: a failed
   * notification would return a non-2xx, the provider would redeliver, and the
   * redelivery finds the escrow already FUNDED and does nothing — so a
   * transient email failure would silently cost the ledger nothing and the
   * creator their notification forever. The money work is committed before any
   * of this runs, and `DealNotifier` swallows its own failures already; the
   * try/catch is for the audit write and anything else that might throw.
   */
  private async announceFunding(escrowId: string, provider: string, eventId: string) {
    try {
      const escrow = await this.prisma.escrow.findUnique({
        where: { id: escrowId },
        select: {
          id: true,
          brandId: true,
          creatorId: true,
          campaignId: true,
          amount: true,
          creatorAmount: true,
          campaign: { select: { title: true } },
          creator: { select: { name: true } },
        },
      });
      if (!escrow) return;

      await this.audit.record({
        // The brand's money, so the brand is the actor — but the act was the
        // provider's confirmation, which is what `provider`/`eventId` record.
        userId: escrow.brandId,
        action: 'escrow.funded',
        resourceType: 'escrow',
        resourceId: escrow.id,
        metadata: {
          campaignId: escrow.campaignId,
          creatorId: escrow.creatorId,
          amount: escrow.amount.toString(),
          provider,
          eventId,
        },
      });

      await this.notifier.notify({
        userId: escrow.creatorId,
        key: `escrow.funded:${escrow.id}`,
        type: NotificationType.ESCROW,
        title: 'Your payment is secured',
        body: `${rupees(escrow.creatorAmount)} is now held in escrow for ${escrow.campaign.title}. It is released to you as your work is approved.`,
        data: { escrowId: escrow.id, campaignId: escrow.campaignId },
      });

      await this.notifier.notify({
        userId: escrow.brandId,
        key: `escrow.funded.brand:${escrow.id}`,
        type: NotificationType.ESCROW,
        title: 'Payment secured',
        body: `${rupees(escrow.amount)} is held in escrow for ${escrow.creator.name}. They have been told they can start.`,
        automation: {
          trigger: 'escrow.funded',
          ownerId: escrow.brandId,
          counterpartyId: escrow.creatorId,
        },
        data: { escrowId: escrow.id, campaignId: escrow.campaignId },
      });
    } catch (err) {
      // Logged, never rethrown: the money is already correctly recorded.
      this.log.error(`Escrow ${escrowId} funded, but announcing it failed: ${String(err)}`);
    }
  }

  /**
   * The `Refund` row a provider event belongs to.
   *
   * Two ways in, tried in order of precision. `refundRef` is the id we
   * generated and sent, so it names the row exactly. `providerRef` on a refund
   * event is the *order* id — stored as `escrow.paymentIntentId` — which finds
   * the escrow, and from there the one refund still in flight against it.
   *
   * Ambiguity is refused rather than guessed at: if an escrow somehow has more
   * than one unsettled refund, no amount of reasoning here can say which one
   * this event is, and picking either could settle the wrong obligation.
   */
  private async findRefundFor(event: NormalisedEvent) {
    const select = {
      id: true,
      escrowId: true,
      amount: true,
      currency: true,
      status: true,
      providerRef: true,
      escrow: { select: { brandId: true } },
    };

    if (event.refundRef) {
      const byRef = await this.prisma.refund.findFirst({
        where: { OR: [{ providerRef: event.refundRef }, { idempotencyKey: event.refundRef }] },
        select,
      });
      if (byRef) return byRef;
    }

    if (!event.providerRef) return null;
    const escrow = await this.prisma.escrow.findFirst({
      where: { paymentIntentId: event.providerRef },
      select: { id: true },
    });
    if (!escrow) return null;

    const live = await this.prisma.refund.findMany({
      where: { escrowId: escrow.id, status: { not: RefundStatus.FAILED } },
      select,
    });
    if (live.length === 1) return live[0];
    if (live.length === 0) return null;

    // More than one. Settle none of them and put it in front of a person.
    const settled = live.filter((r) => r.status === RefundStatus.SUCCEEDED);
    if (settled.length === live.length) return settled[0];
    throw new Error(
      `Refund event ${event.id} matches ${live.length} unsettled refunds on escrow ${escrow.id} — refusing to guess which`,
    );
  }

  /**
   * ESCROW_HELD still attributable to one escrow, summed from postings.
   *
   * Takes the transaction client so the read happens inside the same locked
   * unit as the posting that depends on it — reading it outside was how two
   * refunds could both decide there was room for the same money.
   */
  /*
   * `heldAgainst` was here, and it was the correct one of the two.
   *
   * `DisputesService` had its own, which counted only `refType: 'escrow'`
   * debits and so could not see a refund. Rather than fix that copy, both now
   * call `LedgerService.heldAgainstEscrow`: the question "what is still held
   * against this escrow" gets one answer, and a settlement checked against a
   * different one is how money goes out twice.
   */


  private async apply(provider: string, event: NormalisedEvent): Promise<'PROCESSED' | 'IGNORED'> {
    const { money, metadata } = event;

    switch (event.type) {
      case 'payment.succeeded': {
        // A brand funded a campaign. Money arrives at the provider and is held
        // against the campaign until a milestone is approved.
        if (!money) return 'IGNORED';

        /**
         * The amount has to be the amount we asked for.
         *
         * The signature already proves the provider sent this, so this is not
         * about forgery — it is about the two systems having drifted. A
         * mismatch means the order was created for one figure and paid at
         * another, and posting the paid figure would fund an escrow the deal
         * never agreed to and leave `ESCROW_HELD` unable to empty to zero when
         * it settles. Refusing is recoverable; a silently wrong escrow is not.
         */
        /**
         * The escrow this paid for, found without trusting `order_tags`.
         *
         * The amount and currency checks used to be conditional on
         * `metadata.escrowId`, and the ledger posting ran regardless — so a
         * payment webhook that arrived without tags credited `ESCROW_HELD`,
         * left the escrow at PENDING_PAYMENT, told the creator nothing, and
         * reported `processed`. The books would show the money and the product
         * would show an unfunded deal. Cashfree's own samples show
         * `order_tags: null`, so this was not hypothetical.
         *
         * `providerRef` is the merchant order id, which is stored on the escrow
         * as `paymentIntentId`. That is the durable link; tags are a
         * convenience.
         */
        const row = metadata.escrowId
          ? await this.prisma.escrow.findUnique({
              where: { id: String(metadata.escrowId) },
              select: { id: true, amount: true, currency: true, status: true },
            })
          : event.providerRef
            ? await this.prisma.escrow.findFirst({
                where: { paymentIntentId: event.providerRef },
                select: { id: true, amount: true, currency: true, status: true },
              })
            : null;

        /**
         * No escrow, no posting.
         *
         * Thrown rather than ignored: an authenticated payment we cannot
         * attribute is money at the provider with nothing in our books to
         * explain it, and that is an incident an operator has to see. Throwing
         * marks the WebhookEvent FAILED with the reason and keeps Cashfree
         * retrying, so once the link is repaired the same event settles
         * normally. Returning IGNORED would bury it.
         */
        if (!row) {
          throw new Error(
            `Payment ${event.providerRef ?? '(no reference)'} matches no escrow — refusing to post it to the ledger`,
          );
        }

        const escrowId = row.id;
        {
          if (row.amount !== money.amount) {
            throw new Error(
              `Paid amount ${money.amount} does not match escrow ${escrowId} at ${row.amount}`,
            );
          }
          /**
           * And in the currency the escrow is denominated in.
           *
           * The amount check alone was not enough, because the currency is not
           * decoration here — it selects the ledger account two lines below.
           * An event claiming USD would credit a USD ESCROW_HELD account, mark
           * an INR escrow FUNDED, and leave the INR books short by the whole
           * charge with no posting anywhere to explain it. 300000 paise and
           * 300000 cents are the same integer and different money.
           */
          if (row.currency.toUpperCase() !== money.currency.toUpperCase()) {
            throw new Error(
              `Paid currency ${money.currency} does not match escrow ${escrowId} in ${row.currency}`,
            );
          }
        }
        /**
         * And the escrow has to be one this money can still fund.
         *
         * This is checked *before* the posting, not after, because the ordering
         * is the whole bug: the ledger post ran unconditionally and only then
         * did the claim below try to move PENDING_PAYMENT → FUNDED. Against a
         * CANCELLED escrow the claim matched nothing, so ESCROW_HELD was
         * credited with real money attached to a deal that no path could ever
         * settle — release refuses CANCELLED, and so does cancellation. The
         * money was in the books, unreachable, and the webhook reported success.
         *
         * The permitted states are the ones where this payment is genuinely
         * this escrow's money: PENDING_PAYMENT is the normal case, and the
         * funded states are redeliveries, which the idempotency key turns into
         * a no-op. CANCELLED and REFUNDED are refused — in both, the money
         * either never was or is already on its way back.
         *
         * Refused loudly rather than ignored. This is a real payment sitting at
         * the provider that has to be refunded by a person; marking the event
         * FAILED puts it on the operations console with the reason attached,
         * where returning IGNORED would delete the only evidence it happened.
         */
        if (!FUNDABLE_ON_PAYMENT.includes(row.status)) {
          throw new Error(
            `Payment ${event.providerRef ?? '(no reference)'} is for escrow ${escrowId}, which is ${row.status} — refusing to post it to the ledger`,
          );
        }

        const cash = await this.ledger.accountFor({ type: LedgerAccountType.PLATFORM_CASH, currency: money.currency });
        const escrow = await this.ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD, currency: money.currency });

        await this.ledger.post({
          idempotencyKey: `${provider}:${event.id}`,
          description: 'Campaign funded',
          // Referenced to the escrow, not the campaign. "How much is still
          // held against this escrow" is answered by summing postings on this
          // reference, and a campaign can have several escrows.
          refType: 'escrow',
          refId: escrowId,
          currency: money.currency,
          legs: [
            { accountId: cash, direction: LedgerDirection.DEBIT, amount: money.amount },
            { accountId: escrow, direction: LedgerDirection.CREDIT, amount: money.amount },
          ],
        });

        // This is the moment the money is real, so this is where the escrow
        // becomes FUNDED and the brand's transaction stops being pending.
        // Scoped to PENDING_PAYMENT so a redelivered event cannot pull an
        // escrow back out of a later state.
        {
          const claimed = await this.prisma.escrow.updateMany({
            where: { id: escrowId, status: EscrowStatus.PENDING_PAYMENT },
            data: { status: EscrowStatus.FUNDED, fundedAt: new Date() },
          });
          /**
           * Not scoped to PENDING, unlike the escrow claim above.
           *
           * A declined attempt marks this row FAILED, and the brand then pays
           * successfully on the same escrow. Scoping to PENDING left it FAILED
           * forever against a FUNDED escrow, so `escrowStatus.lastPaymentFailed`
           * stayed true and the app kept telling a brand who had paid that
           * their payment had failed.
           */
          await this.prisma.transaction.updateMany({
            where: {
              referenceType: 'escrow',
              referenceId: escrowId,
              status: { in: [TransactionStatus.PENDING, TransactionStatus.FAILED] },
            },
            data: { status: TransactionStatus.COMPLETED, completedAt: new Date() },
          });

          /**
           * Announced here, because here is where it became true.
           *
           * `fundEscrow` used to tell the creator their money was secured while
           * the escrow was still PENDING_PAYMENT — at the moment a checkout
           * *opened*. This is the moment it closed.
           *
           * `updateMany` reports how many rows it changed, and that count is
           * the guard: a redelivered event finds the escrow already FUNDED,
           * changes nothing, and so announces nothing. The notifier
           * deduplicates too, but only within a minute — a provider retrying an
           * hour later would otherwise notify a second time.
           */
          if (claimed.count > 0) {
            await this.announceFunding(escrowId, provider, event.id);
          }
        }
        return 'PROCESSED';
      }

      case 'payout.paid': {
        // A creator's withdrawal actually left.
        //
        // Nothing moves here. `requestPayout` already posted exactly these two
        // legs when it reserved the money, keyed on the withdrawal — and this
        // handler used to post them again under the event's key, which is a
        // different key, so it was not deduplicated. The creator's available
        // balance was debited twice for one payout. The comment above this
        // block already said the balance had been reduced at request time; the
        // code did it anyway.
        //
        // What is left to record is that the transfer settled.
        if (!event.providerRef) return 'IGNORED';
        /**
         * `TRANSFER_ACKNOWLEDGED` is acceptance, not settlement.
         *
         * It normalises to 'unknown' and never reaches here, which is correct —
         * noted so the next person does not map it to payout.paid. Cashfree
         * documents a transfer as successful when status is SUCCESS *and*
         * status_code is COMPLETED; their TRANSFER_SUCCESS sample carries
         * SENT_TO_BENEFICIARY. We settle on TRANSFER_SUCCESS because that is
         * the provider's own success event and waiting for COMPLETED risks
         * withdrawals that never close. The provider's exact words are on the
         * event's metadata either way.
         */
        const updated = await this.prisma.withdrawal.updateMany({
          where: { providerTxId: event.providerRef, status: TransactionStatus.PENDING },
          data: { status: TransactionStatus.COMPLETED, completedAt: new Date() },
        });
        if (updated.count === 0) return 'IGNORED';

        // The creator's transaction list is the other half of the same fact,
        // and it used to be left saying COMPLETED from the moment the transfer
        // was queued. Now both rows change here, together.
        await this.prisma.transaction.updateMany({
          where: {
            providerTxId: event.providerRef,
            type: TransactionType.PAYOUT,
            status: TransactionStatus.PENDING,
          },
          data: { status: TransactionStatus.COMPLETED, completedAt: new Date() },
        });

        await this.notifier.notify({
          userId: (await this.prisma.withdrawal.findFirst({
            where: { providerTxId: event.providerRef },
            select: { userId: true },
          }))!.userId,
          key: `payout.paid:${event.providerRef}`,
          type: NotificationType.PAYMENT,
          title: 'Your payout has landed',
          body: money
            ? `${fromMinor(money.amount)} has been sent to your bank account.`
            : 'Your withdrawal has been sent to your bank account.',
          data: { providerTxId: event.providerRef },
        });

        return 'PROCESSED';
      }

      case 'refund.succeeded': {
        if (!money) return 'IGNORED';
        /**
         * Cashfree sends one event type for every refund outcome.
         *
         * `REFUND_STATUS_WEBHOOK` covers pending, failed and successful alike,
         * and this booked all three as settled — so a *failed* refund debited
         * ESCROW_HELD and credited PLATFORM_CASH, moving money that never left
         * the provider. Only SUCCESS moves the ledger; anything else is
         * recorded and left alone.
         */
        if (event.refundStatus && event.refundStatus.toUpperCase() !== 'SUCCESS') {
          return 'IGNORED';
        }

        /**
         * ── The refund this belongs to ────────────────────────────────
         *
         * Everything below this line is new, and it is new because this
         * handler used to do none of it: it debited ESCROW_HELD and credited
         * PLATFORM_CASH by whatever the event said, keyed only on the event
         * id, with a provider reference where an escrow should have been. No
         * escrow was resolved, no amount was checked against anything, no
         * currency was compared, and nothing stopped the account going
         * negative. `payment.succeeded` two hundred lines above validated five
         * different things before moving a paise; money leaving was guarded by
         * the signature alone.
         *
         * `refundRef` is the id we generated and sent, so it names the exact
         * `Refund` row. `providerRef` is the order id, which is the fallback
         * when the payload does not echo ours back.
         */
        const refund = await this.findRefundFor(event);
        if (!refund) {
          throw new Error(
            `Refund event ${event.id} (${event.refundRef ?? event.providerRef ?? 'no reference'}) matches no refund on record — refusing to post it to the ledger`,
          );
        }

        // Already settled: a redelivery, and the ledger key would dedup it
        // anyway. Returning early keeps the audit and notification below from
        // running twice.
        if (refund.status === RefundStatus.SUCCEEDED) return 'IGNORED';

        if (refund.amount !== money.amount) {
          throw new Error(
            `Refund ${refund.id} was requested for ${refund.amount} but the provider reports ${money.amount} — refusing to post it`,
          );
        }
        if (refund.currency.toUpperCase() !== money.currency.toUpperCase()) {
          throw new Error(
            `Refund ${refund.id} is in ${refund.currency} but the event says ${money.currency} — refusing to post it`,
          );
        }

        /**
         * ── One transaction, and the order inside it ──────────────────
         *
         * Two separate defects met here.
         *
         * The sufficiency check read the held balance, then the claim ran, then
         * the posting — three statements, no lock. Two refunds against one
         * escrow could each read the same balance, each decide there was room,
         * and both post; ESCROW_HELD went negative and the global
         * reconciliation still reported balanced, because each posting balanced
         * perfectly on its own.
         *
         * And the claim ran *before* the posting, which inverts the discipline
         * every other handler in this file follows. If the posting then failed,
         * the refund row already said SUCCEEDED, the retry hit the
         * already-settled guard above and returned early, and the money stayed
         * in ESCROW_HELD with nothing able to move it.
         *
         * Both are closed the same way: lock the escrow row, and do the read,
         * the posting and the claim as one atomic unit. Refunds on the same
         * escrow serialise on that row; refunds on different escrows do not
         * contend at all. If anything in here throws, nothing happened, the
         * webhook is marked FAILED, and the provider's retry does the whole
         * thing again from a clean state.
         */
        const cash = await this.ledger.accountFor({ type: LedgerAccountType.PLATFORM_CASH, currency: money.currency });
        const escrowAcct = await this.ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD, currency: money.currency });

        const settled = await this.prisma.$transaction(async (tx) => {
          // Serialises every refund settlement against this one escrow.
          await tx.$queryRaw`SELECT id FROM "Escrow" WHERE id = ${refund.escrowId} FOR UPDATE`;

          /**
           * And there has to be enough left to give back.
           *
           * Summed from the postings attributable to this escrow, not from a
           * column, because the column is what a bug would have corrupted. A
           * refund larger than what is actually held would drive ESCROW_HELD
           * negative — and the global reconciliation would still report
           * balanced, because the posting itself balances.
           */
          const held = await this.ledger.heldAgainstEscrow(refund.escrowId, tx);
          if (money.amount > held) {
            throw new Error(
              `Refund ${refund.id} for ${money.amount} exceeds the ${held} still held against escrow ${refund.escrowId} — refusing to post it`,
            );
          }

          await this.ledger.post(
            {
              idempotencyKey: `${provider}:${event.id}`,
              description: 'Refund to brand',
              /**
               * Referenced to the `Refund` row, which knows its escrow.
               *
               * This used to carry the provider's own reference, so a refund
               * posting could not be attributed to any escrow at all — which is
               * precisely why "how much is still held against this escrow" was
               * not computable and the integrity checker could not exist.
               */
              refType: 'refund',
              refId: refund.id,
              currency: money.currency,
              legs: [
                { accountId: escrowAcct, direction: LedgerDirection.DEBIT, amount: money.amount },
                { accountId: cash, direction: LedgerDirection.CREDIT, amount: money.amount },
              ],
            },
            tx,
          );

          /**
           * Claimed after the money moved, not before.
           *
           * Still conditional, so a redelivery that somehow reaches here finds
           * nothing to change — but the posting is keyed on the event id and is
           * idempotent on its own, so a repeat is a no-op either way.
           */
          const claimed = await tx.refund.updateMany({
            where: {
              id: refund.id,
              status: { in: [RefundStatus.REQUESTED, RefundStatus.PROCESSING, RefundStatus.UNKNOWN] },
            },
            data: {
              status: RefundStatus.SUCCEEDED,
              settledAt: new Date(),
              providerRef: event.refundRef ?? refund.providerRef,
            },
          });
          if (claimed.count === 0) return false;

          /**
           * The brand's own transaction list catches up with the money.
           *
           * Everything else about a settled refund was already recorded — the
           * ledger posting above, the audit row, the escrow's status and a
           * notification that says "your refund has been sent". The one place
           * a brand goes to read their money movements was not, so their list
           * showed the `ESCROW_FUND` debit going out and nothing coming back,
           * permanently unbalanced. `TransactionType.REFUND` exists for exactly
           * this and nothing wrote it.
           *
           * Positive, because `ESCROW_FUND` is written negative: this is money
           * returning. Inside the same transaction as the claim above, so the
           * row and the settlement are one fact — and `claimed.count` has
           * already made this block run once.
           */
          const brandWallet = await tx.wallet.upsert({
            where: { userId: refund.escrow.brandId },
            create: { userId: refund.escrow.brandId },
            update: {},
          });
          await tx.transaction.create({
            data: {
              userId: refund.escrow.brandId,
              walletId: brandWallet.id,
              type: TransactionType.REFUND,
              status: TransactionStatus.COMPLETED,
              amount: money.amount,
              fee: 0n,
              netAmount: money.amount,
              currency: money.currency,
              description: 'Refund returned to your account',
              referenceType: 'refund',
              referenceId: refund.id,
              ...(event.refundRef && { providerTxId: event.refundRef }),
              completedAt: new Date(),
            },
          });

          /**
           * The escrow catches up with the money.
           *
           * Only when nothing is left: a partial refund on a deal that also paid
           * the creator leaves the escrow where it was.
           *
           * DISPUTED becomes REFUNDED here, and nowhere else. Dispute resolution
           * used to write it the moment the provider *accepted* the request,
           * which is an acknowledgement rather than a settlement — so an escrow
           * read as refunded while its money was still held. CANCELLED keeps its
           * own status because a mutual exit is not a dispute outcome and the
           * trust metrics count them apart; it gets `refundedAt` instead.
           */
          if (money.amount === held) {
            await tx.escrow.updateMany({
              where: { id: refund.escrowId, status: EscrowStatus.DISPUTED },
              data: { status: EscrowStatus.REFUNDED, refundedAt: new Date() },
            });
            await tx.escrow.updateMany({
              where: { id: refund.escrowId, status: EscrowStatus.CANCELLED },
              data: { refundedAt: new Date() },
            });
          }
          return true;
        });

        if (!settled) return 'IGNORED';

        await this.audit.record({
          userId: refund.escrow.brandId,
          action: 'refund.settled',
          resourceType: 'refund',
          resourceId: refund.id,
          metadata: {
            escrowId: refund.escrowId,
            amount: money.amount.toString(),
            provider,
            eventId: event.id,
          },
        });

        await this.notifier.notify({
          userId: refund.escrow.brandId,
          key: `refund.settled:${refund.id}`,
          type: NotificationType.PAYMENT,
          title: 'Your refund has been sent',
          body: `${rupees(money.amount)} has been returned to the account you paid from. Your bank may take a few days to show it.`,
          data: { escrowId: refund.escrowId, refundId: refund.id },
        });

        return 'PROCESSED';
      }

      case 'payment.failed': {
        /**
         * The brand's card was declined, or they closed the sheet.
         *
         * Nothing to reverse — a failed payment never posted anything, which is
         * the whole reason the escrow starts at PENDING_PAYMENT. But "nothing
         * moved, so nothing to do" left the brand staring at a screen that said
         * *waiting for payment* forever, with no way to tell a bank that is
         * still deciding from a card that was refused twenty minutes ago.
         *
         * The escrow stays PENDING_PAYMENT deliberately: the deal is still
         * fundable and the brand can pay again on the same row. What changes is
         * the attempt — the brand's PENDING transaction becomes FAILED with a
         * reason, which is what `escrowStatus` reads back to the app.
         *
         * Cashfree maps both PAYMENT_FAILED_WEBHOOK and
         * PAYMENT_USER_DROPPED_WEBHOOK here, so this covers "declined" and
         * "abandoned" alike; from the platform's side they are the same fact.
         */
        if (!metadata.escrowId) {
          // Not an escrow payment. Fall through to the payout reversal below,
          // which is keyed on a provider reference rather than an escrow.
          return this.reversePayout(provider, event);
        }

        const escrow = await this.prisma.escrow.findUnique({
          where: { id: String(metadata.escrowId) },
          select: { id: true, brandId: true, status: true, amount: true },
        });
        if (!escrow) return 'IGNORED';
        // A payment that already succeeded is not undone by a late failure for
        // an earlier attempt on the same order.
        if (escrow.status !== EscrowStatus.PENDING_PAYMENT) return 'IGNORED';

        await this.prisma.transaction.updateMany({
          where: {
            referenceType: 'escrow',
            referenceId: escrow.id,
            status: TransactionStatus.PENDING,
          },
          data: { status: TransactionStatus.FAILED },
        });

        await this.audit.record({
          userId: escrow.brandId,
          action: 'escrow.payment_failed',
          resourceType: 'escrow',
          resourceId: escrow.id,
          metadata: { provider, eventId: event.id, amount: escrow.amount.toString() },
        });

        await this.notifier.notify({
          userId: escrow.brandId,
          key: `escrow.payment_failed:${escrow.id}:${event.id}`,
          type: NotificationType.ESCROW,
          title: 'Payment did not go through',
          body: `The ${rupees(escrow.amount)} payment was not completed, so nothing has been held yet. You can try again from the campaign.`,
          data: { escrowId: escrow.id, campaignId: metadata.campaignId },
        });

        return 'PROCESSED';
      }

      case 'payout.failed': {
        return this.reversePayout(provider, event);
      }

      default:
        // An event we do not model yet. Stored, not acted on — better than
        // guessing at money movement.
        return 'IGNORED';
    }
  }

  /**
   * A creator's withdrawal failed at the provider.
   *
   * Lifted out of the switch unchanged so `payment.failed` could stop sharing a
   * branch with it — the two cases have nothing in common except the word
   * "failed", and the escrow case was silently reaching this code and finding
   * no withdrawal to match.
   */
  private async reversePayout(provider: string, event: NormalisedEvent): Promise<'PROCESSED' | 'IGNORED'> {
    /**
     * The reservation has to be given back.
     *
     * "Nothing moved, so nothing to post" was wrong, and expensively so.
     * `requestPayout` debits the creator's available balance *before*
     * calling the provider — that debit is a reservation held against a
     * payout in flight. A transfer that throws synchronously is already
     * reversed there. A transfer the provider *accepts* and then fails
     * asynchronously arrives here, and nothing undid it: the creator's
     * balance stayed down, platform cash stayed up, and no payout existed
     * to explain either. Their money was simply gone.
     *
     * Keyed off the withdrawal so a redelivered failure cannot credit
     * twice, and scoped to a withdrawal that is not already resolved.
     */
    if (!event.providerRef) return 'IGNORED';

    const withdrawal = await this.prisma.withdrawal.findFirst({
      where: { providerTxId: event.providerRef },
      select: { id: true, userId: true, amount: true, currency: true, status: true },
    });
    if (!withdrawal) return 'IGNORED';

    /**
     * A settled payout that came back is not a payout that failed.
     *
     * This returned IGNORED, and the consequence was the creator's money
     * disappearing from the books: the bank bounced the transfer — a closed
     * account, a wrong IFSC — Cashfree sent TRANSFER_REVERSED, and nothing
     * happened. The withdrawal stayed COMPLETED, the ledger still showed the
     * money leaving the creator, and the money itself was sitting back at the
     * provider belonging to nobody.
     *
     * Handled as its own event rather than by relabelling the original,
     * because the two are financially different and the audit trail has to
     * keep both: the payout genuinely settled, and then it genuinely came
     * back. Nothing about the first posting is edited.
     */
    if (withdrawal.status === TransactionStatus.COMPLETED) {
      return this.reverseSettledPayout(withdrawal, event);
    }

    // Already failed or already reversed: leave it alone.
    if (withdrawal.status !== TransactionStatus.PENDING && withdrawal.status !== TransactionStatus.PROCESSING) {
      return 'IGNORED';
    }

    const available = await this.ledger.accountFor({
      type: LedgerAccountType.USER_AVAILABLE,
      userId: withdrawal.userId,
      currency: withdrawal.currency,
    });
    const cash = await this.ledger.accountFor({
      type: LedgerAccountType.PLATFORM_CASH,
      currency: withdrawal.currency,
    });

    await this.ledger.post({
      // The same key `requestPayout` uses for its synchronous reversal, so
      // the two paths cannot both refund the same withdrawal.
      idempotencyKey: `withdrawal-reversal:${withdrawal.id}`,
      description: 'Payout failed at the provider; reservation returned',
      refType: 'withdrawal',
      refId: withdrawal.id,
      currency: withdrawal.currency,
      legs: [
        { accountId: cash, direction: LedgerDirection.DEBIT, amount: withdrawal.amount },
        { accountId: available, direction: LedgerDirection.CREDIT, amount: withdrawal.amount },
      ],
    });

    /*
     * The claim decides whether the rest of this runs.
     *
     * The status was read at the top and the writes are down here, which holds
     * against a second delivery arriving later — it reads FAILED and returns
     * IGNORED — and not against two arriving together. Cashfree has more than
     * one way to say a transfer did not happen (`TRANSFER_FAILED`,
     * `TRANSFER_REJECTED`), they carry different event ids so the webhook
     * table does not collapse them, and the reversal posting below is keyed on
     * the withdrawal, so the loser's `ledger.post` returns the winner's row
     * without complaint and carries straight on to credit the wallet a second
     * time. `reverseSettledPayout` already claims before it writes.
     */
    /*
     * The claim and everything it authorises commit together.
     *
     * Three separate statements had a window the retry could not heal: a crash
     * after the claim leaves the withdrawal FAILED with the wallet never
     * credited, and the redelivery then reads FAILED, matches nothing and
     * returns IGNORED — so the cache stays behind the ledger permanently.
     * Before the claim existed a retry would have credited it (twice, under two
     * simultaneous failure events, which is why the claim is there), so this
     * window is one the fix introduced and one transaction closes.
     *
     * `reverseSettledPayout` beside this already works this way. The ledger
     * posting stays outside: it is keyed on the withdrawal and idempotent, so a
     * replay reuses it rather than writing a second.
     */
    const applied = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.withdrawal.updateMany({
        where: { id: withdrawal.id, status: { in: [TransactionStatus.PENDING, TransactionStatus.PROCESSING] } },
        data: {
          status: TransactionStatus.FAILED,
          failedReason: 'The payout failed at the provider. The amount is back in your balance.',
        },
      });
      if (claimed.count === 0) return false;

      // And the transaction row, which is what the creator's history shows.
      await tx.transaction.updateMany({
        where: {
          providerTxId: event.providerRef,
          type: TransactionType.PAYOUT,
          status: TransactionStatus.PENDING,
        },
        data: { status: TransactionStatus.FAILED },
      });

    /**
     * The wallet cache mirrors the ledger; leaving it down would show the
     * creator a balance they can no longer spend.
     *
     * `totalWithdrawn` has to come back too. `requestPayout` increments it when
     * the transfer is *queued*, and only `balance` was being restored — so
     * after a failed payout the creator's lifetime "withdrawn" figure
     * permanently included money that never left, and the two halves of the
     * same screen disagreed.
     */
      await tx.wallet.updateMany({
        where: { userId: withdrawal.userId },
        data: {
          balance: { increment: withdrawal.amount },
          totalWithdrawn: { decrement: withdrawal.amount },
        },
      });

      return true;
    });

    return applied ? 'PROCESSED' : 'IGNORED';
  }

  /**
   * Money that went out and came back.
   *
   * A new balanced posting under its own key, never an edit of the original.
   * The creator's available balance is restored because the money is genuinely
   * theirs again — it is at the provider, not at their bank — and the original
   * reservation posting stays exactly as it was, which is what lets anyone
   * reading the ledger see the full sequence rather than a rewritten story.
   *
   * `REVERSED` rather than `FAILED`: the payout did not fail. It succeeded and
   * was undone, and a creator asking "what happened to my ₹5,000" deserves the
   * true answer.
   */
  private async reverseSettledPayout(
    withdrawal: { id: string; userId: string; amount: bigint; currency: string; status: TransactionStatus },
    event: NormalisedEvent,
  ): Promise<'PROCESSED' | 'IGNORED'> {
    const available = await this.ledger.accountFor({
      type: LedgerAccountType.USER_AVAILABLE,
      userId: withdrawal.userId,
      currency: withdrawal.currency,
    });
    const cash = await this.ledger.accountFor({
      type: LedgerAccountType.PLATFORM_CASH,
      currency: withdrawal.currency,
    });

    /**
     * The posting and the claim, as one unit.
     *
     * These were two statements with the claim first, which inverts the
     * discipline `payment.succeeded` and the pre-settlement reversal both
     * follow. A claim that succeeded and a posting that then failed left the
     * withdrawal REVERSED with no ledger credit — and the redelivery found it
     * no longer COMPLETED, matched nothing, and returned. The creator's money
     * simply never came back.
     *
     * In one transaction the two cannot come apart: either the reversal is
     * fully recorded or the webhook fails and the provider's retry does it
     * again from an untouched state.
     */
    const reversed = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.withdrawal.updateMany({
        where: { id: withdrawal.id, status: TransactionStatus.COMPLETED },
        data: {
          status: TransactionStatus.REVERSED,
          reversedAt: new Date(),
          failedReason:
            'The bank returned this payout after it had been sent. The amount is back in your balance.',
        },
      });
      if (claimed.count === 0) return false;

      await this.ledger.post(
        {
          /**
           * A key of its own.
           *
           * Deliberately not `withdrawal-reversal:{id}` — that key belongs to
           * the reversal of a payout that never settled, and sharing it would
           * let one of the two swallow the other. A payout can fail before
           * settlement *or* be reversed after it, never both, but the keys must
           * still be distinct or the invariant checker cannot tell them apart.
           */
          idempotencyKey: `withdrawal-settled-reversal:${withdrawal.id}`,
          description: 'Settled payout reversed by the provider',
          refType: 'withdrawal',
          refId: withdrawal.id,
          currency: withdrawal.currency,
          legs: [
            { accountId: cash, direction: LedgerDirection.DEBIT, amount: withdrawal.amount },
            { accountId: available, direction: LedgerDirection.CREDIT, amount: withdrawal.amount },
          ],
        },
        tx,
      );

      // The cache follows the ledger, both halves of it, in the same unit.
      await tx.wallet.updateMany({
        where: { userId: withdrawal.userId },
        data: {
          balance: { increment: withdrawal.amount },
          totalWithdrawn: { decrement: withdrawal.amount },
        },
      });
      return true;
    });

    if (!reversed) return 'IGNORED';

    await this.prisma.transaction.updateMany({
      where: {
        providerTxId: event.providerRef,
        type: TransactionType.PAYOUT,
        status: TransactionStatus.COMPLETED,
      },
      data: { status: TransactionStatus.REVERSED },
    });

    await this.audit.record({
      userId: withdrawal.userId,
      action: 'payout.reversed_after_settlement',
      resourceType: 'withdrawal',
      resourceId: withdrawal.id,
      changes: {
        before: { status: TransactionStatus.COMPLETED },
        after: { status: TransactionStatus.REVERSED },
      },
      metadata: {
        amount: withdrawal.amount.toString(),
        providerTxId: event.providerRef ?? null,
        eventId: event.id,
      },
    });

    await this.notifier.notify({
      userId: withdrawal.userId,
      key: `payout.reversed:${withdrawal.id}`,
      type: NotificationType.PAYMENT,
      title: 'Your payout was returned',
      body: `${rupees(withdrawal.amount)} was sent but your bank returned it, so it is back in your Instilify balance. Check your payout account details before trying again.`,
      data: { withdrawalId: withdrawal.id },
    });

    return 'PROCESSED';
  }
}
