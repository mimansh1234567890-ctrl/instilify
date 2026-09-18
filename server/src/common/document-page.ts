import type { Response } from 'express';

/**
 * The headers a server-rendered document page must carry.
 *
 * These four routes are the only HTML this API serves, and they are the only
 * place where a stored string becomes markup. Each escapes every value it
 * interpolates — that is the defence, and it is tested. This is the second
 * one, for the day somebody adds a field and forgets.
 *
 * `default-src 'none'` is the whole idea: the page may not fetch, script,
 * frame, or connect anywhere. Styles are inline because these documents carry
 * their own `<style>` block and load no stylesheet, and images are allowed only
 * as `data:` for the same reason. `base-uri` and `form-action` are pinned
 * because an injected `<base>` or `<form>` is how an escaping mistake turns
 * into somewhere else's server.
 *
 * The checkout page gets `CHECKOUT_CSP` below instead — the same idea, widened
 * to the one SDK it loads, and sent in report-only mode until somebody has
 * watched a real payment succeed under it.
 */
export const DOCUMENT_CSP = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "img-src data:",
  "font-src data:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** Sends `html` as a document page, with the headers such a page needs. */
export function sendDocument(res: Response, html: string): void {
  res.set('Content-Security-Policy', DOCUMENT_CSP);
  // Belt and braces for a browser that does not read the policy: the pages
  // carry no scripts of their own, so there is nothing to sniff into one.
  res.set('X-Content-Type-Options', 'nosniff');
  res.type('html').send(html);
}

/**
 * The checkout page's policy, sent **report-only** on purpose.
 *
 * This page is the one piece of HTML here that is not self-contained: it loads
 * Cashfree's SDK from their CDN and runs an inline script that hands off to
 * their checkout. Enforcing a policy written against a provider no test in this
 * repository can reach is how a security header becomes an outage — the first
 * origin it gets wrong is a payment that does not open.
 *
 * `Content-Security-Policy-Report-Only` cannot block anything. The browser
 * evaluates it and reports what *would* have been blocked, which is exactly the
 * evidence needed to turn it into a real policy: open the page, take one
 * sandbox payment, read the console. If nothing is reported, change the header
 * name and it is enforced.
 *
 * `'unsafe-inline'` is here because the page carries its own `<script>` block.
 * A nonce would be better and is the obvious next step once the origin list is
 * confirmed — it is not done blind, for the same reason as above.
 */
export const CHECKOUT_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' https://sdk.cashfree.com",
  "style-src 'unsafe-inline'",
  "connect-src https://sdk.cashfree.com https://api.cashfree.com https://sandbox.cashfree.com",
  "frame-src https://sdk.cashfree.com https://payments.cashfree.com https://payments-test.cashfree.com",
  "img-src data: https:",
  "base-uri 'none'",
  "form-action https://sdk.cashfree.com https://payments.cashfree.com https://payments-test.cashfree.com",
].join('; ');

/**
 * Sends the checkout page.
 *
 * Separate from `sendDocument` so the difference is visible at the call site:
 * one of these pages is enforced and one is watching.
 */
export function sendCheckout(res: Response, html: string): void {
  res.set('Content-Security-Policy-Report-Only', CHECKOUT_CSP);
  res.set('X-Content-Type-Options', 'nosniff');
  res.type('html').send(html);
}
