import {
  CLUSTER_LENGTH,
  RECOGNISED_LABELS,
  RULESET_SOURCES,
  RULESET_VERSION,
  SPOKEN_FORMATS,
  VISIBLE_CHARACTERS,
  type Basis,
  type Requirement,
} from './disclosure-rules';

/**
 * Reads a caption and reports what it found, one requirement at a time.
 *
 * Pure: no database, no network, no clock. The whole point is that it can be
 * run at submission, at publication, and again months later on the stored text,
 * and give the same answer every time — which is only true if the answer
 * depends on nothing but the input and the ruleset version stamped onto it.
 *
 * See `disclosure-rules.ts` for what this deliberately refuses to decide.
 */

export type Attestations = {
  /** The platform's own paid-partnership tag was switched on. */
  platformLabel?: boolean;
  /** A voice said it within the first ten seconds. */
  spokenEarly?: boolean;
  /** A text overlay was held for at least a third of the runtime. */
  overlayHeld?: boolean;
};

export type DisclosureInput = {
  caption: string;
  /** `ContentFormat` as a plain string, so this module stays free of Prisma. */
  format?: string | null;
  attested?: Attestations;
};

export type DisclosureReport = {
  ruleset: { version: string; sources: readonly string[] };
  requirements: Requirement[];
  /**
   * Every requirement the evaluator could read for itself was met.
   *
   * Not "compliant". It says exactly what it says: nothing that could be
   * checked from the text came back wrong. The attested ones are listed
   * separately precisely so nobody reads this as a verdict on the post.
   */
  checkedMet: boolean;
  /** Attested requirements nobody has answered — open questions, not failures. */
  unanswered: string[];
};

// ── Reading the caption ────────────────────────────────────────────────────

/**
 * Invisible characters, removed before anything is matched.
 *
 * A zero-width joiner between the `a` and the `d` renders as `#ad` and matches
 * nothing, which is a cheap way to appear to disclose while disclosing to no
 * automated reader. Stripping them costs nothing and closes it.
 */
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF]/g;

/** Devanagari, for the language comparison below. */
const DEVANAGARI = /[\u0900-\u097F]/;

const normalise = (caption: string) => caption.replace(INVISIBLE, '');

/**
 * Every hashtag in the caption, with where it starts.
 *
 * The trailing boundary matters more than it looks: `#advertisement` is a
 * recognised label and `#adventure` is a word about hiking. Matching `ad` as a
 * prefix would pass the second one, so a tag is captured whole and compared
 * whole.
 *
 * `\p{M}` alongside `\p{L}` because of Devanagari, and this is not decoration:
 * the vowel sign in `#फैशन` is a combining mark, not a letter, so a class of
 * letters and digits alone captures `#फ` and leaves the rest of the word sitting
 * in the caption as if it were prose. An Indian marketplace cannot have a
 * hashtag parser that stops at the first matra.
 */
function hashtags(caption: string): { tag: string; at: number; raw: string }[] {
  const found: { tag: string; at: number; raw: string }[] = [];
  const pattern = /#([\p{L}\p{N}\p{M}_]+)/gu;
  for (const m of caption.matchAll(pattern)) {
    found.push({ tag: m[1].toLowerCase(), at: m.index ?? 0, raw: m[0] });
  }
  return found;
}

/** The first recognised label in the caption, or null. */
function findLabel(caption: string) {
  const recognised = new Set<string>(RECOGNISED_LABELS);
  for (const tag of hashtags(caption)) {
    if (recognised.has(tag.tag)) return tag;
  }
  return null;
}

/**
 * Whether a label sits inside a run of hashtags rather than in a sentence.
 *
 * ASCI's objection to the hashtag cluster is that a reader's eye skips it, so
 * what counts is whether the label has prose around it — not where in the
 * caption it happens to be. Measured by consecutive hashtag tokens: the label
 * plus two more neighbours with nothing but whitespace between them is a
 * cluster, a label with words on either side is not.
 */
function inCluster(caption: string, labelAt: number): boolean {
  const tokens = [...caption.matchAll(/\S+/g)].map((m) => ({
    text: m[0],
    at: m.index ?? 0,
  }));
  const index = tokens.findIndex((t) => labelAt >= t.at && labelAt < t.at + t.text.length);
  if (index === -1) return false;

  const isTag = (i: number) => i >= 0 && i < tokens.length && tokens[i].text.startsWith('#');

  // The longest unbroken run of hashtags that contains this one.
  let start = index;
  while (isTag(start - 1)) start--;
  let end = index;
  while (isTag(end + 1)) end++;

  return end - start + 1 >= CLUSTER_LENGTH;
}

/** Whether the caption's prose — not its hashtags — is largely Devanagari. */
function proseIsDevanagari(caption: string): boolean {
  const prose = caption.replace(/#[\p{L}\p{N}\p{M}_]+/gu, ' ');
  return DEVANAGARI.test(prose);
}

// ── The requirements ───────────────────────────────────────────────────────

const attest = (
  id: Requirement['id'],
  asks: string,
  answer: boolean | undefined,
  whenTrue: string,
  whenFalse: string,
): Requirement => ({
  id,
  asks,
  basis: 'attested' as Basis,
  met: answer === undefined ? null : answer,
  detail:
    answer === undefined
      ? 'Nobody has answered this. It cannot be read from the caption, so it stays an open question rather than a finding.'
      : answer
        ? whenTrue
        : whenFalse,
});

export function evaluateDisclosure(input: DisclosureInput): DisclosureReport {
  const caption = normalise(input.caption ?? '');
  const label = findLabel(caption);
  const attested = input.attested ?? {};
  const requirements: Requirement[] = [];

  // 1. Is there a label at all?
  requirements.push({
    id: 'label-present',
    asks: 'The caption carries a disclosure label.',
    basis: 'checked',
    met: label !== null,
    detail: label
      ? `Found ${label.raw}.`
      : `No label among the ones this ruleset recognises (${RECOGNISED_LABELS.map((l) => `#${l}`).join(', ')}). ` +
        'A disclosure worded some other way may still be there — this says only that nothing recognised was found.',
  });

  // 2. Is it where somebody will see it?
  if (label) {
    const upToLabel = caption.slice(0, label.at);
    const lineNumber = upToLabel.split('\n').length; // 1-based
    const withinLines = lineNumber <= 2;
    const withinVisible = label.at < VISIBLE_CHARACTERS;

    requirements.push({
      id: 'label-visible',
      asks: 'The label is in the first two lines, and visible before the caption is truncated.',
      basis: 'checked',
      met: withinLines && withinVisible,
      detail: [
        `Label starts on line ${lineNumber} at character ${label.at}.`,
        withinLines ? null : 'It is past the second line.',
        withinVisible
          ? null
          : `It is past character ${VISIBLE_CHARACTERS}, where the caption is usually cut off — a reader would have to tap "more" to see it.`,
        withinLines && !withinVisible
          ? 'Both are required: one very long first line puts the label in the first line and in front of nobody.'
          : null,
      ]
        .filter(Boolean)
        .join(' '),
    });

    // 3. Is it in a sentence, or buried in a pile of tags?
    const buried = inCluster(caption, label.at);
    requirements.push({
      id: 'label-not-buried',
      asks: 'The label is not buried inside a block of hashtags.',
      basis: 'checked',
      met: !buried,
      detail: buried
        ? `${label.raw} sits in a run of ${CLUSTER_LENGTH} or more consecutive hashtags, which is what a reader's eye skips.`
        : `${label.raw} has ordinary text around it.`,
    });

    // 4. Is it in the same language as the caption?
    const devanagariProse = proseIsDevanagari(caption);
    requirements.push({
      id: 'label-language',
      asks: 'The label is in the same language as the caption.',
      basis: 'checked',
      met: !devanagariProse,
      detail: devanagariProse
        ? `The caption is largely in Devanagari and ${label.raw} is not. A disclosure ` +
          'a reader does not read in the language they are reading the post in is the ' +
          'case this rule exists for. Note the limitation on the other side of it: this ' +
          'ruleset recognises Latin-script labels only, so a properly worded Hindi ' +
          'disclosure would not have been found at all.'
        : 'Caption is not in Devanagari; nothing to compare.',
    });
  }

  // 5-6. The parts of a video nothing here can see.
  const format = (input.format ?? '').toUpperCase();
  if ((SPOKEN_FORMATS as readonly string[]).includes(format)) {
    requirements.push(
      attest(
        'spoken-early',
        'The disclosure is spoken within the first ten seconds.',
        attested.spokenEarly,
        'Attested: said within the first ten seconds.',
        'Attested: not said within the first ten seconds.',
      ),
      attest(
        'overlay-held',
        'A text overlay carries the disclosure for at least a third of the runtime.',
        attested.overlayHeld,
        'Attested: overlay held for at least a third of the runtime.',
        'Attested: overlay not held that long.',
      ),
    );
  }

  // 7. The platform's own tag, which lives outside the caption entirely.
  requirements.push(
    attest(
      'platform-label',
      "The platform's own paid partnership tag is switched on.",
      attested.platformLabel,
      'Attested: the platform tag is on.',
      'Attested: the platform tag is off.',
    ),
  );

  const checked = requirements.filter((r) => r.basis === 'checked');
  return {
    ruleset: { version: RULESET_VERSION, sources: RULESET_SOURCES },
    requirements,
    checkedMet: checked.every((r) => r.met === true),
    unanswered: requirements.filter((r) => r.met === null).map((r) => r.id),
  };
}
