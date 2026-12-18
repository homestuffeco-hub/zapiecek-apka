-- Testy migracji 0056: sauna wynajęta, a o wydarzeniu w tych godzinach decyduje właściciel (allowRental).
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
select ((now() at time zone 'Europe/Warsaw')::date + 6)::text as d6 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 8)::text as d8 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 13)::text as d13 \gset
create function public.t_ev(p_all boolean, p_id text) returns jsonb language sql as
  $f$ select e from jsonb_array_elements(app_events(p_all)->'events') e where e->>'id' = p_id $f$;
create function public.t_code(p_sql text) returns text language plpgsql as
  $f$ begin execute p_sql; return 'ok'; exception when others then return sqlstate; end $f$;
grant execute on function public.t_ev(boolean, text), public.t_code(text) to public;

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select app_events()->'types'->0->>'id' as t \gset
-- dwa potwierdzone wynajmy: d6 i d13, 18–21
select submit_private_sauna(jsonb_build_object('packages', jsonb_build_array('dry'), 'people', 4, 'date', :'d6', 'time', '18:00', 'name', 'Jan', 'phone', '600100200'))->>'id' as r1 \gset
select submit_private_sauna(jsonb_build_object('packages', jsonb_build_array('dry'), 'people', 4, 'date', :'d13', 'time', '18:00', 'name', 'Ewa', 'phone', '600100300'))->>'id' as r2 \gset
select admin_accept_inquiry(:'r1', pg_temp.at(:'d6'::date, '18:00'), pg_temp.at(:'d6'::date, '21:00')) as b1 \gset
select admin_accept_inquiry(:'r2', pg_temp.at(:'d13'::date, '18:00'), pg_temp.at(:'d13'::date, '21:00')) as b2 \gset
select jsonb_build_object('typeId', :'t', 'title', 'Noc', 'description', '', 'start', pg_temp.at(:'d6'::date, '19:00'), 'end', pg_temp.at(:'d6'::date, '23:00'), 'capacity', 20, 'price', 50) as base \gset
select pg_temp.check(t_code(format('select admin_save_event(%L)', :'base')) = 'ZR001', 'bez zgody: odmowa z kodem, po którym aplikacja pyta');
select pg_temp.expect_error(format('select admin_save_event(%L)', :'base'), '18:00–21:00', 'komunikat mówi, kiedy sauna jest wynajęta');
select pg_temp.check(t_code(format('select admin_save_event(%L)', :'base'::jsonb || '{"allowRental": "tak"}')) = 'ZR001', 'zgoda musi być wyraźna (true)');
select admin_save_event(:'base'::jsonb || '{"allowRental": true}') as ev \gset
select pg_temp.check(t_ev(true, :'ev')->>'status' = 'open' and (t_ev(true, :'ev')->>'withRental')::boolean, 'ze zgodą: zapisane, zapisy otwarte, właściciel widzi dopisek');
select pg_temp.check((select status from jsonb_to_recordset(admin_inquiries()) as x(id uuid, status text) where id = :'r1') = 'accepted', 'wynajem zostaje bez zmian');
select pg_temp.check(admin_save_event(:'base'::jsonb || jsonb_build_object('id', :'ev', 'title', 'Noc 2')) = :'ev'::uuid, 'zmiana nazwy bez ponownego pytania');
select pg_temp.check((t_ev(true, :'ev')->>'withRental')::boolean, 'zgoda zostaje po zmianie nazwy');

set test.uid = :'A';
select pg_temp.check(t_ev(false, :'ev')->>'status' = 'open', 'klient widzi otwarte zapisy');
select pg_temp.check(t_ev(true, :'ev')->>'withRental' is null, 'klient nie dowiaduje się o wynajmie');
select pg_temp.check(book_session(:'ev', 2) is not null, 'klient kupuje bilet');

set test.uid = :'OWNER';
select pg_temp.check(t_code(format('select admin_duplicate_event(%L::uuid, 7)', :'ev')) = 'ZR001', 'powielenie na wynajęty termin: pyta, choć oryginał miał zgodę');
select admin_duplicate_event(:'ev', 7, true) as ev2 \gset
select pg_temp.check((t_ev(true, :'ev2')->>'withRental')::boolean and t_ev(true, :'ev2')->>'status' = 'open', 'powielenie ze zgodą przechodzi');
select admin_remove_event(:'ev2');
select pg_temp.check(t_code(format('select admin_save_event(%L)', :'base'::jsonb || jsonb_build_object('id', :'ev', 'start', pg_temp.at(:'d13'::date, '19:00'), 'end', pg_temp.at(:'d13'::date, '23:00')))) = 'ZR001',
  'przeniesienie na inny wynajęty termin: pyta znowu');
select admin_save_event(:'base'::jsonb || jsonb_build_object('id', :'ev', 'start', pg_temp.at(:'d8'::date, '19:00'), 'end', pg_temp.at(:'d8'::date, '23:00')));
select pg_temp.check(not (t_ev(true, :'ev')->>'withRental')::boolean and t_ev(true, :'ev')->>'status' = 'open', 'przeniesienie na wolny termin: bez pytania, dopisek znika');
-- wolny termin nie wymaga zgody i nie zapamiętuje jej na zapas
select admin_save_event(:'base'::jsonb || jsonb_build_object('allowRental', true, 'start', pg_temp.at(:'d8'::date + 1, '19:00'), 'end', pg_temp.at(:'d8'::date + 1, '23:00'))) as ev3 \gset
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check(not (select with_rental from sessions where id = :'ev3'), 'zgoda na wolny termin nie zostaje na zapas');
\c - tester
\ir _helpers.sql
set role authenticated;
-- przenoszenie gościa na wydarzenie ze zgodą i odwołanie wynajmu
set test.uid = :'OWNER';
select admin_save_event(:'base'::jsonb || '{"allowRental": true, "title": "Noc 3"}') as ev4 \gset
set test.uid = :'A';
select book_session(:'ev3', 1) as bk \gset
set test.uid = :'OWNER';
select pg_temp.check(t_code(format('select admin_edit_booking(%L::uuid, %L)', :'bk', jsonb_build_object('sessionId', :'ev4'))) = 'ok', 'właściciel przenosi gościa na wydarzenie ze zgodą');
select admin_cancel_rental(:'r1');
select pg_temp.check(not (t_ev(true, :'ev4')->>'withRental')::boolean and t_ev(true, :'ev4')->>'status' = 'open', 'po odwołaniu wynajmu dopisek znika, wydarzenie zostaje');
set test.uid = :'A';
select pg_temp.expect_error(format('select admin_duplicate_event(%L::uuid, 1, true)', :'ev4'), 'Tylko właściciel', 'klient nie powiela wydarzeń');
reset role; reset test.uid;
set role anon;
select pg_temp.check(t_code(format('select admin_duplicate_event(%L::uuid, 1, true)', :'ev4')) = '42501', 'bez logowania brak dostępu');
reset role;
