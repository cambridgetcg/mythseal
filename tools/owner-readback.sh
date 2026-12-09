#!/bin/sh
# Mythseal B4 read-back (docs/PRODUCTION-RESTORE-2026-12.md, step B4). Owner tool.
# Restores YOUR two production dumps into a throwaway LOCAL Postgres, checks the
# journey count, rehearses the v2 + v3 migrations and runs the catalogue probe.
# It never connects to production. It prints counts and check results only.
# Usage: sh tools/owner-readback.sh <folder holding schema.dump and data.dump> [checkout, default .]
set -eu
DIR=${1:?folder holding schema.dump and data.dump}; REPO=${2:-.}
PGB=${PGB:-/opt/homebrew/opt/postgresql@17/bin}
PORT=${PORT:-54390}
for f in "$DIR/schema.dump" "$DIR/data.dump" "$REPO/supabase/tests/bootstrap.sql" "$REPO/supabase/probes/account_catalogue.sql"; do
  [ -f "$f" ] || { echo "missing: $f" >&2; exit 1; }
done
WORK=$(mktemp -d); trap '"$PGB/pg_ctl" -D "$WORK/db" -m fast stop >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT INT TERM
"$PGB/initdb" -D "$WORK/db" -U postgres -A trust >/dev/null
"$PGB/pg_ctl" -D "$WORK/db" -o "-p $PORT -k '' -c listen_addresses=127.0.0.1" -l "$WORK/log" -w start >/dev/null
"$PGB/createdb" -h 127.0.0.1 -p "$PORT" -U postgres mythseal_test
L="postgresql://postgres@127.0.0.1:$PORT/mythseal_test"
q() { "$PGB/psql" "$L" -X -q -v ON_ERROR_STOP=1 "$@"; }
q -f "$REPO/supabase/tests/bootstrap.sql"
# bootstrap.sql models hosted default privileges for NEW objects; restored objects must instead
# carry exactly the ACLs in the dump, so drop those defaults before restoring.
q -c "alter default privileges in schema public revoke all on tables from anon, authenticated" \
  -c "alter default privileges in schema public revoke all on sequences from anon, authenticated" \
  -c "alter default privileges in schema public revoke execute on functions from anon, authenticated"
# Create every role the dump's GRANT/REVOKE lines name, so permissions restore as they are in production.
for r in $("$PGB/pg_restore" -f - "$DIR/schema.dump" | grep -E '^(GRANT|REVOKE|ALTER DEFAULT PRIVILEGES|CREATE POLICY|    TO) ' | grep -o -E ' (TO|FROM|FOR ROLE) [A-Za-z_"]+' | awk '{print $NF}' | tr -d '"' | sort -u); do
  [ "$r" = PUBLIC ] && continue
  q -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = '$r') then execute format('create role %I', '$r'); end if; end \$\$"
done
"$PGB/pg_restore" -l "$DIR/schema.dump" | grep -v -E ' SCHEMA - public ' > "$WORK/schema.list"
"$PGB/pg_restore" -d "$L" --no-owner --exit-on-error -L "$WORK/schema.list" "$DIR/schema.dump"
"$PGB/pg_restore" -d "$L" --no-owner --exit-on-error --disable-triggers "$DIR/data.dump"
echo "restored private_backup.journeys count: $(q -Atc 'select count(*) from private_backup.journeys')"
for m in 20260922210000_wx01_journey_v2 20260923000000_campaign_journey_v3; do
  q --single-transaction -f "$REPO/supabase/migrations/$m.sql" 2>&1 | grep -v NOTICE || true
  echo "rehearsed $m"
done
q -f "$REPO/supabase/probes/account_catalogue.sql" > "$WORK/probe.txt"
echo "--- migration status (want: first four applied, the rest absent; 20261213000000 may read applied locally)"
awk -F'|' '$1 ~ /migration/ {print $2 $4}' "$WORK/probe.txt"
echo "--- failing checks (want: none)"
awk -F'|' '$1 ~ /check/ && $5 ~ /f/ {print $3 "|" $4}' "$WORK/probe.txt"
echo "--- done; the local database is deleted on exit"
