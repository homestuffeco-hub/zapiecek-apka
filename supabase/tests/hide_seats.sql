-- Testy migracji 0054: klient nie widzi liczby wolnych miejsc na wydarzeniu (domyślnie), właściciel może ją pokazać.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
select ((now() at time zone 'Europe/Warsaw')::date + 10)::text as d \gset
select app_events()->'types'->0->>'id' as t \gset
create function public.t_hide(p_id text) returns text language sql security definer as
  'select e->>''hideSeats'' from jsonb_array_elements(app_events()->''events'') e where e->>''id'' = p_id';
grant execute on function public.t_hide(text) to public;

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select jsonb_build_object('typeId', :'t', 'title', 'Noc', 'description', 'Opis', 'start', pg_temp.at(:'d'::date, '19:00'), 'end', pg_temp.at(:'d'::date, '23:00'), 'capacity', 25, 'price', 50) as base \gset
select admin_save_event(:'base'::jsonb) as ev \gset
select pg_temp.check(t_hide(:'ev') = 'true', 'nowe wydarzenie: liczba miejsc ukryta');
select admin_save_event(:'base'::jsonb || jsonb_build_object('id', :'ev', 'hideSeats', false)) as x \gset
select pg_temp.check(t_hide(:'ev') = 'false', 'właściciel może pokazać liczbę');
select admin_save_event(:'base'::jsonb || jsonb_build_object('id', :'ev', 'title', 'Noc 2')) as x \gset
select pg_temp.check(t_hide(:'ev') = 'false', 'zapis ze starszej aplikacji (bez klucza) nie zmienia ustawienia');
select admin_save_event(:'base'::jsonb || jsonb_build_object('id', :'ev', 'hideSeats', null)) as x \gset
select pg_temp.check(t_hide(:'ev') = 'false', 'pusta wartość nie zmienia ustawienia');
select admin_duplicate_event(:'ev') as ev2 \gset
select pg_temp.check(t_hide(:'ev2') = 'false', 'powielenie zachowuje ustawienie');
select admin_save_event(:'base'::jsonb || jsonb_build_object('id', :'ev', 'hideSeats', true)) as x \gset
select pg_temp.check(t_hide(:'ev') = 'true', 'można znowu ukryć');
set test.uid = :'A';
select pg_temp.expect_error(format('select admin_save_event(%L)', :'base'::jsonb || jsonb_build_object('id', :'ev', 'hideSeats', false)), 'Tylko właściciel', 'klient nie zmienia ustawienia');
select pg_temp.check(book_session(:'ev', 2) is not null, 'rezerwacja działa jak dotąd');
reset role; reset test.uid;
