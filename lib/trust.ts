import type { BrandTrust } from './api';

/**
 * Turning a brand's record into sentences, without softening it.
 *
 * ── Why this is a module and not inline JSX ────────────────────────────
 *
 * Every decision here is one a reader will act on — whether to take a
 * campaign — and most of them are about what *not* to say. A ratio below its
 * threshold must never render as zero, because zero reads as a clean record a
 * brand has not earned. A brand with no payment history must be described as
 * having none, not as fast. Those are the rules worth testing, and a ternary
 * buried in a view is not testable.
 *
 * The server has already decided what is knowable; it sends `known: false` with
 * a reason rather than a number. Nothing here recomputes that, and nothing here
 * invents a figure the server withheld.
 */

/** Hours, in the units a person would actually use. */
export function formatHours(hours: number): string {
  if (!Number.isFinite(hours) || hours < 0) return 'unknown';
  if (hours < 1) return 'under an hour';
  if (hours < 24) {
    const h = Math.round(hours);
    return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  }
  const days = hours / 24;
  // One decimal only where it changes the answer: "1.5 days" is useful,
  // "9.3 days" is false precision on a median of a handful of payments.
  const shown = days < 2 ? days.toFixed(1) : String(Math.round(days));
  return `${shown} ${shown === '1' ? 'day' : 'days'}`;
}

export type PaymentView =
  | { known: true; headline: string; detail: string }
  | { known: false; headline: string };

/**
 * How quickly they pay, or an honest statement that we cannot say.
 *
 * The unknown branch distinguishes "never paid anyone here" from "has paid, but
 * not enough times to be a pattern". Collapsing them would let a brand with no
 * history look the same as one with a short one, and they are not the same
 * thing to someone deciding whether to work first and be paid later.
 */
export function paymentView(payment: BrandTrust['payment']): PaymentView {
  if (!payment.known) {
    return {
      known: false,
      headline:
        payment.reason === 'no-payments'
          ? 'They have not paid anyone through Instilify yet'
          : `Only ${payment.payments} ${payment.payments === 1 ? 'payment' : 'payments'} so far — not enough to say`,
    };
  }
  return {
    known: true,
    headline: payment.summary,
    detail:
      `Typically ${formatHours(payment.medianHours)} from approving work to releasing money. ` +
      `Slowest so far ${formatHours(payment.slowestHours)}, across ${payment.payments} payments.`,
  };
}

/**
 * A ratio, or a refusal — never a zero.
 *
 * This is the single most important function in the file. Below the server's
 * threshold there is no percentage, and the string returned says so. If this
 * ever returns "0%" for an unknown rate, a brand is being credited with a clean
 * record the data does not support.
 */
export function rateView(rate: BrandTrust['cancellationRate']): string {
  return rate.known ? `${rate.percent}%` : 'Not enough deals';
}

/** The denominator, shown beside a known rate so the reader can weigh it. */
export function rateBasis(rate: BrandTrust['cancellationRate']): string | null {
  return rate.known ? `of ${rate.of}` : null;
}

export type ReviewsView =
  | { known: true; headline: string; detail: string }
  | { known: false; headline: string };

export function reviewsView(reviews: BrandTrust['reviews']): ReviewsView {
  if (!reviews.known) {
    return {
      known: false,
      headline:
        reviews.count === 0
          ? 'No creator has reviewed them yet'
          : `Only ${reviews.count} ${reviews.count === 1 ? 'review' : 'reviews'} so far — not enough to average`,
    };
  }
  return {
    known: true,
    headline: `${reviews.average.toFixed(1)} out of 5`,
    detail: `From ${reviews.count} creators who worked with them.`,
  };
}

/**
 * The one line under the brand's name.
 *
 * Industry is optional and the join must not leave a stray separator when it is
 * missing — a small thing that makes a profile look broken at exactly the
 * moment someone is deciding whether to trust it.
 */
export function identityLine(trust: Pick<BrandTrust, 'industry' | 'memberSince'>): string {
  const year = new Date(trust.memberSince).getFullYear();
  const since = Number.isNaN(year) ? null : `on Instilify since ${year}`;
  return [trust.industry, since].filter(Boolean).join(' · ');
}

/**
 * Whether to show the "new here" notice.
 *
 * Driven by the server's `standing`, not by counting rows on the client — the
 * threshold belongs in one place and it is not this one.
 */
export function showsNewNotice(trust: Pick<BrandTrust, 'standing' | 'note'>): boolean {
  return trust.standing === 'new' && Boolean(trust.note);
}
