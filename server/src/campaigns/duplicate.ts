import { CampaignStatus, Prisma } from '@prisma/client';

/**
 * Running the same brief again.
 *
 * ── Why this is a decision and not a spread ────────────────────────────
 *
 * A brand that runs a campaign monthly retyped the brief every month:
 * deliverables, dos and donts, usage rights, platforms, the requirements
 * paragraph. All of it already exists on the campaign that just finished.
 *
 * The tempting implementation is `{ ...campaign, id: undefined }`. That copies
 * `budgetSpent`, `acceptedCount`, `applicationCount` and `views` — a brand
 * would open a brand-new campaign showing ₹1,20,000 already spent against
 * nine creators who have never heard of it. It also copies `slug`, which is
 * unique, so the write fails; and `status`, so a finished campaign is
 * duplicated as finished.
 *
 * So the list below is written out. Anything not named here does not carry,
 * and a column added to `Campaign` later is *not* copied until somebody
 * decides it should be — which is the safe direction for a model that holds
 * spend counters.
 */

/** The brief: what the work is, stated once and reusable. */
export const CARRIED_OVER = [
  'title',
  'description',
  'brief',
  'requirements',
  'budgetTotal',
  'budgetPerCreator',
  'currency',
  'type',
  'visibility',
  'platforms',
  'niche',
  'category',
  'targetAudience',
  'deliverables',
  'contentTypes',
  'hashtags',
  'dos',
  'donts',
  'maxCreators',
  'metadata',
] as const;

/**
 * Left behind, with the reason, so the next person does not "fix" one back in.
 *
 * `slug` is unique and would fail the write. The four counters are a record of
 * the old campaign's life. The dates are the sharpest of these: copying an
 * `applicationDeadline` that has already passed produces a campaign nobody can
 * apply to, and it looks identical to one that is simply unpopular.
 */
export const NOT_CARRIED: Record<string, string> = {
  id: 'a new campaign',
  slug: 'unique, and belongs to the campaign that earned it',
  status: 'always DRAFT — see below',
  budgetSpent: 'money the old campaign spent',
  acceptedCount: 'creators on the old campaign',
  applicationCount: 'applications to the old campaign',
  views: 'the old campaign was seen, this one has not been',
  featured: 'paid for, or granted, on the old campaign',
  featuredUntil: 'paid for, or granted, on the old campaign',
  startDate: 'a date in the past is not a start date',
  endDate: 'a date in the past is not an end date',
  applicationDeadline: 'a deadline that has passed makes a campaign nobody can apply to',
  createdAt: 'set by the database',
  updatedAt: 'set by the database',
  orgId: 'read from the person duplicating, who may have changed organisation',
  brandId: 'the caller',
};

/**
 * A title that says what it is without being confusing in a list.
 *
 * Repeated duplication numbers rather than stacking "(copy) (copy)": the
 * third one is "(copy 3)", which is still readable and still sorts sensibly
 * next to the original.
 */
export function copyTitle(original: string, existingTitles: string[]): string {
  const base = original.replace(/\s*\(copy(?: \d+)?\)\s*$/i, '').trim() || original;
  const taken = new Set(existingTitles.map((t) => t.toLowerCase()));

  const first = `${base} (copy)`;
  if (!taken.has(first.toLowerCase())) return first;

  // Starts at 2 because "(copy)" is the first one.
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${base} (copy ${n})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  // A brand with a thousand copies of one brief has a different problem, and
  // a duplicate that refuses to be made is worse than one with a dull name.
  return `${base} (copy)`;
}

type CampaignRow = Record<string, unknown>;

/**
 * The row to write, from the row that exists.
 *
 * Always DRAFT. A duplicate that went live on creation would be a campaign
 * published without anybody re-reading it — and the dates it needs were
 * deliberately not carried over, so it would be live with no deadline.
 */
export function duplicateData(
  source: CampaignRow,
  opts: { brandId: string; orgId: string | null; title: string },
): Prisma.CampaignUncheckedCreateInput {
  const carried: CampaignRow = {};
  for (const field of CARRIED_OVER) {
    if (source[field] !== undefined && source[field] !== null) carried[field] = source[field];
  }

  return {
    ...carried,
    title: opts.title,
    brandId: opts.brandId,
    orgId: opts.orgId,
    status: CampaignStatus.DRAFT,
  } as Prisma.CampaignUncheckedCreateInput;
}
