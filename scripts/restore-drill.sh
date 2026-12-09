#!/usr/bin/env bash
# Restore drill: prove the nightly dumps are actually restorable.
#
# The live database is never touched. This starts a throwaway Postgres (its own
# volume, published on 127.0.0.1:5544 — the same scratch port the API tests use),
# loads a dump into it with ON_ERROR_STOP, reports what came back, and tears
# everything down again.
#
#   scripts/restore-drill.sh                      newest dump
#   scripts/restore-drill.sh todos-2026-12-01.sql.gz
#   scripts/restore-drill.sh --keep               leave the scratch DB running
#
# What it proves: the archive is complete, the schema applies cleanly, and the
# restored rows are really there. Row counts are reported next to the live counts
# for context — they legitimately differ, because the dump is from 03:30 and the
# board keeps changing after that. A mismatch is not a failure; an empty restore is.
set -euo pipefail

BACKUP_DIR=/DATA/AppData/backups/react-todo
VOL=react-todo_drill_pgdata
CTR=react-todo-drill
PORT=5544

KEEP=0
DUMP=""
for arg in "$@"; do
    case "$arg" in
        --keep) KEEP=1 ;;
        *) DUMP="$arg" ;;
    esac
done
if [[ -z "$DUMP" ]]; then
    DUMP=$(ls -1t "$BACKUP_DIR"/todos-*.sql.gz 2>/dev/null | head -1 || true)
fi
if [[ -z "$DUMP" || ! -f "$DUMP" ]]; then
    echo "no dump found in $BACKUP_DIR (expected todos-YYYY-MM-DD.sql.gz)"
    exit 1
fi

cleanup() {
    [[ $KEEP -eq 1 ]] && return
    docker rm -f "$CTR" >/dev/null 2>&1 || true
    docker volume rm "$VOL" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "drill: $(basename "$DUMP") -> scratch Postgres ($CTR, 127.0.0.1:$PORT)"

docker volume create "$VOL" >/dev/null
docker run -d --name "$CTR" \
    -e POSTGRES_USER=drill -e POSTGRES_PASSWORD=drill -e POSTGRES_DB=drill \
    -p "127.0.0.1:$PORT:5432" \
    -v "$VOL:/var/lib/postgresql/data" \
    postgres:16-alpine >/dev/null

for _ in $(seq 1 30); do
    docker exec "$CTR" pg_isready -U drill -d drill >/dev/null 2>&1 && break
    sleep 1
done

gunzip -c "$DUMP" | docker exec -i "$CTR" psql -U drill -d drill -q -v ON_ERROR_STOP=1
echo "restore: psql finished with ON_ERROR_STOP (any error would have stopped it)"

count() { docker exec "$CTR" psql -U drill -d drill -Atc "select count(*) from $1;"; }
live() { docker exec react-todo-db psql -U todos -d todos -Atc "select count(*) from $1;" 2>/dev/null || echo "n/a"; }

total=0
for table in users todos tags todo_tags sessions; do
    r=$(count "$table"); l=$(live "$table")
    total=$((total + r))
    printf '  %-10s restored=%-5s live(now)=%s\n' "$table" "$r" "$l"
done

if [[ $total -eq 0 ]]; then
    echo "FAIL: the dump restored an empty database"
    exit 1
fi

echo "drill: pass ($total rows restored)"
if [[ $KEEP -eq 1 ]]; then
    echo "scratch DB left running for e.g. the API tests:"
    echo "  DATABASE_URL=postgres://drill:drill@127.0.0.1:$PORT/drill npm test"
    echo "tear down afterwards with: docker rm -f $CTR && docker volume rm $VOL"
fi
