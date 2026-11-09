#!/usr/bin/env bash
# Creates a compressed PostgreSQL backup in ./backups (git-ignored). Usage: scripts/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
file="backups/czytoprawda-$(date -u +%Y%m%dT%H%M%SZ).dump"
docker compose exec -T db pg_dump -U czytoprawda -d czytoprawda --format=custom > "$file"
echo "$file"
