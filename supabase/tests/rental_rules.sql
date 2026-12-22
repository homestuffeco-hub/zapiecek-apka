-- Testy migracji 0085 (uwagi Pawła nr 46–47 z 22.12.2026): godziny pracy sauny dla gości nie ograniczają wynajmu na wyłączność,
-- a prośby na dany dzień przyjmujemy do ustawionej godziny (domyślnie 22:00) dnia poprzedniego.
-- Bez 0085 test pada: nie ma klucza cutoffTime, obowiązuje „24 h wcześniej”, a czas poza godzinami dla gości jest zajęty.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
-- d = dzień „dzisiaj” w testach (zegar push.test_now); zwykłe godziny dla gości 17:00–23:00 (seed), wynajem 10:00–23:00
select ((now() at time zone 'Europe/Warsaw')::date + 10)::text as d \gset
create function public.t_try(p_sql text) returns text language plpgsql as $f$ begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $f$;
-- prośba klienta: „ok” albo treść błędu; przyjęta jest od razu cofana (limit 5 próśb na godzinę od jednej osoby)
create function public.t_req(p_date date, p_time text) returns text language plpgsql as $f$
begin
  perform submit_private_sauna(jsonb_build_object('packages', jsonb_build_array('dry'), 'people', 4,
    'date', p_date::text, 'time', p_time, 'name', 'Jan', 'phone', '600100200'));
  raise exception 'ok';
exception when others then
  return sqlerrm;
end $f$;
-- godzina, od której starsza aplikacja (1.x) pokazuje terminy: teraz + minHoursAhead
create function public.t_old_first() returns timestamptz language sql as
  $f$ select current_setting('push.test_now')::timestamptz + make_interval(hours => (app_rental()->>'minHoursAhead')::int) $f$;
create function public.t_late(p_cutoff text) returns text language sql as $f$
  select 'Prośby o wynajem przyjmujemy najpóźniej dzień wcześniej, do ' || p_cutoff || '. Na ten dzień jest już za późno — wybierz inny dzień.' $f$;
-- zajęte odcinki kalendarza zachodzące na dany dzień, w czasie polskim: „DD HH:MM–DD HH:MM, …”; pusto = cały dzień wolny
create function public.t_day(p_date date) returns text language sql as $f$
  select coalesce(string_agg(to_char(s at time zone 'Europe/Warsaw', 'DD HH24:MI') || '–' || to_char(e at time zone 'Europe/Warsaw', 'DD HH24:MI'), ', ' order by s), '')
  from (select (b->>'start')::timestamptz s, (b->>'end')::timestamptz e from jsonb_array_elements(app_rental()->'busy') b) x
  where tstzrange(s, e) && tstzrange(p_date::timestamp at time zone 'Europe/Warsaw', (p_date + 1)::timestamp at time zone 'Europe/Warsaw') $f$;
create function public.t_whole(p_date date) returns text language sql as $f$ select to_char(p_date, 'DD') || ' 00:00–' || to_char(p_date + 1, 'DD') || ' 00:00' $f$;
create function public.t_clock(p_date date, p_time time) returns text language sql as $f$
  select set_config('push.test_now', ((p_date + p_time) at time zone 'Europe/Warsaw')::text, false) $f$;
create function public.t_rent(p_date date, p_from time, p_to time) returns text language sql as $f$
  select t_try(format('select admin_add_rental(%L::jsonb)', jsonb_build_object('packages', jsonb_build_array('dry'), 'people', 4, 'name', 'Grupa', 'phone', '600100200',
    'start', (p_date + p_from) at time zone 'Europe/Warsaw', 'end', (p_date + p_to) at time zone 'Europe/Warsaw'))) $f$;
grant execute on function public.t_try(text), public.t_req(date, text), public.t_old_first(), public.t_late(text), public.t_day(date), public.t_whole(date),
  public.t_clock(date, time), public.t_rent(date, time, time) to public;

\c - tester
\ir _helpers.sql

-- ===== 1. Ustawienie „prośby do godziny”
set role anon;
select pg_temp.check(app_rental()->>'cutoffTime' = '22:00', 'klient bez logowania dostaje godzinę 22:00');
select pg_temp.expect_error($q$select admin_save_rental_settings('{"cutoffTime": "20:00"}')$q$, 'permission denied', 'niezalogowany nie zmieni godziny');
reset role; set role authenticated;
set test.uid = :'ALA';
select pg_temp.expect_error($q$select admin_save_rental_settings('{"cutoffTime": "20:00"}')$q$, 'Tylko właściciel', 'klientka nie zmieni godziny');
set test.uid = :'OWNER';
select pg_temp.check(admin_rental_settings()->>'cutoffTime' = '22:00', 'właściciel na start widzi 22:00');
select pg_temp.check(admin_save_rental_settings('{"cutoffTime": "21:30"}')->>'cutoffTime' = '21:30', 'zapis 21:30');
select pg_temp.check(admin_rental_settings()->>'cutoffTime' = '21:30' and app_rental()->>'cutoffTime' = '21:30', '21:30 widzi właściciel i klient');
select pg_temp.check(admin_save_rental_settings('{"minHoursAhead": 24, "openTo": "23:00"}')->>'cutoffTime' = '21:30', 'zapis bez tego klucza (starsza aplikacja) zostawia 21:30');
select pg_temp.check(admin_save_rental_settings('{"cutoffTime": "9:00"}')->>'cutoffTime' = '09:00', '„9:00” zapisane jako 09:00');
select pg_temp.expect_error($q$select admin_save_rental_settings('{"cutoffTime": "24:00"}')$q$, 'Godzinę przyjmowania próśb wpisz jak 22:00.', '24:00 odrzucone');
select pg_temp.expect_error($q$select admin_save_rental_settings('{"cutoffTime": "abc"}')$q$, 'Godzinę przyjmowania próśb wpisz jak 22:00.', '„abc” odrzucone');
select pg_temp.expect_error($q$select admin_save_rental_settings('{"cutoffTime": "22:60"}')$q$, 'Godzinę przyjmowania próśb wpisz jak 22:00.', '22:60 odrzucone');
select pg_temp.expect_error($q$select admin_save_rental_settings('{"cutoffTime": ""}')$q$, 'Godzinę przyjmowania próśb wpisz jak 22:00.', 'puste pole odrzucone');
select pg_temp.check(admin_rental_settings()->>'cutoffTime' = '09:00', 'odrzucony zapis niczego nie zmienia');

-- własna godzina 09:00 działa w prośbach
set test.uid = :'ALA';
select t_clock(:'d', '08:59') as x \gset
select pg_temp.check(t_req(:'d'::date + 1, '10:00') = 'ok', 'godzina 09:00: o 08:59 prośba na jutro przechodzi');
select t_clock(:'d', '09:00') as x \gset
select pg_temp.check(t_req(:'d'::date + 1, '20:00') = t_late('09:00'), 'godzina 09:00: o 09:00 na jutro za późno, w komunikacie 09:00');
set test.uid = :'OWNER';
select admin_save_rental_settings('{"cutoffTime": "22:00"}') is not null as x \gset

-- ===== 2. Prośby do 22:00 dnia poprzedniego
set test.uid = :'ALA';
select t_clock(:'d', '21:00') as x \gset
select pg_temp.check(t_req(:'d', '10:00') = t_late('22:00') and t_req(:'d', '20:00') = t_late('22:00'), '21:00: na dziś za późno, pełny komunikat');
select pg_temp.check(t_req(:'d'::date + 1, '10:00') = 'ok', '21:00: jutro od pierwszej godziny (13 h przed) przechodzi');
select pg_temp.check(t_req(:'d'::date + 1, '20:00') = 'ok', '21:00: jutro ostatnia godzina przechodzi');
select pg_temp.check(t_req(:'d'::date + 2, '10:00') = 'ok', '21:00: pojutrze przechodzi');
select pg_temp.check((app_rental()->>'minHoursAhead')::int = 3, '21:00: starsza aplikacja dostaje 3 h (do północy)');
select t_clock(:'d', '21:59') as x \gset
select pg_temp.check(t_req(:'d'::date + 1, '10:00') = 'ok', '21:59: jutro jeszcze przechodzi');
select pg_temp.check(t_old_first() between pg_temp.at(:'d'::date + 1, '00:00') and pg_temp.at(:'d'::date + 1, '01:00'),
  '21:59: starsza aplikacja zaczyna od początku jutra');
select t_clock(:'d', '22:00') as x \gset
select pg_temp.check(t_req(:'d'::date + 1, '10:00') = t_late('22:00') and t_req(:'d'::date + 1, '20:00') = t_late('22:00'), '22:00: na jutro za późno o każdej godzinie');
select pg_temp.check(t_req(:'d'::date + 2, '10:00') = 'ok', '22:00: pojutrze od pierwszej godziny przechodzi');
select pg_temp.check((app_rental()->>'minHoursAhead')::int = 26, '22:00: starsza aplikacja dostaje 26 h (do początku pojutrza)');
select t_clock(:'d', '00:30') as x \gset
select pg_temp.check(t_req(:'d', '20:00') = t_late('22:00') and t_req(:'d'::date + 1, '10:00') = 'ok', '00:30: liczy się polska data, dziś nie, jutro tak');
select pg_temp.check(t_req(:'d'::date - 1, '20:00') = t_late('22:00'), 'miniony dzień odrzucony');
select pg_temp.check(t_req(:'d'::date + 181, '10:00') like 'Przyjmujemy prośby najwyżej 180 dni%', 'limit 180 dni do przodu zostaje');
reset role; reset test.uid; set role anon;
select t_clock(:'d', '22:00') as x \gset
select pg_temp.check(t_req(:'d'::date + 1, '12:00') = t_late('22:00') and t_req(:'d'::date + 2, '12:00') = 'ok', 'bez logowania ta sama zasada');
-- najbliższa zmiana czasu: od 22:00 dzień wcześniej do początku pojutrza jest 25 albo 27 h
select x::date::text as dst from generate_series(:'d'::date, :'d'::date + 366, interval '1 day') x
  where pg_temp.at(x::date + 1, '00:00') - pg_temp.at(x::date, '00:00') <> interval '24 hours' order by x limit 1 \gset
select t_clock(:'dst'::date - 1, '22:00') as x \gset
select pg_temp.check((app_rental()->>'minHoursAhead')::int in (25, 27)
  and t_old_first() = pg_temp.at(:'dst'::date + 1, '00:00'), 'zmiana czasu: dalej dokładnie początek dnia');
reset role; set role authenticated;
set test.uid = :'OWNER';
select t_clock(:'d', '21:00') as x \gset
select pg_temp.check((admin_rental_settings()->>'minHoursAhead')::int = 24, 'w ustawieniach zapisane wyprzedzenie bez zmian (24)');
select admin_save_rental_settings('{"minHoursAhead": 168}') is not null as x \gset
select pg_temp.check((admin_rental_settings()->>'minHoursAhead')::int = 168 and (app_rental()->>'minHoursAhead')::int = 3, 'zapisane 168 h nie zmienia tego, co dostaje klient');
set test.uid = :'ALA';
select pg_temp.check(t_req(:'d'::date + 1, '11:00') = 'ok', 'zapisane 168 h nie blokuje prośby na jutro');

-- ===== 3. Godziny pracy dla gości nie ograniczają wynajmu; d+8 (i d+1) to dzień tygodnia zamknięty w zwykłym tygodniu
set test.uid = :'OWNER';
select admin_save_sauna_settings(jsonb_build_object('hours', (select jsonb_object_agg(k::text, '["17:00", "23:00"]'::jsonb)
  from generate_series(0, 6) k where k <> extract(dow from :'d'::date + 8)::int))) is not null as x \gset
select admin_set_sauna_hours(:'d'::date + 3, '12:00', '16:00') is not null as x \gset
select pg_temp.check(pg_temp.ev(:'d'::date + 3)->>'ownHours' = 'true' and pg_temp.ev(:'d'::date + 8)->>'status' = 'closed', 'przygotowanie: d+3 dla gości 12–16, d+8 zamknięty w tygodniu');
select pg_temp.check(jsonb_array_length(app_rental()->'busy') = 0, 'godziny dla gości nie zajmują żadnego terminu, także w nocy');
set test.uid = :'ALA';
select pg_temp.check(t_req(:'d'::date + 3, '10:00') = 'ok' and t_req(:'d'::date + 3, '20:00') = 'ok', 'dzień 12–16 dla gości: prośba o 10:00 i 20:00 przechodzi');
select pg_temp.check(t_req(:'d'::date + 2, '10:00') = 'ok', 'zwykły dzień 17–23 dla gości: prośba o 10:00 przechodzi');
select pg_temp.check(t_req(:'d'::date + 8, '10:00') = 'ok' and t_day(:'d'::date + 8) = '', 'dzień zamknięty tylko w zwykłym tygodniu: wolny i przyjmuje prośby');
select pg_temp.check(t_req(:'d'::date + 3, '09:00') like 'Wynajem jest możliwy w godzinach 10:00–23:00%', 'godziny wynajmu dalej obowiązują');

-- ===== 4. Dzień zamknięty ręcznie
set test.uid = :'OWNER';
select admin_set_sauna_evening(:'d'::date + 4, false) is not null as x \gset
select pg_temp.check(t_day(:'d'::date + 4) = t_whole(:'d'::date + 4), 'dzień zamknięty ręcznie: zajęty cały dzień');
set test.uid = :'ALA';
select pg_temp.check(t_req(:'d'::date + 4, '10:00') = 'Tego dnia sauna jest zamknięta — wybierz inny dzień.', 'dzień zamknięty ręcznie: prośba odrzucona');
reset role; reset test.uid; set role anon;
select pg_temp.check(t_req(:'d'::date + 4, '18:00') = 'Tego dnia sauna jest zamknięta — wybierz inny dzień.', 'dzień zamknięty ręcznie: bez logowania też');
reset role; set role authenticated;
set test.uid = :'OWNER';
select pg_temp.check(t_rent(:'d'::date + 4, '18:00', '21:00') = 'ok', 'dzień zamknięty ręcznie: właściciel wpisuje swoją grupę');
select admin_set_sauna_evening(:'d'::date + 4, true) is not null as x \gset
set test.uid = :'ALA';
select pg_temp.check(t_req(:'d'::date + 4, '10:00') = 'ok', 'po otwarciu dnia prośba przechodzi');

-- ===== 5. Wydarzenie i potwierdzony wynajem blokują tylko swój czas
set test.uid = :'OWNER';
select app_events()->'types'->0->>'id' as typ \gset
select admin_save_event(jsonb_build_object('typeId', :'typ', 'title', 'Noc saunowa', 'start', pg_temp.at(:'d'::date + 5, '18:00'), 'end', pg_temp.at(:'d'::date + 5, '23:00'), 'capacity', 20, 'price', 50)) is not null as x \gset
select pg_temp.check(t_rent(:'d'::date + 7, '08:00', '11:00') = 'ok', 'właściciel wpisuje wynajem o 08:00, poza godzinami wynajmu');
set test.uid = :'ALA';
select pg_temp.check(t_day(:'d'::date + 5) = to_char(:'d'::date + 5, 'DD') || ' 18:00–' || to_char(:'d'::date + 5, 'DD') || ' 23:00', 'wydarzenie 18–23 zajmuje tylko swoje godziny');
select pg_temp.check(t_req(:'d'::date + 5, '10:00') = 'ok' and t_req(:'d'::date + 5, '15:00') = 'ok', 'przed wydarzeniem wynajem możliwy, także do samego początku');
select pg_temp.check(t_req(:'d'::date + 5, '17:00') like '%jest wydarzenie%' and t_req(:'d'::date + 5, '20:00') like '%jest wydarzenie%', 'w czasie wydarzenia prośba odrzucona');
select pg_temp.check(t_req(:'d'::date + 7, '10:00') like '%już zajęty%' and t_req(:'d'::date + 7, '11:00') = 'ok', 'potwierdzony wynajem 8–11 blokuje 10:00, a 11:00 jest wolne');

-- ===== 6. Zamknięcia i godziny wynajmu na dni tygodnia zostają
set test.uid = :'OWNER';
select admin_save_closure(jsonb_build_object('scope', 'sauna', 'start', pg_temp.at(:'d'::date + 6, '00:00'), 'end', pg_temp.at(:'d'::date + 7, '00:00'), 'message', 'Serwis pieca')) is not null as x \gset
select (:'d'::date + 9 + (7 - extract(isodow from :'d'::date + 9)::int))::text as sun \gset
select admin_save_rental_settings('{"hoursByDay": {"6": ["12:00", "20:00"], "7": null}}') is not null as x \gset
set test.uid = :'ALA';
-- godziny dni tygodnia sprawdzamy w sobotę i niedzielę od d+15, zamknięcie sprawdza się przed nimi
select pg_temp.check(t_req(:'d'::date + 6, '12:00') like '%Serwis pieca%' and t_day(:'d'::date + 6) = t_whole(:'d'::date + 6), 'zamknięcie sauny: prośba odrzucona z komunikatem, dzień zajęty');
select pg_temp.check(t_req(:'sun', '14:00') like '%nie wynajmujemy sauny%', 'niedziela bez wynajmu: odrzucona');
select pg_temp.check(t_req(:'sun'::date + 6, '10:00') like '%w godzinach 12:00–20:00%' and t_req(:'sun'::date + 6, '12:00') = 'ok', 'sobota 12–20: o 10:00 nie, o 12:00 tak');
set test.uid = :'OWNER';
select pg_temp.check(t_rent(:'sun', '08:00', '11:00') = 'ok', 'właściciel wpisuje wynajem w niedzielę bez wynajmu');
reset role; reset test.uid;

-- ===== 7. Uprawnienia i starsze ustawienia bez nowego klucza
\c - postgres
\ir _helpers.sql
select pg_temp.check(has_function_privilege('anon', 'app_rental()', 'execute') and has_function_privilege('anon', 'submit_private_sauna(jsonb)', 'execute')
  and has_function_privilege('authenticated', 'app_rental()', 'execute') and has_function_privilege('authenticated', 'submit_private_sauna(jsonb)', 'execute')
  and has_function_privilege('authenticated', 'admin_save_rental_settings(jsonb)', 'execute') and not has_function_privilege('anon', 'admin_save_rental_settings(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'rental_defaults()', 'execute') and not has_function_privilege('authenticated', 'block_rental_on_event()', 'execute')
  and not has_function_privilege('anon', 'rental_defaults()', 'execute') and not has_function_privilege('anon', 'block_rental_on_event()', 'execute'), 'uprawnienia bez zmian');
update locations set settings = settings #- '{rental,cutoffTime}' where id = current_location();
select pg_temp.check(app_rental()->>'cutoffTime' = '22:00', 'ustawienia zapisane przed zmianą: obowiązuje 22:00');
