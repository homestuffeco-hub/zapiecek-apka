-- Testy migracji 0018 (poprawki po przeglądzie kodu 01.12.2026). Opis błędów: docs/06-przeglad-bledow-2026-12-01.md.
-- Katalog startowy wgrany (run_local.sh). Każdy wiersz wyniku: „ok …” albo „FAIL …”.
\ir _helpers.sql

\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set BOB '00000000-0000-0000-0000-00000000c002'
\set BAD '00000000-0000-0000-0000-00000000bad1'
\set SIERGIEJ_ACC '00000000-0000-0000-0000-00000000d001'
insert into auth.users (id, email, email_confirmed_at) values
  (:'OWNER', 'wlasciciel@example.com', now()),
  (:'ALA', 'ala@example.com', now()),
  (:'BOB', 'bob@example.com', now()),
  (:'BAD', 'napastnik@example.com', now());

-- ===== B1: podszycie się pod masażystę przez zmianę e-maila w profilu =====
set role authenticated; set test.uid = :'BAD';
update profiles set email = 'siergiej@zapiecek.pl', phone = '500 600 700' where id = :'BAD';
reset role; reset test.uid;
select pg_temp.check((select email from profiles where id = :'BAD') = 'napastnik@example.com', 'B1 klient nie zmieni e-maila w profilu z pominięciem aplikacji');
select pg_temp.check((select phone from profiles where id = :'BAD') is null, 'B1 ani telefonu (profil zmienia tylko baza)');
-- nawet gdyby profil miał podmieniony adres (np. sprzed tej poprawki) — łączymy po koncie logowania
update profiles set email = 'siergiej@zapiecek.pl' where id = :'BAD';
insert into auth.users (id, email, email_confirmed_at) values (:'SIERGIEJ_ACC', 'siergiej@zapiecek.pl', now());
select pg_temp.check(admin_link_therapist_account(md5('zapiecek:t-siergiej')::uuid, 'Siergiej@Zapiecek.pl') = 'linked', 'B1 właściciel łączy Siergieja po adresie');
select pg_temp.check((select profile_id from providers where id = md5('zapiecek:t-siergiej')::uuid) = :'SIERGIEJ_ACC',
  'B1 połączone jest PRAWDZIWE konto Siergieja, nie napastnika z podmienionym profilem');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000d002', 'darek.nowy@example.com');
-- od 0063 konto z samym e-mailem trzeba raz potwierdzić wejściem przez Google na ten sam adres
select pg_temp.expect_error($q$select admin_link_therapist_account(md5('zapiecek:t-darek')::uuid, 'darek.nowy@example.com')$q$,
  'Kontynuuj z Google', 'B1 konta z samym e-mailem nie da się połączyć (0063)');
insert into auth.identities (user_id, provider, provider_id, identity_data)
  values ('00000000-0000-0000-0000-00000000d002', 'google', 'g-darek', '{"email": "darek.nowy@example.com"}');
select pg_temp.check(admin_link_therapist_account(md5('zapiecek:t-darek')::uuid, 'darek.nowy@example.com') = 'linked',
  'B1 po wejściu przez Google konto można połączyć');
select pg_temp.expect_error($q$select admin_link_therapist_account(md5('zapiecek:t-darek')::uuid, 'nikt@example.com')$q$,
  'Nie ma konta z adresem', 'B1 nieistniejące konto — dalej jasny komunikat');

-- ===== B2: zmiana adresu e-mail konta przenosi się do profilu =====
update auth.users set email = 'ala.nowa@example.com' where id = :'ALA';
select pg_temp.check((select email from profiles where id = :'ALA') = 'ala.nowa@example.com', 'B2 nowy e-mail konta widać w profilu');

-- ===== B3: godziny pracy = suma dyżurów i stałych godzin =====
-- Siergiej (dochodzi): dwa dyżury jeden po drugim w najbliższą środę: 10–14 i 14–18
\set WED '(select pg_temp.next_dow(3))'
insert into provider_shifts (provider_id, during) values
  (md5('zapiecek:t-siergiej')::uuid, tstzrange(pg_temp.at(:WED, '10:00'), pg_temp.at(:WED, '14:00'), '[)')),
  (md5('zapiecek:t-siergiej')::uuid, tstzrange(pg_temp.at(:WED, '14:00'), pg_temp.at(:WED, '18:00'), '[)'));
set test.uid = :'ALA';
select pg_temp.check(book_appointment(md5('zapiecek:s-relaks')::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-siergiej')::uuid,
  pg_temp.at(:WED, '13:30'), '{}', null, md5('zapiecek:v-relaks-60')::uuid) is not null, 'B3 wizyta 13:30–14:30 na styku dwóch dyżurów przechodzi');
-- przerwa między dyżurami nadal blokuje: czwartek 10–14 i 15–18, wizyta 13:30–14:30
\set THU '(select pg_temp.next_dow(4))'
reset test.uid;
insert into provider_shifts (provider_id, during) values
  (md5('zapiecek:t-siergiej')::uuid, tstzrange(pg_temp.at(:THU, '10:00'), pg_temp.at(:THU, '14:00'), '[)')),
  (md5('zapiecek:t-siergiej')::uuid, tstzrange(pg_temp.at(:THU, '15:00'), pg_temp.at(:THU, '18:00'), '[)'));
set test.uid = :'ALA';
select pg_temp.expect_error(format($q$select book_appointment(md5('zapiecek:s-relaks')::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-siergiej')::uuid,
  %L::timestamptz, '{}', null, md5('zapiecek:v-relaks-60')::uuid)$q$, pg_temp.at(:THU, '13:30')),
  'nie pracuje w tym czasie', 'B3 wizyta w przerwie między dyżurami dalej odrzucona');
-- Ania (etat, pon 12–20) + dodatkowy dyżur 20–22 w najbliższy poniedziałek: wizyta 19:30–20:30
\set MON '(select pg_temp.next_dow(1))'
reset test.uid;
insert into provider_shifts (provider_id, during) values
  (md5('zapiecek:t-ania')::uuid, tstzrange(pg_temp.at(:MON, '20:00'), pg_temp.at(:MON, '22:00'), '[)'));
set test.uid = :'BOB';
select pg_temp.check(book_appointment(md5('zapiecek:s-relaks')::uuid, md5('zapiecek:g2')::uuid, md5('zapiecek:t-ania')::uuid,
  pg_temp.at(:MON, '19:30'), '{}', null, md5('zapiecek:v-relaks-60')::uuid) is not null, 'B3 stałe godziny + dodatkowy dyżur: 19:30–20:30 przechodzi');
-- urlop dalej blokuje
reset test.uid;
insert into availability_exceptions (provider_id, during, reason) values
  (md5('zapiecek:t-ania')::uuid, tstzrange(pg_temp.at(:MON + 7, '00:00'), pg_temp.at(:MON + 8, '00:00'), '[)'), 'urlop');
set test.uid = :'BOB';
select pg_temp.expect_error(format($q$select book_appointment(md5('zapiecek:s-relaks')::uuid, md5('zapiecek:g2')::uuid, md5('zapiecek:t-ania')::uuid,
  %L::timestamptz, '{}', null, md5('zapiecek:v-relaks-60')::uuid)$q$, pg_temp.at(:MON + 7, '13:00')),
  'nie pracuje w tym czasie', 'B3 urlop dalej blokuje rezerwację');
reset test.uid;

-- ===== B4: ochrona zapisanych klientów liczona po sumie godzin =====
select pg_temp.expect_error(format($q$delete from provider_shifts where provider_id = md5('zapiecek:t-siergiej')::uuid and lower(during) = %L::timestamptz$q$,
  pg_temp.at(:WED, '10:00')), 'Masz w tym czasie klientów', 'B4 nie usuniesz jednego z dwóch dyżurów, na których styku jest wizyta');
select pg_temp.expect_error(format($q$select shift_remove((select id from provider_shifts where provider_id = md5('zapiecek:t-siergiej')::uuid and lower(during) = %L::timestamptz))$q$,
  pg_temp.at(:WED, '14:00')), 'Masz w tym czasie klientów', 'B4 to samo przez aplikację (shift_remove)');
update provider_shifts set during = tstzrange(pg_temp.at(:WED, '09:00'), pg_temp.at(:WED, '14:00'), '[)')
  where provider_id = md5('zapiecek:t-siergiej')::uuid and lower(during) = pg_temp.at(:WED, '10:00');
select pg_temp.check(exists (select 1 from provider_shifts where provider_id = md5('zapiecek:t-siergiej')::uuid and lower(during) = pg_temp.at(:WED, '09:00')),
  'B4 wydłużenie dyżuru przy wizycie na styku przechodzi (wcześniej odrzucane)');
-- dyżur Ani pokrywający wizytę, która i tak mieści się w stałych godzinach — usunięcie przechodzi
insert into provider_shifts (provider_id, during) values
  (md5('zapiecek:t-ania')::uuid, tstzrange(pg_temp.at(:MON, '12:00'), pg_temp.at(:MON, '16:00'), '[)'));
set test.uid = :'ALA';
select pg_temp.check(book_appointment(md5('zapiecek:s-relaks')::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid,
  pg_temp.at(:MON, '13:00'), '{}', null, md5('zapiecek:v-relaks-60')::uuid) is not null, 'B4 (przygotowanie) wizyta Ali u Ani w poniedziałek 13:00');
reset test.uid;
delete from provider_shifts where provider_id = md5('zapiecek:t-ania')::uuid and lower(during) = pg_temp.at(:MON, '12:00');
select pg_temp.check(not exists (select 1 from provider_shifts where provider_id = md5('zapiecek:t-ania')::uuid and lower(during) = pg_temp.at(:MON, '12:00')),
  'B4 dyżur zbędny (wizytę pokrywają stałe godziny) można usunąć');
-- dodatkowego wieczornego dyżuru Ani z wizytą 19:30–20:30 — nie
select pg_temp.expect_error(format($q$delete from provider_shifts where provider_id = md5('zapiecek:t-ania')::uuid and lower(during) = %L::timestamptz$q$,
  pg_temp.at(:MON, '20:00')), 'Masz w tym czasie klientów', 'B4 nie usuniesz dyżuru, bez którego wizyta wypada poza godziny');

-- ===== B5: zmiana stałych godzin nie zostawi klienta bez masażysty =====
\set ANIA_HOURS '{"1": ["12:00", "18:00"], "2": ["12:00", "20:00"], "3": ["12:00", "20:00"], "4": ["12:00", "20:00"], "5": ["12:00", "21:00"], "6": ["10:00", "18:00"]}'
select pg_temp.expect_error(format($q$select admin_save_therapist(jsonb_build_object('id', md5('zapiecek:t-ania')::uuid, 'name', 'Ania', 'external', false,
  'active', true, 'allServices', true, 'hours', %L::jsonb))$q$, :'ANIA_HOURS'),
  'ma zapisanych klientów poza nowymi godzinami', 'B5 poniedziałek 12–18 odrzucony: Ania ma klienta o 19:30 (po 20:00 jest dyżur, ale 19:30–20:00 już nie)');
select pg_temp.check((select end_time from availability_rules where provider_id = md5('zapiecek:t-ania')::uuid and weekday = 1) = '20:00',
  'B5 po odrzuceniu godziny Ani bez zmian');
select pg_temp.check(admin_save_therapist(jsonb_build_object('id', md5('zapiecek:t-ania')::uuid, 'name', 'Ania', 'external', false,
  'active', true, 'allServices', true, 'hours', '{"1": ["11:00", "20:00"], "2": ["12:00", "20:00"], "3": ["12:00", "20:00"], "4": ["12:00", "20:00"], "5": ["12:00", "21:00"], "6": ["10:00", "18:00"]}'::jsonb))
  = md5('zapiecek:t-ania')::uuid, 'B5 zmiana godzin, która nie rusza zapisanych klientów, przechodzi');
select pg_temp.expect_error($q$select admin_save_therapist(jsonb_build_object('id', md5('zapiecek:t-ania')::uuid, 'name', 'Ania', 'external', true,
  'active', true, 'allServices', true))$q$, 'ma zapisanych klientów', 'B5 przełączenie Ani na „dochodzi” (bez stałych godzin) przy zapisanych klientach odrzucone');

-- ===== B7: usunięcie konta inną drogą niż przycisk w aplikacji =====
-- Bob: przyszła wizyta (poniedziałek 19:30), wieczór w saunie, zamówiony (nieopłacony) bon
set test.uid = :'BOB';
select pg_temp.check(book_sauna_evening((now() at time zone 'Europe/Warsaw')::date + 3, 2) is not null, 'B7 (przygotowanie) Bob rezerwuje wieczór w saunie');
select pg_temp.check((order_voucher('{"amount": 150}')->>'id') is not null, 'B7 (przygotowanie) Bob zamawia bon');
reset test.uid;
\set BOB_MASSAGE '(select b.id from bookings b join resource_reservations rr on rr.booking_id = b.id where b.client_id = ''00000000-0000-0000-0000-00000000c002'' and rr.provider_id is not null limit 1)'
create temp table bob_bookings as select id from bookings where client_id = :'BOB';
select pg_temp.check((select count(*) from bob_bookings) = 2, 'B7 (przygotowanie) Bob ma 2 rezerwacje');
delete from auth.users where id = :'BOB';
select pg_temp.check(not exists (select 1 from profiles where id = :'BOB'), 'B7 konto usunięte bez błędu klucza obcego');
select pg_temp.check((select bool_and(status = 'cancelled' and client_id is null) from bookings where id in (select id from bob_bookings)),
  'B7 przyszłe rezerwacje odwołane i bez danych osoby');
select pg_temp.check(not exists (select 1 from resource_reservations where booking_id in (select id from bob_bookings) and active), 'B7 terminy wróciły do grafiku');
select pg_temp.check((select bool_and(status = 'cancelled') from vouchers where title = 'Bon 150 zł'), 'B7 nieopłacony bon anulowany');

-- ===== B8: opinia tylko do swojej rezerwacji =====
grant insert, select on feedback to authenticated;
-- numer cudzej rezerwacji napastnik zna z publicznej zajętości (resource_reservations.booking_id)
select id as ala_booking from bookings where client_id = :'ALA' limit 1 \gset
set role authenticated; set test.uid = :'BAD';
select pg_temp.check(exists (select 1 from resource_reservations where booking_id = :'ala_booking'), 'B8 (przygotowanie) numer rezerwacji Ali widać w zajętości');
select pg_temp.expect_error(format($q$insert into feedback (booking_id, client_id, rating) values (%L, auth.uid(), 1)$q$, :'ala_booking'),
  'row-level security', 'B8 nie dopiszesz oceny do cudzej rezerwacji');
reset role; reset test.uid;
\set ALA_BOOKING '(select id from bookings where client_id = ''00000000-0000-0000-0000-00000000c001'' limit 1)'
set role authenticated; set test.uid = :'ALA';
insert into feedback (booking_id, client_id, rating) values (:ALA_BOOKING, :'ALA', 5);
reset role; reset test.uid;
select pg_temp.check(exists (select 1 from feedback where client_id = :'ALA' and rating = 5), 'B8 ocena własnej wizyty przechodzi');

-- ===== B3: zmiana czasu (marzec / październik) — godziny pracy liczone w czasie polskim =====
-- Ania dostaje na próbę niedzielę 12:00–20:00; niedziele zmiany czasu: 28.03.2027 (02:00 → 03:00) i 31.10.2027 (03:00 → 02:00)
insert into availability_rules (provider_id, weekday, start_time, end_time) values (md5('zapiecek:t-ania')::uuid, 7, '12:00', '20:00');
select pg_temp.check(provider_works(md5('zapiecek:t-ania')::uuid, tstzrange('2027-03-28 12:00 Europe/Warsaw', '2027-03-28 13:00 Europe/Warsaw', '[)')),
  'B3 zmiana czasu w marcu: 12:00–13:00 czasu polskiego w godzinach pracy');
select pg_temp.check(not provider_works(md5('zapiecek:t-ania')::uuid, tstzrange('2027-03-28 11:30 Europe/Warsaw', '2027-03-28 12:30 Europe/Warsaw', '[)')),
  'B3 zmiana czasu w marcu: 11:30 przed początkiem pracy');
select pg_temp.check(provider_works(md5('zapiecek:t-ania')::uuid, tstzrange('2027-10-31 19:00 Europe/Warsaw', '2027-10-31 20:00 Europe/Warsaw', '[)')),
  'B3 zmiana czasu w październiku: 19:00–20:00 w godzinach pracy');
select pg_temp.check(not provider_works(md5('zapiecek:t-ania')::uuid, tstzrange('2027-10-31 19:30 Europe/Warsaw', '2027-10-31 20:30 Europe/Warsaw', '[)')),
  'B3 zmiana czasu w październiku: 19:30–20:30 wychodzi poza 20:00');
delete from availability_rules where provider_id = md5('zapiecek:t-ania')::uuid and weekday = 7;
