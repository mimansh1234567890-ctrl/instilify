# Database migrations

## How they are applied

`npx prisma migrate deploy` runs in CI before the end-to-end suite, and is the
same command a deploy runs. It applies pending migrations in order and never
generates new ones, so a deploy cannot invent schema from a drifted local
database.

There are 55 migrations. Nine contain destructive statements, classified below.

`20260918020000_one_order_one_conversion` adds a nullable column, a foreign key
and a unique index — no drop, no delete — so it is not in the destructive class.
It closes the case webhook deduplication could not: `redeem` deduplicated a sale
on (promoCode, externalId), and a *different* discount code opened a different
deduplication scope, so one order delivered twice naming two creators produced
two commissions for one sale. The nullable `shopId` constrains only sales that
arrived through a connected store, which is deliberate — two brands reporting
their own order "1001" through the API are two different sales.

`20260918010000_commerce_shop` adds one table and nothing else — no drop, no
delete, no altered column — so it is not in the destructive class. It is the
single new model the commerce engine needed: a verified mapping from a merchant
store to a brand, plus the key that store signs its webhooks with. Everything
downstream of a sale already existed and had no way to be reached.

`20260917020000_one_export_in_flight` is the second of the two that delete rows,
and for the same reason: a partial unique index cannot be created over existing
duplicates. `DataExportService.request` refuses a second export while one is
pending or processing and then caps how many an account may ask for in a day,
and both are a read followed by a create with nothing between them. The rate
limiter does not cover it — 120 requests a minute is 120 simultaneous exports
against a limit an operator set to five, and an export reads an account's tables
to build a file.

The delete keeps one in-flight export per account: a row already being processed
ahead of a queued one, and the earliest ask otherwise. These are queued jobs
rather than records of anything that happened, so removing the redundant ones
loses nothing.

`20260917010000_one_handle_wide_ad_permission` adds a partial unique index and,
before it, deletes duplicate rows that would prevent the index being created.
The delete is the destructive statement, and it is the only migration here that
removes rows rather than structure — so it is worth being exact about what it
removes.

`AdPermission` already carried `@@unique([campaignId, creatorId, platform,
contentId])`, which cannot see a handle-wide permission: `contentId` is null
there and Postgres treats NULLs as distinct. `PartnershipsService.request` was
the only thing standing in the way, and it reads for an existing row before
creating one — two statements, so two simultaneous requests both passed. That
matters more here than a duplicate usually would, because `revoke` takes a
single id: a second granted row keeps its authorization code and stays live past
a revocation the creator believes they made.

The delete keeps one row per campaign, creator and platform. A `GRANTED` row is
kept ahead of any other, because it records permission a creator actually gave
and removing it would revoke something silently; otherwise the most recent ask
wins. No database has ever held such a row, so it is a no-op where it has run.

`20260915160000_commission_accruals_are_financial_records` drops two foreign
key constraints and adds them back with `ON DELETE RESTRICT`, plus one new
constraint. The drops are the destructive statements and they are momentary: the
same columns, the same targets, a stricter delete rule.

`CommissionAccrual` was the one financial table a delete could reach. Every
other record of money that moved is unreachable — `Escrow`, `Transaction`,
`Refund` and `Withdrawal` take Prisma's default restrict and `TdsRecord` says
it outright — while this one cascaded from `Conversion` and `Campaign`, and
`Conversion` cascades from `PromoCode` and `TrackingLink`. A hard delete of a
promo code would have taken RELEASED accruals with it. Nothing hard-deletes those
today, so it was latent; it is closed before something adds the delete. The new
constraint is on `escrowId`, which had no foreign key at all — the same gap
`TdsRecord.escrowId` had, and given a key for the same reason.

`20260915120000_outcome_manual_corrections` drops one unique index on
`ContentOutcome` and replaces it with a partial one plus a plain index. The
dropped index is the destructive statement, and widening a constraint loses
nothing: every row that satisfied the old index satisfies the new one.

`@@unique([publicationId, window])` was documented as excluding MANUAL — "a
creator may correct a manual figure by adding another" — and excluded nothing.
`window` is optional on the outcome DTO and defaults to MANUAL, so the first
un-windowed figure recorded against a post made every later one fail, and the
duplicate handler answered "add a manual one instead", which is what had just
been refused. DAY_7 and DAY_30 are still written once; those are scheduled
readings, and a second would rewrite an observation rather than stand beside it.

`20260911010000_earnings_proof_tds` renames one column on `EarningsProof` and
adds one. `grossPaise` never held a gross figure: it sums `USER_AVAILABLE`
credits from release postings, and the platform fee, the GST on it and the
s.194-O deduction are all withheld at funding — so the column has always held
what actually reached the creator, and `receivedPaise` is what it is. The rename
is the destructive statement, and it is a correction: every existing row keeps
its value and the value is right under the new name. `tdsWithheldPaise` is added
`NOT NULL DEFAULT 0`, which for a proof issued before this is the honest answer
— unknown, not claimed — and `revokedAt` is the path to reissuing one.

`20260908140000_verified_audience_rank` adds one integer column to
`CreatorProfile`, one index, and a backfill `UPDATE`. It alters nothing that
exists and drops nothing. The column is the followers a creator can prove —
summed from the newest `PLATFORM_API` snapshot on each connected account — so
discovery can *order* by it; before this the marketplace was ranked on
`totalFollowers`, which the ranked creator types into a form. The backfill reads
existing snapshots and writes the same figure `audienceOf` would derive, so no
profile is left at a default it did not earn.

`20260908090000_verified_pro` adds one boolean column to `CreatorProfile` and one
index, and alters nothing that exists. `UserBadge` stays the source of truth for
the Verified Pro badge; the column is a sort index, because discovery has to
*order* by it and Prisma cannot order by a filtered relation count. Defaulted to
false, so every existing profile keeps the ordering it has until the badge is
earned.

`20260907040000_tds_record_escrow_fk` adds one foreign key and nothing else.
`TdsRecord.escrowId` was created with a unique index and no constraint, while
`deducteeId` beside it had one — so the row that explains a deduction to the
department pointed at a deal nothing guaranteed still existed. `ON DELETE
RESTRICT`, matching the deductee: a reported deduction must not be able to lose
the escrow behind it.

`20260904090000_tax_withholdings` adds two enum values, one enum, four columns
on `Escrow` and two tables, and alters nothing that exists. Every new column is
`NOT NULL DEFAULT 0`, so an escrow funded before it keeps
`creatorAmount + platformFee = amount` and stays consistent with the widened
invariant rather than being reinterpreted under rules it was never priced by.
The two `ALTER TYPE ... ADD VALUE` statements are safe inside the migration
transaction because nothing in the same migration writes either label.

`20260904092510_shipment_lost_and_returned` adds four nullable or defaulted
columns to `Shipment` and one foreign key, and alters nothing that exists. They
exist because `ShipmentStatus` had seven values and the service wrote five:
RETURNED and LOST were declared and unreachable, so a parcel that went astray
sat at SHIPPED forever with no date and no record of who said what.
`lostReportedById` is `ON DELETE SET NULL` — an account closing must not take
the report with it.

`20260903213800_partnership_ad_permissions` adds two enums and one table,
`AdPermission`, with three foreign keys and no change to anything that exists.
It holds the code a creator issues so a brand can advertise under their handle
— a credential, encrypted with the same key as social tokens. The `@@unique` on
it is partial by nature: `contentId` is nullable and Postgres treats NULLs as
distinct, so it stops a duplicate per-post request and nothing else. The real
guard is in `PartnershipsService.request`.

`20260903202023_notification_preferences` adds one table and one foreign key.
It has no column for payment or escrow pushes, and that absence is the
enforcement rather than a check somewhere that could be forgotten: this
platform holds people's money, and the push saying money moved is what lets
somebody notice a release they did not agree to.

`20260903200117_safety_reports_and_blocks` adds two enums, two tables
(`AbuseReport`, `UserBlock`) and five foreign keys, and alters nothing that
exists. The only `DELETE` in it is `ON DELETE CASCADE` inside those foreign
keys, which is a rule for future deletions rather than a statement that removes
anything: a report or a block belongs to the accounts it names and has no
meaning once either is gone. `reviewedById` is `ON DELETE SET NULL` instead —
a staff member leaving must not take the decision record with them.

`20260903131121_deliverable_comments` adds one table and three foreign keys and
touches nothing that exists. Notes on a draft are attached to the deliverable
*version*, which is why the table hangs off `MilestoneDeliverable` rather than
`Milestone`: feedback about v1 must not appear on v2 as though it were still
outstanding.

`20260903120000_commitment_not_funding` renames one column and is hand-written
for that reason. `prisma migrate diff` generated DROP COLUMN + ADD COLUMN,
which is correct SQL and the wrong migration: every campaign's commission
ceiling would have silently reset to zero, and the first sign of it would have
been a creator's commission capped at nothing. The generator compares shapes
and cannot see that one column became the other. Verified on the development
database: ₹5,000 before, ₹5,000 after.

`20260902234449_account_suspension` adds five nullable
columns to `User` — `suspendedAt`, `suspendedReason`, `suspendedBy`,
`verifiedAt`, `verifiedBy`. Additive only: no existing row changes, and the
columns are read by `jwt.strategy.ts` on every request, which is what makes a
suspension take effect immediately rather than when a token expires.

`20260830075922_saved_campaigns` adds the SavedCampaign table, and carries one
statement that is not about saved campaigns at all: `ALTER TABLE "TwoFactor"
ALTER COLUMN "updatedAt" DROP DEFAULT`. That is pre-existing drift between the
schema and the development database which the generator picked up on the way
past. It removes a column default, not data, so it is not in the destructive
class above — but it is somebody else's change riding in this migration, and
that is worth knowing before a deploy.

One further note on drift, because it will stop a deploy rather than corrupt
one: `20260815160000_platform_ledger_account_unique` was applied to the
development database from a draft and edited afterwards, so the checksum
recorded there no longer matched the file. `migrate deploy` verifies checksums
and refuses on a mismatch. The file is correct and its unique index is present
exactly as written, so the recorded checksum was corrected rather than the
database reset. A production database has never seen these migrations and is
unaffected.

## Never point a shadow database at a real one

`prisma migrate diff --from-migrations` needs a shadow database, and it
**resets and drops whatever you give it**. Passing the development
`DATABASE_URL` as `--shadow-database-url` therefore empties the development
database — every user, campaign, escrow and ledger posting — without asking
and without saying so. That has happened here once, on 3 September 2026,
while generating the `affiliate_promo_seeding` migration. 151 users, 23
escrows and 42 ledger postings went; the schema and the seed brought back the
canonical set, and the accumulated test artifacts of a long session did not
come back.

Two things follow.

Generate migrations with `prisma migrate dev --create-only`, which manages its
own shadow database. It needs an interactive terminal; if you have none, give
`--shadow-database-url` a **separate, disposable** database whose name you have
read twice — never `instilify`, never `instilify_e2e`.

And recovery is baselining, not a reset. `prisma migrate resolve --applied
<name>` for each migration puts `_prisma_migrations` back in step with a schema
that is already correct. Verify afterwards with
`prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel
prisma/schema.prisma --script` — an empty result means they agree. That check
is what caught one migration marked applied here when it had not been.

## The rule for destructive migrations

**Take a backup immediately before, and confirm it completed.** Not the nightly
one — one taken for this deploy, with the migration name recorded against it.

This is not a general caution. Prisma migrations run outside a single
transaction when they contain multiple statements, so a migration that drops a
column and then fails on the next statement leaves the database in neither the
old shape nor the new one. Forward-only recovery from that state is guesswork;
restoring is not.

The mechanism for that is `server/scripts/backup.sh`, documented in
`DISASTER_RECOVERY.md`. It proves each dump readable with `pg_restore --list`
before reporting success, and replicates off-machine when `BACKUP_S3_BUCKET` is
set — which is the copy that matters here, since a dump on the database host
does not survive the host.

This paragraph previously pointed at a production-backup document that does
not exist, and said no backup mechanism existed — gating every destructive migration
on a condition that had already been met, via a file the reader could not open.

## Existing destructive migrations

| Migration | Statement | Classification |
|---|---|---|
| `20260810011500_hash_refresh_tokens` | `DROP COLUMN IF EXISTS "token"` | **Safe.** Replaced by `tokenHash`; the plaintext column was the thing being eliminated. Dropping it is the point of the migration. |
| `20260811020000_remove_stripe_for_cashfree` | `DROP COLUMN IF EXISTS "razorpayAccountId"` | **Safe.** Dead column from a provider that was never live. |
| `20260816090000_verified_work_record` | `DROP TABLE "PortfolioItem"` | **Safe at the time, unsafe to repeat.** It was empty and unreferenced when written. A migration that drops a table is only ever safe against the data that existed when it was authored. |
| `20260917020000_one_export_in_flight` | `DELETE FROM "DataExport"` (in-flight duplicates only) | **Safe.** Scoped to pending or processing exports of the same account, which the new partial unique index forbids. A queued job, not a record of anything that happened. Keeps one already processing ahead of one merely queued. |
| `20260917010000_one_handle_wide_ad_permission` | `DELETE FROM "AdPermission"` (duplicates only) | **Safe, and the only one that deletes rows.** Scoped to handle-wide duplicates of the same campaign, creator and platform, which the new partial unique index forbids. Keeps a `GRANTED` row ahead of any other so a live permission is never the one removed, and the most recent ask otherwise. No row has ever matched it. |
| `20260818140000_auth_sessions_and_2fa_storage` | `DROP TABLE IF EXISTS "Session"`, `DROP COLUMN "secret"` | **Safe.** `Session` had no code writing to it, so it could only be empty. `TwoFactor.secret` held plaintext secrets and was replaced by `secretEnc` — the plaintext was deliberately not migrated, because hashing it would have required handling it again. |

## Rollback

**There is no down-migration.** Prisma does not generate them, and none has been
written by hand. The rollback path is: restore from the backup taken
immediately before the migration, then redeploy the previous application
version.

That ordering matters. Rolling the application back without rolling the
database back leaves old code reading a new schema, which for this codebase
means the money spine querying columns that moved. Roll both or neither.

## Writing a migration that can be rolled forward

Prefer these, in order:

1. **Additive only.** New nullable column, backfill, then start writing to it.
   Two deploys, no destructive step.
2. **Expand and contract.** Add the new shape, write to both, migrate readers,
   and drop the old shape in a *later* release — by which point a rollback no
   longer needs it.
3. **Destructive in one step.** Only when the data is provably absent, and only
   with a fresh backup. State the proof in the migration file, as
   `20260818140000` does for `Session`.

## Checking a migration before it ships

- Does it drop or rename anything? If so, is the proof of safety written down?
- Would the previous application version still run against the new schema? If
  not, the deploy cannot be rolled back independently.
- Does it hold a long lock? `ALTER TABLE` on a large table blocks writes, and
  the escrow tables are the ones that must not stall.
- Does CI's `migrate deploy` pass on a clean database? That is what the pipeline
  proves on every push, and it is the cheapest signal available.
