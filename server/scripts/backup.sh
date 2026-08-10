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

# Prune old dumps.
find "$BACKUP_DIR" -name 'instilify_*.dump' -type f -mtime "+${RETENTION_DAYS}" -print -delete || true
echo "Done. Retained the last ${RETENTION_DAYS} days."
