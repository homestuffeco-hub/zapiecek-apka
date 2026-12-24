#!/usr/bin/env bash
# Testy bazy na lokalnym PostgreSQL (16+). Każdy plik testów dostaje świeżą bazę:
# atrapa Supabase (auth) → uprawnienia domyślne jak w Supabase → migracje → [katalog startowy] → testy.
# Użycie: PGHOST=... PGPORT=... PGUSER=postgres supabase/tests/run_local.sh
set -uo pipefail
cd "$(dirname "$0")/.."
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
# Windows (sh z GitHub Desktop) nie ma `seq`
command -v seq >/dev/null 2>&1 || seq() { local i=$1; while [ "$i" -le "$2" ]; do echo "$i"; i=$((i + 1)); done; }
fresh() { # $1 = baza, $2 = 1 gdy wgrać katalog startowy
  psql -q -d postgres -c "drop database if exists $1" -c "create database $1" >/dev/null || exit 1
  psql -q -d "$1" -v ON_ERROR_STOP=1 -f tests/auth_shim.sql >/dev/null || exit 1
  psql -q -d "$1" -v ON_ERROR_STOP=1 -f tests/grants.sql >/dev/null || exit 1
  for f in migrations/*.sql; do psql -q -d "$1" -v ON_ERROR_STOP=1 -f "$f" >/dev/null || { echo "BŁĄD migracji $f"; exit 1; }; done
  # właściciel z zaproszenia (0016) — w żywej bazie: owner_invites z adresem właściciela
  psql -q -d "$1" -v ON_ERROR_STOP=1 -c "insert into owner_invites (email) values ('wlasciciel@example.com')" >/dev/null || exit 1
  if [ "$2" = 1 ]; then
    psql -q -d "$1" -v ON_ERROR_STOP=1 -f seed_zapiecek.sql >/dev/null || { echo "BŁĄD katalogu"; exit 1; }
    psql -q -d "$1" -v ON_ERROR_STOP=1 -f seed_sauna_events.sql >/dev/null || { echo "BŁĄD danych sauny"; exit 1; }
    psql -q -d "$1" -v ON_ERROR_STOP=1 -f seed_content.sql >/dev/null || { echo "BŁĄD treści"; exit 1; }
    psql -q -d "$1" -v ON_ERROR_STOP=1 -f seed_vouchers.sql >/dev/null || { echo "BŁĄD bonów"; exit 1; }
    psql -q -d "$1" -v ON_ERROR_STOP=1 -f seed_passes.sql >/dev/null || { echo "BŁĄD karnetów"; exit 1; }
  fi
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
fresh zapiecek_t4 1
out=$(psql -d zapiecek_t4 -f tests/sauna_events.sql 2>&1)
echo "sauna_events.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t6 1
out=$(psql -d zapiecek_t6 -f tests/owner_tools.sql 2>&1)
echo "owner_tools.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t7 1
out=$(psql -d zapiecek_t7 -f tests/inquiries.sql 2>&1)
echo "inquiries.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t8 1
out=$(psql -d zapiecek_t8 -f tests/content.sql 2>&1)
echo "content.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t9 1
out=$(psql -d zapiecek_t9 -f tests/settings.sql 2>&1)
echo "settings.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t10 1
out=$(psql -d zapiecek_t10 -f tests/push.sql 2>&1)
echo "push.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t11 1
out=$(psql -d zapiecek_t11 -f tests/vouchers.sql 2>&1)
echo "vouchers.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
# 10 osób w recepcji naraz realizuje po 50 zł z jednego bonu 200 zł → przechodzą dokładnie 4, na bonie zostaje 0 zł
fresh zapiecek_t12 1
psql -q -d zapiecek_t12 -c "insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-0000000000a1', 'wlasciciel@example.com', now())" >/dev/null
vid=$(PGOPTIONS="$PGOPTIONS -c test.uid=00000000-0000-0000-0000-0000000000a1" psql -At -d zapiecek_t12 -c "select admin_sell_voucher('{\"value\": 200, \"paidWith\": \"cash\"}')->>'id'" -U tester)
for i in $(seq 1 10); do
  PGOPTIONS="$PGOPTIONS -c test.uid=00000000-0000-0000-0000-0000000000a1" psql -q -At -U tester -d zapiecek_t12 -c "select admin_redeem_voucher('$vid', 50)" >/dev/null 2>&1 &
done
wait
red=$(psql -At -d zapiecek_t12 -c "select count(*) || ' realizacji, zostalo ' || (select balance from vouchers where id = '$vid') || ' zł' from voucher_redemptions where voucher_id = '$vid'")
echo "równoległe realizacje bonu 200 zł po 50 zł: $red (oczekiwane 4 realizacji, zostało 0.00 zł)"
fresh zapiecek_t13 1
out=$(psql -d zapiecek_t13 -f tests/review_fixes.sql 2>&1)
echo "review_fixes.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t15 1
out=$(psql -d zapiecek_t15 -f tests/passes.sql 2>&1)
echo "passes.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t16 1
out=$(psql -d zapiecek_t16 -f tests/fixes_2026_12_01.sql 2>&1)
echo "fixes_2026_12_01.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t17 1
out=$(psql -d zapiecek_t17 -f tests/security_2026_12_02.sql 2>&1)
echo "security_2026_12_02.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
# 10 rezerwacji naraz (różne wieczory, po 1 osobie) jednym karnetem na 5 wejść → przechodzi dokładnie 5, zostaje 0 wejść
fresh zapiecek_t14 1
psql -q -d zapiecek_t14 -c "insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-0000000000a1', 'wlasciciel@example.com', now()), ('00000000-0000-0000-0000-0000000000e2', 'karnet@example.com', now())" >/dev/null
pid=$(PGOPTIONS="$PGOPTIONS -c test.uid=00000000-0000-0000-0000-0000000000a1" psql -At -U tester -d zapiecek_t14 -c "select admin_sell_pass(jsonb_build_object('offerId', admin_save_pass_offer(jsonb_build_object('title', 'K5', 'serviceId', md5('zapiecek:s-sauna-wieczor')::uuid, 'entries', 5, 'price', 300)), 'clientId', '00000000-0000-0000-0000-0000000000e2', 'paidWith', 'cash'))->>'id'")
for i in $(seq 1 10); do
  PGOPTIONS="$PGOPTIONS -c test.uid=00000000-0000-0000-0000-0000000000e2" psql -q -At -U tester -d zapiecek_t14 -c "select book_sauna_evening((now() at time zone 'Europe/Warsaw')::date + $i, 1, null, '$pid')" >/dev/null 2>&1 &
done
wait
res=$(psql -At -d zapiecek_t14 -c "select (select count(*) from bookings where status = 'confirmed') || ' rezerwacji, zostalo ' || pass_left('$pid') || ' wejść'")
echo "równoległe rezerwacje karnetem na 5 wejść: $res (oczekiwane 5 rezerwacji, zostało 0 wejść)"
# 30 osób naraz rezerwuje ten sam (jeszcze nieistniejący) wieczór z limitem 23 → sprzedane dokładnie 23 miejsca, 1 wieczór
fresh zapiecek_t5 1
# 30 różnych klientów (jedna osoba może mieć najwyżej 20 miejsc na wieczór — 0016)
psql -q -d zapiecek_t5 -c "insert into auth.users (id, email, email_confirmed_at) select ('00000000-0000-0000-0000-0000000000' || lpad(to_hex(i), 2, '0'))::uuid, 'rownolegle' || i || '@example.com', now() from generate_series(1, 30) i" >/dev/null
d=$(psql -At -d zapiecek_t5 -c "select (now() at time zone 'Europe/Warsaw')::date + 10")
for i in $(seq 1 30); do
  u=$(printf '00000000-0000-0000-0000-0000000000%02x' "$i")
  PGOPTIONS="$PGOPTIONS -c test.uid=$u" psql -q -At -d zapiecek_t5 -c "select book_sauna_evening('$d', 1)" >/dev/null 2>&1 &
done
wait
sold=$(psql -At -d zapiecek_t5 -c "select coalesce(sum(bi.seats), 0) from booking_items bi join sessions s on s.id = bi.session_id where s.evening_date = '$d'")
evenings=$(psql -At -d zapiecek_t5 -c "select count(*) from sessions where evening_date = '$d'")
echo "równoległe zapisy: sprzedano $sold z 23 miejsc, wieczorów w bazie: $evenings (oczekiwane 23 i 1)"
fresh zapiecek_t18 1
out=$(psql -d zapiecek_t18 -f tests/voucher_pay_reviews.sql 2>&1)
echo "voucher_pay_reviews.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t19 1
out=$(psql -d zapiecek_t19 -f tests/loyalty.sql 2>&1)
echo "loyalty.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t21 1
out=$(psql -d zapiecek_t21 -f tests/staff_notify.sql 2>&1)
echo "staff_notify.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t22 1
out=$(psql -d zapiecek_t22 -f tests/theme.sql 2>&1)
echo "theme.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t23 1
out=$(psql -d zapiecek_t23 -f tests/therapist_profile.sql 2>&1)
echo "therapist_profile.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t24 1
out=$(psql -d zapiecek_t24 -f tests/therapist_prices.sql 2>&1)
echo "therapist_prices.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t25 1
out=$(psql -d zapiecek_t25 -f tests/therapist_wallets.sql 2>&1)
echo "therapist_wallets.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t26 1
out=$(psql -d zapiecek_t26 -f tests/therapist_passes.sql 2>&1)
echo "therapist_passes.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t27 1
out=$(psql -d zapiecek_t27 -f tests/private_sauna.sql 2>&1)
echo "private_sauna.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t28 1
out=$(psql -d zapiecek_t28 -f tests/forum.sql 2>&1)
echo "forum.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t29 1
out=$(psql -d zapiecek_t29 -f tests/one_login.sql 2>&1)
echo "one_login.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t30 1
out=$(psql -d zapiecek_t30 -f tests/password_signup.sql 2>&1)
echo "password_signup.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t31 1
out=$(psql -d zapiecek_t31 -f tests/google_calendar.sql 2>&1)
echo "google_calendar.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t32 1
out=$(psql -d zapiecek_t32 -f tests/owner_edit.sql 2>&1)
echo "owner_edit.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t33 1
out=$(psql -d zapiecek_t33 -f tests/client_feedback_12_12.sql 2>&1)
echo "client_feedback_12_12.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t34 1
out=$(psql -d zapiecek_t34 -f tests/promotions.sql 2>&1)
echo "promotions.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t35 1
out=$(psql -d zapiecek_t35 -f tests/event_types.sql 2>&1)
echo "event_types.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t36 1
out=$(psql -d zapiecek_t36 -f tests/event_photos.sql 2>&1)
echo "event_photos.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t37 1
out=$(psql -d zapiecek_t37 -f tests/audit_fixes.sql 2>&1)
echo "audit_fixes.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t38 1
out=$(psql -d zapiecek_t38 -f tests/forum_rules.sql 2>&1)
echo "forum_rules.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t39 1
out=$(psql -d zapiecek_t39 -f tests/hide_seats.sql 2>&1)
echo "hide_seats.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t40 1
out=$(psql -d zapiecek_t40 -f tests/rental_events.sql 2>&1)
echo "rental_events.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t41 1
out=$(psql -d zapiecek_t41 -f tests/event_rental.sql 2>&1)
echo "event_rental.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t42 1
out=$(psql -d zapiecek_t42 -f tests/promotion_options.sql 2>&1)
echo "promotion_options.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t43 1
out=$(psql -d zapiecek_t43 -f tests/own_services.sql 2>&1)
echo "own_services.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t44 1
out=$(psql -d zapiecek_t44 -f tests/rental_notices.sql 2>&1)
echo "rental_notices.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t45 1
out=$(psql -d zapiecek_t45 -f tests/rental_options.sql 2>&1)
echo "rental_options.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t46 1
out=$(psql -d zapiecek_t46 -f tests/therapist_stage2.sql 2>&1)
echo "therapist_stage2.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t47 1
out=$(psql -d zapiecek_t47 -f tests/login_takeover.sql 2>&1)
echo "login_takeover.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t48 1
out=$(psql -d zapiecek_t48 -f tests/privacy_fixes.sql 2>&1)
echo "privacy_fixes.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t49 1
out=$(psql -d zapiecek_t49 -f tests/massage_breaks.sql 2>&1)
echo "massage_breaks.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t50 1
out=$(psql -d zapiecek_t50 -f tests/inquiries_hide.sql 2>&1)
echo "inquiries_hide.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t51 1
out=$(psql -d zapiecek_t51 -f tests/events_hide.sql 2>&1)
echo "events_hide.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t52 1
out=$(psql -d zapiecek_t52 -f tests/rental_owner_add.sql 2>&1)
echo "rental_owner_add.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t53 1
out=$(psql -d zapiecek_t53 -f tests/app_config.sql 2>&1)
echo "app_config.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t54 1
out=$(psql -d zapiecek_t54 -f tests/booking_rules.sql 2>&1)
echo "booking_rules.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t57 1
out=$(psql -d zapiecek_t57 -f tests/sauna_hours.sql 2>&1)
echo "sauna_hours.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t55 1
out=$(psql -d zapiecek_t55 -f tests/closures.sql 2>&1)
echo "closures.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t56 1
out=$(psql -d zapiecek_t56 -f tests/therapist_clients.sql 2>&1)
echo "therapist_clients.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t58 1
out=$(psql -d zapiecek_t58 -f tests/automation_texts.sql 2>&1)
echo "automation_texts.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t59 1
out=$(psql -d zapiecek_t59 -f tests/price_rules.sql 2>&1)
echo "price_rules.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t60 1
out=$(psql -d zapiecek_t60 -f tests/client_flags.sql 2>&1)
echo "client_flags.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t61 1
out=$(psql -d zapiecek_t61 -f tests/owners_reports.sql 2>&1)
echo "owners_reports.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t62 1
out=$(psql -d zapiecek_t62 -f tests/resources.sql 2>&1)
echo "resources.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t63 1
out=$(psql -d zapiecek_t63 -f tests/therapist_vouchers.sql 2>&1)
echo "therapist_vouchers.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t64 1
out=$(psql -d zapiecek_t64 -f tests/voucher_packages.sql 2>&1)
echo "voucher_packages.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t65 1
out=$(psql -d zapiecek_t65 -f tests/rules_followups.sql 2>&1)
echo "rules_followups.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t66 1
out=$(psql -d zapiecek_t66 -f tests/rental_rules.sql 2>&1)
echo "rental_rules.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t67 1
out=$(psql -d zapiecek_t67 -f tests/performance_0086.sql 2>&1)
echo "performance_0086.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t68 1
out=$(psql -d zapiecek_t68 -f tests/payments.sql 2>&1)
echo "payments.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t69 1
out=$(psql -d zapiecek_t69 -f tests/visits_events_fixes.sql 2>&1)
echo "visits_events_fixes.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t70 1
out=$(psql -d zapiecek_t70 -f tests/accounts_forum_fixes.sql 2>&1)
echo "accounts_forum_fixes.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t71 1
out=$(psql -d zapiecek_t71 -f tests/vouchers_passes_fixes.sql 2>&1)
echo "vouchers_passes_fixes.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t72 1
out=$(psql -d zapiecek_t72 -f tests/early_use_consent.sql 2>&1)
echo "early_use_consent.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t73 1
out=$(psql -d zapiecek_t73 -f tests/marketing_consent.sql 2>&1)
echo "marketing_consent.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t74 1
out=$(psql -d zapiecek_t74 -f tests/forum_reasons.sql 2>&1)
echo "forum_reasons.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t75 1
out=$(psql -d zapiecek_t75 -f tests/booking_remarks.sql 2>&1)
echo "booking_remarks.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t76 1
out=$(psql -d zapiecek_t76 -f tests/package_by_us.sql 2>&1)
echo "package_by_us.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t77 1
out=$(psql -d zapiecek_t77 -f tests/client_warnings.sql 2>&1)
echo "client_warnings.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t78 1
out=$(psql -d zapiecek_t78 -f tests/massage_names.sql 2>&1)
echo "massage_names.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t79 1
out=$(psql -d zapiecek_t79 -f tests/promo_lowest.sql 2>&1)
echo "promo_lowest.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t80 1
out=$(psql -d zapiecek_t80 -f tests/calendar_person.sql 2>&1)
echo "calendar_person.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t81 1
out=$(psql -d zapiecek_t81 -f tests/reception_role.sql 2>&1)
echo "reception_role.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t82 1
out=$(psql -d zapiecek_t82 -f tests/reception_remarks.sql 2>&1)
echo "reception_remarks.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t83 1
out=$(psql -d zapiecek_t83 -f tests/loyalty_pause.sql 2>&1)
echo "loyalty_pause.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t84 1
out=$(psql -d zapiecek_t84 -f tests/no_health.sql 2>&1)
echo "no_health.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
fresh zapiecek_t85 1
out=$(psql -d zapiecek_t85 -f tests/no_voucher_words.sql 2>&1)
echo "no_voucher_words.sql: $(grep -c '^ok ' <<<"$out") ok, $(grep -c '^FAIL' <<<"$out") FAIL"
grep -E '^FAIL|ERROR' <<<"$out" || true
# 10 wizyt naraz płaconych po 100 dukatów z portfela 500 dukatów → przechodzi dokładnie 5, zostaje 0
fresh zapiecek_t20 1
psql -q -d zapiecek_t20 -c "insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-0000000000a1', 'wlasciciel@example.com', now()), ('00000000-0000-0000-0000-0000000000e3', 'dukaty@example.com', now())" >/dev/null
OWN="$PGOPTIONS -c test.uid=00000000-0000-0000-0000-0000000000a1"; CLI="$PGOPTIONS -c test.uid=00000000-0000-0000-0000-0000000000e3"
PGOPTIONS="$OWN" psql -q -At -U tester -d zapiecek_t20 -c "select admin_save_sauna_settings('{\"price\": 60}')" -c "select admin_adjust_dukaty('00000000-0000-0000-0000-0000000000e3', 450, 'Test rownolegly')" >/dev/null
ids=$(for i in $(seq 1 10); do PGOPTIONS="$CLI" psql -At -U tester -d zapiecek_t20 -c "select book_sauna_evening((now() at time zone 'Europe/Warsaw')::date + $i, 1)"; done)
for b in $ids; do
  PGOPTIONS="$CLI" psql -q -At -U tester -d zapiecek_t20 -c "select pay_booking_with_dukaty('$b', 100)" >/dev/null 2>&1 &
done
wait
res=$(psql -At -d zapiecek_t20 -c "select (select count(*) from dukat_entries where kind = 'redeem') || ' platnosci, zostalo ' || dukat_balance('00000000-0000-0000-0000-0000000000e3') || ' dukatow'")
echo "równoległe płatności dukatami (500 po 100): $res (oczekiwane 5 płatności, zostało 0 dukatów)"
