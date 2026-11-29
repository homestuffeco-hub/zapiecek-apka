#!/usr/bin/env bash
# Testy bazy na lokalnym PostgreSQL (16+). Każdy plik testów dostaje świeżą bazę:
# atrapa Supabase (auth) → migracje → uprawnienia jak w Supabase → [katalog startowy] → testy.
# Użycie: PGHOST=... PGPORT=... PGUSER=postgres supabase/tests/run_local.sh
set -uo pipefail
cd "$(dirname "$0")/.."
fresh() { # $1 = baza, $2 = 1 gdy wgrać katalog startowy
  psql -q -d postgres -c "drop database if exists $1" -c "create database $1" >/dev/null || exit 1
  psql -q -d "$1" -v ON_ERROR_STOP=1 -f tests/auth_shim.sql >/dev/null || exit 1
  for f in migrations/*.sql; do psql -q -d "$1" -v ON_ERROR_STOP=1 -f "$f" >/dev/null || { echo "BŁĄD migracji $f"; exit 1; }; done
  psql -q -d "$1" -v ON_ERROR_STOP=1 -f tests/grants.sql >/dev/null || exit 1
  if [ "$2" = 1 ]; then psql -q -d "$1" -v ON_ERROR_STOP=1 -f seed_zapiecek.sql >/dev/null || { echo "BŁĄD katalogu"; exit 1; }; fi
}
fresh zapiecek_t1 0
out=$(psql -d zapiecek_t1 -f tests/rezerwacje.sql 2>&1)
echo "rezerwacje.sql: $(grep -c 'ERROR' <<<"$out") zamierzonych odrzuceń (oczekiwane 22)"
fresh zapiecek_t2 1
out=$(psql -d zapiecek_t2 -f tests/app_api.sql 2>&1)
echo "app_api.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t3 1
out=$(psql -d zapiecek_t3 -f tests/accounts.sql 2>&1)
echo "accounts.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
