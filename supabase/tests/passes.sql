-- Testy migracji 0016: karnety — oferta, zamówienie, płatność, płacenie karnetem przy rezerwacji (sauna, wydarzenie, masaż),
-- zwrot wejść przy każdym odwołaniu, „odbij wejście” w recepcji, cofnięcie, ważność, przypomnienia, dostęp (RLS), usunięcie konta.
\ir _helpers.sql
create function public.t_msgs() returns setof push_messages language sql security definer as 'select * from push_messages';
create function public.t_passes() returns setof passes language sql security definer as 'select * from passes';
create function public.t_left(p uuid) returns int language sql security definer as 'select pass_left(p)';
grant execute on function pass_run_reminders() to tester;
grant execute on function push_tick() to tester;

insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'bartek@example.com', now(), '{"full_name": "Bartek"}'),
  ('00000000-0000-0000-0000-00000000c003', 'celina@example.com', now(), '{"full_name": "Celina"}');
update profiles set phone = '600 700 800' where id = '00000000-0000-0000-0000-00000000c001';
insert into push_tokens (token, user_id, platform) values ('ExponentPushToken[ala-telefon-12345]', '00000000-0000-0000-0000-00000000c001', 'ios');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
\set C '00000000-0000-0000-0000-00000000c003'
select (now() at time zone 'Europe/Warsaw')::date as today,
       (now() at time zone 'Europe/Warsaw')::date + 2 as d2, (now() at time zone 'Europe/Warsaw')::date + 3 as d3,
       (now() at time zone 'Europe/Warsaw')::date + 4 as d4, (now() at time zone 'Europe/Warsaw')::date + 5 as d5,
       md5('zapiecek:s-sauna-wieczor')::uuid as sauna, md5('zapiecek:s-relaks')::uuid as relaks,
       md5('zapiecek:v-relaks-60')::uuid as v60, md5('zapiecek:v-relaks-90')::uuid as v90,
       md5('zapiecek:po-relaks-5')::uuid as po_relaks,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 13 hours') at time zone 'Europe/Warsaw' as mon13,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 15 hours') at time zone 'Europe/Warsaw' as mon15 \gset

\c - tester
\ir _helpers.sql
create function pg_temp.clock(p_date date, p_time time) returns void language sql as $$
  select set_config('push.test_now', ((p_date + p_time) at time zone 'Europe/Warsaw')::text, false) $$;

-- ===== Sklep bez logowania =====
set role anon;
select pg_temp.check(jsonb_array_length(app_pass_shop()->'offers') = 1 and (app_pass_shop()->'offers'->0->>'single')::numeric = 170
  and (app_pass_shop()->'offers'->0->>'kind') = 'massage' and (app_pass_shop()->'offers'->0->>'minutes')::int = 60,
  'sklep: karnet na masaż 60 min, cena pojedynczej wizyty do porównania (170 zł)');
select pg_temp.expect_error($q$select order_pass('{}')$q$, 'permission denied', 'niezalogowany nie kupi karnetu');
select pg_temp.expect_error($q$select admin_passes()$q$, 'permission denied', 'niezalogowany nie zobaczy karnetów');
reset role;
set role authenticated;

-- ===== Oferta (właściciel) =====
set test.uid = :'A';
select pg_temp.expect_error($q$select admin_save_pass_offer('{"title": "X"}')$q$, 'Tylko właściciel', 'klient nie zmieni oferty');
select pg_temp.expect_error($q$select pass_left(gen_random_uuid())$q$, 'permission denied', 'funkcje wewnętrzne niedostępne');
set test.uid = :'OWNER';
select admin_save_pass_offer(jsonb_build_object('title', 'Karnet 5 wieczorów w saunie', 'serviceId', :'sauna', 'entries', 5, 'price', '316', 'validMonths', 3)) as o_sauna \gset
select pg_temp.check((select (o->>'entries')::int = 5 and (o->>'price')::numeric = 316 and o->>'kind' = 'sauna' and (o->>'validMonths')::int = 3
  from jsonb_array_elements(admin_pass_offers()) o where o->>'id' = :'o_sauna'), 'karnet na saunę dodany: 5 wejść, 316 zł, 3 miesiące');
select pg_temp.expect_error($q$select admin_save_pass_offer('{"title": "X", "entries": 5, "price": 100}')$q$, 'Wybierz, na co', 'karnet bez usługi odrzucony');
select pg_temp.expect_error(format('select admin_save_pass_offer(%L)', jsonb_build_object('title', 'X', 'serviceId', :'sauna', 'entries', 1, 'price', 100)),
  'od 2 do 50', 'karnet na 1 wejście odrzucony');
select pg_temp.expect_error(format('select admin_save_pass_offer(%L)', jsonb_build_object('title', 'X', 'serviceId', :'sauna', 'entries', 5, 'price', 0)),
  'Podaj cenę', 'karnet za 0 zł odrzucony');
select pg_temp.expect_error(format('select admin_save_pass_offer(%L)', jsonb_build_object('title', 'X', 'serviceId', :'relaks', 'variantId', md5('zapiecek:v-aroma-60')::uuid, 'entries', 5, 'price', 10)),
  'nie pasuje', 'czas innego masażu odrzucony');
select admin_save_pass_offer(jsonb_build_object('title', 'Do usunięcia', 'serviceId', :'sauna', 'entries', 2, 'price', 10)) as o_del \gset
select admin_move_pass_offer(:'o_sauna', -1);
select pg_temp.check(admin_pass_offers()->0->>'id' = :'o_sauna', 'kolejność: karnet na saunę na górze');
select pg_temp.check(admin_delete_pass_offer(:'o_del') = 'deleted', 'niesprzedawany karnet usunięty z oferty');
select admin_set_pass_offer_visible(:'po_relaks', false);
select pg_temp.check(jsonb_array_length(app_pass_shop()->'offers') = 1 and app_pass_shop()->'offers'->0->>'id' = :'o_sauna', 'ukryty karnet znika ze sklepu');
select admin_set_pass_offer_visible(:'po_relaks', true);

-- ===== Zamówienie klienta =====
set test.uid = :'A';
select pg_temp.expect_error(format($q$select order_pass('{"offerId": "%s", "payChoice": "transfer"}')$q$, :'o_sauna'), 'przelewem jest chwilowo niedostępna',
  'przelew niedostępny bez numeru konta');
select x->>'id' as p1, coalesce(x->>'left', '') as p1left from (select order_pass(jsonb_build_object('offerId', :'o_sauna')) x) t \gset
select pg_temp.check((select x->>'state' = 'pending' and (x->>'entries')::int = 5 from jsonb_array_elements(app_my_passes()) x where x->>'id' = :'p1'),
  'zamówienie: karnet czeka na płatność');
select pg_temp.expect_error(format('select book_sauna_evening(%L, 1, null, %L)', :'d2', :'p1'), 'nie jest jeszcze opłacony', 'nieopłaconym karnetem nie zapłacisz');
select pg_temp.check(not exists (select 1 from booking_items bi join sessions s on s.id = bi.session_id where s.evening_date = :'d2'),
  'odrzucona płatność karnetem nie zostawia rezerwacji');
select order_pass(jsonb_build_object('offerId', :'o_sauna')) is not null as _ \gset
select x->>'id' as p3 from (select order_pass(jsonb_build_object('offerId', :'po_relaks')) x) t \gset
select pg_temp.expect_error(format('select order_pass(%L)', jsonb_build_object('offerId', :'o_sauna')), 'Masz już 3', 'najwyżej 3 nieopłacone karnety');
select cancel_my_pass_order(:'p3');
set test.uid = :'OWNER';
select pg_temp.check((select count(*) = 3 and bool_and(title = 'Nowe zamówienie karnetu 🎟️') from t_msgs() where dedupe_key like 'pord:%'), 'właściciel wie o zamówieniach (3)');
select pg_temp.check((select x->>'state' = 'active' and (x->>'validUntil')::date = (:'today'::date + interval '3 months')::date and (x->>'left')::int = 5
  from admin_mark_pass_paid(:'p1', 'cash') x), 'opłacony: aktywny, 5 wejść, ważny 3 miesiące');
select pg_temp.check((select status = 'queued' and title = 'Karnet gotowy 🎟️' from t_msgs() where dedupe_key = 'ppaid:' || :'p1'), 'Ala dostaje „Karnet gotowy”');

-- ===== Płacenie karnetem przy rezerwacji =====
set test.uid = :'A';
select book_sauna_evening(:'d2', 2, null, :'p1') as b1 \gset
select pg_temp.check(t_left(:'p1') = 3, 'wieczór dla 2 osób: zeszły 2 wejścia (zostały 3)');
select pg_temp.check((select (x->'pass'->>'entries')::int = 2 and x->'pass'->>'title' = 'Karnet 5 wieczorów w saunie' from jsonb_array_elements(app_my_bookings()) x
  where x->>'id' = :'b1'), 'Moje wizyty: widać, że opłacone karnetem');
select pg_temp.expect_error(format('select book_sauna_evening(%L, 4, null, %L)', :'d3', :'p1'), 'zostały 3 wejścia — za mało dla 4 osób', 'za mało wejść — jasny komunikat');
select pg_temp.check(not exists (select 1 from booking_items bi join sessions s on s.id = bi.session_id where s.evening_date = :'d3'),
  'rezerwacja nie powstała (wszystko albo nic)');
select pg_temp.expect_error(format('select book_appointment(%L::uuid, %L::uuid, %L::uuid, %L::timestamptz, %L, null, %L::uuid, %L::uuid)', :'relaks',
  md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid, :'mon13', '{}', :'v60', :'p1'), 'nie obejmuje tej usługi', 'karnetem na saunę nie zapłacisz za masaż');
select pg_temp.expect_error(format('select book_sauna_evening(%L, 1, null, %L)', (:'today'::date + interval '3 months')::date + 1, :'p1'), 'ważny do',
  'wieczór po końcu ważności karnetu odrzucony');
set test.uid = :'B';
select pg_temp.expect_error(format('select book_sauna_evening(%L, 1, null, %L)', :'d3', :'p1'), 'Nie masz takiego karnetu', 'cudzym karnetem nie zapłacisz');
set test.uid = :'A';
select cancel_booking(:'b1');
select pg_temp.check(t_left(:'p1') = 5, 'odwołana rezerwacja oddaje wejścia (znowu 5)');
select book_sauna_evening(:'d3', 5, null, :'p1') as b2 \gset
select pg_temp.check(t_left(:'p1') = 0 and (select status from t_passes() where id = :'p1') = 'used', 'wszystkie wejścia za jednym razem: karnet wykorzystany');
select pg_temp.expect_error(format('select book_sauna_evening(%L, 1, null, %L)', :'d4', :'p1'), 'nie ma już wejść', 'wykorzystanym karnetem nie zapłacisz');
select cancel_booking(:'b2');
select pg_temp.check(t_left(:'p1') = 5 and (select status from t_passes() where id = :'p1') = 'active', 'odwołanie przywraca karnet do użytku');

-- masaż: karnet z czasem 60 min (sprzedany w recepcji na konto Ali)
set test.uid = :'OWNER';
select pg_temp.check(jsonb_array_length(admin_find_clients('ala')) = 1 and admin_find_clients('ala')->0->>'email' = 'ala@example.com'
  and jsonb_array_length(admin_find_clients('a')) = 0 and admin_find_clients('700 800')->0->>'name' = 'Ala Nowak',
  'szukanie klienta: po imieniu i telefonie, nie po jednej literze');
select x->>'id' as pm from (select admin_sell_pass(jsonb_build_object('offerId', :'po_relaks', 'clientId', :'A', 'paidWith', 'card')) x) t \gset
select pg_temp.check((select x->>'state' = 'active' and (x->>'validUntil')::date = (:'today'::date + interval '6 months')::date and x->>'holderName' = 'Ala Nowak'
  and x->>'holderPhone' = '600 700 800' from admin_pass(:'pm') x), 'sprzedaż na konto: aktywny 6 miesięcy, dane klienta z konta');
set test.uid = :'A';
select pg_temp.expect_error(format('select book_appointment(%L::uuid, %L::uuid, %L::uuid, %L::timestamptz, %L, null, %L::uuid, %L::uuid)', :'relaks',
  md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid, :'mon13', '{}', :'v90', :'pm'), 'nie obejmuje tej usługi', 'karnet na 60 min nie pokrywa 90 min');
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid, :'mon13'::timestamptz, '{}', null, :'v60'::uuid, :'pm'::uuid) as bm \gset
select pg_temp.check(t_left(:'pm') = 4, 'masaż 60 min opłacony karnetem (zostały 4)');
set test.uid = :'OWNER';
select pg_temp.check((select (m->'pass'->>'number')::int >= 501 from jsonb_array_elements(app_day_agenda((:'mon13'::timestamptz at time zone 'Europe/Warsaw')::date)->'massages') m
  where m->>'bookingId' = :'bm'), 'plan dnia: właściciel widzi, że masaż jest opłacony karnetem');
select pg_temp.expect_error(format('select admin_undo_pass_use(%s)', (select max(id) from pass_uses)), 'odwołaj rezerwację', 'wejścia za aktywną rezerwację nie cofniesz ręcznie');

-- wydarzenie: karnet na ceremonie
select admin_save_event(jsonb_build_object('typeId', md5('zapiecek:e-ceremonia')::uuid, 'title', 'Ceremonia testowa',
  'start', pg_temp.at(:'d5', '19:00'), 'end', pg_temp.at(:'d5', '21:00'), 'capacity', 10, 'price', 50)) as ev \gset
select admin_save_pass_offer(jsonb_build_object('title', '3 ceremonie', 'serviceId', md5('zapiecek:e-ceremonia')::uuid, 'entries', 3, 'price', 120)) as o_cer \gset
select x->>'id' as pc from (select admin_sell_pass(jsonb_build_object('offerId', :'o_cer', 'clientId', :'A', 'paidWith', 'blik')) x) t \gset
set test.uid = :'A';
select book_session(:'ev', 2, null, :'pc') as be \gset
select pg_temp.check(t_left(:'pc') = 1, 'bilet na ceremonię dla 2 osób z karnetu (zostało 1)');
set test.uid = :'OWNER';
select pg_temp.check((select (g->'pass'->>'entries')::int = 2 from jsonb_array_elements(admin_session_guests(:'ev')->'guests') g), 'lista gości: opłacone karnetem');
select admin_remove_event(:'ev') is not null as _ \gset
select pg_temp.check(t_left(:'pc') = 3, 'odwołane wydarzenie oddaje wejścia');

-- ===== Recepcja: „odbij wejście”, cofnięcie, karnet na imię =====
select pg_temp.expect_error($q$select admin_sell_pass(jsonb_build_object('offerId', md5('zapiecek:po-relaks-5')::uuid, 'paidWith', 'cash'))$q$, 'karnet jest imienny',
  'karnet bez klienta i imienia odrzucony');
select x->>'id' as pj from (select admin_sell_pass(jsonb_build_object('offerId', :'po_relaks', 'holderName', 'Pan Jan', 'holderPhone', '601 111 222', 'paidWith', 'cash')) x) t \gset
select pg_temp.check((select (x->>'left')::int = 4 from admin_use_pass(:'pj', 1, 'masaż u Ani') x), 'recepcja: odbite 1 wejście (zostały 4)');
select pg_temp.expect_error(format('select admin_use_pass(%L, 5)', :'pj'), 'zostały 4 wejścia', 'więcej niż zostało — odrzucone');
select pg_temp.check((select x->>'state' = 'used' and (x->>'left')::int = 0 from admin_use_pass(:'pj', 4) x), 'reszta odbita: karnet wykorzystany');
select pg_temp.check((select x->>'state' = 'active' and (x->>'left')::int = 4
  from admin_undo_pass_use((select max(id) from pass_uses where pass_id = :'pj')) x), 'pomyłka cofnięta: znowu 4 wejścia');
select pg_temp.check((select (x->>'left')::int = 1 from admin_use_pass(:'pm', 3) x), 'Ala w recepcji: zostało 1 wejście');
select pg_temp.check((select title = 'Zostało ostatnie wejście 🙂' and status = 'queued' from t_msgs() where dedupe_key = 'pl1:' || :'pm'), 'Ala: „zostało ostatnie wejście”');
select admin_use_pass(:'pm', 1) is not null as _ \gset
select pg_temp.check((select title like 'Karnet wykorzystany%' from t_msgs() where dedupe_key = 'pl0:' || :'pm'), 'Ala: „karnet wykorzystany” (zachęta do kolejnego)');

-- ===== Ważność, przypomnienia =====
reset role;
select pg_temp.clock((:'today'::date + interval '3 months')::date - 14, '10:00');
select pg_temp.check(pass_run_reminders() >= 1, '2 tygodnie przed końcem: przypomnienie');
select pg_temp.check((select title = 'Na karnecie czeka 5 wejść 🎟️' and body like 'Karnet 5 wieczorów w saunie: zostało 5 wejść, ważny do %' from t_msgs() where dedupe_key = 'px14:' || :'p1'),
  '„Na karnecie czeka 5 wejść”');
select pg_temp.check(pass_run_reminders() = 0, 'drugi raz — nic nowego');
select pg_temp.clock((:'today'::date + interval '3 months')::date - 1, '10:00');
select pg_temp.check((push_tick()->>'passes')::int >= 1 and (select title = 'Karnet traci ważność jutro ⏳' from t_msgs() where dedupe_key = 'px3:' || :'p1'),
  'dzień przed końcem: „Karnet traci ważność jutro”');
select admin_set_push_automation('pass_expiry', false);
select pg_temp.check(not (admin_push_overview()->'automations'->'pass_expiry'->>'enabled')::boolean, 'automat karnetów w panelu, wyłączony');
select pg_temp.clock((:'today'::date + interval '6 months')::date - 14, '10:00');
select pg_temp.check(pass_run_reminders() = 0, 'wyłączony automat nic nie wysyła');
select admin_set_push_automation('pass_expiry', true);
select pg_temp.clock((:'today'::date + interval '3 months')::date + 1, '10:00');
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.check((select x->>'state' = 'expired' from admin_pass(:'p1') x), 'po terminie: wygasł');
select pg_temp.expect_error(format('select admin_use_pass(%L)', :'p1'), 'był ważny do', 'wygasłego nie odbijesz');
select pg_temp.check((select x->>'state' = 'active' from admin_extend_pass(:'p1', (:'today'::date + interval '4 months')::date) x), 'przedłużony o miesiąc');
select pg_temp.check((select (x->>'left')::int = 4 from admin_use_pass(:'p1') x), 'po przedłużeniu działa');
select set_config('push.test_now', '', false);

-- ===== Lista, szukanie, podsumowanie, anulowanie =====
select pg_temp.check((select count(*) >= 3 and bool_and(x->>'state' = 'active') from jsonb_array_elements(admin_passes('active')) x), 'filtr „aktywne”');
select pg_temp.check((select bool_and(x->>'holderName' = 'Pan Jan') from jsonb_array_elements(admin_passes('all', '111 222')) x), 'szukanie po telefonie (karnet na imię)');
select pg_temp.check((select count(*) >= 3 from jsonb_array_elements(admin_passes('all', 'ala@')) x), 'szukanie po e-mailu klienta');
select pg_temp.check((select (x->>'pending')::int = 1 and (x->>'soldMonth')::int = 4 and (x->>'usedMonth')::int = 7 from admin_pass_overview() x), 'podsumowanie: 1 do opłacenia, 4 sprzedane, 7 wejść wykorzystanych');
select x->>'id' as ppend from jsonb_array_elements(admin_passes('pending')) x limit 1 \gset
select pg_temp.check((select x->>'state' = 'cancelled' from admin_cancel_pass(:'ppend', 'Brak wpłaty') x)
  and exists (select 1 from t_msgs() where dedupe_key = 'pcan:' || :'ppend'), 'anulowane zamówienie — klient dostaje informację');
select pg_temp.expect_error(format('select admin_cancel_pass(%L)', :'ppend'), 'nie da się anulować', 'drugi raz nie anulujesz');
select pg_temp.check((select x->>'holderName' = 'Jan Kowalski' from admin_update_pass(:'pj', '{"holderName": "Jan Kowalski"}') x), 'poprawka imienia');
select pg_temp.expect_error(format('select admin_update_pass(%L, %L)', :'pj', '{"entries_total": 50}'), 'nie można zmienić', 'liczby wejść nie da się „poprawić”');

-- ===== Dostęp do tabel (RLS) =====
set test.uid = :'C';
select pg_temp.check((select count(*) from passes) = 0 and (select count(*) from pass_uses) = 0 and jsonb_array_length(app_my_passes()) = 0, 'Celina nie widzi cudzych karnetów');
set test.uid = :'A';
select pg_temp.check((select count(*) from passes) = 0 and jsonb_array_length(app_my_passes()) >= 4, 'Ala widzi swoje karnety w aplikacji (tabela tylko przez funkcje)');
select pg_temp.expect_error('update passes set entries_total = 50', 'permission denied', 'klient nie dopisze sobie wejść');
select pg_temp.expect_error(format('insert into pass_uses (pass_id, entries) values (%L, -5)', :'p1'), 'permission denied', 'klient nie zmieni licznika wejść');

-- ===== Usunięcie konta =====
select order_pass(jsonb_build_object('offerId', :'o_sauna')) is not null as _ \gset
select delete_my_account();
reset role;
select pg_temp.check((select count(*) = 0 from t_passes() where client_id = :'A'), 'po usunięciu konta: karnety bez powiązania z Alą');
select pg_temp.check((select count(*) = 1 from t_passes() where cancel_reason = 'Konto usunięte'), 'nieopłacone zamówienie anulowane');
