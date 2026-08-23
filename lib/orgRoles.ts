/**
 * The same ordering the server enforces, mirrored for the app.
 *
 * Duplicated deliberately rather than fetched: this decides which controls are
 * *offered*, and a screen that hides a button is not a security boundary. The
 * server checks every one of these again, so the worst a stale copy here can do
 * is show a control that is then refused.
 */
const ORDER = ['viewer', 'member', 'manager', 'admin', 'owner'] as const;

/** Unknown ranks lowest, never highest — the same rule as the server's. */
export function rankOf(role: string | null | undefined): number {
  const i = ORDER.indexOf((role ?? '') as (typeof ORDER)[number]);
  return i === -1 ? 0 : i;
}

export function canManageMembers(role: string | null | undefined): boolean {
  return rankOf(role) >= rankOf('admin');
}

/** Strictly greater: equal rank cannot act on equal rank. */
export function outranks(role: string | null | undefined, target: string): boolean {
  return canManageMembers(role) && rankOf(role) > rankOf(target);
}
