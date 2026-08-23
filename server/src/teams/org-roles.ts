import { ForbiddenException } from '@nestjs/common';

/**
 * Who may do what inside an organisation.
 *
 * ── Why this is a rank rather than a permission matrix ─────────────────
 *
 * Every rule that matters here is comparative: you cannot grant a role above
 * your own, and you cannot act on somebody who outranks you. A matrix would
 * state each of those twenty-five times and be wrong in one cell; an ordering
 * states it once.
 *
 * The strings are the ones already stored in `OrgMember.role`, so this reads
 * existing rows rather than requiring a migration.
 */
export const ORG_ROLES = ['viewer', 'member', 'manager', 'admin', 'owner'] as const;

export type OrgRole = (typeof ORG_ROLES)[number];

/** Position in the ordering. Unknown strings rank lowest, never highest. */
export function rankOf(role: string): number {
  const index = ORG_ROLES.indexOf(role as OrgRole);
  // A role written by an older version, or by hand, must not be treated as
  // powerful because it was not recognised.
  return index === -1 ? 0 : index;
}

/** The rank from which a member may manage other members at all. */
const MANAGE_FROM = rankOf('admin');

export function canManageMembers(actorRole: string): boolean {
  return rankOf(actorRole) >= MANAGE_FROM;
}

/**
 * Refuses an action against another member unless the actor genuinely outranks
 * them.
 *
 * Strictly greater, not greater-or-equal: two admins removing each other is a
 * race with no correct winner, and an organisation that can be decapitated by
 * whichever admin clicks first is not one a brand can put a budget behind.
 */
export function assertOutranks(actorRole: string, targetRole: string, action: string): void {
  if (!canManageMembers(actorRole)) {
    throw new ForbiddenException(`Your role does not allow you to ${action}`);
  }
  if (rankOf(actorRole) <= rankOf(targetRole)) {
    throw new ForbiddenException(
      `You cannot ${action} someone with the same or a higher role than yours`,
    );
  }
}

/**
 * Refuses granting a role above the granter's own.
 *
 * Without this, an admin invites somebody as an owner and has promoted
 * themselves by proxy — the check on acting against superiors means nothing if
 * you can simply create one who will act for you.
 */
export function assertMayGrant(actorRole: string, grantedRole: string): void {
  if (!canManageMembers(actorRole)) {
    throw new ForbiddenException('Your role does not allow you to manage members');
  }
  if (rankOf(grantedRole) > rankOf(actorRole)) {
    throw new ForbiddenException('You cannot give someone a role higher than your own');
  }
}
