#!/usr/bin/env bash
#
# Restore an Instilify backup into a target database.
#
# Refuses to run without an explicit RESTORE_TARGET_URL, so a fumbled command
# cannot overwrite production from a laptop. The target is dropped and
# recreated clean before the restore, so a restore is deterministic rather than
# a merge into whatever was there.
set -euo pipefail

DUMP="${1:?usage: restore.sh <dump-file>}"
: "${RESTORE_TARGET_URL:?RESTORE_TARGET_URL must be set (never defaults to production)}"

[ -f "$DUMP" ] || { echo "No such dump: $DUMP" >&2; exit 1; }

echo "Restoring $DUMP into $RESTORE_TARGET_URL"
pg_restore --clean --if-exists --no-owner --no-privileges \
  --dbname="$RESTORE_TARGET_URL" "$DUMP"
echo "Restore complete."
