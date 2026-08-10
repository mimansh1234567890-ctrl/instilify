/**
 * One place that decides how many rows a list can return.
 *
 * Several `findMany` calls had no `take` at all — fine at seed scale, a table
 * scan that grows without bound as an account accumulates contracts, disputes,
 * escrows or ledger entries. A single hard cap means no collection endpoint
 * can ever hand back more than this, whatever the caller asks for.
 *
 * `clampTake` turns an optional, possibly-hostile client number into a safe
 * one: absent → the default, oversized → the maximum, junk → the default.
 */
export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

export function clampTake(requested?: number): number {
  if (!Number.isFinite(requested) || (requested as number) <= 0) return DEFAULT_PAGE_SIZE;
  return Math.min(Math.floor(requested as number), MAX_PAGE_SIZE);
}
