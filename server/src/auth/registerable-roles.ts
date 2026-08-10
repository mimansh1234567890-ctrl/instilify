import { UserRole } from '@prisma/client';

/**
 * The roles somebody may claim for themselves at sign-up.
 *
 * ADMIN and SUPER_ADMIN are deliberately absent. `RolesGuard` waves those two
 * past every check in the application, and staff decide disputes — which is to
 * say they decide where escrowed money goes. A role that grants that cannot be
 * something a stranger picks in a request body; it has to be granted by
 * someone who already has it.
 */
export const REGISTERABLE_ROLES: UserRole[] = [UserRole.CREATOR, UserRole.BRAND, UserRole.AGENCY];

export function isRegisterableRole(role: UserRole): boolean {
  return REGISTERABLE_ROLES.includes(role);
}
