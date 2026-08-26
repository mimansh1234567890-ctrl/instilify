import { canonicalStage, isInProgress, stageColor, stageLabel } from '../crmStage';
import { palette } from '@/constants/theme';

/**
 * The case this file exists for.
 *
 * /crm crashed on the seeded brand account — `stageConfig[contact.stage]` was
 * undefined for "negotiating" and the next line read `.color` off it. Assert
 * the real spellings from the database, not a tidy list, because the tidy list
 * is what the crashing code already had.
 */
describe('the spellings actually in the database', () => {
  const REAL = ['LEAD', 'CONTACTED', 'NEGOTIATION', 'CONTRACTED', 'LOST', 'active', 'negotiating'];

  it.each(REAL)('%s resolves to a stage', (raw) => {
    expect(canonicalStage(raw)).not.toBeNull();
  });

  it('reads the two spellings of one stage as the same stage', () => {
    expect(canonicalStage('NEGOTIATION')).toBe(canonicalStage('negotiating'));
    expect(canonicalStage('LOST')).toBe(canonicalStage('churned'));
  });

  it('never returns undefined for a colour, whatever it is handed', () => {
    for (const raw of [...REAL, 'something nobody defined', '', null, undefined]) {
      expect(typeof stageColor(raw)).toBe('string');
      expect(stageColor(raw).length).toBeGreaterThan(0);
    }
  });
});

describe('what a person reads', () => {
  it('does not print database values', () => {
    expect(stageLabel('NEGOTIATION')).toBe('Negotiating');
    expect(stageLabel('LOST')).toBe('Lost');
    expect(stageLabel('CONTACTED')).toBe('Contacted');
  });

  it('shows an unfamiliar value as itself rather than inventing a stage', () => {
    expect(stageLabel('escalated')).toBe('Escalated');
    expect(canonicalStage('escalated')).toBeNull();
  });

  it('falls back to Lead only when there is genuinely nothing', () => {
    expect(stageLabel(null)).toBe('Lead');
    expect(stageLabel('  ')).toBe('Lead');
  });
});

describe('what counts as progress', () => {
  it('excludes untouched leads and lost deals, in either spelling', () => {
    for (const raw of ['lead', 'LEAD', 'prospect', 'lost', 'LOST', 'churned']) {
      expect(isInProgress(raw)).toBe(false);
    }
  });

  it('includes the middle of the pipeline, in either spelling', () => {
    for (const raw of ['contacted', 'CONTACTED', 'negotiating', 'NEGOTIATION', 'active', 'CONTRACTED']) {
      expect(isInProgress(raw)).toBe(true);
    }
  });

  /* contacts.tsx counted `stage !== 'LEAD' && stage !== 'LOST'`, which only
     excludes the uppercase spellings — so a contact stored as lowercase
     "lead", or as "churned", was counted as an active deal in the pipeline. */
  it('does not count a lowercase lead as progress, which the old filter did', () => {
    const oldFilter = (s: string) => s !== 'LEAD' && s !== 'LOST';
    expect(oldFilter('lead')).toBe(true);
    expect(isInProgress('lead')).toBe(false);
    expect(oldFilter('churned')).toBe(true);
    expect(isInProgress('churned')).toBe(false);
  });

  it('does not count a stage it has never heard of', () => {
    expect(isInProgress('escalated')).toBe(false);
  });
});

describe('colour carries meaning, not variety', () => {
  it('gives lost the danger colour and nothing else does', () => {
    expect(stageColor('LOST')).toBe(palette.danger);
    expect(stageColor('NEGOTIATION')).not.toBe(palette.danger);
    expect(stageColor('lead')).not.toBe(palette.danger);
  });

  it('treats an untouched lead and an unknown value as quiet', () => {
    expect(stageColor('lead')).toBe(palette.textDim);
    expect(stageColor('escalated')).toBe(palette.textDim);
  });
});
