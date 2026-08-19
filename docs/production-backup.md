# Backup and recovery

**Status: NOT IMPLEMENTED.** This document describes what has to exist before
Instilify holds real money. Nothing here is configured yet, and no backup of any
Instilify database has ever been taken. It is written down so the gap is a task
rather than an assumption.

## Why this matters more here than for most products

The ledger is the record of what happened to other people's money. A creator's
escrow balance, a brand's funded campaign and every release, refund and platform
fee live in Postgres and nowhere else. The payment provider knows what it moved;
it does not know who it belonged to or what it was for. If the database is lost,
that mapping is lost with it, and no amount of provider data reconstructs it.

That makes restore-time correctness the requirement, not backup existence.

## What must be backed up

| Data | Where | Why |
|---|---|---|
| Postgres — all tables | primary database | The ledger, escrows, campaigns, users. Irreplaceable. |
| Uploaded deliverables | S3 bucket | Creator work products; a brand approved and paid for these. |
| Nothing in Redis | — | Pending auth, step-up proofs, OTPs and lockouts are all short-lived by design. Losing Redis signs people out; it loses no record. |

## Required

**Frequency.** Continuous write-ahead-log archiving with point-in-time recovery,
not a nightly dump. A daily snapshot means up to 24 hours of settled payments
can be lost, and there is no acceptable answer to a creator asking where their
released payout went.

**Retention.** 35 days of point-in-time recovery, plus monthly snapshots for
seven years. The second is a tax-record horizon, not an engineering one:
financial records for Indian entities have to be producible long after anyone
would care about the operational database.

**Location.** At least one copy in a different region from the primary, and
credentials for restoring it must not live only in the account that would be
compromised.

**Encryption.** At rest and in transit. Note that a restored database contains
AES-256-GCM ciphertext for two-factor secrets — the key is
`TWO_FACTOR_ENCRYPTION_KEY` and lives outside the database. **A restore without
that key leaves every enrolled user unable to complete login**, because
decryption fails closed by design. The key must be backed up separately and
must survive independently of the database.

## Restore procedure

This has never been executed. Each step is what would have to be done, and the
whole sequence needs rehearsing on a copy before it is trusted.

1. Stop the API. A partially restored database serving live traffic can post
   ledger entries against state that is about to be replaced.
2. Restore Postgres to the chosen point in time.
3. Confirm `TWO_FACTOR_ENCRYPTION_KEY` matches the one in force when the backup
   was taken. If it does not, two-factor enrolments are unrecoverable and
   affected users must have their enrolment cleared so they can re-enrol.
4. Run `npx prisma migrate deploy`. A restore from before the last deploy is
   behind on schema.
5. Run both checks before accepting traffic, in this order:
   - `GET /ops/restore-check` — confirms the database is *usable*: that every
     stored two-factor secret decrypts under the key this server holds, and
     that no funded escrow is missing the ledger postings that explain it. A
     mismatched key is the failure that passes every other check and locks
     every enrolled user out of their own account.
   - `GET /ops/integrity` — confirms the money *adds up*, derived from ledger
     postings rather than convenience columns.

   Both are staff-only and read-only.
6. Reconcile against the payment provider for the window between the restore
   point and the incident: any payment the provider settled in that gap exists
   for them and not for us.
7. Bring the API back up, then re-run the integrity check.

## Disaster recovery targets

Neither is met today, because no mechanism exists.

- **RPO — acceptable data loss:** under 5 minutes. Anything larger means
  settled money with no record.
- **RTO — acceptable downtime:** under 4 hours. Escrow being unavailable is
  bad; escrow being wrong is worse, so step 5 above is not skipped to hit this.

## What is missing

- No automated backups configured
- No restore ever tested
- No off-region copy
- No documented key-custody process for `TWO_FACTOR_ENCRYPTION_KEY`
- No reconciliation tooling for the provider gap in step 6

## What is implemented

`GET /ops/restore-check` exists and is tested. It is the verification half of
this runbook — it cannot take a backup, but it will tell an operator whether the
thing they restored is usable before they put traffic on it.

## Related

Connection pooling is unconfigured — `PrismaService` uses client defaults, which
size the pool per instance. Under a multi-instance deploy that can exhaust
Postgres `max_connections` before the application shows any symptom. Set
`connection_limit` explicitly in `DATABASE_URL` against the instance count, or
put PgBouncer in front in transaction mode.
