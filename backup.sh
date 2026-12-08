#!/bin/bash
# 3D System — backup do banco Postgres + uploads
# Uso: ./backup.sh   (gera backups/3dsystem-YYYYMMDD-HHMM.sql.gz)
set -e
cd "$(dirname "$0")"
mkdir -p backups
STAMP=$(date +%Y%m%d-%H%M)
docker compose exec -T db pg_dump -U "${POSTGRES_USER:-3dsystem}" -d "${POSTGRES_DB:-3dsystem}" | gzip > "backups/3dsystem-$STAMP.sql.gz"
tar -czf "backups/uploads-$STAMP.tar.gz" uploads 2>/dev/null || true
ls -lh backups/
echo "Backup concluído."
