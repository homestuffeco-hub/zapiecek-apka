-- Testy migracji 0009: zapytania o wynajem obiektu, przyjęcie z blokadą terminu, odwołanie.
\ir _helpers.sql

insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'klientka@example.com', now(), '{"full_name": "Klientka"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set CL '00000000-0000-0000-0000-00000000c001'
select (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days')::date as mon,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '8 days')::date as tue,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '9 days')::date as wed \gset

\c - tester
\ir _helpers.sql

-- ===== Formularz bez logowania =====
set role anon;
select submit_venue_inquiry(jsonb_build_object('name', 'Jan Firma', 'company', 'ACME', 'phone', '+48 600 100 200', 'people', '25',
  'when', 'sobota w grudniu, wieczór', 'message', 'Wigilia firmowa')) as q1 \gset
select pg_temp.check(:'q1' is not null, 'zapytanie bez logowania zapisane');
select pg_temp.expect_error($q$select submit_venue_inquiry('{"name": "X", "phone": "600100200"}')$q$, 'Wpisz imię', 'za krótkie imię');
select pg_temp.expect_error($q$select submit_venue_inquiry('{"name": "Jan Kowalski"}')$q$, 'telefon albo e-mail', 'bez kontaktu odrzucone');
select pg_temp.expect_error($q$select submit_venue_inquiry('{"name": "Jan Kowalski", "phone": "abc"}')$q$, 'numer telefonu', 'zły telefon');
select pg_temp.expect_error($q$select submit_venue_inquiry('{"name": "Jan Kowalski", "email": "jan@"}')$q$, 'adres e-mail', 'zły e-mail');
select pg_temp.expect_error($q$select submit_venue_inquiry('{"name": "Jan Kowalski", "email": "jan@x.pl", "people": "dwadzieścia"}')$q$, 'cyframi', 'liczba osób słownie odrzucona');
select pg_temp.expect_error($q$select submit_venue_inquiry('{"name": "Jan Kowalski", "email": "jan@x.pl", "people": "0"}')$q$, 'od 1 do 1000', 'zero osób odrzucone');
select pg_temp.expect_error($q$insert into venue_inquiries (location_id, contact_name) select id, 'spam' from locations$q$, 'row-level security', 'bezpośredni zapis do tabeli zablokowany');
select pg_temp.expect_error($q$select admin_inquiries()$q$, 'permission denied', 'niezalogowany nie widzi zapytań');
reset role;

-- ===== Klientka: zapytanie z konta i rezerwacje, które blokują wynajem =====
set role authenticated;
set test.uid = :'CL';
select pg_temp.check(submit_venue_inquiry('{"name": "Klientka", "email": "KLIENTKA@example.com", "people": 8, "message": "Urodziny"}') is not null,
  'zapytanie z konta zapisane');
select pg_temp.expect_error($q$select admin_inquiries()$q$, 'Tylko właściciel', 'klientka nie widzi zapytań');
select pg_temp.check(book_appointment(md5('zapiecek:s-plecy')::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid,
  pg_temp.at(:'mon', '14:00'), '{}', null, md5('zapiecek:v-plecy-30')::uuid) is not null, 'masaż w poniedziałek 14:00');
select pg_temp.check(book_sauna_evening(:'tue', 2) is not null, 'sauna we wtorek: 2 osoby');

-- ===== Właściciel =====
set test.uid = :'OWNER';
select pg_temp.check(jsonb_array_length(admin_inquiries()) = 2 and admin_inquiries()->0->>'status' = 'new', 'właściciel widzi 2 nowe zapytania');
select pg_temp.check((select x->>'email' = 'klientka@example.com' from jsonb_array_elements(admin_inquiries()) x where x->>'name' = 'Klientka'),
  'e-mail zapisany małymi literami');
select admin_update_inquiry(:'q1', '{"status": "offer_sent", "ownerNote": "Oferta wysłana mailem", "price": "2500"}');
select pg_temp.check((select x->>'status' = 'offer_sent' and x->>'ownerNote' = 'Oferta wysłana mailem' and (x->>'price')::numeric = 2500
  from jsonb_array_elements(admin_inquiries()) x where x->>'id' = :'q1'), 'status, notatka i cena oferty zapisane');
select pg_temp.expect_error(format('select admin_update_inquiry(%L::uuid, %L)', :'q1', '{"status": "accepted"}'), 'Nieprawidłowy status', 'przyjęcie tylko przez blokadę terminu');
select pg_temp.expect_error(format('select admin_accept_inquiry(%L::uuid, %L, %L)', :'q1', pg_temp.at(:'mon', '12:00'), pg_temp.at(:'mon', '16:00')),
  'rezerwacje masaży', 'wynajem nie nadpisze masażu');
select pg_temp.expect_error(format('select admin_accept_inquiry(%L::uuid, %L, %L)', :'q1', pg_temp.at(:'tue', '17:00'), pg_temp.at(:'tue', '23:00')),
  'goście w saunie', 'wynajem nie nadpisze gości sauny');
select pg_temp.expect_error(format('select admin_accept_inquiry(%L::uuid, %L, %L)', :'q1', now() - interval '2 days', now() - interval '1 day'),
  'w przyszłości', 'wynajem w przeszłości odrzucony');
select pg_temp.expect_error(format('select admin_accept_inquiry(%L::uuid, %L, %L)', :'q1', pg_temp.at(:'wed', '20:00'), pg_temp.at(:'wed', '18:00')),
  'później niż początek', 'koniec przed początkiem odrzucony');
select pg_temp.expect_error(format('select admin_accept_inquiry(%L::uuid, %L, %L)', :'q1', pg_temp.at(:'wed', '10:00'), pg_temp.at(:'wed'::date + 5, '10:00')),
  'najwyżej 3 dni', 'najwyżej 3 dni');
select admin_accept_inquiry(:'q1', pg_temp.at(:'wed', '16:00'), pg_temp.at(:'wed', '23:30'), 2800) as rental \gset
select pg_temp.check(:'rental' is not null, 'wynajem przyjęty w środę 16:00–23:30');
select pg_temp.check((select count(*) from resource_reservations where booking_id = :'rental' and active) = 4, 'zablokowane 4 zasoby (obiekt, 2 gabinety, strefa saun)');
select pg_temp.check(pg_temp.ev(:'wed')->>'status' = 'private', 'wieczór w saunie: wynajęty');
select pg_temp.check((select x->>'status' = 'accepted' and (x->>'price')::numeric = 2800 and (x->>'start')::timestamptz = pg_temp.at(:'wed', '16:00')
  from jsonb_array_elements(admin_inquiries()) x where x->>'id' = :'q1'), 'zapytanie: przyjęte, cena 2800, termin zapisany');
select pg_temp.check((app_day_agenda(:'wed')->'rentals'->0->>'name') = 'ACME', 'wynajem w planie dnia');
select pg_temp.expect_error(format('select admin_update_inquiry(%L::uuid, %L)', :'q1', '{"status": "rejected"}'), 'najpierw odwołaj', 'przyjętego nie zmienisz bez odwołania');
select pg_temp.expect_error(format('select admin_accept_inquiry(%L::uuid, %L, %L)', :'q1', pg_temp.at(:'wed', '16:00'), pg_temp.at(:'wed', '23:30')),
  'już przyjęte', 'drugi raz nie przyjmiesz');

set test.uid = :'CL';
select pg_temp.expect_error(format('select book_sauna_evening(%L::date, 1)', :'wed'), 'wynajęty', 'klient: wieczór niedostępny');
select pg_temp.expect_error(format('select book_appointment(%L::uuid, %L::uuid, %L::uuid, %L, %L, null, %L::uuid)', md5('zapiecek:s-plecy'), md5('zapiecek:g2'),
  md5('zapiecek:t-ania'), pg_temp.at(:'wed', '18:00'), '{}', md5('zapiecek:v-plecy-30')), 'zajął', 'klient: masaż w czasie wynajmu niemożliwy');
select pg_temp.expect_error(format('select admin_cancel_rental(%L::uuid)', :'q1'), 'Tylko właściciel', 'klient nie odwoła wynajmu');

set test.uid = :'OWNER';
select admin_cancel_rental(:'q1');
select pg_temp.check((select count(*) from resource_reservations where booking_id = :'rental' and active) = 0, 'odwołany wynajem zwalnia zasoby');
select pg_temp.check(pg_temp.ev(:'wed')->>'status' = 'open', 'wieczór znowu otwarty');
select pg_temp.check((select x->>'status' = 'cancelled' from jsonb_array_elements(admin_inquiries()) x where x->>'id' = :'q1'), 'zapytanie: odwołane');
select pg_temp.expect_error(format('select admin_cancel_rental(%L::uuid)', :'q1'), 'nie ma zablokowanego terminu', 'drugi raz: jasny komunikat');
reset role;
reset test.uid;

-- ===== Ochrona przed zalewem formularza =====
\c - postgres
\ir _helpers.sql
insert into venue_inquiries (location_id, contact_name, email) select current_location(), 'spam ' || i, 'x@x.pl' from generate_series(1, 30) i;
\c - tester
\ir _helpers.sql
set role anon;
select pg_temp.expect_error($q$select submit_venue_inquiry('{"name": "Jan Kowalski", "email": "jan@x.pl"}')$q$, 'Za dużo zapytań', 'limit zapytań na godzinę');
reset role;
