import { Injectable, Logger } from '@nestjs/common';
import { EscrowStatus, LedgerAccountType, LedgerDirection, TransactionStatus } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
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
@Injectable()
export class WebhooksService {
  private readonly log = new Logger(WebhooksService.name);

  constructor(
    private prisma: PrismaService,
    private ledger: LedgerService,
    private metrics: MetricsService,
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
      await this.prisma.webhookEvent.create({
        data: {
          provider,
          eventId: event.id,
          type: event.type,
          payload: event.raw as never,
        },
      });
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

  private async apply(provider: string, event: NormalisedEvent): Promise<'PROCESSED' | 'IGNORED'> {
    const { money, metadata } = event;

    switch (event.type) {
      case 'payment.succeeded': {
        // A brand funded a campaign. Money arrives at the provider and is held
        // against the campaign until a milestone is approved.
        if (!money) return 'IGNORED';
        const cash = await this.ledger.accountFor({ type: LedgerAccountType.PLATFORM_CASH, currency: money.currency });
        const escrow = await this.ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD, currency: money.currency });

        await this.ledger.post({
          idempotencyKey: `${provider}:${event.id}`,
          description: 'Campaign funded',
          // Referenced to the escrow, not the campaign. "How much is still
          // held against this escrow" is answered by summing postings on this
          // reference, and a campaign can have several escrows.
          refType: metadata.escrowId ? 'escrow' : 'campaign',
          refId: metadata.escrowId ?? metadata.campaignId,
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
        if (metadata.escrowId) {
          await this.prisma.escrow.updateMany({
            where: { id: metadata.escrowId, status: EscrowStatus.PENDING_PAYMENT },
            data: { status: EscrowStatus.FUNDED, fundedAt: new Date() },
          });
          await this.prisma.transaction.updateMany({
            where: {
              referenceType: 'escrow',
              referenceId: metadata.escrowId,
              status: TransactionStatus.PENDING,
            },
            data: { status: TransactionStatus.COMPLETED },
          });
        }
        return 'PROCESSED';
      }

      case 'payout.paid': {
        // A creator's withdrawal actually left. Their available balance was
        // reduced when they requested it; this confirms the cash side.
        if (!money || !metadata.userId) return 'IGNORED';
        const available = await this.ledger.accountFor({
          type: LedgerAccountType.USER_AVAILABLE,
          userId: metadata.userId,
          currency: money.currency,
        });
        const cash = await this.ledger.accountFor({ type: LedgerAccountType.PLATFORM_CASH, currency: money.currency });

        await this.ledger.post({
          idempotencyKey: `${provider}:${event.id}`,
          description: 'Payout settled',
          refType: 'payout',
          refId: event.providerRef,
          currency: money.currency,
          legs: [
            { accountId: available, direction: LedgerDirection.DEBIT, amount: money.amount },
            { accountId: cash, direction: LedgerDirection.CREDIT, amount: money.amount },
          ],
        });
        return 'PROCESSED';
      }

      case 'refund.succeeded': {
        if (!money) return 'IGNORED';
        const cash = await this.ledger.accountFor({ type: LedgerAccountType.PLATFORM_CASH, currency: money.currency });
        const escrow = await this.ledger.accountFor({ type: LedgerAccountType.ESCROW_HELD, currency: money.currency });

        await this.ledger.post({
          idempotencyKey: `${provider}:${event.id}`,
          description: 'Refund to brand',
          refType: 'refund',
          refId: event.providerRef,
          currency: money.currency,
          legs: [
            { accountId: escrow, direction: LedgerDirection.DEBIT, amount: money.amount },
            { accountId: cash, direction: LedgerDirection.CREDIT, amount: money.amount },
          ],
        });
        return 'PROCESSED';
      }

      case 'payment.failed':
      case 'payout.failed':
        // Nothing moved, so nothing to post. Recorded so support can see it.
        return 'IGNORED';

      default:
        // An event we do not model yet. Stored, not acted on — better than
        // guessing at money movement.
        return 'IGNORED';
    }
  }
}
