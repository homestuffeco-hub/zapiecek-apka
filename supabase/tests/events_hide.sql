-- Testy migracji 0069: właściciel usuwa (ukrywa) minione i odwołane wydarzenia z listy w Panelu — uwaga Pawła nr 34 z 21.12.2026.
-- Bez 0069 każda linia daje FAIL albo ERROR (nie ma kolumny hidden_at ani funkcji admin_hide_event).
\ir _helpers.sql

insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'klientka@example.com', now(), '{"full_name": "Klientka"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set CL '00000000-0000-0000-0000-00000000c001'
select id as typ from services where category = 'wydarzenie' and location_id = current_location() and archived_at is null order by sort, name limit 1 \gset

-- Wydarzenia w każdym stanie. Minionego nie da się dodać przez aplikację, więc wpis idzie wprost do tabeli.
insert into sessions (service_id, resource_id, title, starts_at, ends_at, capacity, price, kind, cancelled) values
  (:'typ', (select zone_id from sauna_config()), 'Minione', now() - interval '3 days', now() - interval '3 days' + interval '2 hours', 10, 0, 'event', false),
  (:'typ', (select zone_id from sauna_config()), 'Minione dziś', now() - interval '4 hours', now() - interval '2 hours', 10, 0, 'event', false),
  (:'typ', (select zone_id from sauna_config()), 'Odwołane', now() + interval '5 days', now() + interval '5 days' + interval '2 hours', 10, 0, 'event', true),
  (:'typ', (select zone_id from sauna_config()), 'Trwa', now() - interval '1 hour', now() + interval '2 hours', 10, 0, 'event', false),
  (:'typ', (select zone_id from sauna_config()), 'Nadchodzące', now() + interval '3 days', now() + interval '3 days' + interval '2 hours', 10, 0, 'event', false),
  (:'typ', (select zone_id from sauna_config()), 'Z biletami', now() + interval '2 days', now() + interval '2 days' + interval '2 hours', 10, 0, 'event', false),
  (:'typ', (select zone_id from sauna_config()), 'Stare', now() - interval '40 days', now() - interval '40 days' + interval '2 hours', 10, 0, 'event', false);
select id as e_past from sessions where title = 'Minione' \gset
select id as e_cancel from sessions where title = 'Odwołane' \gset
select id as e_now from sessions where title = 'Trwa' \gset
select id as e_next from sessions where title = 'Nadchodzące' \gset
select id as e_tix from sessions where title = 'Z biletami' \gset
select id as e_old from sessions where title = 'Stare' \gset
-- 3 bilety sprzedane, potem wydarzenie się odbyło (przesunięte w przeszłość)
select admin_add_guest(:'e_tix', null, 3, 'Gość z telefonu', '600100200') as bk \gset
update sessions set starts_at = now() - interval '2 days', ends_at = now() - interval '2 days' + interval '2 hours' where id = :'e_tix';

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
-- czy wydarzenie jest na liście właściciela
create function pg_temp.listed(p_id uuid) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(app_events(true)->'events') x where x->>'id' = p_id::text) $$;

-- ===== Bez roli właściciela =====
set role anon;
select pg_temp.check(pg_temp.state_of(format('select admin_hide_event(%L::uuid)', :'e_past')) = '42501', 'niezalogowany nie usunie wydarzenia (42501)');
select pg_temp.check(pg_temp.state_of('select admin_hide_old_events()') = '42501', 'niezalogowany nie usunie minionych (42501)');
reset role;
set role authenticated;
set test.uid = :'CL';
select pg_temp.check(pg_temp.state_of(format('select admin_hide_event(%L::uuid)', :'e_past')) = '42501', 'klientka bez roli nie usunie wydarzenia (42501)');
select pg_temp.check(pg_temp.state_of('select admin_hide_old_events()') = '42501', 'klientka bez roli nie usunie minionych (42501)');

-- ===== Właściciel: nadchodzącego ani trwającego nie usunie =====
set test.uid = :'OWNER';
select pg_temp.check(jsonb_array_length(app_events(true)->'events') = 6, 'na liście 6 wydarzeń z ostatnich 30 dni (bez starszego)');
select pg_temp.expect_error(format('select admin_hide_event(%L::uuid)', :'e_next'), 'Najpierw odwołaj to wydarzenie.', 'nadchodzącego nie usunie');
select pg_temp.expect_error(format('select admin_hide_event(%L::uuid)', :'e_now'), 'Najpierw odwołaj to wydarzenie.', 'trwającego nie usunie');
select pg_temp.expect_error(format('select admin_hide_event(%L::uuid)', gen_random_uuid()), 'Nie ma takiego wydarzenia', 'nieznane wydarzenie: jasny komunikat');
select pg_temp.check(pg_temp.listed(:'e_next') and pg_temp.listed(:'e_now'), 'nadchodzące i trwające zostają na liście');

-- ===== Właściciel: minione i odwołane znikają z listy =====
select admin_hide_event(:'e_past');
select pg_temp.check(not pg_temp.listed(:'e_past') and jsonb_array_length(app_events(true)->'events') = 5, 'minione znika z listy, reszta zostaje');
select pg_temp.check(pg_temp.state_of(format('select admin_hide_event(%L::uuid)', :'e_past')) = 'bez błędu', 'drugie usunięcie tego samego bez błędu');
select admin_hide_event(:'e_cancel');
select pg_temp.check(not pg_temp.listed(:'e_cancel'), 'odwołane (z terminem w przyszłości) znika z listy');

-- ===== Właściciel: wszystkie minione naraz =====
select pg_temp.check(admin_hide_old_events() = 2, 'zbiorczo usunięte 2 (minione dziś i z biletami; bez trwającego i starszych niż 30 dni)');
select pg_temp.check(jsonb_array_length(app_events(true)->'events') = 2 and pg_temp.listed(:'e_next') and pg_temp.listed(:'e_now'), 'zostały tylko nadchodzące i trwające');
select pg_temp.check(admin_hide_old_events() = 0, 'drugi raz: 0 do usunięcia');
set test.uid = :'CL';
select pg_temp.check(exists (select 1 from jsonb_array_elements(app_events()->'events') x where x->>'id' = :'e_next'), 'klientka dalej widzi nadchodzące');
reset role;
reset test.uid;

-- ===== Wiersze i bilety zostają w bazie (utarg, dukaty, historia) =====
\c - postgres
\ir _helpers.sql
select pg_temp.check((select count(*) from sessions where kind = 'event') = 7 and (select count(*) from sessions where hidden_at is not null) = 4, 'nic nie skasowane, 4 ukryte');
select pg_temp.check((select status = 'confirmed' from bookings where id = :'bk') and (select sum(seats) from booking_items where session_id = :'e_tix') = 3,
  'rezerwacja ukrytego wydarzenia nietknięta (potwierdzona, 3 miejsca)');
select pg_temp.check((select hidden_at is null from sessions where id = :'e_old'), 'starsze niż 30 dni (niewidoczne na liście) nieruszone');
select pg_temp.check(not has_function_privilege('anon', 'admin_hide_event(uuid)', 'execute') and not has_function_privilege('anon', 'admin_hide_old_events()', 'execute')
  and has_function_privilege('authenticated', 'admin_hide_event(uuid)', 'execute') and has_function_privilege('authenticated', 'admin_hide_old_events()', 'execute'),
  'uprawnienia: tylko zalogowani, dalej sprawdza właściciela');
