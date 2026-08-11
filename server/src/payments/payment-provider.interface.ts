/**
 * The boundary between Instilify and whoever moves the money.
 *
 * The application codes against this, never against a provider SDK, which is
 * what let Stripe be removed and Cashfree put in its place without the
 * campaign, wallet, dispute or ledger code changing at all.
 *
 * Cashfree is the India provider: Stripe cannot pay Indian creators out from
 * an Indian platform, so it could never have closed the loop here.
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
 * have to know that Cashfree says `PAYMENT_SUCCESS_WEBHOOK` and Razorpay says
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
   *
   * `timestamp` is passed through for providers that sign it alongside the
   * body (Cashfree does; it is what stops an old body being replayed).
   */
  verifyWebhook(rawBody: Buffer, signature: string, timestamp?: string): NormalisedEvent;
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
