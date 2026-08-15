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

## Not yet done — the honest gaps

- **Point-in-time recovery.** Logical dumps give an RPO of the backup interval.
  Sub-hour RPO needs WAL archiving, which is a database-host / managed-Postgres
  capability, not something these scripts can provide. This is the next step and
  the reason to run production Postgres on a managed service.
- **Off-machine storage is not wired.** The scripts write locally; shipping to
  object storage is a deployment concern that lands with staging (see the gap
  report's P1-4).
- **No automated schedule runs yet** — there is no deployed environment to run
  cron in. The scripts are ready; the scheduler is not.
- **Object-storage (uploaded files) backup** is separate and depends on the
  provider chosen at deploy time; S3/R2 versioning covers it, but that is not
  configured here.

None of the above is claimed as working. What is claimed — a dump that restores
into a clean database with matching row counts and a balanced ledger — has been
performed and checked.

Staff access and dispute handling: `docs/STAFF_OPERATIONS.md`.
