-- Testy migracji 0016 (poprawki po przeglądzie kodu). Katalog startowy wgrany.
-- run_local.sh dopisuje zaproszenie właściciela: wlasciciel@example.com (jak w żywej bazie: owner_invites).
\ir _helpers.sql
create function pg_temp.hidden(q text) returns boolean language plpgsql as $$
declare n int;
begin
  execute q into n;
  return n = 0;
exception when insufficient_privilege then
  return true;
end $$;

-- te testy sprawdzają inne zasady, więc wizyty stoją jedna po drugiej: przerwa z 0065 wyłączona
update locations set settings = jsonb_set(coalesce(settings, '{}'), '{massage}', '{"breakMin": 0}');
-- ===== 1. Właściciel tylko z zaproszenia =====
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-0000000000f1', 'obcy@example.com', now());
select pg_temp.check((select role from profiles where id = '00000000-0000-0000-0000-0000000000f1') = 'client',
  'obca osoba, która pierwsza potwierdzi konto, NIE zostaje właścicielem');
-- od 0030 konto e-mail z hasłem nie jest potwierdzane mailem — zaproszony adres liczy się tylko przez Google/Facebook
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values ('00000000-0000-0000-0000-0000000000f2', 'wlasciciel@example.com', now(), '{"provider": "email"}');
select pg_temp.check((select role from profiles where id = '00000000-0000-0000-0000-0000000000f2') = 'client',
  'zaproszony adres, ale konto e-mail z hasłem — NIE właściciel (0030)');
delete from auth.users where id = '00000000-0000-0000-0000-0000000000f2';
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000a001', 'Wlasciciel@Example.com');
select pg_temp.check((select role from profiles where id = '00000000-0000-0000-0000-00000000a001') = 'admin',
  'zaproszony adres przez Google — właściciel (wielkość liter bez znaczenia)');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values ('00000000-0000-0000-0000-00000000a002', 'wspolnik@example.com', now(), '{"provider": "google"}');
select pg_temp.check(admin_invite_owner(' Wspolnik@example.com ') = 'promoted', 'dopisany wspólnik z kontem — „promoted”');
select pg_temp.check((select role from profiles where id = '00000000-0000-0000-0000-00000000a002') = 'admin', 'dopisany wspólnik z kontem — od razu właściciel');
select pg_temp.check(admin_invite_owner('nowy@example.com') = 'invited', 'zaproszenie dla konta, którego jeszcze nie ma');
select pg_temp.expect_error($q$select admin_invite_owner('bez-malpy')$q$, 'Sprawdź adres e-mail', 'zły adres — jasny komunikat');

-- klientki
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000c001', 'klientka@example.com', now());
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000c002', 'druga@example.com', now());
-- wizyta w trakcie (zaczęła się 10 min temu) i przyszła wizyta gościa dopisanego bez konta
insert into bookings (id, location_id, client_id, status) values
  ('90000000-0000-0000-0000-0000000000b1', md5('zapiecek:location')::uuid, '00000000-0000-0000-0000-00000000c001', 'confirmed'),
  ('90000000-0000-0000-0000-0000000000b2', md5('zapiecek:location')::uuid, null, 'confirmed');
insert into resource_reservations (booking_id, resource_id, provider_id, during) values
  ('90000000-0000-0000-0000-0000000000b1', md5('zapiecek:g2')::uuid, md5('zapiecek:t-darek')::uuid, tstzrange(now() - interval '10 minutes', now() + interval '50 minutes')),
  ('90000000-0000-0000-0000-0000000000b2', md5('zapiecek:g2')::uuid, md5('zapiecek:t-darek')::uuid, tstzrange(now() + interval '20 days', now() + interval '20 days 1 hour'));

-- ===== Z aplikacji (nie właściciel bazy) =====
\c - tester
\ir _helpers.sql
create function pg_temp.hidden(q text) returns boolean language plpgsql as $$
declare n int;
begin
  execute q into n;
  return n = 0;
exception when insufficient_privilege then
  return true;
end $$;
-- masaż pleców 30 min u Ani we wtorek (Ania: pon–czw 12–20), godzina w Polsce
create function pg_temp.plecy(p_room text, p_time time) returns uuid language sql as $$
  select book_appointment(md5('zapiecek:s-plecy')::uuid, md5('zapiecek:' || p_room)::uuid, md5('zapiecek:t-ania')::uuid,
    pg_temp.at(pg_temp.next_dow(2), p_time), '{}', null, md5('zapiecek:v-plecy-30')::uuid) $$;
set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000c001';

select pg_temp.expect_error($q$select admin_invite_owner('klientka@example.com')$q$, 'Tylko właściciel', 'klientka nie nada sobie roli właściciela');
select pg_temp.check(pg_temp.hidden('select count(*)::int from owner_invites'), 'lista zaproszeń niewidoczna z aplikacji');
select pg_temp.check((select role from profiles where id = '00000000-0000-0000-0000-00000000c001') = 'client', 'klientka nadal klientką');

-- ===== 2. Rezerwacja masażu =====
select pg_temp.expect_error(format('select book_appointment(%L::uuid, %L::uuid, null, %L, %L, null, %L::uuid)', md5('zapiecek:s-plecy'), md5('zapiecek:g1'),
  pg_temp.at(pg_temp.next_dow(2), '12:00'), '{}', md5('zapiecek:v-plecy-30')), 'Wybierz masażystę', 'bez masażysty — odmowa (nie da się zająć samego gabinetu)');
select pg_temp.expect_error(format('select book_appointment(%L::uuid, %L::uuid, %L::uuid, %L, %L, null, %L::uuid)', md5('zapiecek:s-plecy'), md5('zapiecek:sauna'),
  md5('zapiecek:t-ania'), pg_temp.at(pg_temp.next_dow(2), '12:00'), '{}', md5('zapiecek:v-plecy-30')), 'niedostępne', 'masaż w strefie saun — odmowa (nie zablokuje wieczoru)');
select pg_temp.expect_error(format('select book_appointment(%L::uuid, %L::uuid, %L::uuid, %L, %L, null, %L::uuid)', md5('zapiecek:s-plecy'), md5('zapiecek:venue'),
  md5('zapiecek:t-ania'), pg_temp.at(pg_temp.next_dow(2), '12:00'), '{}', md5('zapiecek:v-plecy-30')), 'niedostępne', 'masaż na „cały obiekt” — odmowa');
select pg_temp.expect_error(format('select book_appointment(%L::uuid, %L::uuid, %L::uuid, %L)', md5('zapiecek:s-sauna-wieczor'), md5('zapiecek:g1'),
  md5('zapiecek:t-ania'), pg_temp.at(pg_temp.next_dow(2), '12:00')), 'niedostępne', 'wieczór w saunie nie rezerwuje się jako masaż');
select pg_temp.expect_error(format('select book_appointment(%L::uuid, %L::uuid, %L::uuid, %L)', md5('zapiecek:s-plecy'), md5('zapiecek:g1'),
  md5('zapiecek:t-ania'), pg_temp.at(pg_temp.next_dow(2), '12:00')), 'Wybierz czas', 'masaż z wariantami wymaga wyboru czasu');
select pg_temp.expect_error(format('select book_appointment(%L::uuid, %L::uuid, %L::uuid, %L, %L, null, %L::uuid)', md5('zapiecek:s-plecy'), md5('zapiecek:g1'),
  md5('zapiecek:t-ania'), now() + interval '10 minutes', '{}', md5('zapiecek:v-plecy-30')), 'zbyt blisko', 'za 10 minut — za późno na rezerwację w aplikacji');
select pg_temp.expect_error(format('select book_appointment(%L::uuid, %L::uuid, %L::uuid, %L, %L, null, %L::uuid)', md5('zapiecek:s-plecy'), md5('zapiecek:g1'),
  md5('zapiecek:t-ania'), now() + interval '200 days', '{}', md5('zapiecek:v-plecy-30')), 'dni do przodu', 'za 200 dni — za daleko');
select pg_temp.check(pg_temp.plecy('g1', '12:00') is not null and pg_temp.plecy('g2', '12:30') is not null
  and pg_temp.plecy('g1', '13:00') is not null and pg_temp.plecy('g2', '13:30') is not null
  and pg_temp.plecy('g1', '14:00') is not null and pg_temp.plecy('g2', '14:30') is not null
  and pg_temp.plecy('g1', '15:00') is not null, '8 zaplanowanych masaży jednej klientki (7 nowych + 1 w trakcie) — ok');
select pg_temp.expect_error($q$select pg_temp.plecy('g1', '16:00')$q$, '8 zaplanowanych', 'dziewiąty masaż — odmowa (ochrona przed blokowaniem grafiku)');
select cancel_booking((select b.id from bookings b join resource_reservations rr on rr.booking_id = b.id
  where b.client_id = '00000000-0000-0000-0000-00000000c001' and rr.provider_id is not null and lower(rr.during) = pg_temp.at(pg_temp.next_dow(2), '15:00')));
select pg_temp.check(pg_temp.plecy('g1', '16:00') is not null, 'po odwołaniu jednego — można zarezerwować kolejny');

-- ===== 3. Odwołanie =====
select pg_temp.expect_error($q$select cancel_booking('90000000-0000-0000-0000-0000000000b1')$q$, 'nie można już odwołać', 'wizyty w trakcie klient nie odwoła');
select pg_temp.expect_error($q$select cancel_booking('90000000-0000-0000-0000-0000000000b2')$q$, 'Nie ma takiej rezerwacji', 'cudzej rezerwacji (gość bez konta) klient nie odwoła');
set test.uid = '00000000-0000-0000-0000-00000000c002';
select pg_temp.expect_error($q$select cancel_booking((select id from bookings where client_id = '00000000-0000-0000-0000-00000000c001' and status = 'confirmed' limit 1))$q$,
  'Nie ma takiej rezerwacji', 'cudzej rezerwacji innej klientki nie odwoła');

-- ===== 4. Miejsca na wieczór: najwyżej 20 na klienta =====
set test.uid = '00000000-0000-0000-0000-00000000c001';
select pg_temp.check(book_sauna_evening((now() at time zone 'Europe/Warsaw')::date + 5, 15) is not null, 'klientka bierze 15 miejsc');
select pg_temp.expect_error($q$select book_sauna_evening((now() at time zone 'Europe/Warsaw')::date + 5, 6)$q$, 'najwyżej 20 miejsc', 'kolejne 6 (razem 21) — odmowa');
select pg_temp.check(book_sauna_evening((now() at time zone 'Europe/Warsaw')::date + 5, 5) is not null, 'kolejne 5 (razem 20) — ok');
set test.uid = '00000000-0000-0000-0000-00000000c002';
select pg_temp.check(book_sauna_evening((now() at time zone 'Europe/Warsaw')::date + 5, 3) is not null, 'druga klientka bierze ostatnie 3 miejsca');
reset role;

-- ===== Właściciel bazy (connector) =====
\c - postgres
\ir _helpers.sql
select cancel_booking('90000000-0000-0000-0000-0000000000b1');
select pg_temp.check((select status from bookings where id = '90000000-0000-0000-0000-0000000000b1') = 'cancelled', 'właściciel odwoła także wizytę w trakcie');
select pg_temp.check((select count(*) from pg_indexes where indexname in ('booking_items_booking_idx', 'booking_items_session_idx',
  'resource_reservations_booking_idx', 'bookings_client_idx', 'waitlist_session_idx', 'push_tokens_user_idx')) = 6, 'nowe indeksy są');
