import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';

@Injectable()
export class StripeService {
  private stripe: Stripe | null = null;

  constructor(private config: ConfigService) {
    const key = config.get('STRIPE_SECRET_KEY', '');
    if (key) {
      this.stripe = new Stripe(key);
    }
  }

  private requireStripe(): Stripe {
    if (!this.stripe) throw new Error('Stripe is not configured. Set STRIPE_SECRET_KEY in .env');
    return this.stripe;
  }

  /** Create a Stripe Connect account for a creator. */
  async createConnectAccount(email: string, name: string) {
    return this.requireStripe().accounts.create({
      type: 'express',
      email,
      business_type: 'individual',
      individual: { first_name: name.split(' ')[0], last_name: name.split(' ').slice(1).join(' ') || name },
      capabilities: { transfers: { requested: true } },
    });
  }

  /** Get the onboarding link for a connected account. */
  async getOnboardingLink(accountId: string, returnUrl: string) {
    return this.requireStripe().accountLinks.create({
      account: accountId,
      refresh_url: returnUrl,
      return_url: returnUrl,
      type: 'account_onboarding',
    });
  }

  /** Create a PaymentIntent for campaign escrow funding. */
  async createPaymentIntent(amount: number, currency: string, metadata: Record<string, string>) {
    return this.requireStripe().paymentIntents.create({
      amount,
      currency,
      metadata,
    });
  }

  /** Transfer funds from platform to connected account (creator payout). */
  async createTransfer(
    amount: number,
    destinationAccountId: string,
    description: string,
    currency = 'inr',
  ) {
    return this.requireStripe().transfers.create({
      amount,
      currency,
      destination: destinationAccountId,
      description,
    });
  }

  /** Get balance for the platform account. */
  async getBalance() {
    return this.requireStripe().balance.retrieve();
  }

  /** Verify a webhook signature. */
  constructWebhookEvent(body: Buffer, signature: string) {
    return this.requireStripe().webhooks.constructEvent(
      body,
      signature,
      this.config.get('STRIPE_WEBHOOK_SECRET', ''),
    );
  }
}
