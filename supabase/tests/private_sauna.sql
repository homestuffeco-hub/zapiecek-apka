-- Testy migracji 0028: sauna na wyłączność — cennik z kartki właściciela, kalkulator, prośba o termin,
-- potwierdzenie blokuje tylko strefę saun, statusy dla klienta, uprawnienia.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now());
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now());
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
-- dzień za tydzień (wtorek): Jan 17:00–20:00, Ala 20:00–23:00.
select (pg_temp.next_dow(2) + 7)::text as d \gset

-- ---------- kalkulator (funkcja wewnętrzna, sprawdzana jako właściciel bazy) ----------
select pg_temp.check((rental_quote('{dry}', 4, 0)->>'total')::numeric = 240, 'sucha: 4 osoby = 240 zł');
select pg_temp.check((rental_quote('{dry}', 5, 0)->>'total')::numeric = 300, 'sucha: 5. osoba +60 zł');
select pg_temp.check((rental_quote('{dry}', 10, 0)->>'total')::numeric = 600, 'sucha: 10 osób = 240 + 6 × 60');
select pg_temp.check((rental_quote('{dry}', 11, 0)->>'total')::numeric = 600, 'sucha: 11. osoba gratis');
select pg_temp.check((rental_quote('{dry}', 15, 0)->>'total')::numeric = 840, 'sucha: 15 osób = 840 zł');
select pg_temp.check((rental_quote('{dry}', 15, 0)->'items'->0->>'whisksFree')::boolean and (rental_quote('{dry}', 15, 5)->>'total')::numeric = 840,
  'sucha: witki zawsze gratis');
select pg_temp.expect_error($q$select rental_quote('{dry}', 16, 0)$q$, 'najwyżej 15 osób', 'sucha: najwyżej 15 osób');
select pg_temp.check((rental_quote('{wet}', 4, 0)->>'total')::numeric = 250 and (rental_quote('{wet}', 4, 0)->>'hours')::int = 3, 'mokra: 250 zł, 3 h');
select pg_temp.check((rental_quote('{wet}', 4, 2)->>'total')::numeric = 300, 'mokra bez kompletu: 2 witki +50 zł');
select pg_temp.check((rental_quote('{wet}', 4, 5)->>'total')::numeric = 330, 'mokra bez kompletu: każda kolejna witka +10 zł');
select pg_temp.check((rental_quote('{wet}', 6, 20)->>'total')::numeric = 250 and (rental_quote('{wet}', 6, 20)->>'hours')::int = 4,
  'mokra w komplecie (6 osób): 4 h i witki bez limitu gratis');
select pg_temp.expect_error($q$select rental_quote('{wet}', 7, 0)$q$, 'najwyżej 6 osób', 'mokra: najwyżej 6 osób');
select pg_temp.check((rental_quote('{jacuzzi}', 1, 0)->>'total')::numeric = 300 and (rental_quote('{jacuzzi}', 30, 0)->>'total')::numeric = 300,
  'jacuzzi: 300 zł bez względu na liczbę osób');
select pg_temp.check((rental_quote('{dry,jacuzzi}', 8, 0)->>'total')::numeric = 780 and (rental_quote('{dry,wet}', 6, 0)->>'hours')::int = 4,
  'kilka pozycji: suma cen, czas najdłuższej');
select pg_temp.expect_error($q$select rental_quote('{}', 4, 0)$q$, 'Wybierz', 'bez wybranej pozycji — błąd');
select pg_temp.expect_error($q$select rental_quote('{dry,dry}', 4, 0)$q$, 'raz', 'ta sama pozycja dwa razy — błąd');

\c - tester
\ir _helpers.sql
-- ---------- klient bez logowania ----------
set role anon;
select pg_temp.check(jsonb_array_length(app_rental()->'packages') = 3 and app_rental()->>'openFrom' = '10:00', 'cennik widoczny bez logowania (3 pozycje)');
select pg_temp.expect_error($q$select rental_quote('{dry}', 4, 0)$q$, 'permission denied', 'kalkulator bazy nie jest publiczny');
select pg_temp.expect_error($q$select admin_save_rental_settings('{}')$q$, 'permission denied', 'niezalogowany nie zmieni cennika');
select pg_temp.expect_error(format($q$select submit_private_sauna('{"packages": ["dry"], "people": 4, "date": "%s", "time": "12:00", "name": "Jan", "phone": ""}')$q$, :'d'),
  'telefonu', 'telefon wymagany');
select pg_temp.expect_error(format($q$select submit_private_sauna('{"packages": ["dry"], "people": 4, "date": "%s", "time": "21:00", "name": "Jan", "phone": "600100200"}')$q$, :'d'),
  'najpóźniej o 20:00', 'koniec po godzinach wynajmu — odrzucone');
-- prośby do 22:00 dnia poprzedniego (0085); w transakcji z rollback, żeby nie zostawić dodatkowych próśb
begin;
select set_config('push.test_now', pg_temp.at(:'d'::date - 3, '21:00')::text, true) as x \gset
select pg_temp.expect_error(format($q$select submit_private_sauna('{"packages": ["dry"], "people": 4, "date": "%s", "time": "20:00", "name": "Jan", "phone": "600100200"}')$q$, :'d'::date - 3),
  'najpóźniej dzień wcześniej, do 22:00', 'na dziś za późno na prośbę');
select pg_temp.check(submit_private_sauna(format('{"packages": ["dry"], "people": 4, "date": "%s", "time": "10:00", "name": "Jan", "phone": "600100200"}', :'d'::date - 2)::jsonb) ? 'id',
  'o 21:00 prośba na jutro przechodzi');
select set_config('push.test_now', pg_temp.at(:'d'::date - 3, '22:30')::text, true) as x \gset
select pg_temp.expect_error(format($q$select submit_private_sauna('{"packages": ["dry"], "people": 4, "date": "%s", "time": "20:00", "name": "Jan", "phone": "600100200"}')$q$, :'d'::date - 2),
  'najpóźniej dzień wcześniej, do 22:00', 'o 22:30 na jutro za późno');
select pg_temp.check(submit_private_sauna(format('{"packages": ["dry"], "people": 4, "date": "%s", "time": "10:00", "name": "Jan", "phone": "600100200"}', :'d'::date - 1)::jsonb) ? 'id',
  'o 22:30 prośba na pojutrze przechodzi');
rollback;
select pg_temp.check((submit_private_sauna(format('{"packages": ["wet", "jacuzzi"], "people": 4, "whisks": 3, "date": "%s", "time": "17:00", "name": "Jan Gość", "phone": "600 100 200"}', :'d')::jsonb)->>'total')::numeric = 610,
  'prośba bez konta: mokra 250 + 2 witki 50 + 1 witka 10 + jacuzzi 300 = 610 zł');
reset role;

-- ---------- klientka z kontem ----------
set role authenticated;
set test.uid = :'A';
select (submit_private_sauna(format('{"packages": ["dry"], "people": 11, "date": "%s", "time": "20:00", "name": "Ala Nowak", "phone": "+48 600 700 800", "message": "Urodziny"}', :'d')::jsonb)->>'id') as ra \gset
select pg_temp.check(jsonb_array_length(app_my_rentals()) = 1 and app_my_rentals()->0->>'status' = 'new' and (app_my_rentals()->0->>'quote')::numeric = 600,
  'Ala widzi swoją prośbę: czeka, 600 zł (11. osoba gratis)');
select pg_temp.expect_error($q$select admin_inquiries()$q$, 'Tylko właściciel', 'klient nie widzi cudzych zapytań');
select pg_temp.expect_error($q$select resource_block(null, null, null)$q$, 'permission denied', 'blokada strefy niedostępna z aplikacji');
set test.uid = :'B';
select pg_temp.check(jsonb_array_length(app_my_rentals()) = 0, 'Ola nie widzi prośby Ali');
select pg_temp.expect_error(format('select cancel_my_rental_request(%L)', :'ra'), 'Nie ma takiej', 'Ola nie wycofa prośby Ali');

-- ---------- właściciel ----------
set test.uid = :'OWNER';
select pg_temp.check((select count(*) from jsonb_array_elements(admin_inquiries()) e where e->>'kind' = 'sauna') = 2, 'właściciel widzi 2 prośby o saunę');
select pg_temp.check(exists (select 1 from jsonb_array_elements(admin_inquiries()) e where e->>'id' = :'ra' and e->'packages'->0->>'name' = 'Duża sauna sucha'
  and (e->>'quote')::numeric = 600 and e->>'when' like '%20:00–23:00'), 'prośba z pozycjami, ceną i godzinami');
select pg_temp.check((select admin_accept_inquiry(:'ra', lower(q.wanted), upper(q.wanted)) is not null from venue_inquiries q where q.id = :'ra'), 'właściciel potwierdza termin');
select pg_temp.check((select price from venue_inquiries where id = :'ra') = 600, 'cena z kalkulatora zapisana jako cena wynajmu');
select pg_temp.check((select count(*) from resource_reservations rr join venue_inquiries q on q.booking_id = rr.booking_id
                      where q.id = :'ra' and rr.active) = 1
  and not exists (select 1 from resource_reservations rr join venue_inquiries q on q.booking_id = rr.booking_id join resources r on r.id = rr.resource_id
                  where q.id = :'ra' and r.kind = 'massage_room'), 'zablokowana tylko strefa saun — gabinety wolne');
select pg_temp.check(exists (select 1 from jsonb_array_elements(app_day_agenda(:'d'::date)->'rentals') e where e->>'name' like 'Sauna na wyłączność: Ala Nowak%'),
  'plan dnia pokazuje saunę na wyłączność');
select pg_temp.expect_error($q$select admin_save_rental_settings('{"packages": [{"name": "X", "price": 10, "hours": 3}]}')$q$, 'od 2 do 60', 'za krótka nazwa pozycji');
select pg_temp.expect_error($q$select admin_save_rental_settings('{"packages": [{"name": "Sucha", "price": -5, "hours": 3}]}')$q$, 'cena: od 0', 'ujemna cena odrzucona');
select pg_temp.expect_error($q$select admin_save_rental_settings('{"openFrom": "20:00", "openTo": "10:00"}')$q$, 'później', 'godziny wynajmu odwrotnie — odrzucone');
select pg_temp.check(admin_save_rental_settings(jsonb_set(admin_rental_settings(), '{packages,2,price}', '350'))->'packages'->2->>'price' = '350',
  'właściciel zmienia cenę jacuzzi');
reset role; reset test.uid;
set role anon;
select pg_temp.check(app_rental()->'packages'->2->>'price' = '350', 'klienci widzą nową cenę');
select pg_temp.check(jsonb_array_length(app_rental()->'busy') = 1, 'zajęty termin widoczny w kalendarzu (bez danych klienta)');
select pg_temp.check(not (app_rental()->'busy'->0 ? 'name'), 'zajęty termin bez nazwiska');
select pg_temp.expect_error(format($q$select submit_private_sauna('{"packages": ["jacuzzi"], "people": 2, "date": "%s", "time": "20:00", "name": "Ewa", "phone": "600100300"}')$q$, :'d'),
  'zajęty', 'nakładający się termin — odrzucony');
reset role;
-- właściciel zamyka wieczór dopiero teraz: zamknięty dzień nie przyjmuje próśb o wynajem (0067)
set role authenticated;
set test.uid = :'OWNER';
select admin_set_sauna_evening(:'d'::date, false) as closed \gset
reset role; reset test.uid;

-- wieczór w saunie w czasie wynajmu: zapis niemożliwy
set role authenticated;
set test.uid = :'B';
select pg_temp.expect_error(format('select book_sauna_evening(%L, 1)', :'d'), 'nieczynna', 'dzień wynajmu: wieczór zamknięty — zapis niemożliwy');
-- wycofanie po potwierdzeniu — tylko telefonicznie
set test.uid = :'A';
select pg_temp.expect_error(format('select cancel_my_rental_request(%L)', :'ra'), 'zadzwoń', 'potwierdzonej prośby klient nie wycofa sam');
select pg_temp.check(app_my_rentals()->0->>'status' = 'accepted', 'Ala widzi: potwierdzone');
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check(exists (select 1 from push_messages m where m.user_id = :'A' and m.title like 'Sauna na wyłączność potwierdzona%'),
  'Ala dostała powiadomienie o potwierdzeniu');
select pg_temp.check((select count(*) from push_messages m where m.user_id = :'OWNER' and m.title like 'Sauna na wyłączność — nowa prośba%') = 2,
  'właściciel dostał powiadomienie o każdej prośbie');
