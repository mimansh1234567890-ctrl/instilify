/**
 * Cashfree sandbox smoke test.
 *
 * **This has never been run.** Cashfree is the one integration in the whole
 * application that has never executed — no order created, no payment taken, no
 * webhook received with a real signature, no payout sent. Everything around it
 * is verified up to the provider boundary and no further.
 *
 * This script exists so that the moment credentials arrive, the answer is one
 * command rather than a day of guessing. It refuses to run without them rather
 * than simulating anything: a fake pass here would be worse than no test.
 *
 *   CASHFREE_CLIENT_ID=... CASHFREE_CLIENT_SECRET=... \
 *     npx ts-node --transpile-only -P tsconfig.json scripts/verify-cashfree.ts
 *
 * Get sandbox credentials from https://merchant.cashfree.com → Developers →
 * API Keys, with the environment switched to Sandbox.
 *
 * What it cannot do even with keys:
 *   - Complete a payment. That needs a human on the hosted checkout page.
 *   - Receive a webhook. That needs a public URL (ngrok or a deployment), so
 *     the signature check is exercised against a locally constructed payload
 *     of the documented shape instead, and reported as such.
 */
import * as crypto from 'crypto';

import { CashfreeProvider } from '../src/payments/cashfree.provider';

const ID = process.env.CASHFREE_CLIENT_ID ?? '';
const SECRET = process.env.CASHFREE_CLIENT_SECRET ?? '';
const ENV = process.env.CASHFREE_ENV ?? 'sandbox';
const PG_VERSION = process.env.CASHFREE_API_VERSION ?? '2023-08-01';
const PAYOUT_VERSION = process.env.CASHFREE_PAYOUT_API_VERSION ?? '2024-01-01';

/** Sending money is opt-in, even in sandbox. */
const WITH_PAYOUTS = process.argv.includes('--payouts');

/**
 * The versions worth asking about: what we send, and every one Cashfree's
 * overview page lists as current or previous. The account's own answer decides,
 * not the documentation.
 */
const VERSIONS_TO_PROBE = ['2023-08-01', '2025-01-01', '2026-01-01'];

const PG_BASE =
  ENV === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg';

/**
 * Payouts V2. `payout-gamma` and `payout-api` are the V1 hosts and refuse V2
 * bodies — the mismatch `cashfree.provider.ts` records having been caught by.
 */
const PAYOUT_BASE =
  ENV === 'production' ? 'https://api.cashfree.com/payout' : 'https://sandbox.cashfree.com/payout';

let pass = 0;
let fail = 0;

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    pass++;
    console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function main() {
  console.log('\n════ CASHFREE SANDBOX SMOKE TEST ════\n');

  if (!ID || !SECRET) {
    console.log('BLOCKED — CASHFREE SANDBOX CREDENTIALS REQUIRED.\n');
    console.log('  Nothing was tested. This is not a failure and not a pass;');
    console.log('  the integration simply cannot be exercised without keys.\n');
    console.log('  CASHFREE_CLIENT_ID=xxx CASHFREE_CLIENT_SECRET=yyy \\');
    console.log('    npx ts-node --transpile-only -P tsconfig.json scripts/verify-cashfree.ts\n');
    process.exit(3);
  }

  if (ENV === 'production') {
    // Refusing rather than warning: this script creates real orders.
    console.log('REFUSING — CASHFREE_ENV is production. This creates orders; run it against sandbox.\n');
    process.exit(4);
  }

  const headers = {
    'Content-Type': 'application/json',
    'x-api-version': PG_VERSION,
    'x-client-id': ID,
    'x-client-secret': SECRET,
  };

  // ── 1. Credentials ──────────────────────────────────────────────────
  console.log('1. Credentials');
  const orderId = `instilify_smoke_${Date.now()}`;

  /**
   * Cashfree's PG takes **rupees as a decimal**, which is the opposite of the
   * minor-unit convention this codebase uses everywhere else. `toMajor` at the
   * provider boundary is the only place that conversion happens, and getting
   * it backwards here is a hundredfold error in the direction of overcharging.
   */
  const paise = 100_00n; // ₹100.00
  const orderAmount = Number(paise) / 100;

  const created = await fetch(`${PG_BASE}/orders`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      order_id: orderId,
      order_amount: orderAmount,
      order_currency: 'INR',
      customer_details: {
        customer_id: 'smoke_customer',
        customer_phone: '9999999999',
        customer_email: 'smoke@example.com',
      },
      order_meta: { return_url: process.env.CASHFREE_RETURN_URL || 'https://example.com/return' },
    }),
  });
  const order: any = await created.json().catch(() => null);

  check('credentials are accepted', created.status < 400, `HTTP ${created.status}`);
  if (created.status >= 400) {
    console.log(`\n  Cashfree said: ${JSON.stringify(order)}\n`);
    console.log('  Check the keys are Sandbox keys, not Production ones.');
    process.exit(1);
  }

  // ── 2. Order ────────────────────────────────────────────────────────
  console.log('\n2. Order creation');
  check('an order comes back with a session id', !!order?.payment_session_id, order?.order_id);
  check(
    'the amount is what we asked for, in rupees',
    Number(order?.order_amount) === orderAmount,
    `sent ${orderAmount}, got ${order?.order_amount}`,
  );
  check(
    'no hundredfold error — ₹100.00 is not ₹10,000',
    Number(order?.order_amount) === 100,
    `${order?.order_amount}`,
  );

  const fetched = await fetch(`${PG_BASE}/orders/${orderId}`, { headers });
  const readBack: any = await fetched.json().catch(() => null);
  check('the order can be read back', fetched.status === 200, `status ${readBack?.order_status}`);
  check(
    'it is unpaid until someone actually pays',
    readBack?.order_status !== 'PAID',
    readBack?.order_status,
  );

  // ── 3. Which API versions this account is served ────────────────────
  console.log('\n3. API version');
  console.log('   The gate deferred this: we send 2023-08-01 and the current');
  console.log('   version is 2026-01-01. Asked here rather than assumed.');

  for (const candidate of VERSIONS_TO_PROBE) {
    const probe = await fetch(`${PG_BASE}/orders/${orderId}`, {
      headers: { ...headers, 'x-api-version': candidate },
    });
    const served = probe.status < 400;
    check(
      `x-api-version ${candidate}`,
      served || probe.status === 404,
      served ? 'accepted' : `refused, HTTP ${probe.status}`,
    );
    if (!served && probe.status !== 404) {
      const why: any = await probe.json().catch(() => null);
      console.log(`      ${JSON.stringify(why)?.slice(0, 160)}`);
    }
  }
  console.log('   Move CASHFREE_API_VERSION only to one that answered here.');

  // ── 4. Webhook signature ────────────────────────────────────────────
  console.log('\n4. Webhook signature');

  /*
   * The real verifier, over a locally signed delivery.
   *
   * This section used to read:
   *
   *     const expected = hmac(timestamp + rawBody);
   *     const ours     = hmac(timestamp + rawBody);
   *     check('signature is HMAC-SHA256 over timestamp + rawBody', ours === expected);
   *
   * — two identical computations compared to each other, which passes whatever
   * the truth is. A check that cannot fail is worse than no check, because it
   * gets counted.
   *
   * What follows runs `CashfreeProvider.verifyWebhook`, the function the route
   * actually calls, and is honest about its limit: it proves our verifier
   * agrees with our documented construction. It does NOT prove Cashfree signs
   * that way. Only a delivery Cashfree signed can do that, and
   * `scripts/verify-captured-delivery.ts` is how to feed it one.
   */
  const provider = new CashfreeProvider({
    get: (key: string) => ({ CASHFREE_CLIENT_ID: ID, CASHFREE_CLIENT_SECRET: SECRET })[key],
  } as never);

  const timestamp = String(Math.floor(Date.now() / 1000));
  const rawBody = Buffer.from(
    JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: orderId } } }),
  );
  const signature = crypto
    .createHmac('sha256', SECRET)
    .update(timestamp, 'utf8')
    .update(rawBody)
    .digest('base64');

  let accepted = false;
  try {
    provider.verifyWebhook(rawBody, signature, timestamp);
    accepted = true;
  } catch (err) {
    console.log(`      ${err instanceof Error ? err.message : String(err)}`);
  }
  check('the production verifier accepts a correctly signed delivery', accepted);

  for (const [name, mutate] of [
    ['a tampered body is refused', () => provider.verifyWebhook(Buffer.concat([rawBody, Buffer.from('x')]), signature, timestamp)],
    ['a tampered timestamp is refused', () => provider.verifyWebhook(rawBody, signature, String(Number(timestamp) + 1))],
    ['a stale delivery is refused', () => provider.verifyWebhook(rawBody, crypto.createHmac('sha256', SECRET).update('1', 'utf8').update(rawBody).digest('base64'), '1')],
    ['an unreadable timestamp is refused, not skipped', () => provider.verifyWebhook(rawBody, signature, 'not-a-time')],
  ] as [string, () => unknown][]) {
    let refused = false;
    try {
      mutate();
    } catch {
      refused = true;
    }
    check(name, refused);
  }

  console.log('\n   STILL UNVERIFIED: that Cashfree signs exactly this way.');
  console.log('   Capture one real delivery from Developers → Webhooks and run:');
  console.log('     CASHFREE_CLIENT_SECRET=... npx ts-node --transpile-only -P tsconfig.json \\');
  console.log('       scripts/verify-captured-delivery.ts <file>');

  // ── 5. Payouts ──────────────────────────────────────────────────────
  console.log('\n5. Payouts');

  if (!WITH_PAYOUTS) {
    console.log('   SKIPPED. Payouts move money, even in sandbox, so they are opt-in:');
    console.log('     --payouts   create a test beneficiary and send ₹1 to it');
    console.log('   The payout half of the money path stays UNVERIFIED until you do.');
  } else {
    const payoutHeaders = {
      'Content-Type': 'application/json',
      'x-api-version': PAYOUT_VERSION,
      'x-client-id': ID,
      'x-client-secret': SECRET,
    };
    const beneId = `instilify_smoke_bene_${Date.now()}`;

    /*
     * V2 shapes, against the V2 host. The two are versioned independently and
     * do not accept each other's — sending a V2 body to the V1 host is the
     * mismatch that once meant no creator could be paid, and the comment in
     * `cashfree.provider.ts` records it.
     */
    const beneCreated = await fetch(`${PAYOUT_BASE}/beneficiary`, {
      method: 'POST',
      headers: payoutHeaders,
      body: JSON.stringify({
        beneficiary_id: beneId,
        beneficiary_name: 'Instilify Smoke Test',
        beneficiary_instrument_details: {
          bank_account_number: '00011020001772',
          bank_ifsc: 'HDFC0000001',
        },
        beneficiary_contact_details: {
          beneficiary_email: 'smoke@example.com',
          beneficiary_phone: '9999999999',
        },
      }),
    });
    const bene: any = await beneCreated.json().catch(() => null);
    check('a beneficiary can be created', beneCreated.status < 400, `HTTP ${beneCreated.status}`);
    if (beneCreated.status >= 400) {
      console.log(`      ${JSON.stringify(bene)?.slice(0, 300)}`);
      console.log('      Payouts is a separate product — it may not be enabled on this account.');
    } else {
      const transferId = `instilify_smoke_txn_${Date.now()}`;
      const sent = await fetch(`${PAYOUT_BASE}/transfers`, {
        method: 'POST',
        headers: payoutHeaders,
        body: JSON.stringify({
          transfer_id: transferId,
          transfer_amount: 1,
          transfer_mode: 'banktransfer',
          beneficiary_details: { beneficiary_id: beneId },
        }),
      });
      const transfer: any = await sent.json().catch(() => null);
      check('a ₹1 transfer is accepted', sent.status < 400, `HTTP ${sent.status} ${transfer?.status ?? ''}`);
      if (sent.status >= 400) console.log(`      ${JSON.stringify(transfer)?.slice(0, 300)}`);

      const read = await fetch(`${PAYOUT_BASE}/transfers?transfer_id=${transferId}`, { headers: payoutHeaders });
      const status: any = await read.json().catch(() => null);
      check('the transfer can be read back', read.status === 200, status?.status ?? `HTTP ${read.status}`);
      console.log(`      transfer ${transferId}: ${JSON.stringify(status)?.slice(0, 200)}`);
    }
  }

  console.log('\n════ ' + pass + ' passed, ' + fail + ' failed ════');
  console.log('\nTo finish the payment path by hand:');
  console.log(`  1. Open the checkout with payment_session_id: ${order?.payment_session_id}`);
  console.log('  2. Pay with a Cashfree sandbox test card.');
  console.log(`  3. Re-read the order: GET ${PG_BASE}/orders/${orderId} → expect PAID.`);
  console.log('  4. With ngrok running, confirm the webhook reaches the app and the');
  console.log('     escrow moves PENDING_PAYMENT → FUNDED.');
  console.log('\nUntil step 4 is observed, the funding path remains UNVERIFIED.');

  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('\naborted:', e);
  process.exit(2);
});
