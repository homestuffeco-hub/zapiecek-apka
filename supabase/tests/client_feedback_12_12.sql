-- Testy migracji 0037–0039 (uwagi Pawła z 12.12.2026):
--   0037 układ ekranu głównego; 0038 opis sauny, cena na każdy wieczór, powielanie cen, wydarzenie zajmuje wieczór;
--   0039 wynajem na wyłączność tylko w dniu, w którym właściciel zamknął wieczór, w godzinach tego dnia.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
select ((now() at time zone 'Europe/Warsaw')::date + 3)::text as d3 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 4)::text as d4 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 8)::text as d8 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 9)::text as d9 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 10)::text as d10 \gset

\c - tester
\ir _helpers.sql
-- ---------- 0037: ekran główny ----------
set role anon;
select pg_temp.check(app_home_layout() = '{}'::jsonb, 'ekran główny: domyślnie brak układu (aplikacja użyje swojego)');
select pg_temp.expect_error($q$select admin_save_home_layout('{"panels": []}')$q$, 'permission denied', 'niezalogowany nie układa ekranu');
reset role;
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error($q$select admin_save_home_layout('{"panels": []}')$q$, 'Tylko właściciel', 'klient nie układa ekranu');
set test.uid = :'OWNER';
select pg_temp.check(jsonb_array_length(admin_save_home_layout('{"panels": [
  {"id": "promocje", "hidden": false}, {"id": "wydarzenia", "hidden": true},
  {"id": "wlasny-1", "title": "Ognisko w piątek", "text": "Zapraszamy", "button": "Zobacz", "to": "/wydarzenia", "image": "site/ognisko.jpg"}]}')->'panels') = 3, 'właściciel zapisuje układ (gotowe i własny panel)');
select pg_temp.check(app_home_layout()->'panels'->1->>'hidden' = 'true' and app_home_layout()->'panels'->2->>'title' = 'Ognisko w piątek', 'układ zapisany w ustawieniach');
select pg_temp.expect_error($q$select admin_save_home_layout('{"panels": [{"id": "Zły Id!"}]}')$q$, 'Nieprawidłowy panel', 'zły identyfikator panelu');
select pg_temp.expect_error($q$select admin_save_home_layout('{"panels": [{"id": "wlasny-2", "title": ""}]}')$q$, 'musi mieć tytuł', 'własny panel bez tytułu');
select pg_temp.expect_error($q$select admin_save_home_layout('{"panels": [{"id": "wlasny-3", "title": "X", "to": "/panel"}]}')$q$, 'Nieprawidłowy cel', 'przycisk tylko do ekranów aplikacji');
select pg_temp.expect_error($q$select admin_save_home_layout('{"panels": [{"id": "wlasny-4", "title": "X", "image": "http://zly.pl/a.jpg"}]}')$q$, 'Nieprawidłowe zdjęcie', 'zdjęcie tylko z katalogu site/');
select pg_temp.expect_error($q$select admin_save_home_layout('{}')$q$, 'Brak listy paneli', 'brak listy paneli');
reset role; reset test.uid;

-- ---------- 0038: opis sauny ----------
set role anon;
select pg_temp.check(app_sauna_page() = '{}'::jsonb, 'opis sauny: domyślnie pusty, czytelny bez logowania');
reset role;
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error($q$select admin_save_sauna_page('{"text": "x"}')$q$, 'Tylko właściciel', 'klient nie pisze opisu sauny');
set test.uid = :'OWNER';
select pg_temp.check(admin_save_sauna_page('{"text": "Dwie sauny, basen i ognisko.", "photos": ["site/sauna1.jpg"]}')->>'text' = 'Dwie sauny, basen i ognisko.', 'właściciel zapisuje opis sauny');
select pg_temp.expect_error($q$select admin_save_sauna_page('{"text": "x", "photos": ["../sekret.jpg"]}')$q$, 'Nieprawidłowe zdjęcie', 'zdjęcie spoza site/ odrzucone');
select pg_temp.expect_error(format('select admin_save_sauna_page(%L)', jsonb_build_object('text', repeat('a', 2001))), 'najwyżej 2000', 'opis dłuższy niż 2000 znaków');
select pg_temp.expect_error(format('select admin_save_sauna_page(%L)', jsonb_build_object('text', 'x', 'photos', (select jsonb_agg('site/f' || i || '.jpg') from generate_series(1, 11) i))), 'Najwyżej 10', 'więcej niż 10 zdjęć');
reset role; reset test.uid;
set role anon;
select pg_temp.check(app_sauna_page()->>'text' = 'Dwie sauny, basen i ognisko.', 'klienci widzą opis sauny');
reset role;

-- ---------- 0038: cena na każdy wieczór i powielanie na następny tydzień ----------
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error(format('select admin_set_evening_price(%L::date, 80)', :'d3'), 'Tylko właściciel', 'klient nie ustawia ceny wieczoru');
set test.uid = :'OWNER';
select admin_set_evening_price(:'d3'::date, 80);
select pg_temp.expect_error(format('select admin_set_evening_price(%L::date, 80)', ((now() at time zone 'Europe/Warsaw')::date - 1)::text), 'od dziś w przód', 'cena wieczoru z przeszłości');
select pg_temp.expect_error(format('select admin_set_evening_price(%L::date, 20000)', :'d3'), 'od 0 do 10', 'cena wieczoru za wysoka');
select pg_temp.check(admin_copy_week_prices(:'d3'::date) = 1, 'powielenie cen: skopiowano 1 wieczór na kolejny tydzień');
select pg_temp.check(admin_copy_week_prices(:'d3'::date) = 1, 'powielenie można powtórzyć (cena nadpisana, nie dubluje)');
reset role; reset test.uid;

-- ---------- 0038: wydarzenie zajmuje wieczór ----------
set role authenticated;
set test.uid = :'OWNER';
select app_events()->'types'->0->>'id' as t_noc \gset
select admin_save_event(jsonb_build_object('typeId', :'t_noc', 'title', 'Noc saunowa', 'description', 'Ceremonie',
  'start', pg_temp.at(:'d4'::date, '18:00'), 'end', pg_temp.at(:'d4'::date, '22:00'), 'capacity', 20, 'price', 120)) as ev1 \gset
set test.uid = :'A';
select pg_temp.expect_error(format('select book_sauna_evening(%L::date, 1)', :'d4'), 'jest wydarzenie', 'w dniu wydarzenia nie ma wejść na wieczór');
reset role; reset test.uid;

-- ---------- 0039: wynajem tylko w dniu zamkniętego wieczoru ----------
set role anon;
select pg_temp.expect_error(format($q$select submit_private_sauna('{"packages": ["dry"], "people": 4, "date": "%s", "time": "18:00", "name": "Jan", "phone": "600100200"}')$q$, :'d8'),
  'otwarta dla wszystkich', 'wynajem w dniu, w którym sauna jest otwarta dla wszystkich — odrzucony');
reset role;
set role authenticated;
set test.uid = :'OWNER';
select admin_set_sauna_evening(:'d9'::date, true) as ev9 \gset
select admin_set_sauna_evening(:'d10'::date, false) as ev10 \gset
reset role; reset test.uid;
set role anon;
select pg_temp.expect_error(format($q$select submit_private_sauna('{"packages": ["dry"], "people": 4, "date": "%s", "time": "18:00", "name": "Jan", "phone": "600100200"}')$q$, :'d9'),
  'wieczór w saunie dla wszystkich', 'otwarty wieczór blokuje wynajem nawet bez zapisów');
select pg_temp.expect_error(format($q$select submit_private_sauna('{"packages": ["dry"], "people": 4, "date": "%s", "time": "12:00", "name": "Jan", "phone": "600100200"}')$q$, :'d10'),
  'wynajem jest możliwy w godzinach', 'zamknięty wieczór: wynajem tylko w godzinach tego dnia');
select pg_temp.check((submit_private_sauna(format('{"packages": ["dry"], "people": 4, "date": "%s", "time": "18:00", "name": "Jan", "phone": "600100200"}', :'d10')::jsonb)->>'id') is not null,
  'zamknięty wieczór: wynajem w godzinach tego dnia przyjęty');
reset role;
