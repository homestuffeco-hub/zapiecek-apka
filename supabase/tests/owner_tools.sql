-- Testy migracji 0008: lista zadań, uwagi klienta do wizyty, plan dnia (właściciel / masażysta / klient).
\ir _helpers.sql

insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'klientka@example.com', now(), '{"full_name": "Klientka Testowa"}'),
  ('00000000-0000-0000-0000-00000000c002', 'klient.b@example.com', now(), '{"full_name": "Klient B"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}'),
  ('00000000-0000-0000-0000-00000000d002', 'darek@example.com', now(), '{"full_name": "Darek"}');
select admin_link_therapist_account(md5('zapiecek:t-ania')::uuid, 'ania@example.com');
select admin_link_therapist_account(md5('zapiecek:t-darek')::uuid, 'darek@example.com');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set CL '00000000-0000-0000-0000-00000000c001'
\set CLB '00000000-0000-0000-0000-00000000c002'
\set ANIA '00000000-0000-0000-0000-00000000d001'
\set DAREK '00000000-0000-0000-0000-00000000d002'
-- poniedziałek za tydzień (Ania pracuje), dyżur Darka 10–14
select (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days')::date as mon \gset
select shift_add(md5('zapiecek:t-darek')::uuid, pg_temp.at(:'mon', '10:00'), pg_temp.at(:'mon', '14:00')) is not null as darek_shift \gset

\c - tester
\ir _helpers.sql
set role authenticated;

-- ===== Klientka: dwie wizyty i uwagi =====
set test.uid = :'CL';
select book_appointment(md5('zapiecek:s-plecy')::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid,
  pg_temp.at(:'mon', '14:00'), '{}', null, md5('zapiecek:v-plecy-30')::uuid) as b_ania \gset
select book_appointment(md5('zapiecek:s-plecy')::uuid, md5('zapiecek:g2')::uuid, md5('zapiecek:t-darek')::uuid,
  pg_temp.at(:'mon', '11:00'), '{}', 'Mama', md5('zapiecek:v-plecy-30')::uuid) as b_darek \gset
select pg_temp.check(:'b_ania' is not null and :'b_darek' is not null, 'klientka rezerwuje u Ani i u Darka (dla mamy)');
select set_my_booking_note(:'b_ania', '  Uraz lewego barku, proszę delikatnie  ');
select pg_temp.expect_error(format('select set_my_booking_note(%L::uuid, %L)', :'b_ania', repeat('x', 501)), 'najwyżej 500', 'uwagi: najwyżej 500 znaków');
set test.uid = :'CLB';
select pg_temp.expect_error(format('select set_my_booking_note(%L::uuid, %L)', :'b_ania', 'cudza'), 'Nie ma takiej rezerwacji', 'nie dopiszesz uwag do cudzej wizyty');
select pg_temp.expect_error($q$select app_day_agenda(current_date)$q$, 'tylko właściciel i masażyści', 'klient nie widzi planu dnia');
select pg_temp.expect_error($q$select admin_tasks()$q$, 'Tylko właściciel', 'klient nie widzi listy zadań');
select pg_temp.expect_error($q$select admin_save_task('{"title": "x"}')$q$, 'Tylko właściciel', 'klient nie doda zadania');

-- ===== Właściciel: lista zadań =====
set test.uid = :'OWNER';
select pg_temp.expect_error($q$select admin_save_task('{"title": "   "}')$q$, 'Wpisz, co trzeba zrobić', 'puste zadanie odrzucone');
select pg_temp.expect_error($q$select admin_save_task('{"title": "x", "dueDate": "jutro"}')$q$, 'Nieprawidłowa data', 'zła data odrzucona');
select admin_save_task(jsonb_build_object('title', 'Bez terminu')) as t1 \gset
select admin_save_task(jsonb_build_object('title', ' Zamówić olejki ', 'dueDate', :'mon', 'important', true)) as t2 \gset
select admin_save_task(jsonb_build_object('title', 'Zaległe: faktura', 'dueDate', current_date - 3)) as t3 \gset
select pg_temp.check((select array_agg(x->>'title') from jsonb_array_elements(admin_tasks()) x) = array['Zaległe: faktura', 'Zamówić olejki', 'Bez terminu'],
  'kolejność: zaległe, z terminem, bez terminu (spacje obcięte)');
select admin_set_task_done(:'t3', true);
select pg_temp.check(jsonb_array_length(admin_tasks()) = 2, 'zrobione znika z listy');
select pg_temp.check((select bool_or((x->>'done')::boolean) from jsonb_array_elements(admin_tasks(true)) x), 'zrobione widać w historii 14 dni');
select admin_set_task_done(:'t3', false);
select pg_temp.check(jsonb_array_length(admin_tasks()) = 3, 'odznaczone wraca');
select pg_temp.check(admin_save_task(jsonb_build_object('id', :'t1', 'title', 'Bez terminu — poprawione')) = :'t1'::uuid, 'edycja zadania');
select admin_delete_task(:'t1');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(admin_tasks()) x where x->>'id' = :'t1'), 'usunięte znika');
select pg_temp.expect_error(format('select admin_delete_task(%L::uuid)', :'t1'), 'Nie ma takiego zadania', 'drugi raz: jasny komunikat');

-- ===== Właściciel: plan dnia =====
select pg_temp.check(jsonb_array_length(app_day_agenda(:'mon')->'massages') = 2, 'właściciel widzi oba masaże');
select pg_temp.check((select x->>'client' = 'Klientka Testowa' and x->>'note' = 'Uraz lewego barku, proszę delikatnie' and x->>'therapist' = 'Ania'
  and x->>'room' = 'Gabinet 1' and (x->>'minutes')::int = 30 and x->>'email' = 'klientka@example.com'
  from jsonb_array_elements(app_day_agenda(:'mon')->'massages') x where x->>'bookingId' = :'b_ania'), 'masaż Ani: klientka, uwagi, gabinet, 30 min');
select pg_temp.check((select x->>'client' = 'Mama' from jsonb_array_elements(app_day_agenda(:'mon')->'massages') x where x->>'bookingId' = :'b_darek'),
  'rezerwacja dla innej osoby: widać „Mama”');
select pg_temp.check((app_day_agenda(:'mon')->'massages'->0->>'bookingId') = :'b_darek', 'masaże po kolei (11:00 przed 14:00)');
select pg_temp.check(jsonb_array_length(app_day_agenda(:'mon')->'shifts') = 1, 'dyżur Darka w planie dnia');
select pg_temp.check(app_day_agenda(:'mon')->'sauna'->>'date' = :'mon' and jsonb_typeof(app_day_agenda(:'mon')->'events') = 'array', 'sauna i wydarzenia w planie właściciela');
select pg_temp.check((select array_agg(x->>'title' order by x->>'title') from jsonb_array_elements(app_day_agenda(:'mon')->'tasks') x)
  = array['Zaległe: faktura', 'Zamówić olejki'], 'zadania na ten dzień i zaległe');

-- ===== Masażysta: tylko swoje =====
set test.uid = :'ANIA';
select pg_temp.check(jsonb_array_length(app_day_agenda(:'mon')->'massages') = 1
  and app_day_agenda(:'mon')->'massages'->0->>'bookingId' = :'b_ania', 'Ania widzi tylko swój masaż');
select pg_temp.check(app_day_agenda(:'mon')->'massages'->0->>'note' like 'Uraz%', 'Ania widzi uwagi swojej klientki');
select pg_temp.check(app_day_agenda(:'mon')->'sauna' = 'null'::jsonb and app_day_agenda(:'mon')->'tasks' = 'null'::jsonb
  and jsonb_array_length(app_day_agenda(:'mon')->'shifts') = 0, 'Ania nie widzi sauny, zadań ani cudzych dyżurów');
select pg_temp.expect_error($q$select admin_tasks()$q$, 'Tylko właściciel', 'masażysta nie widzi listy zadań właściciela');
set test.uid = :'DAREK';
select pg_temp.check(jsonb_array_length(app_day_agenda(:'mon')->'massages') = 1
  and app_day_agenda(:'mon')->'massages'->0->>'client' = 'Mama' and jsonb_array_length(app_day_agenda(:'mon')->'shifts') = 1,
  'Darek widzi swój masaż i swój dyżur');

-- ===== Niezalogowany =====
reset role;
reset test.uid;
set role anon;
select pg_temp.expect_error($q$select app_day_agenda(current_date)$q$, 'permission denied', 'niezalogowany: brak planu dnia');
select pg_temp.expect_error($q$select admin_tasks()$q$, 'permission denied', 'niezalogowany: brak zadań');
select pg_temp.expect_error($q$select set_my_booking_note(gen_random_uuid(), 'x')$q$, 'permission denied', 'niezalogowany: brak uwag');
reset role;
