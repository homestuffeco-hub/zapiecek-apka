-- Testy migracji 0045: rodzaje wydarzeń zarządzane przez właściciela (dodaj, zmień, ukryj, kolejność, usuń/archiwum),
-- powielanie wydarzenia, uprawnienia.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set NOBODY '00000000-0000-0000-0000-000000000999'
select ((now() at time zone 'Europe/Warsaw')::date + 10)::text as d \gset

\c - tester
\ir _helpers.sql
set role anon;
select pg_temp.expect_error($q$select admin_event_types()$q$, 'permission denied', 'niezalogowany nie widzi panelu rodzajów');
select pg_temp.expect_error($q$select admin_save_event_type('{"name": "X"}')$q$, 'permission denied', 'niezalogowany nie dodaje rodzajów');
reset role;
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error($q$select admin_save_event_type('{"name": "Joga w saunie"}')$q$, 'Tylko właściciel', 'klient nie dodaje rodzajów');
select pg_temp.expect_error(format('select admin_delete_event_type(%L)', :'NOBODY'), 'Tylko właściciel', 'klient nie usuwa rodzajów');
select pg_temp.expect_error(format('select admin_duplicate_event(%L)', :'NOBODY'), 'Tylko właściciel', 'klient nie powiela wydarzeń');
reset role; reset test.uid;

set role authenticated;
set test.uid = :'OWNER';
select pg_temp.check(jsonb_array_length(admin_event_types()) = 3 and admin_event_types()->0->>'name' = 'Noc saunowa', 'na starcie 3 rodzaje z katalogu');
select pg_temp.expect_error($q$select admin_save_event_type('{"name": "X"}')$q$, 'co najmniej 2', 'za krótka nazwa');
select pg_temp.expect_error($q$select admin_save_event_type('{"name": "Warsztaty"}')$q$, 'już istnieje', 'duplikat nazwy odrzucony');
select pg_temp.expect_error($q$select admin_save_event_type('{"name": "warsztaty"}')$q$, 'już istnieje', 'duplikat bez względu na wielkość liter');
select pg_temp.expect_error($q$select admin_save_event_type('{"name": "Nowy", "minutes": 5}')$q$, 'od 15 minut', 'za krótki czas');
select pg_temp.expect_error($q$select admin_save_event_type('{"name": "Nowy", "price": -1}')$q$, 'Cena: od 0', 'ujemna cena');
select pg_temp.expect_error(format('select admin_save_event_type(%L)', jsonb_build_object('name', 'Nowy', 'short', repeat('a', 121))), 'najwyżej 120', 'krótki opis dłuższy niż 120 znaków (limit tabeli)');
select admin_save_event_type(jsonb_build_object('name', 'Ze 120 znakami', 'short', repeat('a', 120))) as t120 \gset
select pg_temp.check((select x->>'health' from jsonb_array_elements(admin_event_types()) x where x->>'id' = :'t120') = 'true', 'nowy rodzaj domyślnie wymaga oświadczenia zdrowotnego');
select admin_delete_event_type(:'t120');
select admin_save_event_type('{"name": "Joga w saunie", "short": "Rozciąganie i oddech", "description": "Zajęcia z instruktorką", "minutes": 90, "price": 60, "health": true}') as t1 \gset
select admin_save_event_type('{"name": "Wieczór kakao"}') as t2 \gset
select pg_temp.check(jsonb_array_length(admin_event_types()) = 5 and (select (x->>'minutes')::int from jsonb_array_elements(admin_event_types()) x where x->>'id' = :'t1') = 90
  and (select (x->>'price')::numeric from jsonb_array_elements(admin_event_types()) x where x->>'id' = :'t1') = 60, 'nowe rodzaje dodane (z domyślnym czasem i ceną)');
select pg_temp.check(admin_event_types()->3->>'name' = 'Joga w saunie' and admin_event_types()->4->>'name' = 'Wieczór kakao', 'nowe rodzaje na końcu listy');
select pg_temp.check(exists (select 1 from jsonb_array_elements(app_events()->'types') x where x->>'id' = :'t1'), 'nowy rodzaj widać na ekranie „Nowe wydarzenie” i u klientów');
-- wydarzenie nowego rodzaju + powielenie
select admin_save_event(jsonb_build_object('typeId', :'t1', 'title', 'Joga o świcie', 'description', 'Przynieś matę', 'start', pg_temp.at(:'d'::date, '07:00'),
  'end', pg_temp.at(:'d'::date, '08:30'), 'capacity', 12, 'price', 60)) as ev \gset
select admin_duplicate_event(:'ev') as ev2 \gset
select pg_temp.check((select count(*) from jsonb_array_elements(app_events(true)->'events') x where x->>'title' = 'Joga o świcie') = 2, 'wydarzenie powielone na kolejny tydzień');
select pg_temp.check((select x->>'start' from jsonb_array_elements(app_events(true)->'events') x where x->>'id' = :'ev2')::timestamptz = pg_temp.at(:'d'::date + 7, '07:00')
  and (select (x->>'capacity')::int from jsonb_array_elements(app_events(true)->'events') x where x->>'id' = :'ev2') = 12, 'kopia: +7 dni, ta sama godzina i limit miejsc');
-- powielenie przez zmianę czasu (30.03.2030 → 03.04.2030): godzina zostaje ta sama
select admin_save_event(jsonb_build_object('typeId', :'t1', 'title', 'Zmiana czasu', 'start', pg_temp.at('2030-03-27'::date, '19:00'),
  'end', pg_temp.at('2030-03-27'::date, '21:00'), 'capacity', 10, 'price', 0)) as evd \gset
select admin_duplicate_event(:'evd') as evd2 \gset
select pg_temp.check((select x->>'start' from jsonb_array_elements(app_events(true)->'events') x where x->>'id' = :'evd2')::timestamptz = pg_temp.at('2030-04-03'::date, '19:00'),
  'powielenie przez zmianę czasu: nadal 19:00 czasu lokalnego');
select pg_temp.expect_error(format('select admin_duplicate_event(%L, 0)', :'ev'), 'od 1 do 366', 'przesunięcie 0 dni odrzucone');
select pg_temp.expect_error(format('select admin_duplicate_event(%L)', :'NOBODY'), 'Nie ma takiego wydarzenia', 'powielenie nieistniejącego');
-- edycja, ukrycie, kolejność
select admin_save_event_type(jsonb_build_object('id', :'t2', 'name', 'Wieczór kakao i kołdry', 'minutes', 180, 'price', null, 'visible', false));
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_events()->'types') x where x->>'id' = :'t2')
  and (select x->>'name' from jsonb_array_elements(admin_event_types()) x where x->>'id' = :'t2') = 'Wieczór kakao i kołdry', 'ukryty rodzaj znika z wyboru, nazwa zmieniona');
select admin_move_event_type(:'t1', -1);
select pg_temp.check(admin_event_types()->2->>'id' = :'t1', 'rodzaj przesunięty o jedno miejsce wyżej');
select admin_move_event_type(:'t1', -1);
select admin_move_event_type(:'t1', -1);
select admin_move_event_type(:'t1', -1);
select pg_temp.check(admin_event_types()->0->>'id' = :'t1', 'przesuwanie zatrzymuje się na początku listy');
-- usuwanie
select pg_temp.expect_error(format('select admin_delete_event_type(%L)', :'t1'), 'nadchodzące wydarzenia', 'rodzaj z nadchodzącymi wydarzeniami nie do usunięcia');
select pg_temp.check(admin_delete_event_type(:'t2') = 'deleted', 'rodzaj bez historii: usunięty');
select admin_remove_event(:'ev'), admin_remove_event(:'ev2'), admin_remove_event(:'evd'), admin_remove_event(:'evd2');
select pg_temp.check(admin_delete_event_type(:'t1') in ('deleted', 'archived'), 'rodzaj po odwołaniu wydarzeń: usunięty albo w archiwum');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(admin_event_types()) x where x->>'id' in (:'t1', :'t2')), 'usunięte rodzaje znikają z panelu');
select pg_temp.check(jsonb_array_length(admin_event_types()) = 3, 'zostają 3 rodzaje z katalogu');
select admin_save_event_type('{"name": "Rodzaj z historią"}') as thist \gset
reset role; reset test.uid;
-- wydarzenie, które już się odbyło (historia): rodzaj trafi do archiwum
\c - postgres
\ir _helpers.sql
insert into sessions (service_id, resource_id, title, starts_at, ends_at, capacity, price, kind)
  values (:'thist', (select zone_id from sauna_config()), 'Dawne wydarzenie', now() - interval '3 days', now() - interval '3 days' + interval '2 hours', 10, 0, 'event');
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.check(admin_delete_event_type(:'thist') = 'archived', 'rodzaj z historią wydarzeń: archiwum, nie kasowanie');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(admin_event_types()) x where x->>'id' = :'thist')
  and not exists (select 1 from jsonb_array_elements(app_events()->'types') x where x->>'id' = :'thist'), 'zarchiwizowany rodzaj znika z panelu i z wyboru');
select admin_save_event_type('{"name": "Rodzaj z historią"}') as thist2 \gset
select pg_temp.check(:'thist2' <> :'thist', 'po archiwizacji można dodać rodzaj o tej samej nazwie');
select admin_delete_event_type(:'thist2');
reset role; reset test.uid;

\c - postgres
\ir _helpers.sql
select pg_temp.check(not has_function_privilege('anon', 'admin_save_event_type(jsonb)', 'execute') and not has_function_privilege('anon', 'admin_duplicate_event(uuid,int,boolean)', 'execute')
  and not has_function_privilege('anon', 'admin_delete_event_type(uuid)', 'execute') and not has_function_privilege('anon', 'admin_move_event_type(uuid,int)', 'execute'),
  'uprawnienia: tylko dla zalogowanych właścicieli');
