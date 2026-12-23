-- Testy migracji 0007: wieczory w saunie, wydarzenia, lista oczekujących, goście z telefonu.
-- Baza: migracje + seed_zapiecek.sql + seed_sauna_events.sql. Daty liczone od dziś (zawsze w przyszłości).
\ir _helpers.sql

-- konta: właściciel (z zaproszenia, patrz run_local.sh), klienci A, B, C, D
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000c001', 'klient.a@example.com', now());
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000c002', 'klient.b@example.com', now());
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000c003', 'klient.c@example.com', now());
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000c004', 'klient.d@example.com', now());
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
\set C '00000000-0000-0000-0000-00000000c003'
\set D '00000000-0000-0000-0000-00000000c004'
select pg_temp.next_dow(1) as mon, pg_temp.next_dow(2) as tue, pg_temp.next_dow(3) as wed, pg_temp.next_dow(4) as thu,
       pg_temp.next_dow(5) as fri, pg_temp.next_dow(6) as sat, pg_temp.next_dow(7) as sun, pg_temp.next_dow(1) + 7 as mon2 \gset

-- ===== Właściciel bazy (connector): stan startowy =====
select pg_temp.check(jsonb_array_length(app_sauna_evenings()->'evenings') = 14, '14 wieczorów na start');
select pg_temp.check((select bool_and(e->>'status' = 'open') from jsonb_array_elements(app_sauna_evenings()->'evenings') e
  where (e->>'date')::date > (now() at time zone 'Europe/Warsaw')::date), 'wszystkie przyszłe wieczory otwarte (codziennie)');
select pg_temp.check((app_sauna_evenings()->>'capacity')::int = 23 and app_sauna_evenings()->'price' = 'null'::jsonb,
  'limit 23 osoby, cena do ustawienia');
select pg_temp.check((pg_temp.ev(:'tue')->>'start')::timestamptz = pg_temp.at(:'tue', '17:00')
  and (pg_temp.ev(:'tue')->>'end')::timestamptz = pg_temp.at(:'tue', '23:00'), 'wieczór 17:00–23:00 czasu polskiego');
select pg_temp.check(app_sauna_evenings()->>'description' like 'Sauna sucha%Ognisko', 'opis: co jest w cenie');
select pg_temp.check((select array_agg((e->>'start')::timestamptz order by e->>'date') from jsonb_array_elements(app_sauna_evenings('2027-03-27', 2)->'evenings') e)
  = array['2027-03-27 16:00+00', '2027-03-28 15:00+00']::timestamptz[], 'zmiana czasu w marcu: 17:00 w obu dniach');
select pg_temp.check((select array_agg((e->>'start')::timestamptz order by e->>'date') from jsonb_array_elements(app_sauna_evenings('2027-10-30', 2)->'evenings') e)
  = array['2027-10-30 15:00+00', '2027-10-31 16:00+00']::timestamptz[], 'zmiana czasu w październiku: 17:00 w obu dniach');
select pg_temp.expect_error($q$select app_sauna_evenings(null, 100)$q$, 'od 1 do 62', 'zakres dni ograniczony');
select pg_temp.check(jsonb_array_length(app_events()->'types') = 3 and jsonb_array_length(app_events()->'events') = 0,
  'wydarzenia: 3 rodzaje, jeszcze bez wydarzeń');
select app_events()->'types'->0->>'id' as t_noc, app_events()->'types'->1->>'id' as t_cer, app_events()->'types'->2->>'id' as t_war \gset

-- ===== Z aplikacji =====
\c - tester
\ir _helpers.sql
set role authenticated;

-- --- klienci rezerwują wtorek ---
set test.uid = :'A';
select pg_temp.check(book_sauna_evening(:'tue', 2) is not null, 'A rezerwuje wtorek dla 2 osób');
select pg_temp.check((pg_temp.ev(:'tue')->>'taken')::int = 2 and (pg_temp.ev(:'tue')->>'left')::int = 21
  and (pg_temp.ev(:'tue')->>'mine')::int = 2 and pg_temp.ev(:'tue')->>'sessionId' is not null, 'wtorek: 2 zajęte, 21 wolnych, „moje” 2');
select pg_temp.check((select e->>'service' = 'Wieczór w saunie' and (e->>'seats')::int = 2
  and (e->>'start')::timestamptz = pg_temp.at(:'tue', '17:00') from jsonb_array_elements(app_my_bookings()) e where e->>'kind' = 'sauna'),
  'A widzi wieczór w swoich rezerwacjach');
select pg_temp.check(book_appointment(md5('zapiecek:s-plecy')::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid,
  (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 14 hours') at time zone 'Europe/Warsaw',
  '{}', null, md5('zapiecek:v-plecy-30')::uuid) is not null, 'A rezerwuje też masaż');
select pg_temp.check((select e->>'therapist' = 'Ania' and e->>'room' = 'Gabinet 1' and (e->>'minutes')::int = 30
  and (e->>'end')::timestamptz - (e->>'start')::timestamptz = interval '30 minutes' and e->'seats' = 'null'::jsonb
  from jsonb_array_elements(app_my_bookings()) e where e->>'kind' = 'masaz'), 'masaż w rezerwacjach: Ania, Gabinet 1, 30 min');
select pg_temp.check(book_sauna_evening(:'mon', 1) is not null, 'A rezerwuje też poniedziałek');

set test.uid = :'B';
select pg_temp.expect_error(format('select book_sauna_evening(%L::date, 21)', :'tue'), 'od 1 do 20 osób', 'jedna rezerwacja: najwyżej 20 osób');
select book_sauna_evening(:'tue', 20) as b_booking \gset
select pg_temp.check(:'b_booking' is not null, 'B rezerwuje 20 osób');
select pg_temp.expect_error(format('select book_sauna_evening(%L::date, 1)', :'tue'), 'najwyżej 20 miejsc', 'B: ponad 20 miejsc łącznie na ten sam wieczór — odmowa');
set test.uid = :'D';
select pg_temp.expect_error(format('select book_sauna_evening(%L::date, 2)', :'tue'), 'Wolnych miejsc: 1', 'nadsprzedaż zablokowana');
select pg_temp.check(book_sauna_evening(:'tue', 1) is not null, 'D bierze ostatnie miejsce');
select pg_temp.check(pg_temp.ev(:'tue')->>'status' = 'full' and (pg_temp.ev(:'tue')->>'left')::int = 0, 'wtorek pełny');
select pg_temp.expect_error(format('select book_sauna_evening(%L::date, 1)', :'tue'), 'Brak wolnych miejsc', 'pełny wieczór: brak miejsc');
select pg_temp.expect_error($q$select book_sauna_evening(current_date - 1, 1)$q$, 'już minął', 'miniony wieczór odrzucony');
select pg_temp.expect_error($q$select book_sauna_evening(current_date + 200, 1)$q$, 'pół roku', 'zapisy najwyżej pół roku naprzód');
select pg_temp.expect_error($q$select book_sauna_evening(current_date + 3, 0)$q$, 'od 1 do 20 osób', 'zero osób odrzucone');

-- --- lista oczekujących ---
set test.uid = :'C';
select join_waitlist((pg_temp.ev(:'tue')->>'sessionId')::uuid, 2);
select join_waitlist((pg_temp.ev(:'tue')->>'sessionId')::uuid, 3);
select pg_temp.check((pg_temp.ev(:'tue')->>'waiting')::int = 1 and (pg_temp.ev(:'tue')->>'meWaiting')::boolean,
  'C na liście oczekujących (ponowny zapis bez duplikatu)');
set test.uid = :'A';
select pg_temp.check(not (pg_temp.ev(:'tue')->>'meWaiting')::boolean, 'A nie jest na liście oczekujących');
select pg_temp.expect_error(format('select cancel_booking(%L::uuid)', :'b_booking'), 'Nie ma takiej rezerwacji', 'A nie odwoła cudzej rezerwacji');
select cancel_booking((select (e->>'id')::uuid from jsonb_array_elements(app_my_bookings()) e where e->>'kind' = 'sauna'
  and (e->>'start')::timestamptz = pg_temp.at(:'tue', '17:00')));
select pg_temp.check((pg_temp.ev(:'tue')->>'left')::int = 2 and pg_temp.ev(:'tue')->>'status' = 'open', 'odwołanie A zwalnia 2 miejsca');
set test.uid = :'C';
select pg_temp.check(book_sauna_evening(:'tue', 2) is not null, 'C rezerwuje zwolnione miejsca');
select pg_temp.check((pg_temp.ev(:'tue')->>'waiting')::int = 0, 'C schodzi z listy oczekujących');

-- --- klient nie ma dostępu do panelu ani funkcji wewnętrznych ---
select pg_temp.expect_error($q$select admin_set_sauna_evening(current_date + 2, false)$q$, 'Tylko właściciel', 'klient nie zamknie wieczoru');
select pg_temp.expect_error($q$select admin_save_sauna_settings('{"price": 1}')$q$, 'Tylko właściciel', 'klient nie zmieni ceny');
select pg_temp.expect_error($q$select admin_session_guests(null, current_date + 1)$q$, 'Tylko właściciel', 'klient nie zobaczy listy gości');
select pg_temp.expect_error($q$select admin_add_guest(null, current_date + 1, 1, 'X')$q$, 'Tylko właściciel', 'klient nie dopisze gościa');
select pg_temp.expect_error($q$select admin_save_event('{}')$q$, 'Tylko właściciel', 'klient nie doda wydarzenia');
select pg_temp.expect_error($q$select admin_remove_event(gen_random_uuid())$q$, 'Tylko właściciel', 'klient nie usunie wydarzenia');
select pg_temp.expect_error($q$select session_book(gen_random_uuid(), 1, null, null, null, 'app', true)$q$, 'permission denied', 'rezerwacja z pominięciem zasad niedostępna');
select pg_temp.expect_error($q$select ensure_sauna_evening(current_date + 5)$q$, 'permission denied', 'funkcje wewnętrzne niedostępne');

-- --- właściciel w aplikacji: pojedyncze wieczory ---
set test.uid = :'OWNER';
select pg_temp.check(admin_set_sauna_evening(:'wed', false) is not null, 'właściciel zamyka środę');
select pg_temp.check(pg_temp.ev(:'wed')->>'status' = 'closed', 'środa zamknięta');
set test.uid = :'A';
select pg_temp.expect_error(format('select book_sauna_evening(%L::date, 1)', :'wed'), 'nieczynna', 'zamknięty wieczór: brak rezerwacji');
set test.uid = :'OWNER';
select pg_temp.expect_error(format('select admin_set_sauna_evening(%L::date, false)', :'tue'), 'najpierw odwołaj', 'wieczoru z gośćmi nie da się zamknąć');
select pg_temp.expect_error(format('select admin_set_sauna_evening(%L::date, true, 10)', :'tue'), 'nie może być mniejszy', 'limit nie mniejszy niż liczba gości');
select pg_temp.expect_error(format('select admin_set_sauna_evening(%L::date, true)', current_date - 2), 'Minionych', 'minionych wieczorów się nie zmienia');
select pg_temp.check(admin_set_sauna_evening(:'thu', true, 30) is not null, 'właściciel zmienia limit na czwartek');
select pg_temp.check((pg_temp.ev(:'thu')->>'capacity')::int = 30 and (pg_temp.ev(:'thu')->>'override')::boolean, 'czwartek: limit 30');
select pg_temp.check(admin_set_sauna_evening(:'wed', true) is not null, 'właściciel otwiera środę');
select pg_temp.check(pg_temp.ev(:'wed')->>'status' = 'open', 'środa otwarta ponownie');

-- --- goście z telefonu ---
select admin_add_guest(null, :'fri', 3, ' Jan Telefon ', '600 100 200') as phone_booking \gset
select pg_temp.check((admin_session_guests(null, :'fri')->'guests') @> '[{"name": "Jan Telefon", "note": "tel. 600 100 200", "seats": 3, "source": "admin"}]',
  'gość z telefonu na liście gości');
select pg_temp.check((pg_temp.ev(:'fri')->>'taken')::int = 3, 'gość z telefonu zajmuje miejsca');
select pg_temp.expect_error(format('select admin_add_guest(null, %L::date, 1, %L)', :'fri', ' '), 'Wpisz imię', 'gość bez nazwiska odrzucony');
select pg_temp.check(jsonb_array_length(admin_session_guests(null, :'tue')->'guests') = 3
  and (admin_session_guests(null, :'tue')->'guests') @> '[{"seats": 20, "email": "klient.b@example.com"}]', 'właściciel widzi gości wtorku');
select pg_temp.check(jsonb_array_length(admin_session_guests(null, :'sun')->'guests') = 0, 'pusty wieczór: brak gości');
select cancel_booking(:'phone_booking');
select pg_temp.check((pg_temp.ev(:'fri')->>'taken')::int = 0, 'właściciel odwołuje gościa');
select pg_temp.check(admin_add_guest(null, :'sat', 23, 'Firma XYZ') is not null, 'właściciel dopisuje grupę 23 osób');
select pg_temp.check(pg_temp.ev(:'sat')->>'status' = 'full', 'sobota pełna');

-- --- ustawienia: cena, limit, godziny (poniedziałek zamknięty, wtorek od 18, sobota od 16) ---
select pg_temp.expect_error($q$select admin_save_sauna_settings('{"capacity": 0}')$q$, 'od 1 do 500', 'limit 0 odrzucony');
select pg_temp.expect_error($q$select admin_save_sauna_settings('{"price": -5}')$q$, 'od 0 do 10 000', 'ujemna cena odrzucona');
select pg_temp.expect_error($q$select admin_save_sauna_settings('{"price": "dużo"}')$q$, 'liczbą', 'cena z literami odrzucona');
select pg_temp.expect_error($q$select admin_save_sauna_settings('{"hours": {"1": ["23:00", "17:00"]}}')$q$, 'później niż początek', 'koniec przed początkiem odrzucony');
select pg_temp.expect_error($q$select admin_save_sauna_settings('{"hours": {"9": ["17:00", "23:00"]}}')$q$, 'dzień tygodnia', 'zły dzień tygodnia odrzucony');
select pg_temp.expect_error($q$select admin_save_sauna_settings('{"hours": {"1": ["siedemnasta", "23:00"]}}')$q$, 'GG:MM', 'zła godzina odrzucona');
select pg_temp.check(jsonb_typeof(app_sauna_evenings()->'hours'->'1') = 'array', 'odrzucone zmiany niczego nie psują');
select pg_temp.check((admin_save_sauna_settings('{"price": 79, "capacity": 25, "hours": {"0": ["17:00", "23:00"], "2": ["18:00", "23:00"],
  "3": ["17:00", "23:00"], "4": ["17:00", "23:00"], "5": ["17:00", "23:00"], "6": ["16:00", "23:00"]}}')->>'keptWithGuests')::int = 1,
  'ustawienia zapisane; 1 poniedziałek z gośćmi zostaje otwarty');
select pg_temp.check((app_sauna_evenings()->>'price')::numeric = 79 and (app_sauna_evenings()->>'capacity')::int = 25, 'cena 79 zł, limit 25');
select pg_temp.check(not (app_sauna_evenings()->'hours' ? '1') and app_sauna_evenings()->'hours'->'2' = '["18:00", "23:00"]', 'godziny tygodniowe zapisane');
select pg_temp.check(pg_temp.ev(:'mon')->>'status' = 'open' and (pg_temp.ev(:'mon')->>'taken')::int = 1, 'poniedziałek z gościem nie zamyka się sam');
select pg_temp.check(pg_temp.ev(:'mon2')->>'status' = 'closed', 'kolejny poniedziałek zamknięty');
select pg_temp.check((pg_temp.ev(:'tue')->>'start')::timestamptz = pg_temp.at(:'tue', '18:00')
  and (pg_temp.ev(:'tue')->>'capacity')::int = 25 and (pg_temp.ev(:'tue')->>'left')::int = 2, 'wtorek z gośćmi: od 18:00, limit 25');
select pg_temp.check((pg_temp.ev(:'sat')->>'start')::timestamptz = pg_temp.at(:'sat', '16:00')
  and (pg_temp.ev(:'sat')->>'capacity')::int = 25 and pg_temp.ev(:'sat')->>'status' = 'open', 'sobota: od 16:00, limit 25, są 2 miejsca');
select pg_temp.check((pg_temp.ev(:'thu')->>'capacity')::int = 30, 'czwartek ustawiony ręcznie zostaje z limitem 30');
select pg_temp.check((admin_save_sauna_settings('{"hours": {"0": ["17:00", "23:00"], "2": ["18:00", "23:00"], "3": ["17:00", "23:00"],
  "4": ["17:00", "23:00"], "6": ["16:00", "23:00"]}}')->>'keptWithGuests')::int = 1, 'piątek usunięty z grafiku');
select pg_temp.check(pg_temp.ev(:'fri')->>'status' = 'closed', 'pusty piątek (po odwołanym gościu) zamyka się razem z grafikiem');
select pg_temp.check((app_sauna_evenings()->>'price')::numeric = 79, 'zmiana samych godzin nie rusza ceny');
set test.uid = :'A';
select pg_temp.expect_error(format('select book_sauna_evening(%L::date, 1)', :'mon2'), 'nieczynna', 'zamknięty dzień tygodnia: brak rezerwacji');
select pg_temp.check((select (e->>'price')::numeric = 79 from jsonb_array_elements(app_sauna_evenings(:'sat', 1)->'evenings') e), 'nowa cena widoczna dla klienta');
select book_sauna_evening(:'sat', 1) as a_sat \gset
select pg_temp.check((select (e->>'price')::numeric = 79 from jsonb_array_elements(app_my_bookings()) e where e->>'id' = :'a_sat'),
  'cena zapisana w rezerwacji');
set test.uid = :'OWNER';
select pg_temp.check(admin_set_sauna_evening(:'mon2', true) is not null, 'właściciel otwiera dodatkowy wieczór');
select pg_temp.check(pg_temp.ev(:'mon2')->>'status' = 'open' and (pg_temp.ev(:'mon2')->>'start')::timestamptz = pg_temp.at(:'mon2', '17:00')
  and (pg_temp.ev(:'mon2')->>'capacity')::int = 25, 'dodatkowy wieczór w zamknięty dzień: 17:00, limit 25');

-- --- wynajem całego obiektu zamyka wieczór dla klientów ---
-- (funkcja wewnętrzna — w aplikacji woła ją admin_accept_inquiry; tu wprost jako baza)
\c - postgres
\ir _helpers.sql
set test.uid = :'OWNER';
insert into bookings (id, location_id, client_id, source) values ('90000000-0000-0000-0000-0000000000f1', md5('zapiecek:location')::uuid, :'OWNER', 'admin');
select block_resource_tree(md5('zapiecek:venue')::uuid, tstzrange(pg_temp.at(:'sun', '16:00'), pg_temp.at(:'sun', '23:30')), '90000000-0000-0000-0000-0000000000f1');
\c - tester
\ir _helpers.sql
set role authenticated;
select pg_temp.check(pg_temp.ev(:'sun')->>'status' = 'private', 'niedziela wynajęta: wieczór prywatny');
set test.uid = :'A';
select pg_temp.expect_error(format('select book_sauna_evening(%L::date, 1)', :'sun'), 'wynajęty', 'wynajęty wieczór: brak rezerwacji');

-- ===== Wydarzenia =====
set test.uid = :'OWNER';
select admin_save_event(jsonb_build_object('typeId', :'t_noc', 'title', ' Noc saunowa: ceremonie zapachowe ', 'description', 'Pięć ceremonii i kolacja',
  'start', pg_temp.at(:'sat', '19:00'), 'end', pg_temp.at((:'sat'::date + 1), '01:00'), 'capacity', 30, 'price', 120)) as ev1 \gset
select pg_temp.check((select e->>'title' = 'Noc saunowa: ceremonie zapachowe' and e->>'type' = 'Noc saunowa' and e->>'status' = 'open'
  and (e->>'price')::numeric = 120 and (e->>'left')::int = 30 from jsonb_array_elements(app_events()->'events') e where e->>'id' = :'ev1'),
  'wydarzenie dodane (po północy też można)');
select pg_temp.expect_error(format('select admin_save_event(%L::jsonb)', jsonb_build_object('typeId', :'t_noc', 'title', '  ',
  'start', now() + interval '1 day', 'end', now() + interval '1 day 2 hours', 'capacity', 10)), 'Wpisz nazwę', 'wydarzenie bez nazwy');
select pg_temp.expect_error(format('select admin_save_event(%L::jsonb)', jsonb_build_object('typeId', :'t_noc', 'title', 'X',
  'start', now() + interval '1 day', 'end', now() + interval '1 day', 'capacity', 10)), 'Koniec musi', 'koniec nie przed początkiem');
select pg_temp.expect_error(format('select admin_save_event(%L::jsonb)', jsonb_build_object('typeId', :'t_noc', 'title', 'X',
  'start', now() + interval '1 day', 'end', now() + interval '3 days', 'capacity', 10)), '24 godziny', 'najwyżej 24 godziny');
select pg_temp.expect_error(format('select admin_save_event(%L::jsonb)', jsonb_build_object('typeId', :'t_noc', 'title', 'X',
  'start', now() + interval '1 day', 'end', now() + interval '1 day 2 hours', 'capacity', 0)), 'Limit miejsc', 'limit 0 odrzucony');
select pg_temp.expect_error(format('select admin_save_event(%L::jsonb)', jsonb_build_object('typeId', :'t_noc', 'title', 'X',
  'start', now() - interval '1 day', 'end', now() - interval '20 hours', 'capacity', 10)), 'w przyszłości', 'wydarzenie w przeszłości odrzucone');
select pg_temp.expect_error(format('select admin_save_event(%L::jsonb)', jsonb_build_object('typeId', md5('zapiecek:s-relaks')::uuid, 'title', 'X',
  'start', now() + interval '1 day', 'end', now() + interval '1 day 2 hours', 'capacity', 10)), 'Wybierz rodzaj', 'masaż nie jest rodzajem wydarzenia');
select pg_temp.expect_error(format('select admin_save_event(%L::jsonb)', jsonb_build_object('typeId', :'t_noc', 'title', 'X',
  'start', now() + interval '1 day', 'end', now() + interval '1 day 2 hours', 'capacity', 10, 'price', 'sto')), 'liczbą', 'cena z literami odrzucona');

set test.uid = :'A';
select pg_temp.check(book_session(:'ev1', 2) is not null, 'A kupuje 2 bilety');
select pg_temp.check((select (e->>'left')::int = 20 and (e->>'mine')::int = 2
  from jsonb_array_elements(app_events()->'events') e where e->>'id' = :'ev1'), 'wydarzenie: „moje” 2, liczba wolnych miejsc ukryta (0064)');
select pg_temp.check((select e->>'service' = 'Noc saunowa: ceremonie zapachowe' and (e->>'price')::numeric = 120 and (e->>'seats')::int = 2
  and (e->>'end')::timestamptz = pg_temp.at((:'sat'::date + 1), '01:00') from jsonb_array_elements(app_my_bookings()) e where e->>'kind' = 'wydarzenie'),
  'bilet w moich rezerwacjach');
select pg_temp.expect_error(format('select join_waitlist(%L::uuid, 1)', :'ev1'), 'wolne miejsca', 'lista oczekujących tylko gdy brak miejsc');
select pg_temp.check(jsonb_array_length(app_events(true)->'events') = 1, 'klient z p_all nie dostaje widoku właściciela');

set test.uid = :'OWNER';
select pg_temp.expect_error(format('select admin_save_event(%L::jsonb)', jsonb_build_object('id', :'ev1', 'typeId', :'t_noc', 'title', 'Noc',
  'start', pg_temp.at(:'sat', '19:00'), 'end', pg_temp.at((:'sat'::date + 1), '01:00'), 'capacity', 1)), 'nie może być mniejszy', 'limit nie mniejszy niż sprzedane bilety');
select pg_temp.check(admin_save_event(jsonb_build_object('id', :'ev1', 'typeId', :'t_noc', 'title', 'Noc saunowa — nowa nazwa',
  'start', pg_temp.at(:'sat', '20:00'), 'end', pg_temp.at((:'sat'::date + 1), '02:00'), 'capacity', 40, 'price', 130)) = :'ev1'::uuid,
  'edycja wydarzenia');
select pg_temp.check((select (e->>'capacity')::int = 40 and (e->>'price')::numeric = 130 from jsonb_array_elements(app_events()->'events') e
  where e->>'id' = :'ev1'), 'zmiany widoczne');
set test.uid = :'A';
select pg_temp.check((select (e->>'price')::numeric = 120 and e->>'service' = 'Noc saunowa — nowa nazwa'
  from jsonb_array_elements(app_my_bookings()) e where e->>'kind' = 'wydarzenie'), 'kupiony bilet zachowuje cenę, widać nową nazwę');

-- pełne wydarzenie + lista oczekujących
set test.uid = :'OWNER';
select admin_save_event(jsonb_build_object('typeId', :'t_cer', 'title', 'Ceremonia: pomarańcza i goździk',
  'start', pg_temp.at(:'fri', '18:00'), 'end', pg_temp.at(:'fri', '19:00'), 'capacity', 1)) as ev2 \gset
set test.uid = :'A';
select pg_temp.check(book_session(:'ev2', 1) is not null, 'A bierze jedyny bilet');
set test.uid = :'B';
select pg_temp.expect_error(format('select book_session(%L::uuid, 1)', :'ev2'), 'Brak wolnych miejsc', 'pełne wydarzenie');
select join_waitlist(:'ev2', 1);
select pg_temp.check((select e->>'status' = 'full' and (e->>'waiting')::int = 1 and (e->>'meWaiting')::boolean
  from jsonb_array_elements(app_events()->'events') e where e->>'id' = :'ev2'), 'B czeka na bilet');
select leave_waitlist(:'ev2');
select pg_temp.check((select (e->>'waiting')::int = 0 from jsonb_array_elements(app_events()->'events') e where e->>'id' = :'ev2'), 'B rezygnuje z czekania');
select join_waitlist(:'ev2', 1);
set test.uid = :'OWNER';
select pg_temp.check((admin_session_guests(:'ev2')->'waiting') @> '[{"email": "klient.b@example.com", "seats": 1}]'
  and (admin_session_guests(:'ev2')->'guests') @> '[{"email": "klient.a@example.com"}]', 'właściciel widzi gości i oczekujących');

-- usuwanie: z biletami → odwołane, bez biletów → znika; od 0088 odpowiedź mówi też, do ilu osób dojdzie powiadomienie i do kogo zadzwonić
-- (klient A ma konto, ale żadnego telefonu z powiadomieniami, więc trafia na listę do obdzwonienia)
select admin_remove_event(:'ev1') as removed \gset
select pg_temp.check(:'removed'::jsonb @> '{"deleted": false, "cancelledBookings": 1, "notified": 0}' and jsonb_array_length(:'removed'::jsonb->'toCall') = 1, 'wydarzenie z biletami zostaje odwołane');
select pg_temp.check((select e->>'status' = 'cancelled' from jsonb_array_elements(app_events(true)->'events') e where e->>'id' = :'ev1'),
  'właściciel widzi odwołane wydarzenie');
-- od 0047 właściciel poprawia także odwołane wydarzenie (nazwa, opis, cena); termin i limit zostają, wydarzenie zostaje odwołane
select admin_save_event(jsonb_build_object('id', :'ev1', 'typeId', :'t_noc', 'title', 'Noc (odwołana)',
  'start', pg_temp.at(:'sat', '19:00'), 'end', pg_temp.at((:'sat'::date + 1), '01:00'), 'capacity', 30)) is not null as edited_cancelled \gset
select pg_temp.check((select e->>'status' = 'cancelled' and e->>'title' = 'Noc (odwołana)' from jsonb_array_elements(app_events(true)->'events') e where e->>'id' = :'ev1'),
  'odwołane wydarzenie: nazwę da się poprawić, nadal jest odwołane');
select admin_save_event(jsonb_build_object('typeId', :'t_war', 'title', 'Warsztaty saunowania',
  'start', pg_temp.at(:'thu', '12:00'), 'end', pg_temp.at(:'thu', '14:00'), 'capacity', 12, 'price', 0)) as ev3 \gset
select pg_temp.check(admin_remove_event(:'ev3') = '{"deleted": true, "cancelledBookings": 0, "notified": 0, "toCall": []}', 'wydarzenie bez biletów znika');
set test.uid = :'A';
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_events()->'events') e where e->>'id' in (:'ev1', :'ev3')),
  'klient nie widzi odwołanych ani usuniętych');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_my_bookings()) e where e->>'service' like 'Noc saunowa%'), 'bilet na odwołane anulowany');
select pg_temp.expect_error(format('select book_session(%L::uuid, 1)', :'ev1'), 'odwołane', 'na odwołane nie ma biletów');

-- ===== Niezalogowany =====
reset role;
reset test.uid;
set role anon;
select pg_temp.check(jsonb_array_length(app_sauna_evenings()->'evenings') = 14, 'niezalogowany widzi wieczory');
select pg_temp.check(jsonb_array_length(app_events()->'events') = 1, 'niezalogowany widzi wydarzenia');
select pg_temp.check(app_sauna_evenings()::text !~ 'klient|Telefon|Firma' and app_events()::text !~ 'klient', 'bez danych osobowych');
select pg_temp.expect_error($q$select book_sauna_evening(current_date + 2, 1)$q$, 'permission denied', 'niezalogowany nie zarezerwuje');
select pg_temp.expect_error($q$select join_waitlist(gen_random_uuid(), 1)$q$, 'permission denied', 'niezalogowany nie zapisze się na listę');
select pg_temp.expect_error($q$select admin_session_guests(null, current_date)$q$, 'permission denied', 'niezalogowany nie zobaczy gości');
reset role;
