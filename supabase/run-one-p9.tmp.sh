#!/bin/sh
# Jeden plik testu SQL na świeżej bazie (jak fresh() z run_local.sh), bez czekania na całe run_local.sh.
# Użycie (z folderu supabase): sh run-one.sh tests/app_config.sql [SKIP=plik_migracji]
# Szablon „zapiecek_tpl” buduje się raz (ok. 1 min); z SKIP buduje osobny szablon bez tej migracji (próba „test musi paść”).
set -e
TEST="$1"
SKIP="$2"
TPL="zapiecek_tpl_p9${SKIP:+_bez}"
if ! psql -d postgres -At -c "select 1 from pg_database where datname='$TPL'" | grep -q 1; then
  psql -q -d postgres -c "create database $TPL" >/dev/null
  psql -q -d "$TPL" -v ON_ERROR_STOP=1 -f tests/auth_shim.sql >/dev/null
  psql -q -d "$TPL" -v ON_ERROR_STOP=1 -f tests/grants.sql >/dev/null
  for f in migrations/*.sql; do
    [ -n "$SKIP" ] && [ "$(basename "$f")" = "$SKIP" ] && continue
    psql -q -d "$TPL" -v ON_ERROR_STOP=1 -f "$f" >/dev/null || { echo "BŁĄD migracji $f"; exit 1; }
  done
  psql -q -d "$TPL" -v ON_ERROR_STOP=1 -c "insert into owner_invites (email) values ('wlasciciel@example.com')" >/dev/null
  for s in seed_zapiecek.sql seed_sauna_events.sql seed_content.sql seed_vouchers.sql seed_passes.sql; do
    psql -q -d "$TPL" -v ON_ERROR_STOP=1 -f "$s" >/dev/null || { echo "BŁĄD seeda $s"; exit 1; }
  done
fi
DB="zapiecek_one_$$"
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $TPL" >/dev/null
out=$(psql -d "$DB" -f "$TEST" 2>&1)
echo "$TEST: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
psql -q -d postgres -c "drop database if exists $DB" >/dev/null
