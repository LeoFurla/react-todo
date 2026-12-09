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
#
# The scratch database deliberately mirrors production's user and db names (todos /
# todos) instead of using a drill-only name: pg_dump output carries
# `ALTER TABLE public.todos OWNER TO todos`, and ROLES ARE CLUSTER-LEVEL, so they are
# not in the dump — restoring into a scratch user called e.g. `drill` dies with
# `role "todos" does not exist`. That is not a defect in the backup; it is how a real
# restore works, so the drill reproduces it.
set -euo pipefail

BACKUP_DIR=/DATA/AppData/backups/react-todo
VOL=react-todo_drill_pgdata
CTR=react-todo-drill
PORT=5544
DB_USER=todos
DB_NAME=todos
DB_PASS=drill   # throwaway password of the scratch container only, never a real one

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

# Always start from nothing: a leftover container or half-initialised volume from an
# earlier drill would silently be restored INTO, which is not a drill at all.
docker rm -f "$CTR" >/dev/null 2>&1 || true
docker volume rm "$VOL" >/dev/null 2>&1 || true
docker volume create "$VOL" >/dev/null
docker run -d --name "$CTR" \
    -e POSTGRES_USER="$DB_USER" -e POSTGRES_PASSWORD="$DB_PASS" -e POSTGRES_DB="$DB_NAME" \
    -p "127.0.0.1:$PORT:5432" \
    -v "$VOL:/var/lib/postgresql/data" \
    postgres:16-alpine >/dev/null

# pg_isready is not good enough here: the image's entrypoint starts Postgres, creates
# the user and the POSTGRES_DB, then restarts it — pg_isready can answer successfully
# during that window and the restore then dies with `database "todos" does not exist`
# (seen 2026-12-09). So wait for the real thing: a query against the target database.
ready=0
for _ in $(seq 1 60); do
    if docker exec "$CTR" psql -U "$DB_USER" -d "$DB_NAME" -Atc 'select 1;' >/dev/null 2>&1; then
        ready=1
        break
    fi
    sleep 1
done
if [[ $ready -ne 1 ]]; then
    echo "FAIL: scratch Postgres never accepted a query on $DB_NAME (see: docker logs $CTR)"
    exit 1
fi

# -q -t silences banners and echoed rows (the dump's own setval/set_config SELECTs
# would otherwise print a wall of numbers over the interesting lines); stdout is
# dropped, stderr is not, and ON_ERROR_STOP + set -e still fail the run.
gunzip -c "$DUMP" | docker exec -i "$CTR" psql -U "$DB_USER" -d "$DB_NAME" -q -t -v ON_ERROR_STOP=1 >/dev/null
echo "restore: psql finished with ON_ERROR_STOP (any error would have stopped it)"

count() { docker exec "$CTR" psql -U "$DB_USER" -d "$DB_NAME" -Atc "select count(*) from $1;"; }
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
    echo "  DATABASE_URL=postgres://$DB_USER:$DB_PASS@127.0.0.1:$PORT/$DB_NAME npm test"
    echo "tear down afterwards with: docker rm -f $CTR && docker volume rm $VOL"
fi
