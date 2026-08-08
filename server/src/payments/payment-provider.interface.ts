/**
 * The boundary between Instilify and whoever moves the money.
 *
 * Stripe is not available in every market Instilify targets, and India needs
 * Razorpay. Coding the application against this interface rather than against
 * one SDK is what lets a second provider be added without touching the
 * campaign, wallet or ledger code.
 *
 * Amounts are integers in the currency's minor unit, matching the ledger.
 */

export type Money = { amount: bigint; currency: string };

export type IntentResult = {
  /** Provider's id for the charge, stored so webhooks can be matched to it. */
  providerRef: string;
  /** Handed to the client SDK to complete the payment. Never a secret key. */
  clientSecret?: string;
  status: 'requires_action' | 'processing' | 'succeeded' | 'failed';
};

export type TransferResult = {
  providerRef: string;
  status: 'pending' | 'paid' | 'failed';
};

/**
 * A provider event, normalised.
 *
 * Each provider names things differently; the rest of the system should not
 * have to know that Stripe says `payment_intent.succeeded` and Razorpay says
 * `payment.captured`.
 */
export type NormalisedEventType =
  | 'payment.succeeded'
  | 'payment.failed'
  | 'payout.paid'
  | 'payout.failed'
  | 'refund.succeeded'
  | 'unknown';

export type NormalisedEvent = {
  /** The provider's own event id — the idempotency key for redelivery. */
  id: string;
  type: NormalisedEventType;
  /** The charge/transfer this event is about. */
  providerRef?: string;
  money?: Money;
  metadata: Record<string, string>;
  /** Kept so an unrecognised event can still be inspected later. */
  raw: unknown;
};

export interface PaymentProvider {
  readonly name: string;

  /** False when the provider has no credentials configured. */
  isConfigured(): boolean;

  /** Money in: a brand funding a campaign. */
  createIntent(params: {
    money: Money;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<IntentResult>;

  /** Money out: paying a creator. */
  createTransfer(params: {
    money: Money;
    destinationAccountId: string;
    description: string;
    idempotencyKey: string;
  }): Promise<TransferResult>;

  refund(params: { providerRef: string; money?: Money; idempotencyKey: string }): Promise<{ providerRef: string }>;

  /**
   * Verifies the signature over the *raw* body and returns the normalised
   * event. Must throw when the signature does not match — an unverified
   * webhook is an unauthenticated request that moves money.
   */
  verifyWebhook(rawBody: Buffer, signature: string): NormalisedEvent;
}

/** Thrown when a provider is called without credentials configured. */
export class ProviderNotConfiguredError extends Error {
  constructor(provider: string) {
    super(`${provider} is not configured on this server`);
    this.name = 'ProviderNotConfiguredError';
  }
}

/**
 * Injection token. Consumers ask for the interface, and the module decides
 * which adapter satisfies it — that decision belongs in one place, not spread
 * across every service that moves money.
 */
export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');
