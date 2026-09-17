import { evaluateDisclosure } from '../disclosure';
import { RULESET_VERSION, VISIBLE_CHARACTERS } from '../disclosure-rules';

/**
 * What a paid post says, and whether anybody would see it.
 *
 * ASCI reported that 97% of the influencer advertising it processed in FY26
 * needed changing, on rules that are almost entirely mechanical — a label, near
 * the top, in a sentence rather than a pile of hashtags, in the language the
 * post is written in. Brand and creator are jointly liable for getting it
 * wrong.
 *
 * The cases below are the ones a naive implementation gets wrong, and each is
 * here because it is a way to look disclosed without being disclosed.
 */

const req = (report: ReturnType<typeof evaluateDisclosure>, id: string) =>
  report.requirements.find((r) => r.id === id);

const check = (caption: string, extra: Record<string, unknown> = {}) =>
  evaluateDisclosure({ caption, ...extra });

describe('finding the label', () => {
  it('finds one in an ordinary caption', () => {
    const r = check('#ad Loved working with them on this one.');
    expect(req(r, 'label-present')?.met).toBe(true);
  });

  it('is not fooled by case', () => {
    expect(req(check('#Ad thanks for having me'), 'label-present')?.met).toBe(true);
    expect(req(check('#SPONSORED thanks'), 'label-present')?.met).toBe(true);
  });

  it('DOES NOT COUNT #adventure, which is a word about hiking', () => {
    const r = check('#adventure time in Manali, what a trip');
    expect(req(r, 'label-present')?.met).toBe(false);
  });

  it('does not count a label that is only part of a longer tag', () => {
    for (const caption of ['#adidas haul', '#sponsoredbynobody', '#advertisingweek panel']) {
      expect(req(check(caption), 'label-present')?.met).toBe(false);
    }
  });

  it('SEES THROUGH A ZERO-WIDTH CHARACTER SPLITTING THE TAG', () => {
    // Renders as "#ad" to a reader and matches nothing to a scanner, which is
    // the cheapest way to appear to disclose while disclosing to no machine.
    const r = check('#a\u200Bd great campaign with them');
    expect(req(r, 'label-present')?.met).toBe(true);
  });

  it('says what it looked for when it finds nothing, rather than declaring it missing', () => {
    const r = check('Loved this collab, go check them out');
    const found = req(r, 'label-present');

    expect(found?.met).toBe(false);
    // The honest framing: a disclosure worded another way may well be there.
    expect(found?.detail).toMatch(/recognise|recognised/i);
    expect(found?.detail).toMatch(/may still be there/i);
  });

  it('reports nothing about position or language when there is no label to place', () => {
    const r = check('no disclosure at all here');
    expect(req(r, 'label-visible')).toBeUndefined();
    expect(req(r, 'label-not-buried')).toBeUndefined();
  });
});

describe('where the label sits', () => {
  it('passes a label on the first line', () => {
    expect(req(check('#ad — three weeks of testing, here is what I think'), 'label-visible')?.met).toBe(true);
  });

  it('passes one on the second line', () => {
    expect(req(check('Here is the thing I have been using.\n#ad'), 'label-visible')?.met).toBe(true);
  });

  it('FAILS one on the third line', () => {
    const r = check('Line one.\nLine two.\n#ad');
    expect(req(r, 'label-visible')?.met).toBe(false);
    expect(req(r, 'label-visible')?.detail).toMatch(/past the second line/i);
  });

  it('FAILS A LABEL BURIED IN ONE VERY LONG FIRST LINE, which is the hole in "first two lines"', () => {
    // Technically on line one. In front of nobody: the caption is cut off long
    // before it, and a reader has to tap "more" to reach it.
    const caption = `${'a'.repeat(VISIBLE_CHARACTERS + 50)} #ad`;
    const visible = req(check(caption), 'label-visible');

    expect(visible?.met).toBe(false);
    expect(visible?.detail).toMatch(/cut off/i);
    expect(visible?.detail).toMatch(/one very long first line/i);
  });

  it('requires both, so passing one does not carry the other', () => {
    // Second line, but still past the truncation point.
    const caption = `${'a'.repeat(VISIBLE_CHARACTERS + 10)}\n#ad`;
    expect(req(check(caption), 'label-visible')?.met).toBe(false);
  });
});

describe('a label in a pile of hashtags', () => {
  it('FAILS when it sits in a run of tags, which is what a reader skips', () => {
    const r = check('Great shoot!\n#ad #fashion #ootd #style #reels');
    const buried = req(r, 'label-not-buried');

    expect(buried?.met).toBe(false);
    expect(buried?.detail).toMatch(/consecutive hashtags/i);
  });

  it('passes when the label has words around it', () => {
    const r = check('This one is #ad, and I mean it — the fit is genuinely good. #ootd');
    expect(req(r, 'label-not-buried')?.met).toBe(true);
  });

  it('passes a label next to a single other tag', () => {
    // Two in a row is a sentence with a tag on it, not a cluster.
    const r = check('#ad #nike — the new ones, honestly worth it');
    expect(req(r, 'label-not-buried')?.met).toBe(true);
  });

  it('judges the run the label is in, not the caption as a whole', () => {
    // A cluster exists further down, but the label is not in it.
    const r = check('#ad here is the honest review.\n\n#fashion #ootd #style #reels #trending');
    expect(req(r, 'label-not-buried')?.met).toBe(true);
  });
});

describe('the language it is written in', () => {
  it('FLAGS AN ENGLISH LABEL ON A HINDI CAPTION', () => {
    const r = check('#ad यह प्रोडक्ट मैंने तीन हफ्ते इस्तेमाल किया और सच में अच्छा लगा');
    const language = req(r, 'label-language');

    expect(language?.met).toBe(false);
    expect(language?.detail).toMatch(/Devanagari/);
  });

  it('says plainly that it could not have found a Hindi label either', () => {
    // The limitation runs both ways and the report admits it rather than
    // implying the creator's only option is an English tag.
    const r = check('#ad यह प्रोडक्ट अच्छा है');
    expect(req(r, 'label-language')?.detail).toMatch(/Latin-script labels only/i);
  });

  it('has nothing to compare on an English caption', () => {
    const r = check('#ad honest thoughts on these');
    expect(req(r, 'label-language')?.met).toBe(true);
  });

  it('does not call a caption Hindi because of one Devanagari hashtag', () => {
    // Hashtags are stripped before the script is judged: the prose is what a
    // reader reads.
    const r = check('#ad honest thoughts on these #फैशन');
    expect(req(r, 'label-language')?.met).toBe(true);
  });
});

describe('what a caption cannot tell you', () => {
  it('ASKS ABOUT THE SPOKEN DISCLOSURE ON VIDEO, and does not pretend to have checked it', () => {
    const r = check('#ad watch to the end', { format: 'REEL' });
    const spoken = req(r, 'spoken-early');

    expect(spoken?.basis).toBe('attested');
    expect(spoken?.met).toBeNull();
    expect(r.unanswered).toContain('spoken-early');
  });

  it('records an answer as an attestation, never as a finding', () => {
    const r = check('#ad watch to the end', {
      format: 'REEL',
      attested: { spokenEarly: true, overlayHeld: true, platformLabel: true },
    });

    for (const id of ['spoken-early', 'overlay-held', 'platform-label']) {
      expect(req(r, id)?.basis).toBe('attested');
      expect(req(r, id)?.detail).toMatch(/^Attested:/);
    }
    expect(r.unanswered).toEqual([]);
  });

  it('does not ask about spoken disclosure on a still post', () => {
    const r = check('#ad here it is', { format: 'POST' });
    expect(req(r, 'spoken-early')).toBeUndefined();
    expect(req(r, 'overlay-held')).toBeUndefined();
  });

  it('asks about the platform tag whatever the format, since it lives outside the caption', () => {
    for (const format of ['POST', 'REEL', 'STORY', undefined]) {
      expect(req(check('#ad', { format }), 'platform-label')?.basis).toBe('attested');
    }
  });

  it('treats an unanswered attestation as an open question, not a failure', () => {
    const r = check('#ad an honest one, top of the caption, plenty of prose around it');

    // Everything readable passed; the only thing outstanding is a question.
    expect(r.checkedMet).toBe(true);
    expect(r.unanswered).toContain('platform-label');
  });
});

describe('the verdict it refuses to give', () => {
  it('NEVER SAYS THE POST IS COMPLIANT', () => {
    const r = check('#ad honest review, nothing hidden', {
      attested: { platformLabel: true },
    });

    // `checkedMet` says what it says: nothing readable came back wrong. There
    // is no field here that a screen could render as "this is legal".
    expect(Object.keys(r)).not.toContain('compliant');
    expect(Object.keys(r)).not.toContain('lawful');
    expect(r.checkedMet).toBe(true);
  });

  it('carries the ruleset that produced it, so a report read later says what it was measured against', () => {
    const r = check('#ad');
    expect(r.ruleset.version).toBe(RULESET_VERSION);
    expect(r.ruleset.sources.length).toBeGreaterThan(0);
  });

  it('marks every requirement as checked or attested, with nothing in between', () => {
    const r = check('#ad watch this', { format: 'VIDEO' });
    for (const requirement of r.requirements) {
      expect(['checked', 'attested']).toContain(requirement.basis);
      // A finding nobody can act on is not a finding.
      expect(requirement.detail.length).toBeGreaterThan(0);
      expect(requirement.asks.length).toBeGreaterThan(0);
    }
  });

  it('does not let an attestation prop up checkedMet', () => {
    // Nothing in the caption, everything attested true. The readable part still
    // failed, and saying otherwise is exactly the false assurance to avoid.
    const r = check('no label here at all', {
      format: 'REEL',
      attested: { spokenEarly: true, overlayHeld: true, platformLabel: true },
    });

    expect(r.checkedMet).toBe(false);
  });
});

describe('captions that are barely captions', () => {
  it('handles an empty one without inventing anything', () => {
    const r = check('');
    expect(req(r, 'label-present')?.met).toBe(false);
    expect(r.checkedMet).toBe(false);
  });

  it('handles one that is only hashtags', () => {
    const r = check('#ad #ootd #style');
    expect(req(r, 'label-present')?.met).toBe(true);
    expect(req(r, 'label-not-buried')?.met).toBe(false);
  });

  it('is stable — the same caption gives the same answer', () => {
    const caption = '#ad three weeks with these, here is the honest version';
    expect(evaluateDisclosure({ caption })).toEqual(evaluateDisclosure({ caption }));
  });
});

// ── The file that hunts invisible characters must not contain any ──────────

describe('the source of the evaluator', () => {
  it('is free of the invisible characters it exists to catch', () => {
    const fs = jest.requireActual<{ readFileSync(p: string, e: string): string }>('fs');
    const source = fs.readFileSync('src/compliance/disclosure.ts', 'utf8');

    // The character class is written as escapes. If an editor or a patch ever
    // puts the real characters back into this file, the regex still works and
    // the file becomes unreadable and unsearchable — and the next tool that
    // normalises whitespace silently breaks the check. Caught here instead.
    expect(source).not.toMatch(/[\u200B-\u200D\u2060\uFEFF]/);
    expect(source).toContain('\\u200B');
  });
});
