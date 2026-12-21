-- Testy migracji 0068: właściciel usuwa (ukrywa) stare zapytania o wynajem — uwaga Pawła nr 33 z 21.12.2026.
-- Bez 0068 każda linia daje FAIL albo ERROR (nie ma funkcji admin_hide_inquiry).
\ir _helpers.sql

insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'klientka@example.com', now(), '{"full_name": "Klientka"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set CL '00000000-0000-0000-0000-00000000c001'
select (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '9 days')::date as wed \gset

-- Zapytania w każdym stanie. Minionego wynajmu nie da się przyjąć przez aplikację, więc wpis idzie wprost do tabeli.
insert into venue_inquiries (location_id, contact_name, phone, status, wanted, created_at) values
  (current_location(), 'Odrzucone', '600100200', 'rejected', null, now() - interval '3 days'),
  (current_location(), 'Odrzucone 2', '600100200', 'rejected', null, now() - interval '4 days'),
  (current_location(), 'Odwołane 2', '600100200', 'cancelled', null, now() - interval '4 days'),
  (current_location(), 'Nowe', '600100200', 'new', null, now() - interval '2 days'),
  (current_location(), 'Oferta', '600100200', 'offer_sent', null, now() - interval '2 days'),
  (current_location(), 'Wynajem', '600100200', 'new', null, now() - interval '1 day'),
  (current_location(), 'Minione', '600100200', 'accepted', tstzrange(now() - interval '2 days', now() - interval '2 days' + interval '3 hours', '[)'), now() - interval '5 days'),
  (current_location(), 'Minione 2', '600100200', 'accepted', tstzrange(now() - interval '3 hours', now() - interval '1 minute', '[)'), now() - interval '6 days'),
  (current_location(), 'Stare', '600100200', 'rejected', null, now() - interval '200 days');
select id as q_rej from venue_inquiries where contact_name = 'Odrzucone' \gset
select id as q_new from venue_inquiries where contact_name = 'Nowe' \gset
select id as q_off from venue_inquiries where contact_name = 'Oferta' \gset
select id as q_rent from venue_inquiries where contact_name = 'Wynajem' \gset
select id as q_past from venue_inquiries where contact_name = 'Minione' \gset
select id as q_old from venue_inquiries where contact_name = 'Stare' \gset

\c - tester
\ir _helpers.sql
-- kod błędu zapytania (42501 = brak uprawnień)
create function pg_temp.state_of(q text) returns text language plpgsql as $$
begin
  execute q;
  return 'bez błędu';
exception when others then
  return sqlstate;
end $$;
-- czy zapytanie jest na liście właściciela
create function pg_temp.listed(p_id uuid) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(admin_inquiries()) x where x->>'id' = p_id::text) $$;

-- ===== Bez roli właściciela =====
set role anon;
select pg_temp.check(pg_temp.state_of(format('select admin_hide_inquiry(%L::uuid)', :'q_rej')) = '42501', 'niezalogowany nie usunie zapytania (42501)');
select pg_temp.check(pg_temp.state_of('select admin_hide_closed_inquiries()') = '42501', 'niezalogowany nie usunie zamkniętych (42501)');
reset role;
set role authenticated;
set test.uid = :'CL';
select pg_temp.check(pg_temp.state_of(format('select admin_hide_inquiry(%L::uuid)', :'q_rej')) = '42501', 'klientka bez roli nie usunie zapytania (42501)');
select pg_temp.check(pg_temp.state_of('select admin_hide_closed_inquiries()') = '42501', 'klientka bez roli nie usunie zamkniętych (42501)');
select pg_temp.check(pg_temp.state_of('select inquiry_hideable(null::venue_inquiries)') = '42501', 'funkcja pomocnicza niedostępna z aplikacji');

-- ===== Właściciel: aktywnych nie usunie =====
set test.uid = :'OWNER';
select pg_temp.check(jsonb_array_length(admin_inquiries()) = 8, 'na liście 8 zapytań z ostatnich 180 dni');
select admin_accept_inquiry(:'q_rent', pg_temp.at(:'wed', '16:00'), pg_temp.at(:'wed', '23:30'), 2800) is not null as accepted \gset
select pg_temp.check(:'accepted'::boolean, 'wynajem przyjęty w środę (termin w przyszłości)');
select pg_temp.expect_error(format('select admin_hide_inquiry(%L::uuid)', :'q_new'), 'Najpierw odrzuć albo odwołaj to zapytanie.', 'nowego nie usunie');
select pg_temp.expect_error(format('select admin_hide_inquiry(%L::uuid)', :'q_off'), 'Najpierw odrzuć albo odwołaj to zapytanie.', 'z wysłaną ofertą nie usunie');
select pg_temp.expect_error(format('select admin_hide_inquiry(%L::uuid)', :'q_rent'), 'Najpierw odrzuć albo odwołaj to zapytanie.', 'przyjętego z przyszłym terminem nie usunie');
select pg_temp.expect_error(format('select admin_hide_inquiry(%L::uuid)', gen_random_uuid()), 'Nie ma takiego zapytania', 'nieznane zapytanie: jasny komunikat');
select pg_temp.check(pg_temp.listed(:'q_new') and pg_temp.listed(:'q_off') and pg_temp.listed(:'q_rent'), 'aktywne zostają na liście');

-- ===== Właściciel: zamknięte i minione znikają z listy =====
select admin_hide_inquiry(:'q_rej');
select pg_temp.check(not pg_temp.listed(:'q_rej') and jsonb_array_length(admin_inquiries()) = 7, 'odrzucone znika z listy, reszta zostaje');
select pg_temp.check(pg_temp.state_of(format('select admin_hide_inquiry(%L::uuid)', :'q_rej')) = 'bez błędu', 'drugie usunięcie tego samego bez błędu');
select admin_hide_inquiry(:'q_past');
select pg_temp.check(not pg_temp.listed(:'q_past'), 'przyjęte z minionym terminem znika z listy');
select admin_cancel_rental(:'q_rent');
select admin_hide_inquiry(:'q_rent');
select pg_temp.check(not pg_temp.listed(:'q_rent'), 'odwołany wynajem znika z listy');

-- ===== Właściciel: wszystkie zamknięte naraz =====
select pg_temp.check(admin_hide_closed_inquiries() = 3, 'zbiorczo usunięte 3 (odrzucone, odwołane, minione; bez starszych niż 180 dni)');
select pg_temp.check(jsonb_array_length(admin_inquiries()) = 2 and pg_temp.listed(:'q_new') and pg_temp.listed(:'q_off'), 'zostały tylko nowe i z ofertą');
select pg_temp.check(admin_hide_closed_inquiries() = 0, 'drugi raz: 0 do usunięcia');
reset role;
reset test.uid;

-- ===== Wiersze zostają w bazie (kalendarz, wiadomości, historia) =====
\c - postgres
\ir _helpers.sql
select pg_temp.check((select count(*) from venue_inquiries) = 9 and (select count(*) from venue_inquiries where hidden_at is not null) = 6, 'nic nie skasowane, 6 ukrytych');
select pg_temp.check((select status = 'cancelled' and booking_id is not null from venue_inquiries where id = :'q_rent'), 'ukryty wynajem zachował status i rezerwację');
select pg_temp.check((select hidden_at is null from venue_inquiries where id = :'q_old'), 'starsze niż 180 dni (niewidoczne na liście) nieruszone');
