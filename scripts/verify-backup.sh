#!/usr/bin/env bash
# Verifies that a fresh backup restores with identical review history, without touching the live
# database: the dump is restored into a scratch database inside the db container and compared.
set -euo pipefail
cd "$(dirname "$0")/.."
file="$(scripts/backup.sh)"
scratch="czytoprawda_restore_check"
psql() { docker compose exec -T db psql -U czytoprawda -v ON_ERROR_STOP=1 -At "$@"; }
psql -d postgres -c "DROP DATABASE IF EXISTS $scratch" >/dev/null
psql -d postgres -c "CREATE DATABASE $scratch" >/dev/null
docker compose exec -T db pg_restore -U czytoprawda -d "$scratch" --no-owner < "$file"
digest_sql="SELECT md5(string_agg(t, '|' ORDER BY t)) FROM (
  SELECT 'r'||id||outcome||reasoning||coalesce(appeal_verdict,'') AS t FROM official_reviews
  UNION ALL SELECT 'd'||id||status||coalesce(outcome,'') FROM decisions
  UNION ALL SELECT 'e'||id||event||coalesce(to_status,'') FROM decision_events
  UNION ALL SELECT 'a'||id||status FROM appeals
  UNION ALL SELECT 'p'||id||kind||effect FROM reputation_events
  UNION ALL SELECT 'c'||id||explanation FROM corrections) s"
counts_sql="SELECT (SELECT count(*) FROM official_reviews)||'/'||(SELECT count(*) FROM decisions)||'/'||(SELECT count(*) FROM appeals)||'/'||(SELECT count(*) FROM reputation_events)||'/'||(SELECT count(*) FROM claims)||'/'||(SELECT count(*) FROM \"user\")"
live="$(psql -d czytoprawda -c "$digest_sql")"
restored="$(psql -d "$scratch" -c "$digest_sql")"
live_counts="$(psql -d czytoprawda -c "$counts_sql")"
restored_counts="$(psql -d "$scratch" -c "$counts_sql")"
psql -d postgres -c "DROP DATABASE $scratch" >/dev/null
echo "backup:   $file"
echo "counts (reviews/decisions/appeals/reputation events/claims/users): live $live_counts, restored $restored_counts"
if [ "$live" = "$restored" ] && [ "$live_counts" = "$restored_counts" ]; then
  echo "OK: review history identical after restore ($live)"
else
  echo "MISMATCH: live $live vs restored $restored" >&2
  exit 1
fi
