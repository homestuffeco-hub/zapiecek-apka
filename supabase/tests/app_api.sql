-- Testy API aplikacji (migracja 0005) na katalogu startowym (seed_zapiecek.sql).
-- Każdy wiersz wyniku: „ok   …” albo „FAIL …”. Uruchamia supabase/tests/run_local.sh.
\set QUIET on
\pset tuples_only on
\pset format unaligned

create function pg_temp.check(cond boolean, name text) returns text language sql as $$
  select case when coalesce(cond, false) then 'ok   ' || name else 'FAIL ' || name end $$;
create function pg_temp.expect_error(q text, needle text, name text) returns text language plpgsql as $$
begin
  execute q;
  return 'FAIL ' || name || ' (brak błędu)';
exception when others then
  if position(needle in sqlerrm) > 0 then return 'ok   ' || name; end if;
  return 'FAIL ' || name || ' (' || sqlerrm || ')';
end $$;

-- ===== Konta: właściciel z zaproszenia (od 0030: pierwsze logowanie przez Google/Facebook) =====
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com');
select pg_temp.check((select role from profiles where id = '00000000-0000-0000-0000-00000000a001') = 'admin', 'zaproszony właściciel przez Google — od razu właściciel');
update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-00000000a001';
select pg_temp.check((select role from profiles where id = '00000000-0000-0000-0000-00000000a001') = 'admin', 'potwierdzone konto z zaproszenia zostaje właścicielem');
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000d001', 'darek@example.com', now());
select pg_temp.check((select role from profiles where id = '00000000-0000-0000-0000-00000000d001') = 'client', 'kolejne potwierdzone konto zostaje klientem');
update providers set profile_id = '00000000-0000-0000-0000-00000000d001' where id = md5('zapiecek:t-darek')::uuid;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000c001', 'klient@example.com');

-- ===== Katalog widziany przez klienta =====
set role anon;
select pg_temp.check(jsonb_array_length(app_catalog(false)->'services') = 15, 'klient widzi 15 masaży');
select pg_temp.check(jsonb_array_length(app_catalog(true)->'services') = 15, 'klient nie widzi ukrytych nawet gdy o nie prosi');
select pg_temp.check(jsonb_array_length(app_catalog(false)->'therapists') = 3, 'klient widzi 3 aktywnych masażystów');
select pg_temp.check(jsonb_array_length(app_catalog(false)->'rooms') = 2, 'dwa gabinety');
select pg_temp.check(jsonb_array_length(app_catalog(false)->'categories') = 4, 'cztery kategorie');
select pg_temp.check(app_catalog(false)->'therapists'->0->'hours'->'1' = '["12:00", "20:00"]'::jsonb, 'godziny Ani w poniedziałek');
select pg_temp.check((select count(*) from service_variants where service_id = md5('zapiecek:s-lomi')::uuid) = 0, 'warianty ukrytego masażu niewidoczne');
reset role;

-- ===== Panel: masaże (właściciel bazy) =====
select pg_temp.check(jsonb_array_length(app_catalog(true)->'services') = 16, 'właściciel widzi 16 masaży (z ukrytym)');
select pg_temp.check(jsonb_array_length(app_catalog(true)->'therapists') = 8, 'właściciel widzi 8 masażystów');
select pg_temp.check(admin_save_service(jsonb_build_object('name', '  Masaż czekoladą ', 'short', 'Słodki relaks',
  'categoryId', md5('zapiecek:c-relaks')::uuid, 'badge', 'new',
  'variants', '[{"minutes":90,"price":250},{"minutes":60,"price":180}]'::jsonb)) is not null, 'dodanie masażu');
select pg_temp.check(exists (select 1 from services where name = 'Masaż czekoladą'), 'nazwa bez zbędnych spacji');
select pg_temp.check((select array_agg(v.duration_minutes order by v.sort) from service_variants v join services s on s.id = v.service_id
  where s.name = 'Masaż czekoladą') = '{60,90}', 'warianty ułożone od najkrótszego');
select pg_temp.expect_error($q$select admin_save_service('{"name":"masaż CZEKOLADĄ","variants":[{"minutes":60,"price":1}]}')$q$, 'już istnieje', 'duplikat nazwy odrzucony');
select pg_temp.expect_error($q$select admin_save_service('{"name":"   ","variants":[{"minutes":60}]}')$q$, 'Wpisz nazwę', 'pusta nazwa odrzucona');
select pg_temp.expect_error($q$select admin_save_service('{"name":"X","variants":[]}')$q$, 'przynajmniej jeden czas', 'masaż bez czasu odrzucony');
select pg_temp.expect_error($q$select admin_save_service('{"name":"X","variants":[{"minutes":2}]}')$q$, 'od 5 do 480', 'za krótki czas odrzucony');
select pg_temp.expect_error($q$select admin_save_service('{"name":"X","variants":[{"minutes":60,"price":-5}]}')$q$, 'ujemna', 'ujemna cena odrzucona');
select pg_temp.expect_error($q$select admin_save_service('{"name":"X","badge":"super","variants":[{"minutes":60}]}')$q$, 'oznaczenie', 'nieznane oznaczenie odrzucone');

-- klient rezerwuje relaks 90 min u Ani (najbliższy poniedziałek 13:00 czasu polskiego)
set test.uid = '00000000-0000-0000-0000-00000000c001';
select pg_temp.check(book_appointment(md5('zapiecek:s-relaks')::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid,
  (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 13 hours') at time zone 'Europe/Warsaw',
  '{}', null, md5('zapiecek:v-relaks-90')::uuid) is not null, 'klient rezerwuje relaks 90 min u Ani');
reset test.uid;

-- zmiana ceny 60 min i usunięcie wariantu 90 min (ma rezerwację → tylko wyłączony)
select pg_temp.check(admin_save_service(jsonb_build_object('id', md5('zapiecek:s-relaks')::uuid, 'name', 'Masaż relaksacyjny',
  'categoryId', md5('zapiecek:c-relaks')::uuid, 'badge', 'popular', 'visible', true,
  'variants', jsonb_build_array(jsonb_build_object('id', md5('zapiecek:v-relaks-60')::uuid, 'minutes', 60, 'price', 200))))
  = md5('zapiecek:s-relaks')::uuid, 'zapis istniejącego masażu');
select pg_temp.check((select price from service_variants where id = md5('zapiecek:v-relaks-60')::uuid) = 200, 'nowa cena w tym samym wariancie');
select pg_temp.check((select not active from service_variants where id = md5('zapiecek:v-relaks-90')::uuid), 'wariant z rezerwacją tylko wyłączony');
select pg_temp.check((select unit_price from booking_items where variant_id = md5('zapiecek:v-relaks-90')::uuid) = 240, 'cena w rezerwacji bez zmian');

select admin_set_service_visible(md5('zapiecek:s-bambus')::uuid, false);
set role anon;
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_catalog(false)->'services') x where x->>'name' = 'Masaż bambusami'), 'ukryty masaż znika u klienta');
reset role;
select admin_archive_service(md5('zapiecek:s-swieca')::uuid);
select pg_temp.check((select archived_at is not null and not active from services where id = md5('zapiecek:s-swieca')::uuid), '„usuń” przenosi do archiwum');
select admin_restore_service(md5('zapiecek:s-swieca')::uuid);
select pg_temp.check((select archived_at is null and not active from services where id = md5('zapiecek:s-swieca')::uuid), 'przywrócony wraca jako ukryty');
select admin_move_service(md5('zapiecek:s-aroma')::uuid, -1);
select pg_temp.check(((select array_agg(name order by sort, name) from services
  where category_id = md5('zapiecek:c-relaks')::uuid and archived_at is null))[1] = 'Masaż z olejkami zapachowymi', 'przesunięcie w górę');
select admin_duplicate_service(md5('zapiecek:s-relaks')::uuid) as dup1 \gset
select pg_temp.check((select name from services where id = :'dup1') = 'Masaż relaksacyjny (kopia)', 'duplikat z nową nazwą');
select pg_temp.check((select not active and badge is null from services where id = :'dup1'), 'duplikat ukryty i bez oznaczenia');
select pg_temp.check((select count(*) from service_variants where service_id = :'dup1') = 1, 'duplikat ma kopię wariantu');
select admin_duplicate_service(md5('zapiecek:s-relaks')::uuid) as dup2 \gset
select pg_temp.check((select name from services where id = :'dup2') = 'Masaż relaksacyjny (kopia 2)', 'drugi duplikat dostaje numer');

-- ===== Panel: kategorie =====
select pg_temp.expect_error($q$select admin_save_category('{"name":"relaks"}')$q$, 'już jest', 'kategoria bez duplikatów');
select pg_temp.check(admin_save_category('{"name":"Dla par"}') is not null, 'nowa kategoria');
select admin_save_category(jsonb_build_object('id', md5('zapiecek:c-twarz')::uuid, 'name', 'Twarz i stopy'));
select pg_temp.check((select name from service_categories where id = md5('zapiecek:c-twarz')::uuid) = 'Twarz i stopy', 'zmiana nazwy kategorii');
select admin_delete_category(md5('zapiecek:c-twarz')::uuid);
select pg_temp.check((select category_id from services where id = md5('zapiecek:s-kobido')::uuid) is null, 'usunięcie kategorii nie kasuje masaży');

-- ===== Panel: masażyści =====
select pg_temp.check(admin_save_therapist(jsonb_build_object('id', md5('zapiecek:t-nowy-4')::uuid, 'name', 'Kasia', 'active', true,
  'external', false, 'allServices', true, 'hours', jsonb_build_object('1', jsonb_build_array('09:00', '17:00'), '0', null)))
  = md5('zapiecek:t-nowy-4')::uuid, 'Kasia na etacie');
select pg_temp.check((select count(*) from availability_rules where provider_id = md5('zapiecek:t-nowy-4')::uuid) = 1, 'Kasia: jeden dzień pracy');
select pg_temp.expect_error($q$select admin_save_therapist('{"name":"Bez masaży","allServices":false,"serviceIds":[]}')$q$, 'Wybierz przynajmniej jeden', 'masażysta bez masaży odrzucony');
select pg_temp.expect_error($q$select admin_save_therapist('{"name":"Złe godziny","external":false,"hours":{"1":["18:00","10:00"]}}')$q$, 'Koniec pracy', 'złe godziny odrzucone');
select admin_set_therapist_does(md5('zapiecek:t-siergiej')::uuid, md5('zapiecek:s-kamienie')::uuid, false);
select pg_temp.check((select not all_services from providers where id = md5('zapiecek:t-siergiej')::uuid)
  and not provider_does_service(md5('zapiecek:t-siergiej')::uuid, md5('zapiecek:s-kamienie')::uuid)
  and provider_does_service(md5('zapiecek:t-siergiej')::uuid, md5('zapiecek:s-relaks')::uuid), 'Siergiej bez kamieni, reszta zostaje');
select admin_set_therapist_does(md5('zapiecek:t-siergiej')::uuid, md5('zapiecek:s-kamienie')::uuid, true);
select pg_temp.check((select all_services from providers where id = md5('zapiecek:t-siergiej')::uuid), 'Siergiej znowu robi wszystkie');
select pg_temp.expect_error($q$select admin_delete_therapist(md5('zapiecek:t-ania')::uuid)$q$, 'zaplanowane wizyty: 1, najbliższa', 'Ania z zaplanowaną wizytą: odmowa (od 0089; wyłączenie osoby z historią: accounts_forum_fixes.sql)');
select pg_temp.check(admin_delete_therapist(md5('zapiecek:t-nowy-8')::uuid) = 'deleted', 'pusty masażysta usunięty');

-- ===== Połączenie z aplikacji (nie właściciel bazy) =====
\c - tester
\set QUIET on
\pset tuples_only on
\pset format unaligned
create function pg_temp.check(cond boolean, name text) returns text language sql as $$
  select case when coalesce(cond, false) then 'ok   ' || name else 'FAIL ' || name end $$;
create function pg_temp.expect_error(q text, needle text, name text) returns text language plpgsql as $$
begin
  execute q;
  return 'FAIL ' || name || ' (brak błędu)';
exception when others then
  if position(needle in sqlerrm) > 0 then return 'ok   ' || name; end if;
  return 'FAIL ' || name || ' (' || sqlerrm || ')';
end $$;

set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000d001';
select pg_temp.check(app_me()->>'therapistId' = md5('zapiecek:t-darek')::uuid::text and app_me()->>'role' = 'client', 'Darek zalogowany, powiązany ze swoim grafikiem');
select pg_temp.check(shift_add(md5('zapiecek:t-darek')::uuid, now() + interval '3 days', now() + interval '3 days 4 hours') is not null, 'Darek otwiera swój dyżur');
select pg_temp.expect_error($q$select shift_add(md5('zapiecek:t-siergiej')::uuid, now() + interval '3 days', now() + interval '3 days 4 hours')$q$, 'tylko swój grafik', 'Darek nie wpisze dyżuru Siergiejowi');
select pg_temp.expect_error($q$select shift_add(md5('zapiecek:t-darek')::uuid, now() + interval '3 days 2 hours', now() + interval '3 days 6 hours')$q$, 'nachodzi', 'nakładający się dyżur odrzucony');
select pg_temp.expect_error($q$select admin_save_service('{"name":"Hack","variants":[{"minutes":60}]}')$q$, 'Tylko właściciel', 'masażysta nie zmieni oferty');
select pg_temp.check(jsonb_array_length(app_my_bookings()) = 0, 'Darek nie widzi cudzych rezerwacji');

set test.uid = '00000000-0000-0000-0000-00000000c001';
select pg_temp.expect_error($q$select admin_archive_service(md5('zapiecek:s-relaks')::uuid)$q$, 'Tylko właściciel', 'klient nie usunie masażu');
select pg_temp.expect_error($q$select shift_add(md5('zapiecek:t-darek')::uuid, now() + interval '5 days', now() + interval '5 days 2 hours')$q$, 'tylko swój grafik', 'klient nie otworzy dyżuru');
select pg_temp.check(jsonb_array_length(app_my_bookings()) = 1 and app_my_bookings()->0->>'therapist' = 'Ania'
  and (app_my_bookings()->0->>'minutes')::int = 90, 'klient widzi swoją wizytę: Ania, 90 min');

set test.uid = '00000000-0000-0000-0000-00000000a001';
select pg_temp.check(app_me()->>'role' = 'admin', 'właściciel zalogowany w aplikacji');
select pg_temp.check(admin_save_category('{"name":"Sezonowe"}') is not null, 'właściciel z aplikacji zmienia ofertę');
select pg_temp.check(shift_add(md5('zapiecek:t-siergiej')::uuid, now() + interval '4 days', now() + interval '4 days 3 hours') is not null, 'właściciel otwiera dyżur Siergiejowi');

reset role;
set role anon;
select pg_temp.check(jsonb_array_length(app_availability(now(), now() + interval '14 days')->'shifts') = 2, 'niezalogowany widzi 2 dyżury');
select pg_temp.check(jsonb_array_length(app_availability(now(), now() + interval '14 days')->'busy') = 2, 'niezalogowany widzi zajętość (masaż + sprzątanie)');
select pg_temp.check(app_availability(now(), now() + interval '14 days')::text !~ '(klient|c001|@)', 'zajętość bez danych klientów');
select pg_temp.expect_error($q$select app_availability(now(), now() + interval '90 days')$q$, '62 dni', 'za długi zakres dat odrzucony');
select pg_temp.expect_error($q$select admin_save_service('{"name":"Hack","variants":[{"minutes":60}]}')$q$, 'permission denied', 'niezalogowany nie wywoła funkcji panelu');
select pg_temp.expect_error($q$select app_my_bookings()$q$, 'permission denied', 'niezalogowany nie zobaczy rezerwacji');
reset role;
