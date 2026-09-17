/**
 * What a paid post has to say, and where.
 *
 * ── Why this is here at all ──
 *
 * ASCI's influencer guidelines require a disclosure whenever a material
 * connection exists between brand and creator — payment, free product,
 * affiliate commission, equity, employment. Brand and creator are jointly
 * liable, and the penalties are real money.
 *
 * Instilify is the one party that can prove the material connection existed,
 * because it moved the payment and holds the ledger entry. A generic caption
 * scanner has to guess whether a post was paid for. This does not: by the time
 * a deliverable is submitted against a funded escrow, the connection is a fact
 * with an audit trail behind it. That is the whole reason this belongs in this
 * codebase and not in a browser extension.
 *
 * `brief-templates.ts` has been telling creators to use the paid partnership
 * label since it was written. Nothing has ever checked whether they did.
 *
 * ── What this refuses to do ──
 *
 * It does not decide whether a post is lawful, and there is deliberately no
 * `compliant: true` anywhere in the output. It reports, one requirement at a
 * time, what was asked for and what was found — and, critically, whether the
 * answer was *read from the caption* or *taken on somebody's word*.
 *
 * That distinction is the same one `ProvenanceSource` already draws between a
 * follower count from the platform's API and one a creator typed into a form,
 * and it matters for the same reason. Three of the requirements below cannot be
 * established from text at all: whether a voice said it in the first ten
 * seconds, how long an overlay stayed up, whether the platform's own paid
 * partnership tag was switched on. Reporting those as "checked" would be a lie
 * that reads like assurance.
 *
 * ── Why the ruleset carries a version ──
 *
 * These rules change. An evaluation is stamped with the ruleset that produced
 * it, so a report read six months from now says which rules it was measured
 * against — the same instinct as snapshotting the tax rates onto an escrow at
 * funding rather than recomputing them later from whatever the rate is today.
 */

/** Bump on any change to the rules below, and never edit one in place. */
export const RULESET_VERSION = '2026.09';

/**
 * Where these came from.
 *
 * Kept next to the rules so a reader can check them rather than trust them, and
 * so the next person to update the ruleset knows what to re-read.
 */
export const RULESET_SOURCES = [
  'ASCI Guidelines for Influencer Advertising in Digital Media',
  'Consumer Protection Act 2019 — endorsement liability',
] as const;

/**
 * The labels this ruleset recognises.
 *
 * Deliberately a short, conservative list. A wider one would pass captions this
 * ruleset cannot actually vouch for, and the direction of that error matters: a
 * creator told "we did not find a label we recognise" goes and looks, while a
 * creator told "looks fine" does not. False assurance is the expensive mistake
 * here, so the report says "not among the labels this ruleset recognises"
 * rather than "missing".
 *
 * Latin script only, today. A creator writing a disclosure in Hindi will be
 * told nothing recognised was found rather than being passed — the safe
 * direction, but a real gap. Filling it needs confirmation of the wording ASCI
 * actually accepts in each language, which is not something to guess at: this
 * project already had to correct TDS rates it got wrong the first time by
 * reasoning from the shape of the thing instead of reading it.
 */
export const RECOGNISED_LABELS = [
  'ad',
  'advertisement',
  'sponsored',
  'paidpartnership',
  'paidpromotion',
  'paidad',
] as const;

/**
 * Roughly where a caption is cut off before a reader has to tap "more".
 *
 * ASCI asks that the disclosure be visible without scrolling, which is a
 * statement about what a person sees, not about newlines. A single unbroken
 * two-thousand-character line technically holds the label "in the first line"
 * and shows nobody anything — so position is measured both ways and has to pass
 * both. Approximate by nature: it varies by platform, device and font, and this
 * is the commonly cited Instagram figure rather than a promise.
 */
export const VISIBLE_CHARACTERS = 125;

/** How many hashtags in a row make a cluster rather than a sentence. */
export const CLUSTER_LENGTH = 3;

/**
 * Formats where part of the disclosure happens in the video, not the caption.
 *
 * For these, ASCI asks for a spoken disclosure early and a text overlay held
 * long enough to be read. Neither is visible to anything reading a caption, so
 * both arrive here as attestations.
 */
export const SPOKEN_FORMATS = ['REEL', 'SHORT', 'VIDEO', 'LIVE'] as const;

export type RequirementId =
  | 'label-present'
  | 'label-visible'
  | 'label-not-buried'
  | 'label-language'
  | 'spoken-early'
  | 'overlay-held'
  | 'platform-label';

/**
 * How an answer was arrived at.
 *
 * `checked` — read out of the caption by the evaluator.
 * `attested` — somebody said so. Recorded as their claim, never as a finding.
 */
export type Basis = 'checked' | 'attested';

export type Requirement = {
  id: RequirementId;
  /** What the rule asks for, in the words a creator would use. */
  asks: string;
  basis: Basis;
  /**
   * `true` met, `false` not met, `null` unanswered.
   *
   * `null` only ever happens on an attested requirement nobody has answered
   * yet, and it is not a failure — it is an open question, which is a different
   * thing and is reported as one.
   */
  met: boolean | null;
  /** What was actually observed, in enough detail to act on. */
  detail: string;
};
