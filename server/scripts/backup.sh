#!/usr/bin/env bash
#
# A logical backup of the Instilify database.
#
# pg_dump in custom format (-Fc), which is compressed and restorable
# selectively with pg_restore. Written to $BACKUP_DIR with a UTC timestamp so
# backups sort chronologically and never collide. Intended to run from cron or
# a scheduled job; the restore counterpart is restore.sh, and the two are
# documented together in docs/DISASTER_RECOVERY.md.
#
# This is a logical dump, not point-in-time recovery. PITR needs WAL archiving
# at the database host and is a managed-Postgres feature — noted in the DR doc
# as the next step, not implemented here.
#
# ── Off the machine, or it is not a backup ─────────────────────────────
#
# A dump beside the database it came from survives a bad migration and nothing
# else: not the disk, not the host, not the account. When BACKUP_S3_BUCKET is
# set the dump is copied to object storage before this script reports success,
# and a failed upload fails the whole run — a backup that silently stayed local
# is worse than none, because it gets counted as one.
#
# Deliberately its own bucket variable rather than S3_BUCKET. User uploads and
# backups have opposite risk profiles, and backups should live somewhere the
# application's own credentials can neither read nor delete.
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must be set}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$BACKUP_DIR/instilify_${STAMP}.dump"

echo "Backing up to $OUT"
pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL" --file="$OUT"

# A dump that cannot be listed is not a backup. Prove it is readable.
pg_restore --list "$OUT" >/dev/null
echo "Verified restorable: $OUT ($(du -h "$OUT" | cut -f1))"

# Copy it somewhere the database's own failure cannot reach.
#
# Skipped loudly rather than quietly when unconfigured: whoever reads this
# output has to be able to tell a local-only run from a replicated one.
if [ -n "${BACKUP_S3_BUCKET:-}" ]; then
  : "${BACKUP_S3_ACCESS_KEY_ID:?must be set when BACKUP_S3_BUCKET is}"
  : "${BACKUP_S3_SECRET_ACCESS_KEY:?must be set when BACKUP_S3_BUCKET is}"

  if ! command -v aws >/dev/null 2>&1; then
    echo "BACKUP_S3_BUCKET is set but the aws CLI is not installed" >&2
    exit 1
  fi

  # Scoped to this one command so the credentials never enter the environment
  # of anything else running on this host.
  AWS_ACCESS_KEY_ID="$BACKUP_S3_ACCESS_KEY_ID" \
  AWS_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_ACCESS_KEY" \
  aws s3 cp "$OUT" "s3://${BACKUP_S3_BUCKET}/$(basename "$OUT")" \
    ${BACKUP_S3_ENDPOINT:+--endpoint-url "$BACKUP_S3_ENDPOINT"} \
    --only-show-errors

  echo "Replicated off-machine: s3://${BACKUP_S3_BUCKET}/$(basename "$OUT")"
else
  echo "WARNING: BACKUP_S3_BUCKET is not set - this dump exists only on this machine." >&2
fi

# Prune old local dumps only.
#
# Retention in object storage belongs to a lifecycle rule on the bucket, which
# survives this host being gone - which is the case the remote copy exists for.
find "$BACKUP_DIR" -name 'instilify_*.dump' -type f -mtime "+${RETENTION_DAYS}" -print -delete || true
echo "Done. Local retention ${RETENTION_DAYS} days."
