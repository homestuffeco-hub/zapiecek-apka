-- Testy migracji 0006: powiązanie kont masażystów i usuwanie konta. Katalog startowy wgrany.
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

-- konta: właściciel (z zaproszenia, patrz run_local.sh), Darek, klientka
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000d001', 'Darek@Example.com', now());
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000c001', 'klientka@example.com', now());

-- ===== Powiązanie masażysty z kontem (właściciel bazy) =====
select pg_temp.check(admin_link_therapist_account(md5('zapiecek:t-darek')::uuid, ' darek@example.com ') = 'linked', 'Darek powiązany (wielkość liter i spacje bez znaczenia)');
select pg_temp.check((select role from profiles where id = '00000000-0000-0000-0000-00000000d001') = 'external_therapist', 'Darek dostaje rolę masażysty dochodzącego');
select pg_temp.check((app_catalog(true)->'therapists') @> jsonb_build_array(jsonb_build_object('name', 'Darek', 'accountEmail', 'Darek@Example.com')), 'właściciel widzi e-mail konta Darka');
select pg_temp.expect_error($q$select admin_link_therapist_account(md5('zapiecek:t-siergiej')::uuid, 'darek@example.com')$q$, 'już powiązane z: Darek', 'jedno konto nie obsłuży dwóch masażystów');
select pg_temp.expect_error($q$select admin_link_therapist_account(md5('zapiecek:t-siergiej')::uuid, 'nikt@example.com')$q$, 'Nie ma konta z adresem', 'nieistniejące konto — jasny komunikat');
select pg_temp.check(admin_link_therapist_account(md5('zapiecek:t-siergiej')::uuid, '') = 'unlinked', 'pusty e-mail odłącza konto');
select pg_temp.check(admin_link_therapist_account(md5('zapiecek:t-ania')::uuid, 'wlasciciel@example.com') = 'linked'
  and (select role from profiles where id = '00000000-0000-0000-0000-00000000a001') = 'admin', 'powiązanie nie odbiera roli właściciela');
select admin_link_therapist_account(md5('zapiecek:t-ania')::uuid, '');

-- klientka: jedna wizyta przeszła, jedna przyszła
set test.uid = '00000000-0000-0000-0000-00000000c001';
select pg_temp.check(book_appointment(md5('zapiecek:s-plecy')::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid,
  (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 14 hours') at time zone 'Europe/Warsaw',
  '{}', null, md5('zapiecek:v-plecy-30')::uuid) is not null, 'klientka rezerwuje przyszłą wizytę');
reset test.uid;
insert into bookings (id, location_id, client_id, booked_for_name, status) values
  ('90000000-0000-0000-0000-000000000001', md5('zapiecek:location')::uuid, '00000000-0000-0000-0000-00000000c001', 'Klientka', 'completed');
insert into booking_items (booking_id, service_id, unit_price) values ('90000000-0000-0000-0000-000000000001', md5('zapiecek:s-relaks')::uuid, 170);
insert into resource_reservations (booking_id, resource_id, provider_id, during) values
  ('90000000-0000-0000-0000-000000000001', md5('zapiecek:g2')::uuid, md5('zapiecek:t-ania')::uuid, tstzrange(now() - interval '10 days', now() - interval '10 days' + interval '1 hour'));
insert into consents (user_id, kind, granted, document_version) values ('00000000-0000-0000-0000-00000000c001', 'marketing_sms', true, 'v1');

-- ===== Z aplikacji (nie właściciel bazy) =====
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
set test.uid = '00000000-0000-0000-0000-00000000c001';
select pg_temp.expect_error($q$select admin_link_therapist_account(md5('zapiecek:t-darek')::uuid, 'klientka@example.com')$q$, 'Tylko właściciel', 'klientka nie powiąże kont');
select pg_temp.check((app_catalog(false)->'therapists') @> '[{"name":"Darek","accountEmail":null}]'::jsonb, 'klientka nie widzi e-maili masażystów');

set test.uid = '00000000-0000-0000-0000-00000000d001';
select pg_temp.check(app_me()->>'therapistId' = md5('zapiecek:t-darek')::uuid::text, 'Darek po powiązaniu ma swój grafik');
select pg_temp.check(shift_add(md5('zapiecek:t-darek')::uuid, now() + interval '2 days', now() + interval '2 days 3 hours') is not null, 'Darek otwiera swój dyżur');

set test.uid = '00000000-0000-0000-0000-00000000a001';
select pg_temp.expect_error($q$select delete_my_account()$q$, 'jedynym właścicielem', 'jedyny właściciel nie usunie konta przez pomyłkę');

set test.uid = '00000000-0000-0000-0000-00000000c001';
select delete_my_account();
reset role;
set role anon;
select pg_temp.expect_error($q$select delete_my_account()$q$, 'permission denied', 'niezalogowany nie wywoła usuwania');
reset role;

-- ===== Sprawdzenie po usunięciu (właściciel bazy) =====
\c - postgres
\set QUIET on
\pset tuples_only on
\pset format unaligned
create function pg_temp.check(cond boolean, name text) returns text language sql as $$
  select case when coalesce(cond, false) then 'ok   ' || name else 'FAIL ' || name end $$;
select pg_temp.check(not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-00000000c001'), 'konto usunięte');
select pg_temp.check(not exists (select 1 from profiles where id = '00000000-0000-0000-0000-00000000c001'), 'profil usunięty');
select pg_temp.check(not exists (select 1 from consents where user_id = '00000000-0000-0000-0000-00000000c001'), 'zgody usunięte');
select pg_temp.check((select client_id is null and booked_for_name is null and status = 'completed' from bookings where id = '90000000-0000-0000-0000-000000000001'),
  'przeszła wizyta została w historii bez danych osobowych');
select pg_temp.check((select count(*) from bookings where client_id is null and status = 'cancelled') = 1, 'przyszła wizyta odwołana');
select pg_temp.check(not exists (select 1 from resource_reservations rr join bookings b on b.id = rr.booking_id
  where b.status = 'cancelled' and rr.active), 'termin odwołanej wizyty wrócił do puli');
select pg_temp.check((select profile_id from providers where id = md5('zapiecek:t-darek')::uuid) = '00000000-0000-0000-0000-00000000d001', 'cudze powiązania bez zmian');
