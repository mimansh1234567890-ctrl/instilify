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

/**
 * The same idea one step out: a page number is also a client-supplied number
 * that reaches a database.
 *
 * `skip` is computed as `(page - 1) * limit`, so a negative page produces a
 * negative offset — which Postgres refuses and Prisma reports as a query-graph
 * assertion, i.e. a 500 on a list endpoint for the sake of `?page=-1`. The cap
 * exists because `skip` is an `Int`: an unbounded page overflows it and throws
 * for the same reason. A page past the end of the table costs nothing, because
 * `OFFSET` work is bounded by the row count rather than by the offset asked for.
 */
export const MAX_PAGE = 100_000;

export function clampPage(requested?: number): number {
  if (!Number.isFinite(requested) || (requested as number) < 1) return 1;
  return Math.min(Math.floor(requested as number), MAX_PAGE);
}

/**
 * And one step further out again, for the handful of endpoints where a client
 * number is not a row count but a *loop bound* — "show me the last N months".
 *
 * Those are the dangerous ones. `clampTake` caps how much a query returns;
 * nothing capped how many queries a request could run, so `?months=100000`
 * meant a hundred thousand iterations of a loop that awaits the database on
 * every pass. One request, one connection, held for as long as it takes — which
 * is how a single authenticated caller starves the pool for everybody else.
 *
 * Junk and non-positive values fall back rather than clamping to the maximum:
 * a caller who sends nonsense means "the usual window", not "the largest one".
 */
export function clampWindow(requested: number | undefined, fallback: number, max: number): number {
  if (!Number.isFinite(requested) || (requested as number) < 1) return fallback;
  return Math.min(Math.floor(requested as number), max);
}
