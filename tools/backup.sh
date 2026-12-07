#!/usr/bin/env bash
# Nightly backup: consistent MySQL dump (no table locks) + asset volume. Cron: 0 2 * * * /srv/holoforge/tools/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${BACKUP_DIR:-./backups}/$(date -u +%Y%m%d-%H%M%S)"; mkdir -p "$OUT"
set -a; . ./.env; set +a
docker compose exec -T mysql mysqldump -uroot -p"$DB_ROOT_PASSWORD" --single-transaction --quick --routines --triggers --set-gtid-purged=OFF --hex-blob "$DB_DATABASE" | gzip -9 > "$OUT/db.sql.gz"
docker run --rm -v holoforge_asset-data:/data:ro -v "$(cd "$OUT" && pwd)":/out alpine tar czf /out/assets.tgz -C /data .
find "${BACKUP_DIR:-./backups}" -mindepth 1 -maxdepth 1 -type d -mtime +14 -exec rm -rf {} +    # keep 14 days locally; copy off-server too
echo "backup written to $OUT"
