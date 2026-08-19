import { api, type StepUpAction } from './api';

/**
 * Obtaining proof that the person at the keyboard is still there.
 *
 * ── Why this is one place ──────────────────────────────────────────────
 *
 * Three screens need it — disabling two-factor, replacing recovery codes and
 * moving a payout destination — and the rules are identical in all three. Three
 * copies would drift, and the one that drifted would be the one that quietly
 * accepted a password on an account with a second factor.
 *
 * ── What the caller may ask for ────────────────────────────────────────
 *
 * The action is a fixed union, not a string the caller composes. A proof is
 * only good for the action it was minted for, so allowing an arbitrary value
 * would only ever produce a proof the server refuses.
 *
 * ── What is never kept ─────────────────────────────────────────────────
 *
 * The proof. It is passed to the operation that needs it and dropped. It is
 * single-use server-side anyway, so storing it could only widen the window in
 * which a captured one is worth something.
 */

/** Which factor the account can actually use, decided by the server's policy. */
export type StepUpFactor = 'totp' | 'password';

/**
 * An account with two-factor on must present it.
 *
 * Accepting a password there would mean the strongest protection on the account
 * can be removed with the weakest credential an attacker is most likely to
 * hold. The server enforces this; the UI asks for the right thing so the user
 * is not offered an option that will be refused.
 */
export function factorFor(twoFactorEnabled: boolean): StepUpFactor {
  return twoFactorEnabled ? 'totp' : 'password';
}

export type StepUpInput = { code?: string; recoveryCode?: string; password?: string };

/** Whether there is enough to submit. Guards the button and the request alike. */
export function canSubmit(factor: StepUpFactor, input: StepUpInput): boolean {
  if (factor === 'password') return Boolean(input.password?.length);
  if (input.recoveryCode) return input.recoveryCode.trim().length > 0;
  return /^\d{6}$/.test(input.code ?? '');
}

/**
 * Turns a server error into something a person can act on.
 *
 * Deliberately does not repeat the server's wording for the generic refusal:
 * that one is identical for every failure by design, so that a caller cannot
 * learn which proofs exist.
 */
export function messageFor(err: unknown): string {
  const raw = String((err as { message?: string })?.message ?? '').toLowerCase();

  if (raw.includes('too many')) {
    return 'Too many incorrect codes. Wait a few minutes, or use a recovery code.';
  }
  if (raw.includes('expired')) return 'That took too long. Please confirm again.';
  if (raw.includes('password')) return 'That password is not correct.';
  if (raw.includes('recovery')) return 'That recovery code is not valid. Each one works once.';
  if (raw.includes('network') || raw.includes('fetch')) {
    return 'Could not reach Instilify. Check your connection and try again.';
  }
  if (raw.includes('rate') || raw.includes('429')) {
    return 'Too many attempts. Please wait a moment.';
  }
  return 'That did not confirm your identity. Please try again.';
}

/**
 * Runs a sensitive operation behind a fresh proof.
 *
 * The proof is obtained, spent by `operation`, and never returned to the
 * caller — so there is no handle left for a screen to hold on to or re-use for
 * something the user did not agree to.
 */
export async function withStepUp<T>(
  action: StepUpAction,
  input: StepUpInput,
  operation: (stepUpToken: string) => Promise<T>,
): Promise<T> {
  const { stepUpToken } = await api.stepUp(action, input);
  return operation(stepUpToken);
}
