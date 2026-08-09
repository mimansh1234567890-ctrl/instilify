/**
 * Where unexpected failures go.
 *
 * Nothing reported errors: an exception became a 500 and vanished. The first
 * anyone would know about a broken payout path was a user saying so.
 *
 * Behind this interface, development logs to the console and production sends
 * to Sentry — with the application unaware of which, and no requirement to
 * have a Sentry account to run the server.
 */

export type ErrorContext = {
  /** Ties the report to the request log line for the same id. */
  requestId?: string;
  userId?: string;
  method?: string;
  path?: string;
  /** Anything else worth having when reading the report later. */
  extra?: Record<string, unknown>;
};

export interface ErrorReporter {
  readonly name: string;
  captureException(error: unknown, context?: ErrorContext): void;
  captureMessage(message: string, context?: ErrorContext): void;
}

export const ERROR_REPORTER = Symbol('ERROR_REPORTER');

/**
 * Keys whose values must never reach an error report.
 *
 * A crash report is a copy of the request, and a request to /auth/login
 * contains a password. Sending it to a third party turns one bug into a
 * credential leak.
 */
const SECRET_KEYS =
  /^(password|passwordHash|token|accessToken|refreshToken|secret|authorization|cookie|otp|pin|cvv|apiKey|api_key|clientSecret)$/i;

/**
 * Strips secrets before anything leaves the process.
 *
 * Deliberately conservative — it drops the value entirely rather than
 * truncating, because half a token is still half a token.
 */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6 || value == null) return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (typeof value !== 'object') return value;

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SECRET_KEYS.test(k) ? '[redacted]' : redact(v, depth + 1);
  }
  return out;
}
