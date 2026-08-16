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
  /**
   * The **merchant** id we chose for this charge — the one webhooks echo back
   * and the one refund URLs take. Stored so a webhook can be matched to it.
   */
  providerRef: string;
  /** The provider's own internal id, for dashboard lookups. Never used in a URL. */
  providerId?: string;
  /** Handed to the client SDK to complete the payment. Never a secret key. */
  clientSecret?: string;
  status: 'requires_action' | 'processing' | 'succeeded' | 'failed';
};

export type TransferResult = {
  /** The merchant transfer id, which is what settlement webhooks carry. */
  providerRef: string;
  providerId?: string;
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
  /**
   * The provider's own status for a refund event.
   *
   * Cashfree sends one webhook type for every refund outcome, so without this
   * a *failed* refund was booked as a completed one and moved the ledger.
   */
  refundStatus?: string;
  /**
   * The refund's own identifier, distinct from the order's.
   *
   * `providerRef` on a refund event is the *order* id, which is what links it
   * to an escrow. This is the refund id we generated and sent, which is what
   * links it to the one `Refund` row that asked for it. Both are needed: an
   * escrow can have more than one refund over its life.
   */
  refundRef?: string;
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

  /**
   * The reference this provider will use for a transfer with this key.
   *
   * Exists so the caller can store the matching key **before** making the
   * call, rather than reading it out of the response — a crash in between used
   * to leave a withdrawal with no `providerTxId`, unmatchable by either the
   * settlement or the failure webhook, while the money had already left.
   *
   * On the interface rather than imported from the adapter, because every
   * provider truncates or formats ids its own way and `WalletService` must not
   * know which one is configured.
   */
  transferRefFor(idempotencyKey: string): string;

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

/**
 * The provider may or may not have acted, and we cannot tell.
 *
 * A timeout, a dropped connection or a 5xx is **not** a failure. The request
 * reached Cashfree or it did not, the refund was queued or it was not, and the
 * one thing we know for certain is that we do not know. Every money path used
 * to collapse this into failure — reversing a reservation, rolling an escrow
 * back to spendable — which is exactly wrong when the provider did act.
 *
 * Distinct from a definitive refusal (a 4xx with the provider's own reason),
 * which genuinely means nothing moved and is safe to retry.
 */
export class ProviderUnknownError extends Error {
  constructor(
    readonly operation: string,
    readonly cause: string,
  ) {
    super(`${operation}: the provider did not give a definitive answer (${cause})`);
    this.name = 'ProviderUnknownError';
  }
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
