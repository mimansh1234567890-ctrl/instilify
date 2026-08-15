import { createHmac } from 'crypto';

import {
  CashfreeProvider,
  normalisePhone,
  paiseToRupeeString,
  providerRefFor,
  rupeesToPaise,
} from '../cashfree.provider';
import { beneficiaryName } from '../../wallet/cashfree-payouts.service';
import { ProviderNotConfiguredError } from '../payment-provider.interface';

/**
 * The unit boundary, which is the sharpest edge in the Cashfree adapter.
 *
 * The ledger is paise (BigInt); Cashfree's API is rupees as a decimal. Stripe
 * took minor units, so the old adapter passed amounts straight through —
 * doing that here would divide or multiply every transaction by a hundred.
 * These pin the conversion in both directions, including the cases where a
 * float would quietly lose the money.
 */

describe('paiseToRupeeString', () => {
  it('converts whole rupees', () => {
    expect(paiseToRupeeString(1_900_000n)).toBe('19000.00');
    expect(paiseToRupeeString(100n)).toBe('1.00');
  });

  it('keeps both decimal places', () => {
    expect(paiseToRupeeString(1n)).toBe('0.01');
    expect(paiseToRupeeString(10n)).toBe('0.10');
    expect(paiseToRupeeString(105n)).toBe('1.05');
    expect(paiseToRupeeString(199n)).toBe('1.99');
  });

  it('handles zero and negatives', () => {
    expect(paiseToRupeeString(0n)).toBe('0.00');
    expect(paiseToRupeeString(-2_550n)).toBe('-25.50');
  });

  it('does not lose precision on amounts a float would round', () => {
    // 0.1 + 0.2 !== 0.3 is why this codebase is BigInt throughout; the
    // conversion must not reintroduce it at the very last step.
    expect(paiseToRupeeString(1_000_000_007n)).toBe('10000000.07');
    expect(paiseToRupeeString(999_999_999_99n)).toBe('999999999.99');
  });
});

describe('rupeesToPaise', () => {
  it('reads decimals back exactly', () => {
    expect(rupeesToPaise('19000.00')).toBe(1_900_000n);
    expect(rupeesToPaise('1.05')).toBe(105n);
    expect(rupeesToPaise('0.01')).toBe(1n);
  });

  it('accepts a number as well as a string', () => {
    expect(rupeesToPaise(25.5)).toBe(2_550n);
    expect(rupeesToPaise(100)).toBe(10_000n);
  });

  it('pads a single decimal place rather than dropping it', () => {
    // "1.5" is one rupee fifty paise, not one rupee five paise.
    expect(rupeesToPaise('1.5')).toBe(150n);
  });

  it('handles a missing decimal and negatives', () => {
    expect(rupeesToPaise('42')).toBe(4_200n);
    expect(rupeesToPaise('-25.50')).toBe(-2_550n);
  });

  it('round-trips every amount the product actually charges', () => {
    // ₹1 through ₹1,00,000, plus the odd ones.
    for (const paise of [100n, 1_000n, 10_000n, 500_000n, 2_000_000n, 10_000_000n, 1n, 99n, 1_900_000n]) {
      expect(rupeesToPaise(paiseToRupeeString(paise))).toBe(paise);
    }
  });
});

/**
 * The signature is the authentication.
 *
 * `/webhooks/cashfree` sits outside every guard — it has to, because the caller
 * is Cashfree and not a user — and it moves money. So this HMAC is the entire
 * access control on the funding path, and until now it had no tests at all.
 *
 * Cashfree signs `timestamp + rawBody` with the client secret, base64.
 */
describe('verifyWebhook', () => {
  const SECRET = 'test-webhook-secret';
  const provider = new CashfreeProvider({
    get: (key: string) =>
      ({ CASHFREE_CLIENT_ID: 'test-id', CASHFREE_CLIENT_SECRET: SECRET })[key],
  } as never);

  const payload = {
    type: 'PAYMENT_SUCCESS_WEBHOOK',
    data: {
      order: {
        order_id: 'order_1',
        order_amount: 3000,
        order_currency: 'INR',
        order_tags: { escrowId: 'esc-1', campaignId: 'camp-1' },
      },
      payment: { cf_payment_id: 'cfpay_1', payment_amount: 3000 },
    },
  };

  const sign = (body: string, timestamp: string, secret = SECRET) =>
    createHmac('sha256', secret).update(timestamp + body).digest('base64');

  const deliver = (
    over: { body?: string; timestamp?: string; signature?: string } = {},
  ) => {
    const body = over.body ?? JSON.stringify(payload);
    const timestamp = over.timestamp ?? '1755000000';
    return provider.verifyWebhook(
      Buffer.from(body),
      over.signature ?? sign(body, timestamp),
      timestamp,
    );
  };

  it('accepts a correctly signed event', () => {
    expect(deliver().type).toBe('payment.succeeded');
  });

  it('reads the amount in paise, not rupees', () => {
    // The whole file exists because these are not the same number.
    expect(deliver().money).toEqual({ amount: 300_000n, currency: 'INR' });
  });

  it('carries the order tags through as metadata', () => {
    // This is how the handler knows which escrow was paid for. Losing it would
    // fund nothing and look like success.
    expect(deliver().metadata).toEqual({ escrowId: 'esc-1', campaignId: 'camp-1' });
  });

  it('uses the provider payment id as the event id', () => {
    // Which is the idempotency key for a redelivery.
    expect(deliver().id).toBe('cfpay_1');
  });

  it('rejects a signature made with a different secret', () => {
    expect(() => deliver({ signature: sign(JSON.stringify(payload), '1755000000', 'wrong') })).toThrow(
      'Invalid webhook signature',
    );
  });

  it('rejects a body changed after signing', () => {
    // The attack this exists to stop: a genuine ₹3,000 payload edited to
    // ₹300,000 in transit.
    const signature = sign(JSON.stringify(payload), '1755000000');
    const tampered = JSON.stringify({
      ...payload,
      data: { ...payload.data, payment: { cf_payment_id: 'cfpay_1', payment_amount: 300000 } },
    });
    expect(() => deliver({ body: tampered, signature })).toThrow('Invalid webhook signature');
  });

  it('rejects a valid body replayed under a new timestamp', () => {
    // The timestamp is inside the signed payload, which is the property that
    // makes an intercepted body worthless later.
    const signature = sign(JSON.stringify(payload), '1755000000');
    expect(() => deliver({ timestamp: String(Date.now()), signature })).toThrow(
      'Invalid webhook signature',
    );
  });

  it('rejects an event with no timestamp rather than signing without one', () => {
    expect(() =>
      provider.verifyWebhook(Buffer.from(JSON.stringify(payload)), 'whatever', undefined),
    ).toThrow('Missing webhook timestamp');
  });

  it('rejects a signature of the wrong length without comparing bytes', () => {
    // timingSafeEqual throws on mismatched lengths; the guard in front of it is
    // what turns that into a refusal rather than a 500.
    expect(() => deliver({ signature: 'short' })).toThrow('Invalid webhook signature');
  });

  it('refuses to verify anything when no secret is configured', () => {
    const unconfigured = new CashfreeProvider({ get: () => undefined } as never);
    expect(() => unconfigured.verifyWebhook(Buffer.from('{}'), 'sig', '1')).toThrow(
      ProviderNotConfiguredError,
    );
  });

  it('normalises a failed payment rather than treating it as unknown', () => {
    const failed = JSON.stringify({ ...payload, type: 'PAYMENT_FAILED_WEBHOOK' });
    expect(deliver({ body: failed }).type).toBe('payment.failed');
  });

  it('treats an abandoned checkout as a failed payment', () => {
    const dropped = JSON.stringify({ ...payload, type: 'PAYMENT_USER_DROPPED_WEBHOOK' });
    expect(deliver({ body: dropped }).type).toBe('payment.failed');
  });

  it('marks an event type it does not model as unknown rather than guessing', () => {
    const odd = JSON.stringify({ ...payload, type: 'SOME_NEW_WEBHOOK' });
    expect(deliver({ body: odd }).type).toBe('unknown');
  });
});

/**
 * The identifiers Cashfree will actually accept.
 *
 * Every case here is a documented constraint that the adapter violated, and
 * none of them could fail locally: without credentials the request is never
 * sent, so the first real sandbox call would have been the first time any of
 * it was checked.
 */
describe('providerRefFor', () => {
  const camp = '3f2a1b4c-5d6e-7f80-9a1b-2c3d4e5f6071';
  const key = (creator: string, amount: number) => `escrow-fund:${camp}:${creator}:${amount}`;

  it('does not collide for two creators on one campaign', () => {
    // The bug: the funding key is 92 characters and slicing to 45 cut off the
    // creator and the amount, leaving only the prefix and part of the campaign
    // id. Cashfree deduplicates on order_id, so the second creator's payment
    // would have collided with the first's.
    const a = providerRefFor(key('11111111-2222-3333-4444-555555555555', 300_000), 45);
    const b = providerRefFor(key('99999999-8888-7777-6666-555555555555', 900_000), 45);
    expect(a).not.toBe(b);
  });

  it('stays inside the length Cashfree allows', () => {
    expect(providerRefFor(key('11111111-2222-3333-4444-555555555555', 300_000), 45).length)
      .toBeLessThanOrEqual(45);
    expect(providerRefFor(`withdrawal:${camp}`, 40).length).toBeLessThanOrEqual(40);
  });

  it('is stable, so a retry is the same order rather than a second one', () => {
    const k = key('11111111-2222-3333-4444-555555555555', 300_000);
    expect(providerRefFor(k, 45)).toBe(providerRefFor(k, 45));
  });

  it('leaves a short key readable', () => {
    expect(providerRefFor('escrow-fund:abc:def:100', 45)).toBe('escrow-fund_abc_def_100');
  });

  it('emits only characters Cashfree accepts', () => {
    const long = providerRefFor(key('11111111-2222-3333-4444-555555555555', 300_000), 45);
    expect(long).toMatch(/^[a-zA-Z0-9_]+$/);
  });
});

describe('normalisePhone', () => {
  it('passes a bare ten-digit number through', () => {
    expect(normalisePhone('9999999999')).toBe('9999999999');
  });

  it('strips a country code, which Cashfree rejects', () => {
    expect(normalisePhone('+91 99999 99999')).toBe('9999999999');
    expect(normalisePhone('919999999999')).toBe('9999999999');
  });

  it('strips a leading trunk zero', () => {
    expect(normalisePhone('09999999999')).toBe('9999999999');
  });

  it('leaves anything ambiguous alone rather than inventing a number', () => {
    // Cashfree's own error is more useful than a number this function made up.
    expect(normalisePhone('12345')).toBe('12345');
  });
});

describe('beneficiaryName', () => {
  it('strips what Cashfree refuses — it allows only letters and spaces', () => {
    // The caller falls back to the user's email when no name is set, and every
    // email has an @ and a dot, so those registrations were rejected outright.
    expect(beneficiaryName('creator@example.com')).toBe('creator example com');
    expect(beneficiaryName('Priya Sharma 2')).toBe('Priya Sharma');
  });

  it('never sends an empty name', () => {
    expect(beneficiaryName('12345')).toBe('Creator');
  });
});
