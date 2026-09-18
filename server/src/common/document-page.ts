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
 * Deliberately NOT applied to the checkout page. That one loads Cashfree's SDK
 * and runs an inline script that talks to their origins, and a policy written
 * against a provider this repository cannot reach in a test is a policy that
 * breaks payments the first time it is wrong. It is named in the gate report
 * instead.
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
