-- Testy migracji 0020: „Zapłać bonem” przy rezerwacji + prośba o opinię Google po wizycie.
\ir _helpers.sql
create function public.t_msgs() returns setof push_messages language sql security definer as 'select * from push_messages';
create function public.t_voucher(p uuid) returns vouchers language sql security definer as 'select * from vouchers where id = p';
grant execute on function push_tick() to tester;

insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'bartek@example.com', now(), '{"full_name": "Bartek"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
select (now() at time zone 'Europe/Warsaw')::date + 2 as d2, (now() at time zone 'Europe/Warsaw')::date + 3 as d3,
       md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60, md5('zapiecek:v-relaks-90')::uuid as v90,
       md5('zapiecek:s-sauna-wieczor')::uuid as sauna,
       (select id from voucher_offers where kind = 'service' and variant_id = md5('zapiecek:v-relaks-60')::uuid limit 1) as offer60,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 13 hours') at time zone 'Europe/Warsaw' as mon13,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 15 hours') at time zone 'Europe/Warsaw' as mon15 \gset

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_save_sauna_settings('{"price": 60}') is not null as x \gset
-- bon 200 zł dla Ali, bon na usługę „masaż relaksacyjny 60 min” dla Ali, bon 100 zł dla Bartka
select x->>'id' as va, x->>'code' as ca from (select admin_sell_voucher('{"value": 200, "paidWith": "cash"}') x) t \gset
select x->>'id' as vs, x->>'code' as cs from (select admin_sell_voucher(jsonb_build_object('offerId', :'offer60', 'paidWith', 'card')) x) t \gset
select x->>'id' as vfree, x->>'code' as cfree from (select admin_sell_voucher('{"kind": "service", "title": "Masaż dla dwojga", "value": 340, "paidWith": "card"}') x) t \gset
select x->>'id' as vb, x->>'code' as cb from (select admin_sell_voucher('{"value": 100, "paidWith": "cash"}') x) t \gset
select x->>'id' as vp from (select admin_sell_voucher('{"value": 100, "paid": false, "buyerName": "X"}') x) t \gset
set test.uid = :'A';
select claim_voucher(:'ca')->>'ok' as x \gset
select claim_voucher(:'cs')->>'ok' as x \gset
select claim_voucher(:'cfree')->>'ok' as x \gset
set test.uid = :'B';
select claim_voucher(:'cb')->>'ok' as x \gset

-- ===== Bon na kwotę =====
set test.uid = :'A';
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid, :'mon13'::timestamptz, '{}', null, :'v60'::uuid) as bm \gset
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'bm', :'vb'), 'Nie ma takiego bonu', 'cudzym bonem nie zapłacisz');
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'bm', :'vp'), 'Nie ma takiego bonu', 'nieprzypisanym/nieopłaconym bonem nie zapłacisz');
select pay_booking_with_voucher(:'bm', :'va') as r \gset
select pg_temp.check((:'r'::jsonb->>'paid')::numeric = 170 and (:'r'::jsonb->>'toPay')::numeric = 0
  and (select balance from t_voucher(:'va')) = 30, 'bon 200 zł: masaż 170 zł opłacony, zostało 30 zł');
select pg_temp.check((select b->'voucher'->>'amount' from jsonb_array_elements(app_my_bookings()) b where b->>'id' = :'bm')::numeric = 170,
  'Moje wizyty: „opłacone bonem” z kwotą');
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'bm', :'va'), 'już opłacona bonem', 'drugi raz tą samą wizytą nie');
set test.uid = :'B';
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'bm', :'vb'), 'Nie ma takiej rezerwacji', 'cudzej wizyty nie opłacisz');
set test.uid = :'A';
-- druga wizyta: bonu starcza tylko na część
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid, :'mon15'::timestamptz, '{}', null, :'v60'::uuid) as bm2 \gset
select pay_booking_with_voucher(:'bm2', :'va') as r2 \gset
select pg_temp.check((:'r2'::jsonb->>'paid')::numeric = 30 and (:'r2'::jsonb->>'toPay')::numeric = 140
  and (select status from t_voucher(:'va')) = 'used', 'reszta 30 zł z bonu, 140 zł do zapłaty na miejscu, bon wykorzystany');
-- odwołanie oddaje bon
select cancel_booking(:'bm2') is null as x \gset
select pg_temp.check((select balance = 30 and status = 'active' from t_voucher(:'va')), 'odwołanie wizyty oddaje 30 zł na bon');
select pg_temp.check((select b->'voucher' from jsonb_array_elements(app_my_bookings()) b where b->>'id' = :'bm') is not null, 'pierwsza wizyta dalej opłacona');
-- rezygnacja z płatności bonem
select unpay_booking_voucher(:'bm') is null as x \gset
select pg_temp.check((select balance = 200 from t_voucher(:'va')), 'rezygnacja z płatności bonem: bon znów 200 zł');

-- ===== Bon na usługę =====
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid, :'mon15'::timestamptz, '{}', null, :'v90'::uuid) as b90 \gset
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'b90', :'vs'), 'nie obejmuje', 'bon na 60 min nie opłaci masażu 90 min');
select book_sauna_evening(:'d2', 2) as bsa \gset
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'bsa', :'vs'), 'nie obejmuje', 'bon na masaż nie opłaci sauny');
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'bm', :'vfree'), 'w recepcji', 'bon na usługę bez wskazanej usługi: tylko w recepcji');
select pay_booking_with_voucher(:'bm', :'vs') as r3 \gset
select pg_temp.check((select status from t_voucher(:'vs')) = 'used', 'bon na masaż 60 min opłaca masaż 60 min');
select cancel_booking(:'bm') is null as x \gset
select pg_temp.check((select status from t_voucher(:'vs')) = 'active', 'odwołany masaż: bon na usługę wraca');
-- sauna kwotą: 2 osoby × 60 zł
select pay_booking_with_voucher(:'bsa', :'va') as r4 \gset
select pg_temp.check((:'r4'::jsonb->>'paid')::numeric = 120 and (select balance from t_voucher(:'va')) = 80, 'wieczór w saunie dla 2 osób: 120 zł z bonu');
-- właściciel odwołuje → bon wraca
set test.uid = :'OWNER';
select cancel_booking(:'bsa') is null as x \gset
select pg_temp.check((select balance from t_voucher(:'va')) = 200, 'odwołanie przez właściciela też oddaje bon');
set test.uid = :'A';
select pg_temp.expect_error(format('select booking_price(%L)', :'bsa'), 'permission denied', 'funkcje wewnętrzne niedostępne');
reset role; reset test.uid;
set role anon;
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'bsa', :'va'), 'permission denied', 'niezalogowany nie płaci bonem');
reset role;

-- ===== Opinie =====
set role authenticated; set test.uid = :'A';
select pg_temp.expect_error($q$select admin_save_review_settings('{"googleUrl": "https://g.page/r/x/review"}')$q$, 'Tylko właściciel', 'klient nie zmieni ustawień opinii');
set test.uid = :'OWNER';
select pg_temp.expect_error($q$select admin_save_review_settings('{"googleUrl": "https://zlo.example.com/review"}')$q$, 'nie wygląda na link Google', 'obcy link odrzucony');
select pg_temp.expect_error($q$select admin_save_review_settings('{"delayHours": 0}')$q$, 'od 1 do 48', 'opóźnienie 0 h odrzucone');
-- bez linku Google — automat milczy
reset role; reset test.uid;
select set_config('push.test_now', (pg_temp.at(:'d3', '12:00'))::text, false) as x \gset
select push_tick()->>'reviews' as rv0 \gset
select pg_temp.check(:'rv0' = '0', 'bez linku Google prośby nie wychodzą');
set role authenticated; set test.uid = :'OWNER';
select admin_save_review_settings('{"googleUrl": "https://g.page/r/CzapiecekABC/review", "delayHours": 3}')->>'googleUrl' as gu \gset
select pg_temp.check(:'gu' = 'https://g.page/r/CzapiecekABC/review', 'link do opinii zapisany');
-- Ala: masaż w poniedziałek 13:00–14:00 (bm odwołany; nowa rezerwacja)
set test.uid = :'A';
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid, :'mon13'::timestamptz, '{}', null, :'v60'::uuid) as bm3 \gset
reset role; reset test.uid;
select set_config('push.test_now', (:'mon13'::timestamptz + interval '2 hours')::text, false) as x \gset
select push_tick()->>'reviews' as rv1 \gset
select pg_temp.check(:'rv1' = '0', 'godzinę po wizycie jeszcze nie');
select set_config('push.test_now', (:'mon13'::timestamptz + interval '4 hours 10 minutes')::text, false) as x \gset
select push_tick()->>'reviews' as rv2 \gset
select pg_temp.check(:'rv2' = '1' and exists (select 1 from t_msgs() where user_id = :'A' and dedupe_key = 'review:' || :'bm3' and route = '/opinia?b=' || :'bm3'),
  '3 h po wizycie: prośba o opinię z przejściem do ekranu opinii');
select push_tick()->>'reviews' as rv3 \gset
select pg_temp.check(:'rv3' = '0', 'tylko raz');
select set_config('push.test_now', ((:'mon13'::timestamptz + interval '1 day')::date + time '23:00')::text, false) as x \gset
select pg_temp.check(push_tick()->>'reviews' = '0', 'nie w nocy');
reset push.test_now;
-- ekran opinii
set role authenticated; set test.uid = :'A';
select pg_temp.check((select x->>'googleUrl' = 'https://g.page/r/CzapiecekABC/review' and x->'booking'->>'service' is not null from app_review_info(:'bm3') x),
  'ekran opinii: link Google i nazwa wizyty');
select pg_temp.expect_error(format('select submit_review(%L, 6)', :'bm3'), 'od 1 do 5', 'ocena 6 odrzucona');
select submit_review(:'bm3', 2, 'Za zimno w gabinecie') is null as x \gset
select pg_temp.check(exists (select 1 from t_msgs() where user_id = :'OWNER' and title like 'Ocena 2★%' and body like '%Za zimno%'),
  'słaba ocena: właściciel dostaje powiadomienie od razu');
select submit_review(:'bm3', 4, 'Jednak super') is null as x \gset
select pg_temp.check((select x->'mine'->>'rating' = '4' from app_review_info(:'bm3') x), 'ocenę można poprawić (jedna na wizytę)');
set test.uid = :'B';
select pg_temp.expect_error(format('select submit_review(%L, 5)', :'bm3'), 'Nie ma takiej wizyty', 'cudzej wizyty nie ocenisz');
select pg_temp.check((select x->>'booking' is null and x->>'mine' is null from app_review_info(:'bm3') x), 'cudza wizyta niewidoczna na ekranie opinii');
set test.uid = :'OWNER';
select pg_temp.check((select (x->>'avg')::numeric = 4 and (x->>'count')::int = 1 and x->'items'->0->>'name' = 'Ala Nowak' from admin_reviews() x),
  'panel: średnia, liczba i kto ocenił');
set test.uid = :'A';
select pg_temp.expect_error($q$select admin_reviews()$q$, 'Tylko właściciel', 'klient nie widzi opinii innych');
reset role; reset test.uid;
