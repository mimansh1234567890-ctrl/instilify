import { NotificationType } from '@prisma/client';

/**
 * Whether a push may interrupt somebody.
 *
 * ── What a preference governs, and what it cannot ──────────────────────
 *
 * The in-app notification is always written. It is the record — where a person
 * goes to find out what happened to a deal they had money in — and a
 * preference able to erase the record would leave somebody unable to discover
 * their own history. What this decides is the *interruption*.
 *
 * ── The two that cannot be turned off ─────────────────────────────────
 *
 * PAYMENT and ESCROW have no column in `NotificationPreference`, so there is
 * nothing to read and nothing to forget to check — the absence is the
 * enforcement. The reasoning is not paternalism about attention: this platform
 * holds people's money, the push saying money moved is what lets somebody
 * notice a release they did not agree to, and it is precisely the one a person
 * running a scam would want quiet. Anybody who wants no pushes at all can turn
 * them off for the whole app, which is a decision they make knowingly rather
 * than a switch that hides one category of surprise.
 */

/** Push for these is not somebody's to decline. */
export const ALWAYS_PUSHED: readonly NotificationType[] = [
  NotificationType.PAYMENT,
  NotificationType.ESCROW,
];

/** The stored row, or null when nobody has changed anything. */
export type PushPreferences = {
  pushCampaign: boolean;
  pushApplication: boolean;
  pushMessage: boolean;
  pushContract: boolean;
  pushReview: boolean;
  pushMilestone: boolean;
  pushSystem: boolean;
} | null;

/**
 * The column each category reads.
 *
 * Written as a lookup rather than a switch so a new `NotificationType` shows
 * up here as a missing key at compile time — `Record` over the enum will not
 * let the map be incomplete. A category nobody remembered to add would
 * otherwise fall through a `default` and be silently pushable, or silently
 * not, depending on which way the default leaned.
 */
const COLUMN: Record<NotificationType, keyof NonNullable<PushPreferences> | null> = {
  [NotificationType.CAMPAIGN]: 'pushCampaign',
  [NotificationType.APPLICATION]: 'pushApplication',
  [NotificationType.MESSAGE]: 'pushMessage',
  [NotificationType.CONTRACT]: 'pushContract',
  [NotificationType.REVIEW]: 'pushReview',
  [NotificationType.MILESTONE]: 'pushMilestone',
  [NotificationType.SYSTEM]: 'pushSystem',
  // No column: see ALWAYS_PUSHED.
  [NotificationType.PAYMENT]: null,
  [NotificationType.ESCROW]: null,
};

export function pushAllowed(type: NotificationType, preferences: PushPreferences): boolean {
  const column = COLUMN[type];
  // Money always goes through.
  if (column === null) return true;
  // Absent means default, and the default is on: a row is only written once
  // somebody changes something, and no row must never mean no notifications.
  if (!preferences) return true;
  return preferences[column];
}

/** Whether this category can be turned off at all, for the settings screen. */
export function isControllable(type: NotificationType): boolean {
  return COLUMN[type] !== null;
}
