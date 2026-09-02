import { useAuth } from './auth';

/**
 * Whether the signed-in account is staff, and at what level.
 *
 * Mirrors `server/src/operations/staff.guard.ts`, which grades every `/ops`
 * route READ, OPERATOR or SUPER_ADMIN. The app had no concept of staff at all:
 * thirteen operations endpoints existed with nothing able to call them.
 *
 * This is not an authorisation boundary and must not be treated as one. The
 * guard on the server is. This exists so the app does not offer a control that
 * is guaranteed to be refused — the same reason `useRole` exists.
 */
export type StaffLevel = 'READ' | 'OPERATOR' | 'SUPER_ADMIN';

/** Ordered, so a comparison reads as "at least this much". */
const RANK: Record<StaffLevel, number> = { READ: 1, OPERATOR: 2, SUPER_ADMIN: 3 };

export function useStaff() {
  const { user } = useAuth();
  const role = user?.role;

  /**
   * ADMIN reads and retries; SUPER_ADMIN also replays a provider webhook.
   *
   * Replaying is the one action that asks the provider to tell us something
   * again, so it sits a level above the retries that only re-run our own work.
   */
  const level: StaffLevel | null =
    role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : role === 'ADMIN' ? 'OPERATOR' : null;

  const atLeast = (needed: StaffLevel) => level !== null && RANK[level] >= RANK[needed];

  return {
    level,
    isStaff: level !== null,
    /** Reads: overview, ledger, revenue, the stuck queues. */
    canRead: atLeast('READ'),
    /** Retry a refund or a dead scheduled task; run the integrity check. */
    canOperate: atLeast('OPERATOR'),
    /** Replay a provider webhook. */
    canReplayWebhooks: atLeast('SUPER_ADMIN'),
  };
}
