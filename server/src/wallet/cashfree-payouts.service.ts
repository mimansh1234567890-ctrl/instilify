import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ProviderNotConfiguredError } from '../payments/payment-provider.interface';

/**
 * Registering a creator as a payout beneficiary.
 *
 * This is the Cashfree replacement for Stripe Connect onboarding, and the
 * shape of the product changes with it. Stripe hosted a page the creator was
 * redirected to; Cashfree has no such page — the app collects the account
 * details and registers a *beneficiary*, and payouts are then addressed to
 * that beneficiary id.
 *
 * A creator supplies either a bank account (number + IFSC) or a UPI VPA.
 * Neither is stored here: the details go to Cashfree and only the beneficiary
 * id comes back and is kept, so this service never becomes a store of bank
 * account numbers.
 *
 * **Not verified against a sandbox** — no credentials exist. Written to the
 * documented API; nothing reports success it did not observe.
 */

export type BeneficiaryDetails = {
  name: string;
  email: string;
  phone: string;
  /** Either a bank account… */
  bankAccount?: string;
  ifsc?: string;
  /** …or a UPI address. */
  vpa?: string;
};

@Injectable()
export class CashfreePayoutsService {
  constructor(private config: ConfigService) {}

  isConfigured(): boolean {
    return !!this.config.get<string>('CASHFREE_CLIENT_ID') && !!this.config.get<string>('CASHFREE_CLIENT_SECRET');
  }

  private base(): string {
    return this.config.get<string>('CASHFREE_ENV') === 'production'
      ? 'https://payout-api.cashfree.com'
      : 'https://payout-gamma.cashfree.com';
  }

  private headers(): Record<string, string> {
    const id = this.config.get<string>('CASHFREE_CLIENT_ID');
    const secret = this.config.get<string>('CASHFREE_CLIENT_SECRET');
    if (!id || !secret) throw new ProviderNotConfiguredError('cashfree payouts');
    return {
      'Content-Type': 'application/json',
      'x-client-id': id,
      'x-client-secret': secret,
      'x-api-version': this.config.get<string>('CASHFREE_PAYOUT_API_VERSION') ?? '2024-01-01',
    };
  }

  /**
   * Creates the beneficiary and returns its id.
   *
   * The id is generated here from the user id rather than accepted from the
   * client — a client-supplied beneficiary id would let one creator address
   * another's payouts.
   */
  async createBeneficiary(userId: string, details: BeneficiaryDetails): Promise<string> {
    const hasBank = Boolean(details.bankAccount && details.ifsc);
    const hasVpa = Boolean(details.vpa);
    if (!hasBank && !hasVpa) {
      throw new BadRequestException('Provide either a bank account with IFSC, or a UPI ID');
    }

    const beneficiaryId = `creator_${userId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50);

    const res = await fetch(`${this.base()}/beneficiary`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        beneficiary_id: beneficiaryId,
        beneficiary_name: details.name,
        beneficiary_instrument_details: hasBank
          ? { bank_account_number: details.bankAccount, bank_ifsc: details.ifsc }
          : { vpa: details.vpa },
        beneficiary_contact_details: {
          beneficiary_email: details.email,
          beneficiary_phone: details.phone,
        },
      }),
    });

    const text = await res.text();
    // A beneficiary that already exists is success for our purposes: the id is
    // derived from the user, so it is the same creator re-registering.
    if (!res.ok && !/already exists/i.test(text)) {
      throw new BadRequestException(`Could not register payout account: ${text.slice(0, 300)}`);
    }

    return beneficiaryId;
  }
}
