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
import { ProviderUnknownError } from '../payment-provider.interface';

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
    const timestamp = over.timestamp ?? String(Date.now());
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

  /**
   * This asserted `id === 'cfpay_1'` — the payment's own id — and that was the
   * defect written down as a requirement. `(provider, eventId)` is unique and
   * `handle` returns `duplicate` for any row already PROCESSED or IGNORED, so
   * keying on the object meant the second thing Cashfree said about it was
   * thrown away before `apply` ran.
   */
  it('keys a delivery on the event, not on the payment it is about', () => {
    expect(deliver().id).toContain('cfpay_1');
    expect(deliver().id).toContain('PAYMENT_SUCCESS_WEBHOOK');
  });

  it('gives the same key to a genuine redelivery', () => {
    // Which is the whole point of the key: a repeat must still deduplicate.
    expect(deliver().id).toBe(deliver().id);
  });

  it('rejects a signature made with a different secret', () => {
    const ts = String(Date.now());
    expect(() => deliver({ timestamp: ts, signature: sign(JSON.stringify(payload), ts, 'wrong') })).toThrow(
      'Invalid webhook signature',
    );
  });

  it('rejects a body changed after signing', () => {
    // The attack this exists to stop: a genuine ₹3,000 payload edited to
    // ₹300,000 in transit.
    const ts = String(Date.now());
    const signature = sign(JSON.stringify(payload), ts);
    const tampered = JSON.stringify({
      ...payload,
      data: { ...payload.data, payment: { cf_payment_id: 'cfpay_1', payment_amount: 300000 } },
    });
    expect(() => deliver({ body: tampered, timestamp: ts, signature })).toThrow('Invalid webhook signature');
  });

  it('rejects a valid body replayed under a new timestamp', () => {
    // The timestamp is inside the signed payload, which is the property that
    // makes an intercepted body worthless later.
    const past = String(Date.now() - 60_000);
    const signature = sign(JSON.stringify(payload), past);
    expect(() => deliver({ timestamp: String(Date.now()), signature })).toThrow(
      'Invalid webhook signature',
    );
  });

  it('refuses a signature old enough to have been captured and stored', () => {
    // The timestamp being signed stops it being swapped, but nothing stopped
    // the original pair being replayed later — and `handle` deliberately
    // re-applies a FAILED event, so a captured body replayed during a recovery
    // window would be acted on again.
    const old = String(Date.now() - 60 * 60 * 1000);
    expect(() => deliver({ timestamp: old, signature: sign(JSON.stringify(payload), old) })).toThrow(
      'too old',
    );
  });

  it('refuses a timestamp it cannot read rather than skipping the age check', () => {
    // The freshness check read `Number(timestamp)`, and anything unparseable
    // made that NaN — so `Number.isFinite(age) && age > MAX` was false and the
    // only defence against replay was silently skipped. A signature still had
    // to match, so this was not forgeable; it was a defence that would
    // disappear without a sound the day the provider changed the format of a
    // header nothing in this repository controls.
    for (const bad of ['not-a-number', '', 'NaN', '2026-09-18T10:00:00Z']) {
      const body = JSON.stringify(payload);
      expect(() =>
        provider.verifyWebhook(Buffer.from(body), sign(body, bad), bad),
      ).toThrow(/timestamp/);
    }
  });

  it('reads an ISO-8601 timestamp, because the format is the provider to change', () => {
    const iso = new Date().toISOString();
    const body = JSON.stringify(payload);
    expect(() => provider.verifyWebhook(Buffer.from(body), sign(body, iso), iso)).not.toThrow();

    const stale = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    expect(() => provider.verifyWebhook(Buffer.from(body), sign(body, stale), stale)).toThrow(
      'too old',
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

/**
 * Payout webhooks, against Cashfree's published payload.
 *
 * These are the fixtures that were missing. `verifyWebhook` was only ever
 * tested with a gateway body, and the payout branch read `data.transfer` — a
 * key Payouts V2 does not send. The e2e mock had been written from the adapter
 * rather than from the docs, so eleven assertions passed against a shape
 * Cashfree never produces. Building the fixture from the documentation is the
 * whole point.
 *
 * <https://www.cashfree.com/docs/api-reference/payouts/v2/webhooks/webhooks-v2>
 */
describe('verifyWebhook — payouts', () => {
  const SECRET = 'test-webhook-secret';
  const provider = new CashfreeProvider({
    get: (key: string) =>
      ({ CASHFREE_CLIENT_ID: 'test-id', CASHFREE_CLIENT_SECRET: SECRET })[key],
  } as never);

  // Cashfree's own sample: fields flat on `data`, not nested.
  const transferEvent = (type: string, over: Record<string, unknown> = {}) => ({
    type,
    event_time: '2026-08-15T17:43:37',
    data: {
      transfer_id: 'JUNOB2018',
      cf_transfer_id: '123456',
      transfer_amount: 1,
      status: type === 'TRANSFER_SUCCESS' ? 'SUCCESS' : 'FAILED',
      status_code: type === 'TRANSFER_SUCCESS' ? 'SENT_TO_BENEFICIARY' : 'FAILED',
      ...over,
    },
  });

  const read = (payload: unknown) => {
    const body = JSON.stringify(payload);
    const timestamp = String(Date.now());
    const signature = createHmac('sha256', SECRET).update(timestamp + body).digest('base64');
    return provider.verifyWebhook(Buffer.from(body), signature, timestamp);
  };

  it('reads a settlement from the flat payload Cashfree actually sends', () => {
    expect(read(transferEvent('TRANSFER_SUCCESS')).type).toBe('payout.paid');
  });

  it('matches on the merchant transfer id, which is what we stored', () => {
    // cf_transfer_id and transfer_id differ in Cashfree's own sample — 123456
    // vs JUNOB2018 — so taking the wrong one matches no withdrawal at all.
    expect(read(transferEvent('TRANSFER_SUCCESS')).providerRef).toBe('JUNOB2018');
  });

  it('keys a delivery on the event, not on the transfer it is about', () => {
    // `'123456'` is `cf_transfer_id`, stable for the life of the transfer. Every
    // event about one transfer shared it, and all but the first were dropped.
    const id = read(transferEvent('TRANSFER_SUCCESS')).id;
    expect(id).toContain('123456');
    expect(id).toContain('TRANSFER_SUCCESS');
  });

  it('GIVES TWO DIFFERENT EVENTS ABOUT ONE TRANSFER DIFFERENT KEYS', () => {
    /*
     * The three deliveries that were being lost, all ordinary:
     *
     *   ACKNOWLEDGED then SUCCESS — the first is not in `EVENT_MAP`, so it is
     *   recorded IGNORED and the settlement behind it is a duplicate. The
     *   withdrawal stays PENDING for ever on a payout that landed.
     *
     *   SUCCESS then REVERSED — the reversal is dropped, so
     *   `reverseSettledPayout` never runs and the ledger says money left a
     *   creator that Cashfree has back.
     */
    const keys = ['TRANSFER_ACKNOWLEDGED', 'TRANSFER_SUCCESS', 'TRANSFER_REVERSED', 'TRANSFER_FAILED']
      .map((t) => read(transferEvent(t)).id);

    expect(new Set(keys).size).toBe(keys.length);
  });

  it('gives the same key to a genuine redelivery', () => {
    expect(read(transferEvent('TRANSFER_SUCCESS')).id).toBe(
      read(transferEvent('TRANSFER_SUCCESS')).id,
    );
  });

  it('reads ₹1 as 100 paise', () => {
    expect(read(transferEvent('TRANSFER_SUCCESS')).money).toEqual({ amount: 100n, currency: 'INR' });
  });

  it('treats a rejection as a failure so the reservation comes back', () => {
    // TRANSFER_REJECTED was unmapped, so it normalised to 'unknown', was
    // IGNORED, and the creator's balance stayed debited with nothing in flight.
    expect(read(transferEvent('TRANSFER_REJECTED')).type).toBe('payout.failed');
  });

  it('treats a failure and a reversal as failures', () => {
    expect(read(transferEvent('TRANSFER_FAILED')).type).toBe('payout.failed');
    expect(read(transferEvent('TRANSFER_REVERSED')).type).toBe('payout.failed');
  });

  it('does not report an acknowledgement as money landed', () => {
    // Acceptance into the queue is not settlement.
    expect(read(transferEvent('TRANSFER_ACKNOWLEDGED')).type).toBe('unknown');
  });

  it("carries the provider's own words through for an operator to read", () => {
    const event = read(transferEvent('TRANSFER_SUCCESS'));
    expect(event.metadata).toEqual({ status: 'SUCCESS', statusCode: 'SENT_TO_BENEFICIARY' });
  });

  it('never produces an empty event id, which would collide under the unique index', () => {
    const event = read({ type: 'TRANSFER_SUCCESS', event_time: '2026-08-15T17:43:37', data: {} });
    expect(event.id).not.toBe('');
  });
});

describe('verifyWebhook — refunds', () => {
  const SECRET = 'test-webhook-secret';
  const provider = new CashfreeProvider({
    get: (key: string) =>
      ({ CASHFREE_CLIENT_ID: 'test-id', CASHFREE_CLIENT_SECRET: SECRET })[key],
  } as never);

  const read = (payload: unknown) => {
    const body = JSON.stringify(payload);
    const timestamp = String(Date.now());
    const signature = createHmac('sha256', SECRET).update(timestamp + body).digest('base64');
    return provider.verifyWebhook(Buffer.from(body), signature, timestamp);
  };

  const refundEvent = (status: string) => ({
    type: 'REFUND_STATUS_WEBHOOK',
    event_time: '2026-08-15T17:43:37',
    data: {
      refund: { cf_refund_id: 'ref_1', refund_id: 'my_ref_1', refund_amount: 30, refund_status: status },
      order: { order_id: 'order_1', order_currency: 'INR' },
    },
  });

  it('DOES NOT DROP THE SETTLEMENT BEHIND A PENDING NOTICE', () => {
    /*
     * One event type, one `cf_refund_id`, two deliveries. Keying on the refund
     * meant the SUCCESS behind the PENDING was recorded as a duplicate of it and
     * never applied — so `ESCROW_HELD` was never debited, the `Refund` stayed
     * PROCESSING, and the brand was never told the money had gone back.
     *
     * The status is what separates them; they share everything else.
     */
    expect(read(refundEvent('PENDING')).id).not.toBe(read(refundEvent('SUCCESS')).id);
  });

  it('surfaces the refund status rather than assuming success', () => {
    // One event type covers pending, failed and successful refunds. Booking
    // all three as settled moved money that never left the provider.
    expect(read(refundEvent('SUCCESS')).refundStatus).toBe('SUCCESS');
    expect(read(refundEvent('FAILED')).refundStatus).toBe('FAILED');
  });
});

/**
 * Three outcomes, not two.
 *
 * Every money path used to read a failed provider call as "nothing happened" —
 * reversing a payout reservation, rolling an escrow back to spendable. A
 * timeout says nothing of the sort: the request reached Cashfree or it did not,
 * and treating the ambiguity as a failure is what let a cancellation restore an
 * escrow while a real refund was in flight.
 */
describe('what a provider call can tell us', () => {
  const provider = () =>
    new CashfreeProvider({
      get: (k: string) =>
        ({
          CASHFREE_CLIENT_ID: 'id',
          CASHFREE_CLIENT_SECRET: 'secret',
          CASHFREE_ENV: 'sandbox',
        })[k],
    } as never);

  const original = global.fetch;
  afterEach(() => {
    global.fetch = original;
  });

  it('treats a definitive 4xx as a failure', async () => {
    // The provider's own verdict: nothing moved, and the reason is theirs.
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      text: async () => '{"message":"order already refunded"}',
    }) as never;

    const err = await provider()
      .refund({ providerRef: 'order_1', money: { amount: 100n, currency: 'INR' }, idempotencyKey: 'k' })
      .catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(ProviderUnknownError);
    expect(err.message).toMatch(/already refunded/);
  });

  it('treats a timeout as UNKNOWN, never as failure', async () => {
    global.fetch = jest.fn().mockRejectedValue(
      Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }),
    ) as never;

    const err = await provider()
      .refund({ providerRef: 'order_1', money: { amount: 100n, currency: 'INR' }, idempotencyKey: 'k' })
      .catch((e) => e);
    expect(err).toBeInstanceOf(ProviderUnknownError);
  });

  it('treats a 5xx as UNKNOWN — their side broke, ours may still have run', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 502,
      text: async () => 'bad gateway',
    }) as never;

    const err = await provider()
      .refund({ providerRef: 'order_1', money: { amount: 100n, currency: 'INR' }, idempotencyKey: 'k' })
      .catch((e) => e);
    expect(err).toBeInstanceOf(ProviderUnknownError);
  });

  it('treats a rate-limit as UNKNOWN', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 429, text: async () => 'slow down' }) as never;
    const err = await provider()
      .refund({ providerRef: 'order_1', money: { amount: 100n, currency: 'INR' }, idempotencyKey: 'k' })
      .catch((e) => e);
    expect(err).toBeInstanceOf(ProviderUnknownError);
  });

  it('succeeds normally when the provider answers', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '{"cf_refund_id":"cfr_9"}',
    }) as never;
    const out = await provider().refund({
      providerRef: 'order_1',
      money: { amount: 100n, currency: 'INR' },
      idempotencyKey: 'k',
    });
    expect(out.providerRef).toBe('cfr_9');
  });

  it('sends an abort signal, so a call cannot hang unbounded', async () => {
    const spy = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => '{}' });
    global.fetch = spy as never;
    await provider().refund({
      providerRef: 'order_1',
      money: { amount: 100n, currency: 'INR' },
      idempotencyKey: 'k',
    });
    expect(spy.mock.calls[0][1].signal).toBeDefined();
  });
});
