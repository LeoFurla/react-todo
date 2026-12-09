#!/usr/bin/env bash
# Nightly backup of everything react-todo owns (run from cron).
#
#   1. the Postgres database      -> volume react-todo_pgdata
#   2. the uploaded avatars       -> volume react-todo_avatars
#
# Both land in /DATA/AppData/backups/react-todo, 14-day retention.
#
# Scope, honestly (checked 2026-12-09): these dumps live on the SAME physical disk
# as the volumes they protect — the host has one nvme and both /DATA and
# /var/lib/docker are on nvme0n1p2. So they recover a volume deleted by mistake
# (e.g. `docker compose down -v`, now impossible for these volumes: compose.yml
# declares them external) or a bad deploy. They do NOT cover a dead disk or an
# `rm -rf /DATA` — that needs a second copy somewhere else.
set -euo pipefail   # a mid-stream pg_dump failure must not yield a truncated .gz

BACKUP_DIR=/DATA/AppData/backups/react-todo
STAMP=$(date +%F)
mkdir -p "$BACKUP_DIR"

# 1. Database. Dumped through the running container so the credentials come from
# its environment and never appear in this script or in a shell history.
DB_DUMP="$BACKUP_DIR/todos-$STAMP.sql.gz"
docker exec react-todo-db pg_dump -U todos -d todos | gzip > "$DB_DUMP"

# 2. Avatars. A Postgres dump does NOT cover these — the files live in the
# react-todo_avatars volume, and losing that volume silently loses every profile
# picture. postgres:16-alpine is the tar carrier because it is already on this host
# (no new image pulled); the volume is mounted read-only.
AVATAR_TAR="$BACKUP_DIR/avatars-$STAMP.tar.gz"
docker run --rm -v react-todo_avatars:/av:ro postgres:16-alpine tar czf - -C /av . > "$AVATAR_TAR"

# 3. Prove both archives are readable before calling the night a success: a corrupt
# backup nobody notices is the same as no backup. Failing here exits non-zero and
# lands in cron.log.
gzip -t "$DB_DUMP"
gzip -t "$AVATAR_TAR"

find "$BACKUP_DIR" -name 'todos-*.sql.gz' -mtime +14 -delete
find "$BACKUP_DIR" -name 'avatars-*.tar.gz' -mtime +14 -delete

echo "$(date -Iseconds) ok: $(basename "$DB_DUMP") $(stat -c %s "$DB_DUMP")B, $(basename "$AVATAR_TAR") $(stat -c %s "$AVATAR_TAR")B"
