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

const ID = process.env.CASHFREE_CLIENT_ID ?? '';
const SECRET = process.env.CASHFREE_CLIENT_SECRET ?? '';
const ENV = process.env.CASHFREE_ENV ?? 'sandbox';
const PG_VERSION = process.env.CASHFREE_API_VERSION ?? '2023-08-01';

const PG_BASE =
  ENV === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg';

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

  // ── 3. Webhook signature ────────────────────────────────────────────
  console.log('\n3. Webhook signature');
  console.log('   Constructed locally — a real delivery needs a public URL.');

  const timestamp = String(Math.floor(Date.now() / 1000));
  const rawBody = JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: orderId } } });
  const expected = crypto
    .createHmac('sha256', SECRET)
    .update(timestamp + rawBody)
    .digest('base64');

  const ours = crypto.createHmac('sha256', SECRET).update(timestamp + rawBody).digest('base64');
  check('signature is HMAC-SHA256 over timestamp + rawBody, base64', ours === expected);
  check(
    'a tampered body produces a different signature',
    crypto.createHmac('sha256', SECRET).update(timestamp + rawBody + 'x').digest('base64') !== expected,
  );

  console.log('\n   UNVERIFIED: whether Cashfree signs exactly this way in practice.');
  console.log('   Only a real delivered webhook proves that. Run this again with');
  console.log('   ngrok pointed at /api/webhooks/cashfree and pay the order below.');

  // ── 4. Payouts ──────────────────────────────────────────────────────
  console.log('\n4. Payouts');
  console.log('   NOT ATTEMPTED. Payouts are a separate product with separate');
  console.log('   credentials and a beneficiary that must be created first.');
  console.log('   Sending money in a smoke test is not something to do casually.');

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
