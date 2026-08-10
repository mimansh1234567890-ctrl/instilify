import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';

import {
  ProviderNotConfiguredError,
  type IntentResult,
  type NormalisedEvent,
  type NormalisedEventType,
  type PaymentProvider,
  type TransferResult,
} from './payment-provider.interface';

/** Stripe's event names, mapped to ours. */
const EVENT_MAP: Record<string, NormalisedEventType> = {
  'payment_intent.succeeded': 'payment.succeeded',
  'payment_intent.payment_failed': 'payment.failed',
  'transfer.paid': 'payout.paid',
  'transfer.failed': 'payout.failed',
  'payout.paid': 'payout.paid',
  'payout.failed': 'payout.failed',
  'charge.refunded': 'refund.succeeded',
};

@Injectable()
export class StripeProvider implements PaymentProvider {
  readonly name = 'stripe';
  private client?: Stripe;

  constructor(private config: ConfigService) {}

  isConfigured(): boolean {
    return !!this.config.get<string>('STRIPE_SECRET_KEY');
  }

  /** Built on first use so an unconfigured server still boots. */
  private stripe(): Stripe {
    const key = this.config.get<string>('STRIPE_SECRET_KEY');
    if (!key) throw new ProviderNotConfiguredError(this.name);
    this.client ??= new Stripe(key);
    return this.client;
  }

  async createIntent(params: {
    money: { amount: bigint; currency: string };
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<IntentResult> {
    const intent = await this.stripe().paymentIntents.create(
      {
        // Stripe also works in minor units, so no conversion is needed — but
        // it takes a number, and the ledger keeps bigint.
        amount: Number(params.money.amount),
        currency: params.money.currency.toLowerCase(),
        metadata: params.metadata,
        automatic_payment_methods: { enabled: true },
      },
      // Stripe deduplicates on this, so a retried request cannot double-charge.
      { idempotencyKey: params.idempotencyKey },
    );

    return {
      providerRef: intent.id,
      clientSecret: intent.client_secret ?? undefined,
      status: intent.status === 'succeeded' ? 'succeeded' : 'processing',
    };
  }

  async createTransfer(params: {
    money: { amount: bigint; currency: string };
    destinationAccountId: string;
    description: string;
    idempotencyKey: string;
  }): Promise<TransferResult> {
    const transfer = await this.stripe().transfers.create(
      {
        amount: Number(params.money.amount),
        currency: params.money.currency.toLowerCase(),
        destination: params.destinationAccountId,
        description: params.description,
      },
      { idempotencyKey: params.idempotencyKey },
    );
    return { providerRef: transfer.id, status: 'pending' };
  }

  async refund(params: { providerRef: string; money?: { amount: bigint; currency: string }; idempotencyKey: string }) {
    const refund = await this.stripe().refunds.create(
      {
        payment_intent: params.providerRef,
        ...(params.money && { amount: Number(params.money.amount) }),
      },
      { idempotencyKey: params.idempotencyKey },
    );
    return { providerRef: refund.id };
  }

  verifyWebhook(rawBody: Buffer, signature: string): NormalisedEvent {
    const secret = this.config.get<string>('STRIPE_WEBHOOK_SECRET');
    if (!secret) throw new ProviderNotConfiguredError(`${this.name} webhooks`);

    // Throws on a bad signature, which is the point: an unverified webhook is
    // an unauthenticated request asking to move money.
    const event = this.stripe().webhooks.constructEvent(rawBody, signature, secret);
    const object = event.data.object as Record<string, any>;

    const type = EVENT_MAP[event.type] ?? 'unknown';

    // On `charge.refunded` the object is the Charge, and its `amount` is what
    // was originally charged — not what came back. A partial refund therefore
    // reported the full charge, and the ledger moved more out of escrow than
    // the provider actually returned. `amount_refunded` is the refunded total.
    const amount =
      type === 'refund.succeeded' && typeof object?.amount_refunded === 'number'
        ? object.amount_refunded
        : object?.amount;

    return {
      id: event.id,
      type,
      providerRef: object?.id,
      money:
        typeof amount === 'number'
          ? { amount: BigInt(amount), currency: (object.currency ?? 'inr').toUpperCase() }
          : undefined,
      metadata: (object?.metadata ?? {}) as Record<string, string>,
      raw: event,
    };
  }
}
