-- Testy migracji 0022: powiadomienia dla właściciela i masażysty o nowych i odwołanych rezerwacjach.
\ir _helpers.sql
create function public.t_msgs() returns setof push_messages language sql security definer as 'select * from push_messages';
create function public.t_count(p_user uuid, p_like text) returns int language sql security definer as
  'select count(*)::int from push_messages where user_id = p_user and (title || '' | '' || body) like p_like';

insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania Masażystka"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set ANIA '00000000-0000-0000-0000-00000000d001'
select (now() at time zone 'Europe/Warsaw')::date + 2 as d2, (now() at time zone 'Europe/Warsaw')::date + 3 as d3,
       md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60, md5('zapiecek:t-ania')::uuid as tania,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 13 hours') at time zone 'Europe/Warsaw' as mon13,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 15 hours') at time zone 'Europe/Warsaw' as mon15 \gset

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_save_sauna_settings('{"price": 60}') is not null as x \gset
select admin_link_therapist_account(:'tania', 'ania@example.com') as x \gset
select pg_temp.check((select (x->'automations'->'staff_massage'->>'enabled')::boolean and (x->'automations'->'staff_sauna'->>'enabled')::boolean
  and (x->'automations'->'staff_event'->>'enabled')::boolean from admin_push_overview() x), 'nowe automaty obsługi widoczne w panelu, domyślnie włączone');

-- ===== Masaż: klientka rezerwuje u Ani =====
set test.uid = :'A';
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, :'tania'::uuid, :'mon13'::timestamptz, '{}', null, :'v60'::uuid) as bm \gset
select pg_temp.check(t_count(:'ANIA', 'Nowa wizyta%Ala Nowak%') = 1, 'masażystka dostaje „Nowa wizyta” z imieniem klientki');
select pg_temp.check(t_count(:'OWNER', 'Nowa wizyta%Ania%Ala Nowak%') = 1, 'właściciel dostaje „Nowa wizyta” z masażystką i klientką');
select pg_temp.check(t_count(:'A', '%') = 0, 'klientka nie dostaje powiadomienia dla obsługi');
select pg_temp.check((select route = '/plan' and kind = 'info' from t_msgs() where user_id = :'ANIA' limit 1), 'przejście do planu dnia, wysyłka jak przypomnienia (7–22)');

-- ===== Sauna: tylko właściciel =====
select book_sauna_evening(:'d2', 2) as bs \gset
select pg_temp.check(t_count(:'OWNER', 'Rezerwacja: wieczór w saunie%2 osoby%Ala Nowak%') = 1, 'właściciel: rezerwacja wieczoru w saunie, 2 osoby');
select pg_temp.check(t_count(:'ANIA', '%saun%') = 0, 'masażystka nie dostaje powiadomień o saunie');

-- ===== Właściciel sam dopisuje gościa — nie powiadamia sam siebie =====
set test.uid = :'OWNER';
select admin_add_guest(null, :'d3', 3, 'Pan Telefon', '600100200') as bg \gset
select pg_temp.check(t_count(:'OWNER', '%Pan Telefon%') = 0, 'właściciel nie dostaje powiadomienia o własnej rezerwacji');

-- ===== Odwołanie przez klientkę =====
set test.uid = :'A';
select cancel_booking(:'bm') is null as x \gset
select pg_temp.check(t_count(:'ANIA', 'Odwołana wizyta%Ala Nowak%') = 1, 'masażystka: „Odwołana wizyta”');
select pg_temp.check(t_count(:'OWNER', 'Odwołana wizyta%') = 1, 'właściciel: „Odwołana wizyta”');

-- ===== Odwołanie przez właściciela: masażystka tak, właściciel nie =====
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, :'tania'::uuid, :'mon15'::timestamptz, '{}', null, :'v60'::uuid) as bm2 \gset
set test.uid = :'OWNER';
select cancel_booking(:'bm2') is null as x \gset
select pg_temp.check(t_count(:'ANIA', 'Odwołana wizyta%') = 2, 'właściciel odwołał — masażystka wie');
select pg_temp.check(t_count(:'OWNER', 'Odwołana wizyta%') = 1, 'właściciel nie dostaje powiadomienia o własnym odwołaniu');

-- ===== Wyłączony przełącznik „sauna” =====
select admin_set_push_automation('staff_sauna', false) is null as x \gset
set test.uid = :'A';
select book_sauna_evening(:'d3', 1) as bs2 \gset
select pg_temp.check(t_count(:'OWNER', 'Rezerwacja: wieczór w saunie%') = 1, 'po wyłączeniu właściciel nie dostaje rezerwacji sauny');

-- ===== Wydarzenie: bilet =====
set test.uid = :'OWNER';
select admin_save_event(jsonb_build_object('typeId', md5('zapiecek:e-ceremonia')::uuid, 'title', 'Ceremonia ognia',
  'start', pg_temp.at(:'d3', '19:00'), 'end', pg_temp.at(:'d3', '22:00'), 'capacity', 20, 'price', 80)) as ev \gset
set test.uid = :'A';
select book_session(:'ev', 2) as be \gset
select pg_temp.check(t_count(:'OWNER', 'Nowy bilet: Ceremonia ognia%2 osoby%Ala Nowak%') = 1, 'właściciel: nowy bilet na wydarzenie');

-- ===== Nieudana rezerwacja nie zostawia powiadomień =====
select count(*) as before from t_msgs() \gset
select pg_temp.expect_error(format('select book_session(%L, 50)', :'ev'), 'od 1 do 20 osób', 'za dużo miejsc — rezerwacja odrzucona');
select pg_temp.check((select count(*) from t_msgs()) = :'before'::int, 'odrzucona rezerwacja: żadnych powiadomień');

-- ===== Bezpieczeństwo =====
select pg_temp.expect_error(format('select staff_booking_notice(%L, %L)', :'be', 'new'), 'permission denied', 'klient nie wywoła funkcji powiadomień');
select pg_temp.expect_error($q$select admin_set_push_automation('staff_massage', false)$q$, 'Tylko właściciel', 'klient nie wyłączy powiadomień obsługi');
reset role; reset test.uid;
