# Backup operations

**Status: NOT DEPLOYED.** No hosting provider has been chosen, no managed
database exists, and no backup has ever been taken. This document is a
deployment checklist, not a description of a running system.

What *is* implemented is the verification half: `GET /ops/restore-check`
(staff-only) will tell an operator whether a restored database is usable before
traffic is put on it. See "Restore" below.

## What the repository actually specifies

| Component | Status | Evidence |
|---|---|---|
| Hosting provider | **Not chosen** | No Dockerfile, no `fly.toml`, `render.yaml`, `Procfile` or deploy workflow. `.github/workflows` contains only `ci.yml` and `p0-gate.yml`, both test-only. |
| PostgreSQL provider | **Not chosen** | `docker-compose.yml` runs `postgres:16-alpine` for development only. |
| Object storage | Provider-agnostic | `S3_ENDPOINT` is configurable for R2, Spaces or MinIO, empty for AWS. |
| Redis | **Not chosen** | Development container only. `REDIS_URL` is required in production and rejects localhost. |

Because no provider is chosen, this cannot document exact console steps. What it
can do is state the requirements any candidate has to meet, so the choice is
made against them rather than after them.

## Requirements for the database provider

Do not select a provider that fails any of these. They are not preferences.

- **Point-in-time recovery**, not nightly snapshots. A daily dump means up to
  24 hours of settled payments can be lost, and there is no acceptable answer
  to a creator asking where a released payout went.
- **35 days of PITR retention**, plus monthly snapshots kept seven years for
  tax-record purposes.
- **Cross-region copies.** A backup in the same failure domain as the primary is
  a convenience, not a backup.
- **Restore to a new instance**, so a restore can be rehearsed without touching
  production.
- **Encryption at rest and in transit.**

## Access control

- Restore credentials must not live only in the account that would be
  compromised in the incident that makes a restore necessary.
- Backup deletion should require a second party or a retention lock. Ransomware
  deletes backups first.
- The `TWO_FACTOR_ENCRYPTION_KEY` is not stored with the database — see below.

## TWO_FACTOR_ENCRYPTION_KEY custody

This is the failure mode most likely to be discovered too late.

Two-factor secrets are AES-256-GCM ciphertext. The key lives in the environment,
outside the database, on purpose: one database dump should not yield both
halves. Decryption fails closed by design.

Therefore:

- **Back it up separately**, in a secrets manager or an offline copy, and record
  which key was in force from which date.
- **A restore is only usable with the key that was in force when the backup was
  taken.** With any other key, every enrolled user is locked out of their own
  account and no error explains why.
- **There is no rotation mechanism.** Nothing re-encrypts existing rows.
  Changing the value orphans every enrolment. Treat it as permanent for the life
  of the data; if it must change, plan a migration that re-encrypts, and do not
  improvise one during an incident.

## Restore

The full procedure is in `production-backup.md`. It has never been executed and
must be rehearsed on a copy before it is trusted.

The verification step is implemented:

```
GET /ops/restore-check    # is the database usable?
GET /ops/integrity        # does the money add up?
```

Run both, in that order, **before** accepting traffic. `restore-check` catches
the mismatched-key case that every other check passes; `integrity` derives
balances from ledger postings rather than convenience columns.

## Disaster recovery

### Database lost

1. Stop the API. A partially restored database serving traffic can post ledger
   entries against state about to be replaced.
2. Restore to the latest point before the incident.
3. Confirm the encryption key matches that point in time.
4. `npx prisma migrate deploy` — a restore from before the last deploy is behind
   on schema.
5. `GET /ops/restore-check`, then `GET /ops/integrity`.
6. Reconcile against the payment provider for the window between the restore
   point and the incident. Anything the provider settled in that gap exists for
   them and not for us. **No tooling exists for this yet** — it is manual, and
   it is the largest remaining gap in this runbook.
7. Resume traffic, then re-run both checks.

### Encryption key lost

Enrolments cannot be recovered — that is what fail-closed means, and it is the
correct behaviour. Recovery is:

1. Set a new `TWO_FACTOR_ENCRYPTION_KEY`.
2. Clear `TwoFactor` rows for affected users so they can re-enrol. Their
   recovery codes are hashes of codes tied to those rows and go with them.
3. Notify those users before they discover it at a login prompt.

Money is unaffected — no ledger data is encrypted with this key.

### Redis lost

No recovery needed and nothing to restore. Redis holds pending-auth tickets,
step-up proofs, password-reset OTPs and login lockouts, all short-lived by
design. Losing it signs people out mid-flow and resets lockout counters; it
loses no record. Bring up a new instance and let it fill.

The one consequence worth knowing: lockout counters resetting means a
credential-stuffing attempt in progress gets a fresh allowance. If Redis is lost
during a suspected attack, watch for it.

### Object storage lost

Deliverables are creator work products a brand approved and paid for. The
database keeps the metadata and the ledger keeps the payment, so money is not
at risk — but the files are the thing that was bought. Storage needs versioning
and its own backup; the database backup does not cover it.

### Payment provider mismatch

If provider records and our ledger disagree after a restore, our ledger is not
automatically right. Both are evidence.

- Money the provider moved that we have no posting for: our restore is behind.
  Replay the webhook rather than hand-writing a posting.
- Postings we hold that the provider has no record of: do not pay out against
  them until reconciled.
- Do not "correct" the ledger to match a report. The ledger is append-only for
  exactly this reason, and an adjusting entry that is wrong is harder to find
  than a discrepancy that is visible.

## Still missing

- No backup provider configured
- No restore ever executed
- No off-region copy
- No key-custody process in place
- No provider reconciliation tooling
