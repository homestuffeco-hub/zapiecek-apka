-- Testy migracji 0088: odwołanie najpóźniej 3 h przed masażem i wydarzeniem, późne odwołania w historii klienta, wiadomości
-- o odwołanym i przeniesionym wydarzeniu, długość imienia, przypomnienia nocą. Bez 0088 pada większość linii.
-- Terminy „za 2 godziny” liczą się od teraz, a noc udaje zegar push.test_now, więc wynik nie zależy od godziny uruchomienia.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{"full_name": "Paweł Właściciel"}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Kot"}'),
  ('00000000-0000-0000-0000-00000000c003', 'ewa@example.com', now(), '{"full_name": "Ewa Lis"}'),
  ('00000000-0000-0000-0000-00000000c004', 'jan@example.com', now(), '{"full_name": "Jan Zych"}'),
  ('00000000-0000-0000-0000-00000000c005', 'iza@example.com', now(), '{"full_name": "Iza Bąk"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set OLA '00000000-0000-0000-0000-00000000c002'
\set EWA '00000000-0000-0000-0000-00000000c003'
\set JAN '00000000-0000-0000-0000-00000000c004'
\set IZA '00000000-0000-0000-0000-00000000c005'
insert into push_tokens (token, user_id, platform) values
  ('ExponentPushToken[ala]', :'ALA', 'android'), ('ExponentPushToken[ewa]', :'EWA', 'android'), ('ExponentPushToken[wlasciciel]', :'OWNER', 'android');
select (now() at time zone 'Europe/Warsaw')::date as today \gset
select (:'today'::date + 2)::text as d2, (:'today'::date + 10)::text as d10, (:'today'::date + 11)::text as d11, (:'today'::date + 12)::text as d12,
       (:'today'::date + 20)::text as d20, (:'today'::date + 21)::text as d21, (:'today'::date + 22)::text as d22, (:'today'::date + 23)::text as d23 \gset
select md5('zapiecek:t-ania')::uuid as tania, md5('zapiecek:g1')::uuid as g1, md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60,
       md5('zapiecek:e-ceremonia')::uuid as cer \gset
delete from availability_rules where provider_id = :'tania';
insert into provider_shifts (provider_id, during) select :'tania', tstzrange(pg_temp.at(d, '08:00'), pg_temp.at(d, '22:00'), '[)') from unnest(array[:'d2'::date, :'d11'::date]) d;

-- rezerwacje wpisane wprost (godziny względem teraz, bez grafiku); każdy masaż ma własny gabinet i osobę, więc nic się nie nakłada
create function public.t_massage(p_client uuid, p_start timestamptz) returns uuid language plpgsql security definer set search_path = public as $$
declare b uuid; r uuid; p uuid;
begin
  insert into resources (location_id, kind, name) values (current_location(), 'massage_room', 'Gabinet ' || gen_random_uuid()) returning id into r;
  insert into providers (location_id, display_name) values (current_location(), 'Basia') returning id into p;
  insert into bookings (location_id, client_id, status) values (current_location(), p_client, 'confirmed') returning id into b;
  insert into booking_items (booking_id, service_id, variant_id, unit_price) values (b, md5('zapiecek:s-relaks')::uuid, md5('zapiecek:v-relaks-60')::uuid, 170);
  insert into resource_reservations (booking_id, resource_id, provider_id, during) values (b, r, p, tstzrange(p_start, p_start + interval '1 hour', '[)'));
  return b;
end $$;
create function public.t_session(p_kind text, p_title text, p_start timestamptz, p_end timestamptz, p_day date default null) returns uuid language sql security definer set search_path = public as $$
  insert into sessions (service_id, resource_id, title, starts_at, ends_at, capacity, price, kind, evening_date)
    select case p_kind when 'event' then md5('zapiecek:e-ceremonia')::uuid else md5('zapiecek:s-sauna-wieczor')::uuid end, c.zone_id, p_title, p_start, p_end, 20, 60, p_kind, p_day
    from sauna_config() c returning id $$;
create function public.t_ticket(p_client uuid, p_session uuid, p_seats int default 1) returns uuid language plpgsql security definer set search_path = public as $$
declare b uuid;
begin
  insert into bookings (location_id, client_id, status) values (current_location(), p_client, 'confirmed') returning id into b;
  insert into booking_items (booking_id, service_id, session_id, seats, unit_price) select b, s.service_id, s.id, p_seats, 60 from sessions s where s.id = p_session;
  return b;
end $$;
-- wieczór w saunie o godzinach względem teraz: bilet na daleki, wolny dzień, potem przesunięte godziny
-- (na dzień z wydarzeniem baza nie przyjmuje rezerwacji wieczoru, a wydarzenia z tego testu też są „za chwilę”)
create function public.t_evening(p_client uuid, p_start timestamptz, p_end timestamptz, p_day date) returns uuid language plpgsql security definer set search_path = public as $$
declare v_s uuid := t_session('sauna_evening', null, (p_day + time '17:00') at time zone 'Europe/Warsaw', (p_day + time '23:00') at time zone 'Europe/Warsaw', p_day); b uuid;
begin
  b := t_ticket(p_client, v_s);
  update sessions set starts_at = p_start, ends_at = p_end where id = v_s;
  return b;
end $$;
-- p_main i p_other stają się jednym pakietem
create function public.t_pair(p_main uuid, p_other uuid) returns void language sql security definer set search_path = public as
  $$ update bookings set promotion_group = p_main, promotion_main = (id = p_main) where id in (p_main, p_other) $$;
-- wieczór tej rezerwacji zaczął się godzinę temu
create function public.t_running(p_booking uuid) returns void language sql security definer set search_path = public as
  $$ update sessions set starts_at = now() - interval '1 hour', ends_at = now() + interval '4 hours' where id = (select session_id from booking_items where booking_id = p_booking) $$;
create function public.t_status(p_booking uuid) returns text language sql security definer set search_path = public as $$ select status::text from bookings where id = p_booking $$;
create function public.t_name(p_booking uuid) returns text language sql security definer set search_path = public as $$ select coalesce(booked_for_name, '(pusto)') from bookings where id = p_booking $$;
create function public.t_paid(p_booking uuid) returns boolean language sql security definer set search_path = public as
  $$ select booking_pass(p_booking) is not null or booking_voucher(p_booking) is not null or booking_dukaty(p_booking) is not null $$;
create function public.t_msgs() returns setof push_messages language sql security definer set search_path = public as 'select * from push_messages';
create function public.t_count(p_user uuid, p_title text) returns int language sql security definer set search_path = public as
  $$ select count(*)::int from push_messages where user_id = p_user and title = p_title $$;
create function public.t_last(p_user uuid, p_title text) returns text language sql security definer set search_path = public as
  $$ select body from push_messages where user_id = p_user and title = p_title order by id desc limit 1 $$;
create function public.t_auto() returns jsonb language sql security definer set search_path = public as $$ select push_run_automations() $$;
create function public.t_batch() returns bigint language sql security definer set search_path = public as $$ select count(*) from push_take_batch(1000) $$;
create function public.t_seen(p_ids text) returns void language sql security definer set search_path = public as $$ update push_messages set status = p_ids where status in ('queued', 'sending') $$;
create function public.t_late(p_booking uuid) returns boolean language sql security definer set search_path = public as $$ select late_cancel from bookings where id = p_booking $$;
create function public.t_left(p_voucher uuid) returns numeric language sql security definer set search_path = public as $$ select balance from vouchers where id = p_voucher $$;
create function public.t_phone(p_user uuid, p_phone text) returns void language sql security definer set search_path = public as $$ update profiles set phone = p_phone where id = p_user $$;
create function public.t_red() returns setof voucher_redemptions language sql security definer set search_path = public as 'select * from voucher_redemptions';
create function public.t_use_pass(p_pass uuid, p_booking uuid) returns void language sql security definer set search_path = public as $$ insert into pass_uses (pass_id, booking_id, entries) values (p_pass, p_booking, 1) $$;
create function public.t_moved_ago(p_session uuid, p_ago interval) returns void language sql security definer set search_path = public as $$ update sessions set moved_at = now() - p_ago where id = p_session $$;
create function public.t_older(p_booking uuid, p_ago interval) returns void language sql security definer set search_path = public as $$ update bookings set created_at = now() - p_ago where id = p_booking $$;
create function public.t_try(p_sql text) returns text language plpgsql as $f$ begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $f$;
create function public.t_when(p timestamptz) returns text language sql security definer set search_path = public as $$ select time_text_vars(p, true)->>'kiedy' $$;

\c - tester
\ir _helpers.sql
create function pg_temp.clock(p_date date, p_time time) returns void language sql as $$
  select set_config('push.test_now', ((p_date + p_time) at time zone 'Europe/Warsaw')::text, false) $$;
create function pg_temp.cancel(p uuid) returns text language sql as $$ select public.t_try(format('select cancel_booking(%L)', p)) $$;
create function pg_temp.hist(p_client uuid, p_booking uuid) returns jsonb language sql as $$
  select x from jsonb_array_elements(admin_client_flags(p_client)->'bookings') x where x->>'id' = p_booking::text $$;
set role authenticated;
set test.uid = :'OWNER';

-- ===== 1. Zasady domyślne: 3 godziny, pilnowane =====
select pg_temp.check(admin_save_sauna_settings('{"price": 60}') is not null, 'cena wieczoru 60 zł');
select t_massage(:'ALA', now() + interval '2 hours') as mlate \gset
select t_massage(:'ALA', now() + interval '4 hours') as mok \gset
set test.uid = :'ALA';
select pg_temp.expect_error(format('select cancel_booking(%L)', :'mlate'), 'do 3 h przed wizytą', 'masaż za 2 h: klientka nie odwoła');
select pg_temp.check(pg_temp.cancel(:'mlate') like '%zadzwoń do nas%' and pg_temp.cancel(:'mlate') !~* 'bezpłatn|zwrot|wróci', 'komunikat mówi, żeby zadzwonić, i niczego nie obiecuje');
select pg_temp.check(t_status(:'mlate') = 'confirmed', 'masaż za 2 h zostaje');
select pg_temp.check(pg_temp.cancel(:'mok') = 'ok', 'masaż za 4 h: odwołanie przechodzi');
select pg_temp.check(t_status(:'mok') = 'cancelled', 'masaż za 4 h jest odwołany');
-- wydarzenie: to samo okno
select t_session('event', 'Noc za chwilę', now() + interval '2 hours', now() + interval '6 hours') as evlate \gset
select t_session('event', 'Noc później', now() + interval '4 hours', now() + interval '8 hours') as evok \gset
select t_ticket(:'ALA', :'evlate') as tlate \gset
select t_ticket(:'ALA', :'evok') as tok \gset
select pg_temp.expect_error(format('select cancel_booking(%L)', :'tlate'), 'do 3 h przed wydarzeniem', 'wydarzenie za 2 h: klientka nie odwoła biletu');
select pg_temp.check(t_status(:'tlate') = 'confirmed', 'bilet za 2 h zostaje');
select pg_temp.check(pg_temp.cancel(:'tok') = 'ok', 'wydarzenie za 4 h: odwołanie przechodzi');
-- sam wieczór w saunie: bez okna, także nieopłacony w trakcie
select t_evening(:'ALA', now() + interval '1 hour', now() + interval '6 hours', :'today'::date + 300) as wsoon \gset
select t_evening(:'ALA', now() - interval '1 hour', now() + interval '4 hours', :'today'::date + 301) as wrun \gset
select pg_temp.check(pg_temp.cancel(:'wsoon') = 'ok', 'wieczór w saunie za godzinę: bez okna');
select pg_temp.check(pg_temp.cancel(:'wrun') = 'ok', 'nieopłacony wieczór w trakcie: odwołanie zwalnia miejsce jak dotąd');

-- ===== Opłacony wieczór w trakcie: wejście, bon i dukaty nie wracają =====
set test.uid = :'OWNER';
select admin_sell_pass(jsonb_build_object('offerId', admin_save_pass_offer(jsonb_build_object('title', 'K5', 'serviceId', md5('zapiecek:s-sauna-wieczor')::uuid, 'entries', 5, 'price', 250)),
  'clientId', :'ALA', 'paidWith', 'cash'))->>'id' as pass \gset
select x->>'id' as vid, x->>'code' as vcode from (select admin_sell_voucher('{"value": 100, "paidWith": "cash"}') x) t \gset
select admin_adjust_dukaty(:'ALA', 450, 'Test') is not null as x \gset
set test.uid = :'ALA';
select claim_voucher(:'vcode') is not null as x \gset
select book_sauna_evening(:'d20', 1, null, :'pass') as wpass \gset
select book_sauna_evening(:'d21', 1) as wbon \gset
select pay_booking_with_voucher(:'wbon', :'vid') is not null as x \gset
select book_sauna_evening(:'d22', 1) as wduk \gset
select pay_booking_with_dukaty(:'wduk', 100) is not null as x \gset
select t_running(b) from unnest(array[:'wpass', :'wbon', :'wduk']::uuid[]) b;
select pg_temp.expect_error(format('select cancel_booking(%L)', :'wpass'), 'już się zaczął', 'trwający wieczór z karnetu: klientka nie odwoła');
select pg_temp.expect_error(format('select cancel_booking(%L)', :'wbon'), 'już się zaczął', 'trwający wieczór z bonu: klientka nie odwoła');
select pg_temp.expect_error(format('select cancel_booking(%L)', :'wduk'), 'już się zaczął', 'trwający wieczór z dukatów: klientka nie odwoła');
select pg_temp.check((select bool_and(t_status(b) = 'confirmed' and t_paid(b)) from unnest(array[:'wpass', :'wbon', :'wduk']::uuid[]) b), 'karnet, bon i dukaty zostają zużyte');

-- ===== Bon i dukaty: po terminie odwołania nie da się ich też zdjąć z wizyty =====
set test.uid = :'OWNER';
select x->>'id' as uvid, x->>'code' as uvcode from (select admin_sell_voucher('{"value": 1000, "paidWith": "cash"}') x) t \gset
select t_massage(:'ALA', now() + interval '2 hours') as ulate \gset
select t_massage(:'ALA', now() + interval '4 hours') as uok \gset
select t_massage(:'ALA', now() + interval '50 hours') as upm \gset
select t_pair(:'upm', t_ticket(:'ALA', t_session('event', 'Noc z bonem', now() + interval '2 hours', now() + interval '6 hours')));
set test.uid = :'ALA';
select claim_voucher(:'uvcode') is not null as x \gset
select pay_booking_with_voucher(b, :'uvid') is not null as x from unnest(array[:'ulate', :'uok', :'upm']::uuid[]) b;
select pay_booking_with_dukaty(:'tlate', 100) is not null as x \gset
select pg_temp.expect_error(format('select unpay_booking_voucher(%L)', :'ulate'), 'do 3 h przed wizytą', 'masaż za 2 h: bonu klientka już nie zdejmie');
select pg_temp.expect_error(format('select unpay_booking_dukaty(%L)', :'tlate'), 'do 3 h przed wizytą', 'wydarzenie za 2 h: dukatów też nie');
select pg_temp.expect_error(format('select unpay_booking_voucher(%L)', :'upm'), 'do 3 h przed wizytą', 'pakiet: liczy się wcześniejsza część, tak jak przy odwołaniu');
select pg_temp.check((select bool_and(t_paid(b)) from unnest(array[:'ulate', :'tlate', :'upm']::uuid[]) b), 'po odmowach bon i dukaty zostają zużyte');
select pg_temp.check(public.t_try(format('select unpay_booking_voucher(%L)', :'uok')) = 'ok', 'masaż za 4 h: bon da się jeszcze zdjąć');
select pg_temp.check(not t_paid(:'uok') and t_status(:'uok') = 'confirmed', 'wizyta zostaje, bon wrócił');

-- ===== Rozliczona rezerwacja =====
select book_sauna_evening(:'d23', 1) as wset \gset
set test.uid = :'OWNER';
select admin_settle_booking(:'wset', 60, 'cash') is not null as x \gset
set test.uid = :'ALA';
select pg_temp.expect_error(format('select cancel_booking(%L)', :'wset'), 'już rozliczona', 'rozliczonej wizyty klientka nie odwoła');
set test.uid = :'OWNER';
select pg_temp.check(pg_temp.cancel(:'wset') = 'ok', 'właściciel odwoła także rozliczoną');

-- ===== Pakiety =====
select t_massage(:'OLA', now() + interval '2 hours') as p1m \gset
select t_evening(:'OLA', now() + interval '30 hours', now() + interval '36 hours', :'today'::date + 302) as p1w \gset
select t_pair(:'p1m', :'p1w');
select t_massage(:'OLA', now() + interval '40 hours') as p2m \gset
select t_evening(:'OLA', now() + interval '46 hours', now() + interval '52 hours', :'today'::date + 303) as p2w \gset
select t_pair(:'p2m', :'p2w');
select admin_settle_booking(:'p2m', 170, 'cash') is not null as x \gset
select t_massage(:'OLA', now() + interval '3 hours 30 minutes') as p3m \gset
select t_evening(:'OLA', now() - interval '1 hour', now() + interval '5 hours', :'today'::date + 304) as p3w \gset
select t_pair(:'p3m', :'p3w');
select t_massage(:'OLA', now() + interval '50 hours') as p4m \gset
select t_ticket(:'OLA', t_session('event', 'Noc z masażem', now() + interval '2 hours', now() + interval '6 hours')) as p4e \gset
select t_pair(:'p4m', :'p4e');
set test.uid = :'OLA';
select pg_temp.expect_error(format('select cancel_booking(%L)', :'p1w'), 'do 3 h przed masażem', 'pakiet: okno liczy się od masażu, także od strony sauny');
select pg_temp.expect_error(format('select cancel_booking(%L)', :'p2w'), 'Część tego pakietu jest już rozliczona', 'rozliczony masaż: sauny z pakietu klientka nie odwoła');
select pg_temp.expect_error(format('select cancel_booking(%L)', :'p3w'), 'już się zaczął', 'trwający wieczór z pakietu: klientka nie odwoła');
select pg_temp.expect_error(format('select cancel_booking(%L)', :'p3m'), 'Część tego pakietu już się odbyła', 'masażu po rozpoczętym wieczorze też nie');
select pg_temp.expect_error(format('select cancel_booking(%L)', :'p4e'), 'do 3 h przed wydarzeniem', 'wydarzenie za 2 h z masażem pojutrze: bilet zostaje');
select pg_temp.expect_error(format('select cancel_booking(%L)', :'p4m'), 'To pakiet z wydarzeniem', 'od strony masażu tak samo');
select pg_temp.check((select bool_and(t_status(b) = 'confirmed') from unnest(array[:'p1m', :'p1w', :'p2m', :'p2w', :'p3m', :'p3w', :'p4m', :'p4e']::uuid[]) b), 'po odmowach wszystkie części pakietów zostają');
-- wieczór z pakietu trwa, masaż dopiero za 5 h: bonu z masażu też już nie zdejmie
set test.uid = :'OWNER';
select x->>'id' as pvid, x->>'code' as pvcode from (select admin_sell_voucher('{"value": 1000, "paidWith": "cash"}') x) t \gset
select t_massage(:'OLA', now() + interval '5 hours') as p5m \gset
select t_evening(:'OLA', now() + interval '30 hours', now() + interval '36 hours', :'today'::date + 306) as p5w \gset
select t_pair(:'p5m', :'p5w');
set test.uid = :'OLA';
select claim_voucher(:'pvcode') is not null as x \gset
select pay_booking_with_voucher(:'p5m', :'pvid') is not null as x \gset
select t_running(:'p5w');
select pg_temp.expect_error(format('select unpay_booking_voucher(%L)', :'p5m'), 'Część tego pakietu już się zaczęła', 'wieczór z pakietu trwa: bonu z masażu klientka nie zdejmie');
select pg_temp.check(t_paid(:'p5m'), 'bon zostaje zużyty');

-- ===== Zapisane ustawienie właściciela wygrywa z domyślnym =====
set test.uid = :'OWNER';
select pg_temp.check(admin_save_massage_rules('{"cancelHours": 24}') @> '{"cancelHours": 24, "cancelEnforce": true}', 'właściciel ustawia 24 h');
select t_massage(:'EWA', now() + interval '20 hours') as e20 \gset
set test.uid = :'EWA';
select pg_temp.expect_error(format('select cancel_booking(%L)', :'e20'), 'do 24 h przed wizytą', 'działa liczba właściciela');
set test.uid = :'OWNER';
select pg_temp.check(admin_save_massage_rules('{"cancelHours": null}')->'cancelHours' = 'null', 'puste godziny zostają puste');
select t_massage(:'EWA', now() + interval '1 hour') as e1 \gset
set test.uid = :'EWA';
select pg_temp.check(pg_temp.cancel(:'e1') = 'ok', 'puste godziny: bez okna');
set test.uid = :'ALA';
select pg_temp.check(public.t_try(format('select unpay_booking_voucher(%L)', :'ulate')) = 'ok', 'puste godziny: bon da się zdjąć aż do rozpoczęcia');
set test.uid = :'EWA';
set test.uid = :'OWNER';
select pg_temp.check(admin_save_massage_rules('{"cancelHours": 3, "cancelEnforce": false}') @> '{"cancelHours": 3, "cancelEnforce": false}', 'właściciel wyłącza pilnowanie');
select t_massage(:'EWA', now() + interval '1 hour') as e2 \gset
set test.uid = :'EWA';
select pg_temp.check(pg_temp.cancel(:'e2') = 'ok', 'wyłączony przełącznik: odwołanie przechodzi');
select pg_temp.expect_error(format('select cancel_booking(%L)', :'wpass'), 'Nie ma takiej rezerwacji', 'cudzej rezerwacji nadal nie odwoła');
set test.uid = :'ALA';
select pg_temp.expect_error(format('select cancel_booking(%L)', :'wpass'), 'już się zaczął', 'wejście z karnetu w trakcie: odmowa bez względu na ustawienia');
set test.uid = :'OWNER';
select admin_save_massage_rules('{"cancelEnforce": true}') is not null as x \gset
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'mlate', '{"providerId": ""}'), 'Wybierz masażystę', 'wizycie klienta nie da się zabrać osoby (nie miałaby początku)');
select t_massage(null, now() + interval '5 hours') as mguest \gset
select pg_temp.check(t_try(format('select admin_edit_booking(%L, %L)', :'mguest', '{"providerId": ""}')) = 'ok', 'wizyta bez konta: jak dotąd');

-- ===== Historia klienta: późne odwołania =====
select t_massage(:'JAN', now() + interval '4 hours') as j1 \gset
select t_massage(:'JAN', now() + interval '2 hours') as j2 \gset
select t_session('event', 'Odwołana noc', now() + interval '2 hours', now() + interval '6 hours') as jev \gset
select t_ticket(:'JAN', :'jev') as j3 \gset
select t_massage(:'JAN', now() + interval '2 hours') as j4m \gset
select t_evening(:'JAN', now() + interval '2 hours', now() + interval '8 hours', :'today'::date + 305) as j4w \gset
select t_pair(:'j4m', :'j4w');
select t_session('event', 'Odwołana noc z masażem', now() + interval '2 hours', now() + interval '6 hours') as jev2 \gset
select t_massage(:'JAN', now() + interval '1 hour') as j5m \gset
select t_ticket(:'JAN', :'jev2') as j5e \gset
select t_pair(:'j5m', :'j5e');
select t_massage(:'JAN', now() + interval '3 days') as j6 \gset
select t_massage(:'JAN', now() + interval '2 hours') as j7 \gset
select t_massage(:'JAN', now() + interval '5 hours') as j8 \gset
select t_evening(:'JAN', now() + interval '1 hour', now() + interval '6 hours', :'today'::date + 307) as j9 \gset
set test.uid = :'JAN';
select cancel_booking(:'j1');
select cancel_booking(:'j9');
select pg_temp.expect_error(format('select cancel_booking(%L, true)', :'j2'), 'do 3 h przed wizytą', 'klient nie ominie okna drugim parametrem');
set test.uid = :'OWNER';
select cancel_booking(:'j2', true);
select cancel_booking(:'j4m', true);
select cancel_booking(:'j7');
select cancel_booking(:'j8', true);
select admin_remove_event(:'jev') is not null as x \gset
select admin_remove_event(:'jev2') is not null as x \gset
select pg_temp.check(visit_cancel_until(:'j6') = (select (x->>'start')::timestamptz - interval '3 hours' from jsonb_array_elements(admin_client_flags(:'JAN')->'bookings') x where x->>'id' = :'j6'), 'Panel: termin odwołania podaje baza');
select pg_temp.check(visit_cancel_until(:'j9') is null, 'Panel: sam wieczór w saunie nie ma terminu');
set test.uid = :'EWA';
select pg_temp.check(visit_cancel_until(:'j6') is null, 'cudzej wizyty nikt tak nie sprawdzi');
set test.uid = :'OWNER';
select admin_client_flags(:'JAN') as fl \gset
select pg_temp.check((select bool_and(t_status(b) = 'cancelled') from unnest(array[:'j1', :'j2', :'j3', :'j4m', :'j4w', :'j5e']::uuid[]) b), 'sześć wizyt Jana odwołanych');
select pg_temp.check(t_status(:'j5m') = 'confirmed', 'masaż z pakietu z odwołanym wydarzeniem zostaje (0095)');
select pg_temp.check(pg_temp.hist(:'JAN', :'j1') @> '{"status": "cancelled", "lateCancel": false}' and pg_temp.hist(:'JAN', :'j1')->>'cancelledAt' is not null, 'odwołanie 4 h przed: na czas, z datą odwołania');
select pg_temp.check(pg_temp.hist(:'JAN', :'j2') @> '{"lateCancel": true}', 'odwołanie 2 h przed na prośbę klienta: późne');
select pg_temp.check(pg_temp.hist(:'JAN', :'j7') @> '{"status": "cancelled", "lateCancel": false}', 'odwołanie 2 h przed z naszej strony: klient nie ma tego w historii jako późne');
select pg_temp.check(pg_temp.hist(:'JAN', :'j8') @> '{"lateCancel": false}', 'klient zadzwonił 5 h przed: na czas');
select pg_temp.check(pg_temp.hist(:'JAN', :'j9') @> '{"lateCancel": false}', 'sam wieczór w saunie nie ma terminu, więc nie ma późnego odwołania');
select pg_temp.check(t_late(:'j4w'), 'druga część pakietu odwołana tak samo');
select pg_temp.check(pg_temp.hist(:'JAN', :'j3') @> '{"lateCancel": false}', 'odwołane całe wydarzenie to nie wina klienta');
select pg_temp.check(pg_temp.hist(:'JAN', :'j5m') @> '{"lateCancel": false}' and pg_temp.hist(:'JAN', :'j5e') @> '{"lateCancel": false}', 'pakiet z odwołanym wydarzeniem też nie');
select pg_temp.check(pg_temp.hist(:'JAN', :'j6') @> '{"status": "confirmed", "lateCancel": false, "cancelledAt": null}', 'zaplanowana wizyta: bez daty odwołania');
select pg_temp.check(:'fl'::jsonb->'lateCancels' = '2', 'karta: 2 późne odwołania (pakiet liczy się raz)');
select pg_temp.check(:'fl'::jsonb ?& array['clientId', 'note', 'labels', 'blocked', 'blockReason', 'blockedAt', 'blockedAuto', 'noShows', 'noShowResetAt', 'bookings', 'settings']
  and (:'fl'::jsonb->'bookings'->0) ?& array['id', 'kind', 'title', 'start', 'status', 'settled', 'price'], 'dawne klucze zostają');
select pg_temp.check(:'fl'::jsonb @> '{"blocked": false, "noShows": 0}', 'późne odwołania niczego nie blokują');
select admin_save_massage_rules('{"cancelHours": null}') is not null as x \gset
select pg_temp.check(admin_client_flags(:'JAN')->'lateCancels' = '2', 'zmiana zasad nie przepisuje historii');
select admin_save_massage_rules('{"cancelHours": 3}') is not null as x \gset

-- ===== Klient rezygnuje na ostatnią chwilę przez telefon: bon i karnet zostają zużyte, dukaty wracają =====
select admin_adjust_dukaty(:'JAN', 300, 'Test') is not null as x \gset
select x->>'id' as kvid, x->>'code' as kvcode from (select admin_sell_voucher('{"value": 1000, "paidWith": "cash"}') x) t \gset
select admin_sell_pass(jsonb_build_object('offerId', admin_save_pass_offer(jsonb_build_object('title', 'M5', 'serviceId', :'relaks', 'variantId', :'v60', 'entries', 5, 'price', 800)),
  'clientId', :'JAN', 'paidWith', 'cash'))->>'id' as kpass \gset
select t_massage(:'JAN', now() + interval '2 hours') as k1 \gset
select t_massage(:'JAN', now() + interval '2 hours') as k2 \gset
select t_massage(:'JAN', now() + interval '2 hours') as k3 \gset
select t_massage(:'JAN', now() + interval '2 hours') as k4 \gset
select t_ticket(:'JAN', t_session('event', 'Noc z dukatami', now() + interval '2 hours', now() + interval '6 hours'), 2) as k5 \gset
select t_use_pass(:'kpass', b) from unnest(array[:'k3']::uuid[]) b;
set test.uid = :'JAN';
select (app_my_wallet()->>'balance')::int as kbal \gset
select claim_voucher(:'kvcode') is not null as x \gset
select pay_booking_with_voucher(b, :'kvid') is not null as x from unnest(array[:'k1', :'k2', :'k4']::uuid[]) b;
select pay_booking_with_dukaty(:'k5', 100) is not null as x \gset
select pg_temp.check((app_my_wallet()->>'balance')::int = :kbal - 100, 'na początku: 100 dukatów poszło na bilet');
set test.uid = :'OWNER';
select pg_temp.check(t_left(:'kvid') = 490, 'na początku: bon zapłacił za trzy wizyty');
select therapist_cancel_visit(:'k1', null, true, true);
select pg_temp.check(t_status(:'k1') = 'cancelled' and t_late(:'k1') and t_paid(:'k1') and t_left(:'kvid') = 490, 'klient zrezygnował 2 h przed: termin wolny, płatność bonem nie wraca');
select pg_temp.check(t_last(:'JAN', 'Wizyta odwołana') like '%płatność bonem nie wraca%Zadzwoń do nas%', 'klient czyta, że bon nie wraca i co zrobić przy ważnym powodzie');
select therapist_cancel_visit(:'k2', null, true);
select pg_temp.check(t_status(:'k2') = 'cancelled' and not t_late(:'k2') and not t_paid(:'k2') and t_left(:'kvid') = 660, 'my odwołujemy (także ze starej aplikacji): bon wraca');
select pg_temp.check(t_last(:'JAN', 'Wizyta odwołana') !~ 'nie wraca', 'wiadomość nic wtedy nie mówi o bonie');
select cancel_booking(:'k3', true);
select pg_temp.check(t_paid(:'k3') and t_last(:'JAN', 'Wizyta odwołana') like '%wejście z karnetu nie wraca%', 'wejście z karnetu tak samo');
select cancel_booking(:'k5', true);
select pg_temp.check(t_late(:'k5') and t_last(:'JAN', 'Rezerwacja odwołana') !~ 'nie wraca', 'dukaty: nic nie przepada, więc wiadomość o tym nie mówi');
select admin_save_massage_rules('{"cancelEnforce": false}') is not null as x \gset
select cancel_booking(:'k4', true);
select pg_temp.check(t_late(:'k4') and not t_paid(:'k4') and t_left(:'kvid') = 830, 'właściciel nie pilnuje godzin: późne odwołanie w historii, ale bon wraca');
select admin_save_massage_rules('{"cancelEnforce": true}') is not null as x \gset
set test.uid = :'JAN';
select pg_temp.check((app_my_wallet()->>'balance')::int = :kbal, 'dukaty wracają także przy późnym odwołaniu');
set test.uid = :'OWNER';
select pg_temp.check((select bool_and((r->>'bookingCancelled')::boolean is not distinct from case when r->>'bookingId' = :'k1' then true end and r ? 'bookingId') and count(*) filter (where r->>'bookingId' = :'k1') = 1
  from jsonb_array_elements(admin_voucher(:'kvid')->'redemptions') r where not (r->>'undone')::boolean), 'historia bonu mówi, że wizyta z tą płatnością jest odwołana');
select pg_temp.check(admin_pass(:'kpass')->'uses'->0 @> '{"bookingCancelled": true, "undone": false}' and (admin_pass(:'kpass')->>'left')::int = 4, 'historia karnetu tak samo');
select admin_undo_pass_use((admin_pass(:'kpass')->'uses'->0->>'id')::bigint) is not null as x \gset
select pg_temp.check((admin_pass(:'kpass')->>'left')::int = 5, 'wejście za odwołaną wizytę właściciel może oddać');
select t_massage(:'JAN', now() + interval '20 hours') as k6 \gset
select t_use_pass(:'kpass', :'k6');
select pg_temp.check(not (admin_pass(:'kpass')->'uses'->1 ? 'bookingCancelled'), 'wejście za aktualną wizytę: bez tego znacznika');
select pg_temp.expect_error(format('select admin_undo_pass_use(%s)', admin_pass(:'kpass')->'uses'->1->>'id'), 'odwołaj rezerwację', 'i nie da się go cofnąć osobno');
select cancel_booking(:'k6');
set test.uid = :'JAN';
select pg_temp.check(not (app_my_passes()::text like '%bookingCancelled%') and not (app_my_vouchers()::text like '%bookingCancelled%'), 'klient tego znacznika nie dostaje');
set test.uid = :'OWNER';
-- właściciel oddaje bon później, np. gdy termin zajął ktoś inny
select admin_undo_voucher_redemption((select id from t_red() where booking_id = :'k1' and undone_at is null)) is not null as x \gset
select pg_temp.check(t_left(:'kvid') = 1000, 'zatrzymany bon właściciel może oddać jednym „Cofnij”');

-- ===== 2. Właściciel odwołuje czyjąś wizytę: klient się dowiaduje =====
select t_massage(:'IZA', pg_temp.at(:'d12', '12:00')) as i1 \gset
select t_massage(:'IZA', pg_temp.at(:'d12', '14:00')) as i2m \gset
select t_ticket(:'IZA', t_session('sauna_evening', null, pg_temp.at(:'d12', '17:00'), pg_temp.at(:'d12', '23:00'), :'d12')) as i2w \gset
select t_pair(:'i2m', :'i2w');
select t_ticket(:'IZA', t_session('event', 'Noc zimowa', pg_temp.at(:'d11', '19:00'), pg_temp.at(:'d11', '23:00'))) as i3 \gset
select t_massage(:'IZA', pg_temp.at(:'d12', '9:00')) as i4 \gset
select t_massage(:'OWNER', pg_temp.at(:'d12', '10:00')) as own \gset
select cancel_booking(:'i1');
select pg_temp.check(t_count(:'IZA', 'Wizyta odwołana') = 1, 'odwołany masaż: jedna wiadomość do klientki');
select pg_temp.check(t_last(:'IZA', 'Wizyta odwołana') like '%, ' || to_char(:'d12'::date, 'DD.MM') || ', 12:00, Basia.%' and t_last(:'IZA', 'Wizyta odwołana') !~ 'pakiet', 'wiadomość mówi co, kiedy i u kogo');
select cancel_booking(:'i2m');
select pg_temp.check(t_status(:'i2w') = 'cancelled' and t_count(:'IZA', 'Wizyta odwołana') = 2 and t_count(:'IZA', 'Rezerwacja odwołana') = 0, 'pakiet: jedna wiadomość, nie dwie');
select pg_temp.check(t_last(:'IZA', 'Wizyta odwołana') like '%druga część pakietu: %' || to_char(:'d12'::date, 'DD.MM') || ', 17:00%', 'wiadomość wymienia też drugą część pakietu');
select cancel_booking(:'i3');
select pg_temp.check(t_last(:'IZA', 'Rezerwacja odwołana') like 'Noc zimowa, ' || to_char(:'d11'::date, 'DD.MM') || ', 19:00.%', 'odwołany bilet: wiadomość z nazwą i datą');
select cancel_booking(:'own');
select pg_temp.check(t_count(:'OWNER', 'Wizyta odwołana') = 0, 'właściciel nie pisze sam do siebie');
set test.uid = :'IZA';
select cancel_booking(:'i4');
select pg_temp.check(t_count(:'IZA', 'Wizyta odwołana') = 2 and t_count(:'IZA', 'Rezerwacja odwołana') = 1, 'klientka odwołuje sama: bez wiadomości do siebie');

-- ===== Wydarzenie: kogo zawiadomić, zmiana terminu, odwołanie =====
set test.uid = :'OWNER';
select jsonb_build_object('typeId', :'cer', 'title', 'Noc ognia', 'capacity', 20, 'price', 60) as evb \gset
select admin_save_event(:'evb'::jsonb || jsonb_build_object('start', pg_temp.at(:'d11', '19:00'), 'end', pg_temp.at(:'d11', '23:00'))) as ev \gset
select pg_temp.check(admin_event_contacts(:'ev') = '{"guests": 0, "notified": 0, "toCall": [], "inPackage": 0}', 'nowe wydarzenie: nie ma kogo zawiadamiać');
select t_phone(:'OLA', '500 500 500');
select t_ticket(:'ALA', :'ev', 2) as a1 \gset
select t_ticket(:'ALA', :'ev', 1) as a2 \gset
select t_ticket(:'EWA', :'ev', 1) as a3 \gset
select cancel_booking(:'a3'); -- odwołana wcześniej: nie należy do osób odwołanych razem z wydarzeniem
select t_massage(:'OLA', pg_temp.at(:'d11', '12:00')) as om \gset
select t_ticket(:'OLA', :'ev', 1) as oe \gset
select t_pair(:'om', :'oe');
select admin_add_guest(:'ev', null, 3, 'Adam Telefon', '600 100 200') as g1b \gset
select admin_add_guest(:'ev', null, 1, 'Zofia Bez Numeru') as g2b \gset
select pg_temp.check(admin_event_contacts(:'ev') = '{"guests": 8, "notified": 1, "inPackage": 1, "toCall":
  [{"name": "Adam Telefon", "phone": "600 100 200", "seats": 3}, {"name": "Ola Kot", "phone": "500 500 500", "seats": 1}, {"name": "Zofia Bez Numeru", "phone": null, "seats": 1}]}',
  'kontakty: 8 osób, 1 z powiadomieniami, 1 pakiet, 3 do telefonu (Ola ma konto, ale nie ma powiadomień)');
-- w nocy przed porannym wydarzeniem wiadomość wyszłaby dopiero o 7:00, już po rozpoczęciu
select t_session('event', 'Świt', pg_temp.at(:'d11', '06:30'), pg_temp.at(:'d11', '09:00')) as evdawn \gset
select t_session('event', 'Poranek', pg_temp.at(:'d11', '09:30'), pg_temp.at(:'d11', '10:00')) as evmorn \gset
select t_ticket(:'ALA', :'evdawn') as x \gset
select t_ticket(:'ALA', :'evmorn') as x \gset
select pg_temp.clock(:'d10', '22:30');
select pg_temp.check(admin_event_contacts(:'evdawn') @> '{"notified": 0, "toCall": [{"name": "Ala Nowak"}]}', '22:30, wydarzenie o 6:30: trzeba zadzwonić także do osoby z powiadomieniami');
select pg_temp.check(admin_event_contacts(:'evmorn') @> '{"notified": 1, "toCall": []}', '22:30, wydarzenie o 9:30: wiadomość z 7:00 zdąży');
select pg_temp.clock(:'d10', '21:30');
select pg_temp.check(admin_event_contacts(:'evdawn') @> '{"notified": 1, "toCall": []}', '21:30: wiadomość wyjdzie od razu');
reset push.test_now;
select :'evb'::jsonb || jsonb_build_object('id', :'ev', 'start', pg_temp.at(:'d11', '19:00'), 'end', pg_temp.at(:'d11', '23:00'), 'title', 'Noc ognia i pary') as same \gset
select pg_temp.check(admin_save_event(:'same') = :'ev'::uuid, 'zmiana samej nazwy');
select pg_temp.check(t_count(:'ALA', 'Zmiana terminu') = 0, 'zmiana nazwy: bez wiadomości');
select pg_temp.check(admin_save_event(:'same'::jsonb || jsonb_build_object('start', pg_temp.at(:'d12', '18:00'), 'end', pg_temp.at(:'d12', '22:30'))) = :'ev'::uuid, 'nowy termin: odpowiedź to dalej samo id');
select pg_temp.check(t_count(:'ALA', 'Zmiana terminu') = 1 and t_count(:'OLA', 'Zmiana terminu') = 1, 'nowy termin: jedna wiadomość na osobę, nie na bilet');
select pg_temp.check(t_last(:'ALA', 'Zmiana terminu') like '%Noc ognia i pary%' || t_when(pg_temp.at(:'d12', '18:00')) || '%22:30%', 'wiadomość podaje nową datę i godziny');
select admin_save_event(:'same'::jsonb || jsonb_build_object('start', pg_temp.at(:'d12', '18:00'), 'end', pg_temp.at(:'d12', '23:30'))) is not null as x \gset
select pg_temp.check(t_last(:'ALA', 'Zmiana terminu') like '%23:30%', 'zmiana samego końca też daje wiadomość');
select pg_temp.check((select count(*) from t_msgs() where user_id = :'ALA' and title = 'Zmiana terminu' and status = 'queued') = 1, 'czeka tylko najnowsza zmiana, starsza jest wycofana');
select admin_remove_event(:'ev') as rm \gset
select pg_temp.check(:'rm'::jsonb = '{"deleted": false, "cancelledBookings": 5, "notified": 1, "toCall":
  [{"name": "Adam Telefon", "phone": "600 100 200", "seats": 3}, {"name": "Ola Kot", "phone": "500 500 500", "seats": 1}, {"name": "Zofia Bez Numeru", "phone": null, "seats": 1}]}', 'odwołanie wydarzenia: ile osób wie i do kogo zadzwonić');
select pg_temp.check(t_count(:'ALA', 'Wydarzenie odwołane') = 1 and t_count(:'OLA', 'Wydarzenie odwołane') = 1, 'odwołane wydarzenie: jedna wiadomość na osobę');
select pg_temp.check(t_last(:'ALA', 'Wydarzenie odwołane') like '%Noc ognia i pary%' || t_when(pg_temp.at(:'d12', '18:00')) || '%' and t_last(:'ALA', 'Wydarzenie odwołane') !~ 'asaż', 'wiadomość z nazwą i terminem, bez masażu');
select pg_temp.check(t_last(:'OLA', 'Wydarzenie odwołane') like '%Masaż z tego pakietu (' || t_when(pg_temp.at(:'d11', '12:00')) || ') zostaje%' and t_status(:'om') = 'confirmed', 'bilet z pakietu: wiadomość mówi też o masażu, który zostaje (0095)');
select pg_temp.check(t_count(:'OLA', 'Wizyta odwołana') + t_count(:'OLA', 'Rezerwacja odwołana') = 0, 'drugiej wiadomości o masażu nie ma');
select pg_temp.check((select count(*) from t_msgs() where user_id = :'ALA' and title = 'Wydarzenie odwołane' and status = 'queued') = 1
  and (select count(*) from t_msgs() where user_id = :'ALA' and title = 'Zmiana terminu' and status = 'queued') = 0, 'wiadomość o odwołaniu czeka na wysyłkę, a zmiana terminu już nie');
select admin_remove_event(:'ev') as rm2 \gset
select pg_temp.check(:'rm2'::jsonb = :'rm'::jsonb, 'odwołanie powtórzone po zgubionej odpowiedzi: te same osoby do obdzwonienia');
select pg_temp.check(t_count(:'ALA', 'Wydarzenie odwołane') = 1 and t_count(:'OLA', 'Wydarzenie odwołane') = 1, 'drugie odwołanie nikogo nie powiadamia');
select t_session('event', 'Dawna noc', now() - interval '30 hours', now() - interval '24 hours') as evold \gset
select t_ticket(:'EWA', :'evold') as told \gset
select admin_remove_event(:'evold') as rmo \gset
select pg_temp.check(:'rmo'::jsonb @> '{"cancelledBookings": 1, "notified": 0, "toCall": []}' and t_count(:'EWA', 'Wydarzenie odwołane') = 0, 'minione wydarzenie: nikt nie dostaje wiadomości');
select admin_save_event(:'evb'::jsonb || jsonb_build_object('start', pg_temp.at(:'d11', '19:00'), 'end', pg_temp.at(:'d11', '23:00'))) as evn \gset
select pg_temp.check(admin_remove_event(:'evn') = '{"deleted": true, "cancelledBookings": 0, "notified": 0, "toCall": []}', 'wydarzenie bez biletów znika');
select pg_temp.expect_error(format('select admin_event_contacts(%L)', :'evn'), 'Nie ma takiego wydarzenia', 'kontakty usuniętego wydarzenia: jasny błąd');

-- ===== Wydarzenie przeniesione przez nas: kto kupił wcześniej, ma czas na decyzję =====
select admin_save_event(:'evb'::jsonb || jsonb_build_object('title', 'Przenoszona', 'start', now() + interval '30 hours', 'end', now() + interval '34 hours')) as mev \gset
select t_ticket(:'EWA', :'mev') as mt1 \gset
select t_ticket(:'JAN', :'mev') as mt2 \gset
select t_ticket(:'IZA', :'mev') as mt3 \gset
select t_older(b, interval '10 days') from unnest(array[:'mt1', :'mt2', :'mt3']::uuid[]) b;
select admin_save_event(:'evb'::jsonb || jsonb_build_object('id', :'mev', 'title', 'Przenoszona', 'start', now() + interval '2 hours', 'end', now() + interval '6 hours')) is not null as x \gset
select t_ticket(:'ALA', :'mev') as mt4 \gset
set test.uid = :'EWA';
select pg_temp.check((select (x->>'cancelUntil')::timestamptz > now() + interval '1 hour 50 minutes' from jsonb_array_elements(app_my_bookings()) x where x->>'id' = :'mt1'), 'aplikacja dostaje nowy termin odwołania');
select pg_temp.check(pg_temp.cancel(:'mt1') = 'ok' and not t_late(:'mt1'), 'przeniesione na „za 2 h”: bilet sprzed zmiany da się oddać, bez śladu w historii');
set test.uid = :'ALA';
select pg_temp.expect_error(format('select cancel_booking(%L)', :'mt4'), 'do 3 h przed wydarzeniem', 'kupiony już po zmianie: zwykłe okno');
select t_moved_ago(:'mev', interval '25 hours');
set test.uid = :'IZA';
select pg_temp.expect_error(format('select cancel_booking(%L)', :'mt3'), 'do 3 h przed wydarzeniem', 'zmiana sprzed ponad doby: czas na decyzję minął, zwykłe okno');
set test.uid = :'OWNER';
select cancel_booking(:'mt2', true);
select pg_temp.check(t_late(:'mt2'), 'po tym czasie rezygnacja przez telefon jest późna');

-- ===== 3. Imię: najwyżej 80 znaków =====
set test.uid = :'EWA';
select t_session('event', 'Noc z imionami', pg_temp.at(:'d12', '18:00'), pg_temp.at(:'d12', '23:00')) as evi \gset
select pg_temp.expect_error(format('select book_appointment(%L, %L, %L, %L, %L, %L, %L)', :'relaks', :'g1', :'tania', pg_temp.at(:'d2', '12:00'), '{}', repeat('x', 81), :'v60'), 'najwyżej 80 znaków', 'masaż: imię 81 znaków odrzucone');
select pg_temp.expect_error(format('select book_session(%L, 1, %L)', :'evi', repeat('x', 81)), 'najwyżej 80 znaków', 'bilet: imię 81 znaków odrzucone');
select book_appointment(:'relaks', :'g1', :'tania', pg_temp.at(:'d2', '12:00'), '{}', '   ', :'v60') as n1 \gset
select book_appointment(:'relaks', :'g1', :'tania', pg_temp.at(:'d2', '15:00'), '{}', '  ' || repeat('x', 80) || '  ', :'v60') as n2 \gset
select book_session(:'evi', 1, '  Mama Ewy ') as n3 \gset
select pg_temp.check(t_name(:'n1') = '(pusto)', 'same spacje zapisują się jako puste');
select pg_temp.check(t_name(:'n2') = repeat('x', 80), '80 znaków przechodzi, odstępy z brzegów znikają');
select pg_temp.check(t_name(:'n3') = 'Mama Ewy', 'bilet na czyjeś imię bez zmian');

-- ===== 4. Noc: przypomnienia dopiero w godzinach wysyłki =====
-- zegar automatów stoi na dniu d10 / d11, rezerwacje są na d11 i d12
set test.uid = :'OWNER';
select admin_set_push_automation('booking_confirm', true) is null as x \gset
select t_seen('sent');
select pg_temp.clock(:'d10', '12:00');
select admin_save_event(:'evb'::jsonb || jsonb_build_object('title', 'Mała noc', 'capacity', 1, 'start', pg_temp.at(:'d12', '18:00'), 'end', pg_temp.at(:'d12', '23:00'))) as nev \gset
set test.uid = :'ALA';
select book_session(:'nev', 1) as nb \gset
set test.uid = :'EWA';
select join_waitlist(:'nev', 1) is null as x \gset
select t_massage(:'EWA', pg_temp.at(:'d11', '10:00')) as nm \gset
select t_massage(:'EWA', pg_temp.at(:'d11', '08:30')) as nr \gset
select pg_temp.check(t_last(:'OWNER', 'Nowa wizyta 💆') like '%jutro o 08:30%', 'w dzień obsługa czyta „jutro”');
set test.uid = :'ALA';
select cancel_booking(:'nb');
select pg_temp.clock(:'d10', '22:30');
select t_auto() is not null as x \gset
select pg_temp.check(not exists (select 1 from t_msgs() where dedupe_key in ('r24:' || :'nm', 'r24:' || :'nr')), '22:30: przypomnienia dzień przed jeszcze nie powstają');
select pg_temp.check(t_count(:'EWA', 'Zwolniło się miejsce! 🎉') = 0, '22:30: wiadomość o wolnym miejscu też czeka');
select pg_temp.clock(:'d11', '06:45');
select t_auto() is not null as x \gset
select pg_temp.check(not exists (select 1 from t_msgs() where dedupe_key in ('r24:' || :'nm', 'r2:' || :'nr')), '6:45: przypomnienie 2 h przed jeszcze nie powstaje');
select pg_temp.clock(:'d11', '07:05');
select t_auto() is not null as x \gset
select pg_temp.check((select title || body ~ 'dziś' and title || body !~ 'jutro' from t_msgs() where dedupe_key = 'r24:' || :'nm'), '7:05: przypomnienie mówi „dziś”, nie „jutro”');
select pg_temp.check((select body ~ 'zadzwoń do nas' and body !~ 'odwołaj w aplikacji' from t_msgs() where dedupe_key = 'r24:' || :'nm'), '7:05, masaż o 10:00: na odwołanie w aplikacji za późno, więc odsyła do telefonu');
select pg_temp.check((select count(*) from t_msgs() where dedupe_key = 'r2:' || :'nr') = 1, '7:05: przypomnienie przed masażem o 8:30 powstaje');
select pg_temp.check(not exists (select 1 from t_msgs() where dedupe_key = 'r24:' || :'nr'), '7:05: o masażu o 8:30 wychodzi jedna wiadomość, nie dwie naraz');
select pg_temp.check(t_count(:'EWA', 'Zwolniło się miejsce! 🎉') = 1, '7:05: wiadomość o wolnym miejscu powstaje raz');
-- odwołanie wycofuje to, co czeka (przypomnienie i potwierdzenie), ale nie samą wiadomość o odwołaniu
select pg_temp.check((select count(*) from t_msgs() where dedupe_key in ('r24:' || :'nm', 'cf:' || :'nm') and status = 'queued') = 2, 'przed odwołaniem czekają potwierdzenie i przypomnienie');
set test.uid = :'OWNER';
select cancel_booking(:'nm');
select pg_temp.check((select count(*) from t_msgs() where dedupe_key in ('r24:' || :'nm', 'cf:' || :'nm') and status = 'inbox') = 2, 'odwołana wizyta: nic starego nie wyjdzie');
select pg_temp.check((select count(*) from t_msgs() where user_id = :'EWA' and title = 'Wizyta odwołana' and status = 'queued') = 1, 'wiadomość o odwołaniu czeka na wysyłkę');
select pg_temp.check((select count(*) from t_msgs() where dedupe_key in ('r2:' || :'nr', 'cf:' || :'nr') and status = 'queued') = 2, 'wiadomości o innej wizycie zostają');
-- rezerwacja i odwołanie w nocy
select t_seen('sent');
select pg_temp.clock(:'d10', '22:30');
set test.uid = :'EWA';
select t_massage(:'EWA', pg_temp.at(:'d11', '14:00')) as nn \gset
select pg_temp.check(t_last(:'OWNER', 'Nowa wizyta 💆') like '%' || t_when(pg_temp.at(:'d11', '14:00')) || '%' and t_last(:'OWNER', 'Nowa wizyta 💆') !~ 'jutro|dziś', 'nocą obsługa dostaje datę, bo wiadomość wyjdzie rano');
set test.uid = :'OWNER';
select cancel_booking(:'nn');
select pg_temp.check(t_batch() = 0 and (select status = 'queued' from t_msgs() where user_id = :'EWA' and title = 'Wizyta odwołana' order by id desc limit 1), '22:30: wiadomość o odwołaniu czeka do rana');
select pg_temp.clock(:'d11', '07:05');
select t_batch() > 0 as sent \gset
select pg_temp.check(:'sent'::boolean and (select status = 'sending' from t_msgs() where user_id = :'EWA' and title = 'Wizyta odwołana' order by id desc limit 1)
  and (select status = 'inbox' from t_msgs() where dedupe_key = 'cf:' || :'nn'), '7:05: wychodzi odwołanie, a „Rezerwacja przyjęta” już nie');
-- przeniesione wydarzenie: stare przypomnienie wycofane, nowe z nową godziną
select t_seen('sent');
select pg_temp.clock(:'d11', '19:00');
select t_ticket(:'EWA', :'nev') as nt \gset
select t_massage(:'IZA', pg_temp.at(:'d12', '11:00')) as nd \gset
select t_auto() is not null as x \gset
select pg_temp.check((select body ~ 'odwołaj w aplikacji' from t_msgs() where dedupe_key = 'r24:' || :'nd'), 'dzień przed: przypomnienie dalej mówi, że można odwołać w aplikacji');
select pg_temp.check((select status = 'queued' and body like '%jutro o 18:00%' from t_msgs() where dedupe_key = 'r24:' || :'nt'), 'przypomnienie o wydarzeniu czeka na wysyłkę');
select admin_save_event(:'evb'::jsonb || jsonb_build_object('id', :'nev', 'title', 'Mała noc', 'capacity', 1, 'start', pg_temp.at(:'d12', '16:00'), 'end', pg_temp.at(:'d12', '21:00'))) is not null as x \gset
select pg_temp.check((select status = 'inbox' from t_msgs() where dedupe_key like 'r24:' || :'nt' || ':%'), 'po zmianie terminu stare przypomnienie jest wycofane');
select t_auto() is not null as x \gset
select pg_temp.check((select status = 'queued' and body like '%jutro o 16:00%' from t_msgs() where dedupe_key = 'r24:' || :'nt'), 'nowe przypomnienie ma nową godzinę');
select pg_temp.check((select count(*) from t_msgs() where user_id = :'EWA' and title = 'Zmiana terminu' and status = 'queued') = 1, 'wiadomość o zmianie terminu zostaje');
reset push.test_now;

-- ===== Uprawnienia =====
set test.uid = :'ALA';
select pg_temp.expect_error(format('select admin_event_contacts(%L)', :'nev'), 'Tylko właściciel', 'klient nie zobaczy listy telefonów');
select pg_temp.expect_error(format('select event_people(%L)', :'nev'), 'permission denied', 'funkcja z danymi gości niedostępna z aplikacji');
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check(not has_function_privilege('anon', 'admin_event_contacts(uuid)', 'execute') and has_function_privilege('authenticated', 'admin_event_contacts(uuid)', 'execute'), 'kontakty: tylko dla zalogowanych (właściciela sprawdza funkcja)');
select pg_temp.check(not has_function_privilege('anon', 'visit_cancel_until(uuid)', 'execute') and has_function_privilege('authenticated', 'visit_cancel_until(uuid)', 'execute'), 'termin odwołania: tylko dla zalogowanych');
select pg_temp.check((select bool_and(not has_function_privilege(r, f, 'execute')) from unnest(array['anon', 'authenticated']) r,
  unnest(array['booking_cancel_until(uuid)', 'booking_keeps_payment(bookings)', 'booking_kept_text(uuid)', 'assert_unpay_in_time(uuid)', 'event_people(uuid)', 'event_contacts(uuid)', 'event_tell(uuid, text)', 'package_evening_alone(uuid)', 'bookings_cancel_reminders()', 'reset_booking_reminders(uuid)', 'staff_booking_notice(uuid, text)']) f), 'funkcje wewnętrzne nie wystają');
select pg_temp.check((select bool_and(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'))
  from unnest(array['cancel_booking(uuid, boolean)', 'therapist_cancel_visit(uuid, text, boolean, boolean)', 'admin_remove_event(uuid)']) f), 'odwołanie: uprawnienia jak dotąd');
select pg_temp.check((select count(*) from pg_proc where proname in ('cancel_booking', 'therapist_cancel_visit')) = 2, 'jedna wersja każdej funkcji odwołania');

-- ===== Usunięcie konta tuż przed wizytą to też późne odwołanie =====
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c021', 'kasuje1@example.com', now(), '{"full_name": "Kasia Pierwsza"}'), ('00000000-0000-0000-0000-00000000c022', 'kasuje2@example.com', now(), '{"full_name": "Kasia Druga"}');
create function pg_temp.pay(p_client uuid, p_start timestamptz) returns uuid language plpgsql as $$
declare v uuid; b uuid := t_massage(p_client, p_start);
begin
  insert into vouchers (location_id, code, kind, title, value, balance, people, status, source, paid_with, paid_at, valid_months, valid_until, buyer_id, holder_id)
    values (current_location(), 'ZAP-' || upper(translate(substr(md5(random()::text), 1, 4), '01', 'XY')) || '-' || upper(translate(substr(md5(random()::text), 1, 4), '01', 'XY')), 'amount', 'Bon', 500, 330, 1, 'active', 'app', 'cash', now(), 6, voucher_today() + 100, p_client, p_client) returning id into v;
  insert into voucher_redemptions (voucher_id, amount, booking_id) values (v, 170, b);
  return v;
end $$;
select pg_temp.pay('00000000-0000-0000-0000-00000000c021', now() + interval '2 hours') as dv1, pg_temp.pay('00000000-0000-0000-0000-00000000c021', now() + interval '5 hours') as dv2,
       pg_temp.pay('00000000-0000-0000-0000-00000000c022', now() + interval '2 hours') as dv3, pg_temp.pay('00000000-0000-0000-0000-00000000c022', now() + interval '5 hours') as dv4 \gset
set test.uid = '00000000-0000-0000-0000-00000000c021';
select delete_my_account() \g /dev/null
set test.uid = :'OWNER';
delete from auth.users where id = '00000000-0000-0000-0000-00000000c022';
select pg_temp.check(t_left(:'dv1') = 330 and t_left(:'dv2') = 500, 'konto usunięte 2 h przed wizytą: bon za nią przepada, za wizytę za 5 h wraca');
select pg_temp.check(t_left(:'dv3') = 330 and t_left(:'dv4') = 500, 'konto usunięte w panelu Supabase: tak samo');
select pg_temp.check((select count(*) from bookings where client_id is null and status = 'cancelled' and late_cancel) >= 2, 'wizyty usuniętych osób są odwołane');
-- wizyta, która trwa albo jest rozliczona, zostaje; masaż po rozpoczętym wieczorze z pakietu to rezygnacja po terminie
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c023', 'kasuje3@example.com', now(), '{"full_name": "Kasia Trzecia"}'), ('00000000-0000-0000-0000-00000000c024', 'kasuje4@example.com', now(), '{"full_name": "Kasia Czwarta"}');
create table pg_temp.kto as
  select u, pg_temp.pay(u, now() - interval '30 minutes') as trwa, pg_temp.pay(u, now() + interval '5 hours') as rozliczony, pg_temp.pay(u, now() + interval '6 hours') as pakiet,
         t_evening(u, now() + interval '1 hour', now() + interval '6 hours', :'today'::date + 310 + n) as wieczor
  from (values ('00000000-0000-0000-0000-00000000c023'::uuid, 1), ('00000000-0000-0000-0000-00000000c024', 2)) x (u, n);
create function pg_temp.visit(p_voucher uuid) returns uuid language sql as $$ select booking_id from voucher_redemptions where voucher_id = p_voucher $$;
create table pg_temp.wizyty as select k.*, pg_temp.visit(trwa) as b_trwa, pg_temp.visit(rozliczony) as b_rozliczony, pg_temp.visit(pakiet) as b_pakiet from pg_temp.kto k;
update bookings set settled_at = now() where id in (select b_rozliczony from pg_temp.wizyty);
select count(t_pair(b_pakiet, wieczor)) + count(t_running(wieczor)) as x from pg_temp.wizyty \gset
set test.uid = '00000000-0000-0000-0000-00000000c023';
select delete_my_account() \g /dev/null
set test.uid = :'OWNER';
delete from auth.users where id = '00000000-0000-0000-0000-00000000c024';
select pg_temp.check((select count(*) = 2 and bool_and(t_status(b_trwa) = 'confirmed' and t_left(trwa) = 330) from pg_temp.wizyty), 'konto usunięte w trakcie masażu: wizyta zostaje, bon nie wraca');
select pg_temp.check((select bool_and(t_status(b_rozliczony) = 'confirmed' and t_left(rozliczony) = 330) from pg_temp.wizyty), 'rozliczona wizyta zostaje, utarg się nie zmienia');
select pg_temp.check((select bool_and(t_status(b_pakiet) = 'cancelled' and t_left(pakiet) = 330) from pg_temp.wizyty), 'wieczór z pakietu trwa: masaż się zwalnia, ale bon nie wraca');
select pg_temp.check(not exists (select 1 from bookings where client_id in ('00000000-0000-0000-0000-00000000c023', '00000000-0000-0000-0000-00000000c024')), 'żadna wizyta nie zostaje powiązana z usuniętą osobą');

-- ===== Wieczór z pakietu trwa, a klientka rezygnuje z masażu po terminie: za saunę płaci tylko tyle, ile nie pokrył bon, który przepadł =====
-- wynik: masaż za 2 godziny opłacony bonem i wieczór za 0 zł, który trwa od godziny; p_amount null = bon na usługę (masaż z sauną)
create function pg_temp.pack(p_amount numeric, p_day int, p_seats int default 1) returns uuid language plpgsql as $$
declare v uuid := pg_temp.pay('00000000-0000-0000-0000-00000000c001', now() + interval '2 hours'); m uuid := pg_temp.visit(v);
  e uuid := t_evening('00000000-0000-0000-0000-00000000c001', now() - interval '1 hour', now() + interval '5 hours', voucher_today() + p_day);
begin
  update booking_items set unit_price = 0, seats = p_seats where booking_id = e;
  update voucher_redemptions set amount = p_amount where voucher_id = v;
  if p_amount is null then
    update vouchers set kind = 'service', service_id = md5('zapiecek:s-relaks')::uuid, value = 230, balance = null, status = 'used', evening = true, evening_booking_id = e where id = v;
  end if;
  perform t_pair(m, e);
  return m;
end $$;
create function pg_temp.sauna(p_main uuid) returns numeric language sql as $$ select booking_due(id) from bookings where promotion_group = p_main and id <> p_main $$;
select pg_temp.pack(170, 320) as k1, pg_temp.pack(20, 321) as k2, pg_temp.pack(20, 322, 2) as k3, pg_temp.pack(170, 323) as k4, pg_temp.pack(null, 324) as k5, pg_temp.pack(170, 325) as k6,
  pg_temp.pack(null, 326) as k7 \gset
select id as k5e from bookings where promotion_group = :'k5' and id <> :'k5' \gset
select pg_temp.check((select bool_and(pg_temp.sauna(m) = 0) from unnest(array[:'k1', :'k2', :'k3', :'k4', :'k5', :'k6']::uuid[]) m), 'pakiet: wieczór w cenie masażu');
select count(therapist_cancel_visit(m, null, true, true)) as x from unnest(array[:'k1', :'k2', :'k3', :'k5', :'k6']::uuid[]) m \gset
select therapist_cancel_visit(:'k4', null, true, false) \g /dev/null
select pg_temp.check((select bool_and(late_cancel) from bookings where id in (:'k1', :'k2', :'k3', :'k5', :'k6')) and t_paid(:'k1') and not t_paid(:'k4'), 'rezygnacja klientki po terminie: bon przepada; odwołujemy my: wraca');
select pg_temp.check(pg_temp.sauna(:'k1') = 0 and booking_due(:'k5e') = 0, 'bon pokrył cały pakiet: za trwający wieczór nie płaci drugi raz');
select pg_temp.check(pg_temp.sauna(:'k2') = 40, 'bon pokrył 20 zł: zostaje 40 z 60 zł');
select pg_temp.check(pg_temp.sauna(:'k3') = 100, 'dwa miejsca: zostaje 100 ze 120 zł');
select pg_temp.check(pg_temp.sauna(:'k4') = 60, 'odwołujemy my: bon wrócił, wieczór za zwykłą cenę');
select id as k3e from bookings where promotion_group = :'k3' and id <> :'k3' \gset
select admin_edit_booking(:'k3e', '{"seats": 1}') \g /dev/null
select pg_temp.check(pg_temp.sauna(:'k3') = 40, 'zostaje jedna osoba: 40 z 60 zł');
select admin_edit_booking(:'k3e', '{"seats": 4}') \g /dev/null
select pg_temp.check(pg_temp.sauna(:'k3') = 220, 'cztery osoby: 220 z 240 zł, bon liczy się raz');
-- właściciel nie wpisał ceny wieczoru, a bon był na masaż z sauną: wejście dalej jest opłacone
select s.id as sauna_id, s.price as sauna_price from services s where s.id = (select service_id from booking_items where booking_id = :'k3e') \gset
update services set price = null where id = :'sauna_id';
update sessions set price = null where id = (select session_id from booking_items where booking_id = (select id from bookings where promotion_group = :'k7' and id <> :'k7'));
select therapist_cancel_visit(:'k7', null, true, true) \g /dev/null
select pg_temp.check(pg_temp.sauna(:'k7') = 0, 'wieczór bez ceny w cenniku: nadal opłacony bonem');
update services set price = :'sauna_price' where id = :'sauna_id';
-- „oddaj mimo to”: bon wraca, więc sauna znowu kosztuje tyle co zwykle; rozliczony wieczór trzeba najpierw cofnąć, inaczej byłby za darmo
select id as k6e from bookings where promotion_group = :'k6' and id <> :'k6' \gset
select id as k6r from voucher_redemptions where booking_id = :'k6' \gset
select admin_settle_booking(:'k6e', 0) \g /dev/null
select pg_temp.expect_error(format('select admin_undo_voucher_redemption(%s)', :'k6r'), 'najpierw cofnij jego rozliczenie', 'wieczór z pakietu rozliczony: bon nie wróci po cichu');
select pg_temp.check((select undone_at is null from voucher_redemptions where id = :'k6r'), 'odmowa niczego nie zmienia');
select admin_unsettle_booking(:'k6e') \g /dev/null
select count(admin_undo_voucher_redemption(r.id)) as x from voucher_redemptions r where r.booking_id in (:'k1', :'k2', :'k5', :'k6') and r.undone_at is null \gset
select pg_temp.check(pg_temp.sauna(:'k1') = 60 and pg_temp.sauna(:'k2') = 60 and booking_due(:'k5e') = 60, 'oddany mimo to bon: wieczór za zwykłą cenę');
select pg_temp.check(pg_temp.sauna(:'k6') = 60, 'po cofnięciu rozliczenia i oddaniu bonu: 60 zł do zapłaty');

-- wieczór rozliczony za 0 zł, zanim odwołaliśmy masaż: rozliczenia nikt po cichu nie rusza, ale po jego cofnięciu sauna kosztuje tyle co zwykle
select pg_temp.pack(170, 327) as k8, pg_temp.pack(170, 328) as k9, pg_temp.pack(170, 329) as k10 \gset
select id as k8e from bookings where promotion_group = :'k8' and id <> :'k8' \gset
select id as k9e from bookings where promotion_group = :'k9' and id <> :'k9' \gset
select admin_settle_booking(:'k8e', 0) \g /dev/null
select therapist_cancel_visit(:'k8', null, true, false) \g /dev/null
select pg_temp.check((select unit_price = 0 from booking_items where booking_id = :'k8e') and not t_paid(:'k8'), 'rozliczony wieczór zostaje, jak był, a bon wraca');
select admin_unsettle_booking(:'k8e') \g /dev/null
select pg_temp.check(pg_temp.sauna(:'k8') = 60, 'po „Cofnij rozliczenie”: 60 zł, nie za darmo');
-- właściciel przestaje pilnować godzin po późnym odwołaniu: bon już przepadł, więc wieczór dalej jest nim opłacony
select therapist_cancel_visit(:'k9', null, true, true) \g /dev/null
select admin_save_massage_rules('{"cancelEnforce": false}') \g /dev/null
select admin_edit_booking(:'k9e', '{"seats": 2}') \g /dev/null
select pg_temp.check(pg_temp.sauna(:'k9') = 0 and t_paid(:'k9'), 'zmiana ustawienia nie liczy sauny drugi raz');
select therapist_cancel_visit(:'k10', null, true, true) \g /dev/null
select pg_temp.check(pg_temp.sauna(:'k10') = 60 and not t_paid(:'k10'), 'nikt nie pilnuje godzin: bon wraca, wieczór za zwykłą cenę');
select admin_save_massage_rules('{"cancelEnforce": true}') \g /dev/null

-- ===== 3. Długie imiona spoza formularzy =====
select pg_temp.expect_error(format('update bookings set booked_for_name = repeat(%L, 121) where id = %L', 'x', :'n1'), 'bookings_booked_for_name_check', 'tabela nie przyjmie imienia 121 znaków');
update bookings set booked_for_name = repeat('f', 120) where id = :'n1';
select pg_temp.check((select length(booked_for_name) = 120 from bookings where id = :'n1'), 'nazwa firmy do 120 znaków przechodzi');
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  values ('00000000-0000-0000-0000-00000000c009', 'dlugie@example.com', now(), jsonb_build_object('full_name', '  ' || repeat('z', 200)));
select pg_temp.check((select full_name = repeat('z', 80) from profiles where id = '00000000-0000-0000-0000-00000000c009'), 'bardzo długie imię z Google: konto powstaje, imię skrócone');
update profiles set full_name = repeat('y', 300) where id = :'IZA';
set test.uid = :'IZA';
select t_massage(:'IZA', now() + interval '5 days') as lm \gset
select pg_temp.check((select body like '%klient: ' || repeat('y', 80) from push_messages where user_id = :'OWNER' and dedupe_key like 'staff:new:' || :'lm' || ':%'), 'powiadomienie dla obsługi: imię skrócone do 80 znaków');
