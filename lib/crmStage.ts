import { palette } from '@/constants/theme';

/**
 * One place that knows what a CRM contact's stage can be.
 *
 * ── Why this exists ────────────────────────────────────────────────────
 *
 * `CrmContact.stage` is a free-text `String` on the server, defaulted to
 * "lead", with the vocabulary written only in a trailing comment on the
 * column: `lead, contacted, negotiating, active, churned`. Nothing enforces
 * it, and the database accordingly holds two competing spellings at once —
 * LEAD, CONTACTED, NEGOTIATION, CONTRACTED, LOST alongside `active` and
 * `negotiating`.
 *
 * The app had four more vocabularies of its own. `crm.tsx` typed the stage as
 * LEAD | CONTACTED | NEGOTIATION | CONTRACTED | COMPLETED and looked it up in
 * a `Record` keyed by exactly those; `contacts.tsx` compared against 'LEAD'
 * and 'LOST' only; `deal-tracker.tsx` had two more sets again.
 *
 * That lookup was not a formatting problem. `stageConfig[contact.stage]`
 * returns undefined for any spelling not in the record, and the next line
 * reads `.color` off it — so opening /crm on the seeded brand account, whose
 * one contact is at stage "negotiating" (the spelling the schema itself
 * documents), threw `Cannot read properties of undefined (reading 'color')`
 * and the error boundary bounced the whole screen to /. Rendered and
 * confirmed, not deduced.
 *
 * ── The contract ───────────────────────────────────────────────────────
 *
 * `canonicalStage` returns null for anything it does not recognise rather
 * than guessing a stage, and every other function here is total: an unknown
 * value renders as itself, in a neutral colour, and is never treated as
 * progress. A value nobody has taught this file about should look unfamiliar,
 * not become "Lead".
 */
export const CRM_STAGES = [
  'lead',
  'contacted',
  'negotiating',
  'contracted',
  'active',
  'completed',
  'lost',
] as const;

export type CrmStage = (typeof CRM_STAGES)[number];

/** Every spelling seen in the database, the schema comment, or the app. */
const ALIASES: Record<string, CrmStage> = {
  lead: 'lead',
  prospect: 'lead',
  contacted: 'contacted',
  negotiating: 'negotiating',
  negotiation: 'negotiating',
  proposal: 'negotiating',
  contracted: 'contracted',
  contract: 'contracted',
  active: 'active',
  completed: 'completed',
  won: 'completed',
  lost: 'lost',
  churned: 'lost',
};

const LABELS: Record<CrmStage, string> = {
  lead: 'Lead',
  contacted: 'Contacted',
  negotiating: 'Negotiating',
  contracted: 'Contracted',
  active: 'Active',
  completed: 'Completed',
  lost: 'Lost',
};

/** The stage this value means, or null if it is not one we know. */
export function canonicalStage(raw?: string | null): CrmStage | null {
  const key = String(raw ?? '').trim().toLowerCase();
  return ALIASES[key] ?? null;
}

/**
 * What to print. Raw enum values were reaching the screen — a contact card
 * read "NEGOTIATION" and "LOST" in shouting capitals, which is a database
 * value, not a word for a person to read.
 */
export function stageLabel(raw?: string | null): string {
  const stage = canonicalStage(raw);
  if (stage) return LABELS[stage];
  const text = String(raw ?? '').trim();
  if (!text) return LABELS.lead;
  // Unrecognised: show it as it is rather than inventing a stage for it.
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}

/**
 * Four roles, not seven colours: not started, moving, done, ended badly.
 * "Lost" is one of the few places in this app where red means what red means.
 */
export function stageColor(raw?: string | null): string {
  switch (canonicalStage(raw)) {
    case 'lost':
      return palette.danger;
    case 'completed':
      return palette.mint;
    case 'lead':
    case null:
      return palette.textDim;
    default:
      return palette.primary;
  }
}

/**
 * A deal that is still worth working. Not a lead nobody has touched, not one
 * that is lost, and not a stage this file has never heard of — counting an
 * unknown value as progress is how a summary quietly overstates a pipeline.
 */
export function isInProgress(raw?: string | null): boolean {
  const stage = canonicalStage(raw);
  return stage != null && stage !== 'lead' && stage !== 'lost';
}
