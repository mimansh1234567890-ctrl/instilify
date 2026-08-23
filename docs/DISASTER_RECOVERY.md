# Disaster Recovery

**Last verified restore:** 10 August 2026, against the development database in the
compose Postgres.

## What exists

- `server/scripts/backup.sh` — a logical `pg_dump` in custom format, compressed,
  timestamped in UTC, self-verified with `pg_restore --list`, with retention
  pruning.
- `server/scripts/restore.sh` — restores a dump into an explicit target,
  refusing to run without `RESTORE_TARGET_URL` so it cannot overwrite the wrong
  database by accident.

## What was actually tested

A backup was taken of the live database and restored into a **fresh** database,
and the result was checked — not assumed:

| Table | Source | Restored |
|---|---:|---:|
| User | 8 | 8 |
| Campaign | 12 | 12 |
| Escrow | 2 | 2 |
| LedgerEntry | 8 | 8 |
| ConsentRecord | 2 | 2 |

The **ledger still summed to zero** in the restored copy — the financial
invariant survives a restore, which is the only property that matters for the
books. A backup is not counted as working here until this has been done; it has
been.

## Objectives (logical backup, current stage)

- **RPO — Recovery Point Objective:** the backup interval. At a daily cron that
  is up to 24 hours of data at risk. This is the number to reduce first, and the
  way to reduce it below hours is point-in-time recovery (below), not more
  frequent dumps.
- **RTO — Recovery Time Objective:** minutes at current scale. `pg_restore` of a
  172 KB dump is near-instant; at production scale it grows with database size
  and is dominated by index rebuilds.

## Recommended schedule

- **Frequency:** daily minimum; hourly once there is real transaction volume.
- **Retention:** 14 days rolling (the script's default), plus a longer monthly
  archive once storage is off-machine.
- **Location:** **off-machine.** The dumps must not live only on the database
  host — that is the same single-disk failure the whole backup exists to
  survive. Ship them to object storage (S3/R2) with encryption at rest.

## Restore procedure

```bash
# 1. Take or fetch a dump.
DATABASE_URL=... ./server/scripts/backup.sh

# 2. Restore into a target you have deliberately named — never production by default.
RESTORE_TARGET_URL=postgresql://user:pass@host:5432/instilify_restore \
  ./server/scripts/restore.sh ./backups/instilify_<STAMP>.dump

# 3. Verify before cutting over: row counts against the source, and the ledger invariant.
psql "$RESTORE_TARGET_URL" -c \
  "select coalesce(sum(case when direction='CREDIT' then amount else -amount end),0) from \"LedgerEntry\";"
# Must be 0.
```

## Verifying a restore

Row counts and the ledger sum are still the check that matters, and step 3 above
does them by hand. Two endpoints now do it for you, and one of them covers a
failure the SQL cannot see. Both are staff-only and read-only.

```
GET /ops/restore-check    # is the restored database usable?
GET /ops/integrity        # do the books balance?
```

`restore-check` exists because of something added after this document was first
written. **Two-factor secrets are AES-256-GCM ciphertext under
`TWO_FACTOR_ENCRYPTION_KEY`, which lives outside the database on purpose, and
decryption fails closed.** Restore into an environment holding a different key
and every enrolled user is locked out of their own account — the server starts,
the ledger sums to zero, row counts match, and nothing says otherwise until
people cannot sign in. Nothing in the ciphertext reveals it; the only test is to
try, which is what the endpoint does.

It also counts funded escrows with no ledger postings behind them — the torn
restore signature, where the rows recording money survived and the entries
explaining it did not.

### Encryption key custody

- Back the key up **separately** from the database, and record which key was in
  force from which date. One dump should not yield both halves.
- A restore is only usable with the key in force when the backup was taken.
- **There is no rotation mechanism.** Nothing re-encrypts existing rows;
  changing the value orphans every enrolment. If it must change, plan a
  migration that re-encrypts — do not improvise one during an incident.
- If the key is lost: set a new one, clear `TwoFactor` rows for affected users
  so they can re-enrol, and tell them before they meet a login prompt. Money is
  unaffected — no ledger data is encrypted with this key.

## Running on Supabase

Supabase has been selected as the production Postgres provider. No project
exists yet. Two things about it are already handled in code:

- **Two URLs.** Supavisor serves the pooled connection on **6543** in
  transaction mode; migrations need the direct port **5432**, because a
  transaction pooler cannot hold a session between statements. `DATABASE_URL`
  is the pooled one, `DIRECT_DATABASE_URL` the direct one, and the latter is
  **always required** — Prisma's `env()` has no fallback and fails schema
  validation with P1012 when it is unset.
- **Prepared statements off behind the pooler.** `PrismaService` detects port
  6543 or an explicit `pgbouncer=true`, sets `pgbouncer=true`, and drops
  `connection_limit` to 1 because the pooler is the pool. Getting this wrong
  surfaces as intermittent "prepared statement already exists" under load, not
  at startup.

**Point-in-time recovery is a paid-plan feature on Supabase.** Lower tiers take
daily backups only, which is the same RPO the logical dumps already give.
Selecting Supabase does not by itself close the PITR gap below — confirm it is
enabled on the project before it holds real money.

## Not yet done — the honest gaps

- **Point-in-time recovery.** Logical dumps give an RPO of the backup interval.
  Sub-hour RPO needs WAL archiving, which is a database-host / managed-Postgres
  capability, not something these scripts can provide. This is the next step and
  the reason to run production Postgres on a managed service.
- **Off-machine storage is wired but has never run.** `backup.sh` copies each
  dump to `BACKUP_S3_BUCKET` before reporting success, and a failed upload fails
  the whole run — a dump that silently stayed local is worse than none, because
  it gets counted. The bucket is deliberately separate from `S3_BUCKET`: backups
  should live where the application's own credentials can neither read nor
  delete them. Unset, the script warns loudly and continues, so a local-only run
  is distinguishable from a replicated one.
- **A schedule exists but has never fired.** `render.yaml` declares a daily cron
  service running `backup.sh`. Nothing has executed it, because nothing is
  deployed. Both of these are configuration, verified by tests in
  `server/src/config/__tests__/public-claims.spec.ts`; neither is evidence that
  a backup has ever reached object storage.
- **Object-storage (uploaded files) backup** is separate and depends on the
  provider chosen at deploy time; S3/R2 versioning covers it, but that is not
  configured here.

None of the above is claimed as working. What is claimed — a dump that restores
into a clean database with matching row counts and a balanced ledger — has been
performed and checked.

Staff access and dispute handling: `docs/STAFF_OPERATIONS.md`.
