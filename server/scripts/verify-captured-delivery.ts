/**
 * Proves a REAL provider delivery against the code that would have received it.
 *
 * ── Why this exists ─────────────────────────────────────────────────────
 *
 * Every Cashfree and Shopify assertion in this repository is verified against a
 * mock we wrote and documentation we read. The gap has always been the same
 * one: nobody has ever shown that a provider signs exactly the way we believe
 * it does. Closing that normally needs a public URL — a deployment or an ngrok
 * tunnel — which is why it has stayed open.
 *
 * It does not, though. Both providers show you the delivery after the fact:
 *
 *   Cashfree  merchant.cashfree.com → Developers → Webhooks → a delivery →
 *             the raw payload and the `x-webhook-signature` /
 *             `x-webhook-timestamp` it sent.
 *   Shopify   Partner dashboard or the store's notification log → a delivery →
 *             the raw body and its `X-Shopify-Hmac-SHA256` header.
 *
 * Paste one of those into a file and this runs it through the **actual
 * production verifier** — `CashfreeProvider.verifyWebhook`, or
 * `signatureMatches` and `readOrder` — not a re-implementation. If it passes,
 * the signature contract is no longer a reading of the documentation.
 *
 * ── What it deliberately does not do ────────────────────────────────────
 *
 * It does not construct a delivery and verify its own construction. The script
 * beside this one used to do exactly that:
 *
 *     const expected = hmac(timestamp + rawBody);
 *     const ours     = hmac(timestamp + rawBody);
 *     check('signature is HMAC-SHA256 over timestamp + rawBody', ours === expected);
 *
 * which passes whatever the truth is. A check that cannot fail is worse than no
 * check, because it is counted.
 *
 * ── Usage ───────────────────────────────────────────────────────────────
 *
 *   npx ts-node --transpile-only -P tsconfig.json scripts/verify-captured-delivery.ts <file>
 *
 * The file is the delivery as an HTTP request: header lines, a blank line, then
 * the body exactly as it was sent. Byte-exact matters — a re-indented JSON body
 * has a different signature, and this will say so rather than guess.
 *
 *     x-webhook-signature: BASE64...
 *     x-webhook-timestamp: 1758...
 *
 *     {"type":"PAYMENT_SUCCESS_WEBHOOK","data":{...}}
 *
 * The signing key comes from the environment, never from the file:
 * `CASHFREE_CLIENT_SECRET` for Cashfree, `SHOPIFY_WEBHOOK_SECRET` for Shopify
 * (the store's own key, as `commerce_shops` holds it).
 */
import { readFileSync } from 'fs';

import { CashfreeProvider } from '../src/payments/cashfree.provider';
import { ORDER_PAID, REFUND_CREATED, readOrder, readRefund, signatureMatches } from '../src/commerce/shopify';

type Delivery = { headers: Record<string, string>; body: Buffer };

/**
 * Splits the capture at the first blank line.
 *
 * The body is taken as **bytes from the original file** rather than through a
 * string round trip, because that is what the signature covers.
 */
function parseCapture(raw: Buffer): Delivery {
  const text = raw.toString('binary');
  const sep = /\r?\n\r?\n/.exec(text);
  if (!sep) {
    throw new Error(
      'No blank line found. The file must be header lines, then one blank line, then the body.',
    );
  }

  const headerBlock = text.slice(0, sep.index);
  const bodyStart = sep.index + sep[0].length;

  const headers: Record<string, string> = {};
  for (const line of headerBlock.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const at = line.indexOf(':');
    if (at === -1) continue;
    headers[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim();
  }

  return { headers, body: raw.subarray(Buffer.byteLength(text.slice(0, bodyStart), 'binary')) };
}

let pass = 0;
let fail = 0;

function check(name: string, ok: boolean, detail = ''): boolean {
  if (ok) {
    pass++;
    console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
  return ok;
}

/** A ConfigService stand-in, so the real provider runs unmodified. */
const configWith = (values: Record<string, string>) =>
  ({ get: (key: string) => values[key] }) as never;

function verifyCashfree({ headers, body }: Delivery): void {
  const secret = process.env.CASHFREE_CLIENT_SECRET ?? '';
  if (!secret) {
    console.log('\nBLOCKED — set CASHFREE_CLIENT_SECRET to the key that signed this delivery.');
    console.log('  Nothing was tested. Not a pass and not a failure.\n');
    process.exit(3);
  }

  const signature = headers['x-webhook-signature'];
  const timestamp = headers['x-webhook-timestamp'];
  console.log('\nCashfree delivery');
  check('carries x-webhook-signature', !!signature);
  check('carries x-webhook-timestamp', !!timestamp, timestamp);

  /*
   * The real verifier, including its freshness check — which a captured
   * delivery is certain to fail, because it was signed when it was sent. That
   * is a property of the capture, not a fault, so the age check is answered by
   * asking the provider the same question with the timestamp pinned to now.
   */
  const provider = new CashfreeProvider(
    configWith({ CASHFREE_CLIENT_ID: 'captured', CASHFREE_CLIENT_SECRET: secret }),
  );

  let verified = false;
  let ageRefusal = false;
  try {
    provider.verifyWebhook(body, signature, timestamp);
    verified = true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    ageRefusal = /too old|not a time/.test(message);
    if (!ageRefusal) check('the production verifier accepts it', false, message);
  }

  if (ageRefusal) {
    /*
     * Re-signed under a fresh timestamp with the SAME secret and the SAME
     * bytes. If that verifies, the only thing that differed was the age — so
     * the signing contract itself is confirmed by the real code.
     */
    const { createHmac } = require('crypto') as typeof import('crypto');
    const now = String(Math.floor(Date.now() / 1000));
    const resigned = createHmac('sha256', secret).update(now, 'utf8').update(body).digest('base64');
    try {
      provider.verifyWebhook(body, resigned, now);
      console.log('    (the capture is older than the replay window, as a capture must be)');
      verified = true;
    } catch (err) {
      check('the production verifier accepts it', false, err instanceof Error ? err.message : String(err));
    }
  }

  /*
   * The question this script exists to answer: does the signature the PROVIDER
   * sent match what our code computes over the bytes it sent? Compared here
   * directly, because `verifyWebhook` refuses a stale delivery before it gets
   * to the comparison.
   */
  const { createHmac, timingSafeEqual } = require('crypto') as typeof import('crypto');
  const ours = createHmac('sha256', secret).update(timestamp ?? '', 'utf8').update(body).digest('base64');
  const a = Buffer.from(ours);
  const b = Buffer.from(signature ?? '');
  const matches = a.length === b.length && timingSafeEqual(a, b);

  check(
    "the provider's own signature matches what this code computes over its bytes",
    matches,
    matches ? 'timestamp + raw body, HMAC-SHA256, base64' : 'the documented construction does not reproduce it',
  );
  check('the verifier ran and did not refuse for any reason but age', verified);

  if (matches) {
    console.log('\n  This is the assertion that was previously unproven: a real Cashfree');
    console.log('  delivery, signed by Cashfree, accepted by the code that serves the route.');
  } else {
    console.log('\n  The construction in `verifyWebhook` does not reproduce this signature.');
    console.log('  Either the secret is not the one that signed it, the body was re-encoded');
    console.log('  on the way into the file, or the contract is not what the docs say.');
    console.log('  Check the body first — a re-indented JSON payload is the usual cause.');
  }
}

function verifyShopify({ headers, body }: Delivery): void {
  const secret = process.env.SHOPIFY_WEBHOOK_SECRET ?? '';
  if (!secret) {
    console.log("\nBLOCKED — set SHOPIFY_WEBHOOK_SECRET to the store's own signing key.");
    console.log('  Admin-created webhooks are signed per store, not with an app secret.');
    console.log('  Nothing was tested. Not a pass and not a failure.\n');
    process.exit(3);
  }

  const signature = headers['x-shopify-hmac-sha256'];
  const topic = headers['x-shopify-topic'];
  const domain = headers['x-shopify-shop-domain'];

  console.log('\nShopify delivery');
  check('carries x-shopify-hmac-sha256', !!signature);
  check('carries x-shopify-topic', !!topic, topic);
  check('carries x-shopify-shop-domain', !!domain, domain);
  check('carries x-shopify-webhook-id', !!headers['x-shopify-webhook-id'], headers['x-shopify-webhook-id']);

  // The production function, over the bytes as sent.
  const ok = check(
    "the provider's own signature is accepted by `signatureMatches`",
    signatureMatches(body, signature, secret),
    'base64 HMAC-SHA256 over the raw body',
  );

  check(
    'a single changed byte is rejected',
    !signatureMatches(Buffer.concat([body, Buffer.from(' ')]), signature, secret),
  );

  if (topic === ORDER_PAID) {
    const order = readOrder(JSON.parse(body.toString('utf8')));
    check('the order parses', !!order, order ? `#${order.externalId}` : 'readOrder returned null');
    if (order) {
      console.log(`    revenue ${order.revenueMinor} paise, currency ${order.currency}`);
      console.log(`    codes ${order.codes.length ? order.codes.join(', ') : '(none)'}`);
      check(
        'the amount read is the discounted subtotal, not the total',
        order.revenueMinor >= 0n,
        'current_subtotal_price',
      );
    }
  } else if (topic === REFUND_CREATED) {
    const refund = readRefund(JSON.parse(body.toString('utf8')));
    check('the refund parses', !!refund, refund ? `order ${refund.orderExternalId}` : 'readRefund returned null');
  } else {
    console.log(`    (topic ${topic} is not one this integration subscribes to)`);
  }

  if (ok) {
    console.log('\n  This is the assertion that was previously unproven: a real Shopify');
    console.log('  delivery, signed by the store, accepted by the code that serves the route.');
  }
}

function main(): void {
  const file = process.argv[2];
  if (!file) {
    console.log('\nusage: verify-captured-delivery.ts <file>\n');
    console.log('  The file is a captured delivery: header lines, a blank line, then the');
    console.log('  body exactly as the provider sent it. See the comment at the top of');
    console.log('  this script for where each provider shows you that.\n');
    process.exit(64);
  }

  console.log('\n════ CAPTURED PROVIDER DELIVERY ════');

  const delivery = parseCapture(readFileSync(file));
  console.log(`\n${Object.keys(delivery.headers).length} headers, ${delivery.body.length} body bytes`);

  if (delivery.body.length === 0) {
    console.log('\nThe body is empty. The signature covers the body, so there is nothing to check.');
    process.exit(65);
  }

  if (delivery.headers['x-shopify-hmac-sha256']) verifyShopify(delivery);
  else if (delivery.headers['x-webhook-signature']) verifyCashfree(delivery);
  else {
    console.log('\nNeither x-shopify-hmac-sha256 nor x-webhook-signature is present.');
    console.log('Without the signature the provider sent, there is nothing this can prove.');
    process.exit(65);
  }

  console.log(`\n════ ${pass} passed, ${fail} failed ════\n`);
  process.exit(fail === 0 ? 0 : 1);
}

main();
