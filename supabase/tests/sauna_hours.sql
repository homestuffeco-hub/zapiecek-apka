-- Testy migracji 0075: „Usuń” przy odwołanych wynajmach u klienta (uwaga nr 39) i godziny pracy sauny
-- na wybrany dzień (uwagi nr 40–42 z 22.12.2026). Godziny pracy, zwykłe i własne, ograniczają wynajem na wyłączność u klienta;
-- wydarzeń i wpisów właściciela nie ograniczają (decyzja z 22.12.2026).
-- Bez 0075 test pada: nie ma funkcji hide_my_rental ani admin_set_sauna_hours, a dzień nie ma klucza ownHours.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Kot"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set OLA '00000000-0000-0000-0000-00000000c002'
-- soboty i dni względem soboty za 8–14 dni; zwykłe godziny: codziennie 17:00–23:00 (seed), wynajem 10:00–23:00
select (pg_temp.next_dow(6) + 7)::text as sat \gset
select (now() at time zone 'Europe/Warsaw')::date::text as today \gset

-- Wynajmy Ali w każdym stanie, jeden Oli
insert into venue_inquiries (location_id, kind, client_id, contact_name, phone, status, wanted, created_at) values
  (current_location(), 'sauna', :'ALA', 'Odrzucony', '600100200', 'rejected', tstzrange(pg_temp.at(:'sat'::date + 20, '16:00'), pg_temp.at(:'sat'::date + 20, '19:00'), '[)'), now() - interval '3 days'),
  (current_location(), 'sauna', :'ALA', 'Wycofany', '600100200', 'cancelled', tstzrange(pg_temp.at(:'sat'::date + 21, '16:00'), pg_temp.at(:'sat'::date + 21, '19:00'), '[)'), now() - interval '2 days'),
  (current_location(), 'sauna', :'ALA', 'Nowy', '600100200', 'new', tstzrange(pg_temp.at(:'sat'::date + 22, '16:00'), pg_temp.at(:'sat'::date + 22, '19:00'), '[)'), now() - interval '1 day'),
  (current_location(), 'sauna', :'ALA', 'Potwierdzony', '600100200', 'accepted', tstzrange(pg_temp.at(:'sat'::date + 23, '16:00'), pg_temp.at(:'sat'::date + 23, '19:00'), '[)'), now() - interval '1 day'),
  (current_location(), 'sauna', :'OLA', 'Oli', '600100200', 'rejected', tstzrange(pg_temp.at(:'sat'::date + 24, '16:00'), pg_temp.at(:'sat'::date + 24, '19:00'), '[)'), now() - interval '1 day');
select id as r_rej from venue_inquiries where contact_name = 'Odrzucony' \gset
select id as r_can from venue_inquiries where contact_name = 'Wycofany' \gset
select id as r_new from venue_inquiries where contact_name = 'Nowy' \gset
select id as r_acc from venue_inquiries where contact_name = 'Potwierdzony' \gset
select id as r_ola from venue_inquiries where contact_name = 'Oli' \gset

create function public.t_try(p_sql text) returns text language plpgsql as $f$ begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $f$;
create function public.t_state(p_sql text) returns text language plpgsql as $f$ begin execute p_sql; return 'bez błędu'; exception when others then return sqlstate; end $f$;
create function public.t_req(p_date date, p_time text) returns jsonb language sql as
  $f$ select submit_private_sauna(jsonb_build_object('packages', jsonb_build_array('dry'), 'people', 4, 'date', p_date::text, 'time', p_time, 'name', 'Jan', 'phone', '600100200')) $f$;
create function public.t_busy(p_from timestamptz, p_to timestamptz) returns boolean language sql as
  $f$ select exists (select 1 from jsonb_array_elements(app_rental()->'busy') b where (b->>'start')::timestamptz <= p_from and (b->>'end')::timestamptz >= p_to) $f$;
-- godziny dnia „17:00–23:00” tak, jak pokaże je aplikacja (czas w Polsce)
create function public.t_hours(p_date date) returns text language sql as
  $f$ select to_char((e->>'start')::timestamptz at time zone 'Europe/Warsaw', 'HH24:MI') || '–' || to_char((e->>'end')::timestamptz at time zone 'Europe/Warsaw', 'HH24:MI')
      from (select app_sauna_evenings(p_date, 1)->'evenings'->0 as e) x $f$;
grant execute on function public.t_try(text), public.t_state(text), public.t_req(date, text), public.t_busy(timestamptz, timestamptz), public.t_hours(date) to public;

\c - tester
\ir _helpers.sql
create function pg_temp.mine(p_id uuid) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(app_my_rentals()) x where x->>'id' = p_id::text) $$;

-- ===== Uprawnienia =====
set role anon;
select pg_temp.check(t_state(format('select hide_my_rental(%L::uuid)', :'r_rej')) = '42501', 'niezalogowany nie usunie wynajmu (42501)');
select pg_temp.check(t_state(format('select admin_set_sauna_hours(%L::date, %L, %L)', :'sat', '12:00', '20:00')) = '42501', 'niezalogowany nie zmieni godzin (42501)');
reset role;
set role authenticated;
set test.uid = :'ALA';
select pg_temp.check(t_state(format('select admin_set_sauna_hours(%L::date, %L, %L)', :'sat', '12:00', '20:00')) <> 'bez błędu', 'klientka nie zmieni godzin pracy sauny');
select pg_temp.check(t_state('select * from sauna_open_hours(current_date, 1)') = '42501', 'funkcja pomocnicza niedostępna z aplikacji');

-- ===== Nr 39: klientka usuwa odwołane i odrzucone wynajmy =====
select pg_temp.check(jsonb_array_length(app_my_rentals()) = 4, 'na początku 4 wynajmy w Moich wizytach');
select pg_temp.expect_error(format('select hide_my_rental(%L::uuid)', :'r_new'), 'Najpierw wycofaj tę prośbę.', 'czekającej prośby nie usunie');
select pg_temp.expect_error(format('select hide_my_rental(%L::uuid)', :'r_acc'), 'zadzwoń do nas', 'potwierdzonego wynajmu nie usunie');
select pg_temp.expect_error(format('select hide_my_rental(%L::uuid)', :'r_ola'), 'Nie ma takiego wynajmu', 'cudzego wynajmu nie usunie');
select pg_temp.expect_error(format('select hide_my_rental(%L::uuid)', gen_random_uuid()), 'Nie ma takiego wynajmu', 'nieznany wynajem: jasny komunikat');
select hide_my_rental(:'r_rej');
select hide_my_rental(:'r_can');
select pg_temp.check(not pg_temp.mine(:'r_rej') and not pg_temp.mine(:'r_can'), 'odrzucony i wycofany znikają z Moich wizyt');
select pg_temp.check(pg_temp.mine(:'r_new') and pg_temp.mine(:'r_acc') and jsonb_array_length(app_my_rentals()) = 2, 'reszta zostaje');
select pg_temp.check(t_state(format('select hide_my_rental(%L::uuid)', :'r_rej')) = 'bez błędu', 'drugie usunięcie tego samego bez błędu');
set test.uid = :'OLA';
select pg_temp.check(pg_temp.mine(:'r_ola'), 'Ola dalej widzi swój wynajem');
set test.uid = :'OWNER';
select pg_temp.check((select count(*) from jsonb_array_elements(admin_inquiries()) x where x->>'id' in (:'r_rej', :'r_can')) = 2, 'właściciel dalej widzi oba usunięte przez klientkę');
select admin_update_inquiry(:'r_rej', '{"status": "new"}') is null as x \gset
set test.uid = :'ALA';
select pg_temp.check(pg_temp.mine(:'r_rej'), 'prośba otwarta ponownie przez właściciela wraca do klientki');
-- ponownie otwarta prośba żyje dalej: przyjęta i odwołana bez wiadomości nie może zniknąć po cichu
set test.uid = :'OWNER';
select admin_accept_inquiry(:'r_rej', pg_temp.at(:'sat'::date + 20, '16:00'), pg_temp.at(:'sat'::date + 20, '19:00'), 240, null, false) is not null as x \gset
select admin_cancel_rental(:'r_rej', null, false) is null as x \gset
select admin_update_inquiry(:'r_can', '{"status": "rejected"}') is null as x \gset
set test.uid = :'ALA';
select pg_temp.check((select x->>'status' = 'cancelled' and (x->>'cancelledByOwner')::boolean from jsonb_array_elements(app_my_rentals()) x where x->>'id' = :'r_rej'),
  'usunięty, przyjęty i odwołany wynajem: klientka widzi „Odwołane przez Zapiecek”');
select pg_temp.check(not pg_temp.mine(:'r_can'), 'usunięta prośba nie wraca, gdy właściciel oznaczy ją jako odrzuconą');

-- ===== Nr 40–42: własne godziny wybranego dnia =====
set test.uid = :'OWNER';
select pg_temp.check(t_hours(:'sat') = '17:00–23:00' and pg_temp.ev(:'sat')->>'ownHours' = 'false', 'na początku sobota ma zwykłe godziny 17–23');
select admin_set_sauna_hours(:'sat', '12:00', '20:00') is not null as x \gset
select pg_temp.check(t_hours(:'sat') = '12:00–20:00' and pg_temp.ev(:'sat')->>'ownHours' = 'true' and pg_temp.ev(:'sat')->>'status' = 'open', 'sobota dostaje własne godziny 12–20');
select pg_temp.check(t_hours(:'sat'::date + 7) = '17:00–23:00' and pg_temp.ev(:'sat'::date + 7)->>'ownHours' = 'false', 'następna sobota bez zmian');
select admin_set_sauna_hours(:'sat', '9:30', '24:00') is not null as x \gset
select pg_temp.check((pg_temp.ev(:'sat')->>'start')::timestamptz = pg_temp.at(:'sat', '09:30') and (pg_temp.ev(:'sat')->>'end')::timestamptz = pg_temp.at(:'sat'::date + 1, '00:00'), 'godzina „9:30” i północ „24:00”');
select admin_set_sauna_hours(:'sat', '12:00', '20:00') is not null as x \gset
select pg_temp.expect_error(format('select admin_set_sauna_hours(%L::date, %L, %L)', :'sat', '20:00', '12:00'), 'Koniec musi być później', 'koniec przed początkiem');
select pg_temp.expect_error(format('select admin_set_sauna_hours(%L::date, %L, null)', :'sat', '12:00'), 'Wpisz obie godziny', 'tylko jedna godzina');
select pg_temp.expect_error(format('select admin_set_sauna_hours(%L::date, %L, %L)', :'sat', '12', '20:00'), 'GG:MM', 'zły zapis godziny');
select pg_temp.expect_error(format('select admin_set_sauna_hours(%L::date, %L, %L)', :'sat', '12:00', '25:00'), 'GG:MM', 'godzina 25 odrzucona');
select pg_temp.expect_error(format('select admin_set_sauna_hours(%L::date, %L, %L)', :'today'::date - 1, '12:00', '20:00'), 'Minionych dni', 'miniony dzień');
select pg_temp.expect_error(format('select admin_set_sauna_hours(%L::date, %L, %L)', :'today', '00:00', '00:01'), 'już dziś minęły', 'dziś: godziny, które już minęły');
select pg_temp.expect_error('select admin_set_sauna_hours(null, ''12:00'', ''20:00'')', 'Wybierz dzień', 'bez daty');

-- ===== Zwykły tydzień nie rusza dnia z własnymi godzinami =====
select admin_set_sauna_evening(:'sat'::date + 1, true, 30) is not null as x \gset
select admin_save_sauna_settings('{"hours": {"0": ["15:00", "22:00"], "1": ["17:00", "23:00"], "2": ["17:00", "23:00"], "3": ["17:00", "23:00"], "4": ["17:00", "23:00"], "5": ["17:00", "23:00"], "6": ["16:00", "24:00"]}}') is not null as x \gset
select pg_temp.check(t_hours(:'sat') = '12:00–20:00' and pg_temp.ev(:'sat')->>'status' = 'open', 'nowe godziny tygodnia: sobota z własnymi zostaje 12–20');
select pg_temp.check(t_hours(:'sat'::date + 7) = '16:00–00:00', 'następna sobota ma nowe godziny tygodnia');
select pg_temp.check(t_hours(:'sat'::date + 1) = '15:00–22:00' and pg_temp.ev(:'sat'::date + 1)->>'capacity' = '30' and pg_temp.ev(:'sat'::date + 1)->>'ownHours' = 'false',
  'niedziela z ręcznym limitem dostaje nowe godziny, limit zostaje');

-- ===== Wynajem tylko w godzinach dnia =====
set test.uid = :'ALA';
select pg_temp.check(t_busy(pg_temp.at(:'sat', '10:00'), pg_temp.at(:'sat', '12:00')) and t_busy(pg_temp.at(:'sat', '20:00'), pg_temp.at(:'sat', '23:00')), 'przed 12 i po 20 termin zajęty');
select pg_temp.check(not t_busy(pg_temp.at(:'sat', '13:00'), pg_temp.at(:'sat', '16:00')), 'w godzinach pracy wolne');
select pg_temp.check(t_busy(pg_temp.at(:'sat'::date + 1, '00:00'), pg_temp.at(:'sat'::date + 1, '15:00')) and t_busy(pg_temp.at(:'sat'::date + 1, '22:00'), pg_temp.at(:'sat'::date + 1, '23:30')),
  'zwykły dzień tygodnia: poza godzinami pracy 15–22 termin zajęty');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_rental()->'busy') b
    where tstzrange((b->>'start')::timestamptz, (b->>'end')::timestamptz) && tstzrange(pg_temp.at(:'sat'::date + 1, '15:00'), pg_temp.at(:'sat'::date + 1, '22:00'))),
  'zwykły dzień tygodnia: w godzinach pracy 15–22 całe wolne');
select pg_temp.check(t_busy(now() + interval '179 days', now() + interval '179 days 1 second') or t_busy(now() + interval '179 days 12 hours', now() + interval '179 days 12 hours 1 second'),
  'godziny pracy obowiązują do końca kalendarza (180 dni)');
select pg_temp.check((select count(*) from jsonb_array_elements(app_rental()->'busy')) < 220, 'noc między dniami to jeden zajęty odcinek, lista krótka');
select pg_temp.expect_error(format('select t_req(%L::date, %L)', :'sat', '10:00'), 'czynna w godzinach 12:00–20:00', 'prośba przed otwarciem odrzucona z godzinami');
select pg_temp.expect_error(format('select t_req(%L::date, %L)', :'sat', '18:00'), 'czynna w godzinach 12:00–20:00', 'prośba kończąca się po zamknięciu odrzucona');
select pg_temp.check(t_try(format('select t_req(%L::date, %L)', :'sat', '13:00')) = 'ok', 'prośba w godzinach pracy przechodzi');
select pg_temp.expect_error(format('select t_req(%L::date, %L)', :'sat'::date + 1, '10:00'), 'czynna w godzinach 15:00–22:00', 'zwykły dzień: prośba przed otwarciem odrzucona z godzinami');
select pg_temp.expect_error(format('select t_req(%L::date, %L)', :'sat'::date + 1, '20:00'), 'czynna w godzinach 15:00–22:00', 'zwykły dzień: prośba kończąca się po zamknięciu odrzucona');
select pg_temp.check(t_try(format('select t_req(%L::date, %L)', :'sat'::date + 1, '15:00')) = 'ok', 'zwykły dzień: prośba od otwarcia przechodzi');
select pg_temp.check(t_try(format('select t_req(%L::date, %L)', :'sat'::date + 1, '19:00')) = 'ok', 'zwykły dzień: prośba do zamknięcia przechodzi');
select pg_temp.expect_error(format('select t_req(%L::date, %L)', :'sat'::date + 7, '12:00'), 'czynna w godzinach 16:00–24:00', 'czynne do północy: w komunikacie 24:00');
reset role; reset test.uid; set role anon;
select pg_temp.expect_error(format('select t_req(%L::date, %L)', :'sat'::date + 1, '10:00'), 'czynna w godzinach 15:00–22:00', 'bez logowania ta sama zasada');
reset role; set role authenticated;

-- ===== Powrót do zwykłych godzin, zamknięcie i otwarcie =====
set test.uid = :'OWNER';
select admin_set_sauna_evening(:'sat', false) is not null as x \gset
select pg_temp.check(pg_temp.ev(:'sat')->>'status' = 'closed', 'dzień z własnymi godzinami można zamknąć');
select admin_set_sauna_evening(:'sat', true) is not null as x \gset
select pg_temp.check(t_hours(:'sat') = '12:00–20:00' and pg_temp.ev(:'sat')->>'status' <> 'closed', 'po otwarciu wracają jego własne godziny');
select admin_set_sauna_hours(:'sat') is not null as x \gset
select pg_temp.check(t_hours(:'sat') = '16:00–00:00' and pg_temp.ev(:'sat')->>'ownHours' = 'false', 'powrót do zwykłych godzin');
select pg_temp.check(t_state(format('select admin_set_sauna_hours(%L::date)', :'sat'::date + 14)) = 'bez błędu', 'powrót w dniu bez własnych godzin nic nie psuje');
-- ===== Zmiana godzin nie nałoży gości na wynajem na wyłączność =====
select admin_add_rental(jsonb_build_object('packages', jsonb_build_array('dry'), 'people', 4, 'name', 'Grupa Rano', 'phone', '600100200',
  'start', pg_temp.at(:'sat'::date + 14, '10:00'), 'end', pg_temp.at(:'sat'::date + 14, '13:00'))) is not null as x \gset
select admin_set_sauna_hours(:'sat'::date + 14, '10:00', '23:00') is not null as x \gset
select pg_temp.check(t_hours(:'sat'::date + 14) = '10:00–23:00' and pg_temp.ev(:'sat'::date + 14)->>'status' = 'private', 'bez gości godziny mogą objąć wynajem');
select admin_set_sauna_hours(:'sat'::date + 14, '17:00', '23:00') is not null as x \gset
select admin_add_guest(null, :'sat'::date + 14, 2, 'Jan Telefon', '600100200') is not null as x \gset
select pg_temp.expect_error(format('select admin_set_sauna_hours(%L::date, %L, %L)', :'sat'::date + 14, '10:00', '23:00'), 'W godzinach 10:00–13:00 sauna jest wynajęta', 'z gośćmi godziny nie obejmą wynajmu');
select pg_temp.check(t_hours(:'sat'::date + 14) = '17:00–23:00', 'po odmowie godziny bez zmian');
select admin_set_sauna_hours(:'sat'::date + 14, '13:00', '23:00') is not null as x \gset
select pg_temp.check(t_hours(:'sat'::date + 14) = '13:00–23:00', 'godziny od końca wynajmu przechodzą');
select pg_temp.expect_error(format('select admin_set_sauna_evening(%L::date, false)', :'sat'::date + 14), 'Na ten dzień zapisało się 2 os.', 'dnia z gośćmi nie zamknie, komunikat mówi o dniu');
select admin_set_sauna_hours(:'sat'::date + 7, '19:00', '23:00') is not null as x \gset
select admin_add_guest(null, :'sat'::date + 7, 2, 'Jan Telefon', '600100200') is not null as x \gset
select admin_add_rental(jsonb_build_object('packages', jsonb_build_array('dry'), 'people', 4, 'name', 'Grupa Przed', 'phone', '600100200',
  'start', pg_temp.at(:'sat'::date + 7, '16:00'), 'end', pg_temp.at(:'sat'::date + 7, '19:00'))) is not null as x \gset
select pg_temp.expect_error(format('select admin_set_sauna_hours(%L::date)', :'sat'::date + 7), 'W godzinach 16:00–19:00 sauna jest wynajęta', 'powrót do zwykłych godzin też nie nałoży gości na wynajem');
-- 0080: zapis zwykłego tygodnia pilnuje tego samego, także w dniu z ręcznym limitem
select admin_add_guest(null, :'sat'::date + 21, 2, 'Jan Telefon', '600100200') is not null as x \gset
select admin_set_sauna_evening(:'sat'::date + 28, true, 30) is not null as x \gset
select admin_add_guest(null, :'sat'::date + 28, 3, 'Jan Telefon', '600100200') is not null as x \gset
select admin_add_rental(jsonb_build_object('packages', jsonb_build_array('dry'), 'people', 4, 'name', 'Grupa Tydzień', 'phone', '600100200',
  'start', pg_temp.at(:'sat'::date + 21, '10:00'), 'end', pg_temp.at(:'sat'::date + 21, '13:00'))) is not null as x \gset
select admin_add_rental(jsonb_build_object('packages', jsonb_build_array('dry'), 'people', 4, 'name', 'Grupa Limit', 'phone', '600100200',
  'start', pg_temp.at(:'sat'::date + 28, '10:00'), 'end', pg_temp.at(:'sat'::date + 28, '13:00'))) is not null as x \gset
select pg_temp.expect_error($q$select admin_save_sauna_settings('{"hours": {"0": ["15:00", "22:00"], "6": ["10:00", "24:00"]}}')$q$,
  to_char(:'sat'::date + 21, 'DD.MM') || ' w godzinach 10:00–13:00 sauna jest wynajęta na wyłączność, a zapisanych jest już 2 os.', 'zwykły tydzień nie nałoży gości na wynajem');
select pg_temp.check(t_hours(:'sat'::date + 21) = '16:00–00:00' and app_sauna_evenings()->'hours'->'6' = '["16:00", "24:00"]', 'po odmowie dzień i zwykły tydzień bez zmian');
select admin_set_sauna_hours(:'sat'::date + 21, '16:00', '24:00') is not null as x \gset
select pg_temp.expect_error($q$select admin_save_sauna_settings('{"hours": {"0": ["15:00", "22:00"], "6": ["10:00", "24:00"]}}')$q$,
  'zapisanych jest już 3 os.', 'dzień z ręcznym limitem też jest pilnowany');
select admin_set_sauna_hours(:'sat'::date + 28, '16:00', '24:00') is not null as x \gset
select pg_temp.check(t_state($q$select admin_save_sauna_settings('{"hours": {"0": ["15:00", "22:00"], "6": ["10:00", "24:00"]}}')$q$) = 'bez błędu'
  and t_hours(:'sat'::date + 21) = '16:00–00:00' and t_hours(:'sat'::date + 35) = '10:00–00:00', 'po ustawieniu własnych godzin tych dni zapis tygodnia przechodzi');
-- dzień zamknięty w tygodniu (środa): własne godziny go otwierają, powrót zamyka
select admin_save_sauna_settings('{"hours": {"0": ["15:00", "22:00"], "6": ["16:00", "24:00"]}}') is not null as x \gset
select pg_temp.check(pg_temp.ev(:'sat'::date + 4)->>'status' = 'closed', 'środa zamknięta w zwykłym tygodniu');
-- zamknięty dzień: klient nie wynajmie, właściciel wpisuje wynajem i robi wydarzenie, o której chce
set test.uid = :'ALA';
select pg_temp.expect_error(format('select t_req(%L::date, %L)', :'sat'::date + 4, '17:00'), 'Tego dnia sauna jest nieczynna', 'zamknięta środa: prośba klientki odrzucona');
select pg_temp.check(t_busy(pg_temp.at(:'sat'::date + 4, '00:00'), pg_temp.at(:'sat'::date + 5, '00:00')), 'zamknięta środa: cały dzień zajęty');
select pg_temp.check(t_state(format('select cancel_my_rental_request(%L::uuid)', :'r_new')) = 'bez błędu', 'prośbę sprzed zmiany godzin klientka dalej wycofa');
set test.uid = :'OWNER';
select pg_temp.check((select x->>'status' from jsonb_array_elements(admin_inquiries()) x where x->>'id' = :'r_acc') = 'accepted', 'potwierdzony wynajem zostaje, choć dzień jest teraz zamknięty');
select admin_add_rental(jsonb_build_object('packages', jsonb_build_array('dry'), 'people', 4, 'name', 'Grupa Środa', 'phone', '600100200',
  'start', pg_temp.at(:'sat'::date + 11, '09:00'), 'end', pg_temp.at(:'sat'::date + 11, '12:00'))) is not null as x \gset
select pg_temp.check(t_busy(pg_temp.at(:'sat'::date + 11, '09:00'), pg_temp.at(:'sat'::date + 11, '12:00'))
    and exists (select 1 from jsonb_array_elements(admin_inquiries()) x where x->>'name' = 'Grupa Środa' and x->>'status' = 'accepted'), 'właściciel wpisuje wynajem w zamknięty dzień o 9:00');
-- dzień zamknięty przełącznikiem: klientka nie, właściciel tak (sam zamyka dzień, bo ma umówioną grupę)
select admin_set_sauna_evening(:'sat'::date + 13, false) is not null as x \gset
set test.uid = :'ALA';
select pg_temp.expect_error(format('select t_req(%L::date, %L)', :'sat'::date + 13, '18:00'), 'sauna jest zamknięta', 'dzień zamknięty ręcznie: prośba klientki odrzucona');
set test.uid = :'OWNER';
select pg_temp.check(t_state(format('select admin_add_rental(jsonb_build_object(''packages'', jsonb_build_array(''dry''), ''people'', 4, ''name'', ''Grupa Piątek'', ''phone'', ''600100200'', ''start'', %L::timestamptz, ''end'', %L::timestamptz))',
  pg_temp.at(:'sat'::date + 13, '18:00'), pg_temp.at(:'sat'::date + 13, '21:00'))) = 'bez błędu', 'dzień zamknięty ręcznie: właściciel wpisuje wynajem');
select (admin_event_types()->0->>'id') as etype \gset
select pg_temp.check(t_state(format('select admin_save_event(jsonb_build_object(''typeId'', %L, ''title'', ''Noc saunowa'', ''start'', %L::timestamptz, ''end'', %L::timestamptz, ''capacity'', 20))',
  :'etype', pg_temp.at(:'sat'::date + 5, '20:00'), pg_temp.at(:'sat'::date + 6, '03:00'))) = 'bez błędu', 'wydarzenie w zamknięty dzień i po północy: bez ograniczeń');
select pg_temp.check(t_state(format('select admin_save_event(jsonb_build_object(''typeId'', %L, ''title'', ''Poranek w saunie'', ''start'', %L::timestamptz, ''end'', %L::timestamptz, ''capacity'', 20))',
  :'etype', pg_temp.at(:'sat'::date + 15, '07:00'), pg_temp.at(:'sat'::date + 15, '09:00'))) = 'bez błędu', 'wydarzenie przed otwarciem w dzień czynny: bez ograniczeń');
select admin_set_sauna_hours(:'sat'::date + 4, '14:00', '19:00') is not null as x \gset
select pg_temp.check(t_hours(:'sat'::date + 4) = '14:00–19:00' and pg_temp.ev(:'sat'::date + 4)->>'status' = 'open', 'własne godziny otwierają zamkniętą środę');
select admin_save_sauna_settings('{"capacity": 25}') is not null as x \gset
select pg_temp.check(pg_temp.ev(:'sat'::date + 4)->>'status' = 'open' and pg_temp.ev(:'sat'::date + 4)->>'capacity' = '25', 'zapis limitu nie zamyka otwartej środy');
select admin_add_guest(null, :'sat'::date + 4, 2, 'Jan Telefon', '600100200') is not null as x \gset
select pg_temp.expect_error(format('select admin_set_sauna_hours(%L::date)', :'sat'::date + 4), 'zapisanych jest już 2', 'z gośćmi nie wróci do zamkniętego dnia');
reset role; reset test.uid;

\c - postgres
\ir _helpers.sql
select cancel_booking(b.id) from bookings b join booking_items i on i.booking_id = b.id join sessions s on s.id = i.session_id where s.evening_date = :'sat'::date + 4;
select admin_set_sauna_hours(:'sat'::date + 4) is not null as x \gset
select pg_temp.check(pg_temp.ev(:'sat'::date + 4)->>'status' = 'closed' and pg_temp.ev(:'sat'::date + 4)->>'ownHours' = 'false', 'bez gości środa wraca do zamkniętej');
select admin_set_sauna_evening(:'sat'::date + 4, true) is not null as x \gset
select pg_temp.check(t_hours(:'sat'::date + 4) = '17:00–23:00' and pg_temp.ev(:'sat'::date + 4)->>'ownHours' = 'false', 'włączona ponownie środa nie wraca do starych własnych godzin');
select pg_temp.check((select count(*) from venue_inquiries where id in (:'r_rej', :'r_can')) = 2 and (select client_hidden_at is not null from venue_inquiries where id = :'r_can'), 'usunięte przez klientkę wynajmy zostają w bazie');
-- najbliższa zmiana czasu (doba 23 albo 25 h), godziny w czasie polskim
select d::date::text as dst from generate_series(:'today'::date + 1, :'today'::date + 366, interval '1 day') d
  where pg_temp.at(d::date + 1, '00:00') - pg_temp.at(d::date, '00:00') <> interval '24 hours' order by d limit 1 \gset
select admin_set_sauna_hours(:'dst', '10:00', '18:00') is not null as x \gset
select pg_temp.check(t_hours(:'dst') = '10:00–18:00' and (select starts_at - pg_temp.at(:'dst', '00:00') <> interval '10 hours' from sessions where evening_date = :'dst' and own_hours),
  'dzień zmiany czasu: 10–18 czasu polskiego');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_rental()->'busy') b
    where tstzrange((b->>'start')::timestamptz, (b->>'end')::timestamptz) && tstzrange(pg_temp.at(:'dst', '10:00'), pg_temp.at(:'dst', '18:00')))
    or :'dst'::date > :'today'::date + 180, 'dzień zmiany czasu: 10–18 wolne do wynajmu');
-- sauna bez konfiguracji: brak godzin nie zajmuje całego kalendarza
begin;
update services set active = false where category = 'sauna';
select pg_temp.check((select count(*) from sauna_open_hours(:'today'::date, 7)) = 0 and jsonb_array_length(app_rental()->'busy') < 20, 'bez skonfigurowanej sauny kalendarz wynajmu nie jest cały zajęty');
rollback;
