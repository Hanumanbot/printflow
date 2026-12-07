#!/bin/bash
# PrintFlow — backup do banco Postgres + uploads
# Uso: ./backup.sh   (gera backups/printflow-YYYYMMDD-HHMM.sql.gz)
set -e
cd "$(dirname "$0")"
mkdir -p backups
STAMP=$(date +%Y%m%d-%H%M)
docker compose exec -T db pg_dump -U "${POSTGRES_USER:-printflow}" -d "${POSTGRES_DB:-printflow}" | gzip > "backups/printflow-$STAMP.sql.gz"
tar -czf "backups/uploads-$STAMP.tar.gz" uploads 2>/dev/null || true
ls -lh backups/
echo "Backup concluído."
