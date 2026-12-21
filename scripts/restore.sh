#!/usr/bin/env bash
# Restores a backup made by scripts/backup.sh.
#   scripts/restore.sh backups/<file>.dump [--yes]
# Safe order: the backup is first restored into a new database; only if that succeeds is it swapped
# in. The previous database is kept as czytoprawda_before_<time> until you drop it yourself.
set -euo pipefail
cd "$(dirname "$0")/.."
file="${1:?usage: scripts/restore.sh <backup-file> [--yes]}"
[ -s "$file" ] || { echo "Backup file not found or empty: $file" >&2; exit 1; }
if [ "${2:-}" != "--yes" ]; then
  read -r -p "Replace the current data with $file? (the current database is kept as a copy) Type 'restore': " answer
  [ "$answer" = "restore" ] || { echo "Cancelled."; exit 1; }
fi
stamp="$(date -u +%Y%m%d%H%M%S)"
tmp="czytoprawda_restore_$stamp"
old="czytoprawda_before_$stamp"
psql() { docker compose exec -T db psql -U czytoprawda -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }

psql -c "CREATE DATABASE $tmp"
if ! docker compose exec -T db pg_restore -U czytoprawda -d "$tmp" --no-owner --exit-on-error < "$file"; then
  psql -c "DROP DATABASE $tmp"
  echo "Restore failed; the current database was not changed." >&2
  exit 1
fi

docker compose stop web worker
trap 'docker compose start web worker >/dev/null' EXIT
psql -c "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname = 'czytoprawda' AND pid <> pg_backend_pid()" >/dev/null
psql -c "ALTER DATABASE czytoprawda RENAME TO $old"
psql -c "ALTER DATABASE $tmp RENAME TO czytoprawda"
echo "Restored $file"
echo "The previous database is kept as '$old'. When you no longer need it:"
echo "  docker compose exec db psql -U czytoprawda -d postgres -c 'DROP DATABASE $old'"
