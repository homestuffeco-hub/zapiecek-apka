-- Testy migracji 0073: zamknięcia (święta, serwis) z komunikatem dla klientów i godziny wynajmu na dni tygodnia — edycja na maxa, partia 5.
-- Bez 0073 test pada: nie ma tabeli closures ani funkcji admin_save_closure / app_closures, a klucz hoursByDay nie jest sprawdzany.
\ir _helpers.sql
-- sauna czynna całą dobę: godziny pracy ograniczają wynajem klienta (0075), sprawdza je sauna_hours.sql
update availability_rules set start_time = '00:00', end_time = '24:00' where resource_id = (select zone_id from sauna_config());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Kot"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}'),
  ('00000000-0000-0000-0000-00000000d002', 'darek@example.com', now(), '{"full_name": "Darek"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set OLA '00000000-0000-0000-0000-00000000c002'
\set ANIA '00000000-0000-0000-0000-00000000d001'
select md5('zapiecek:t-ania')::uuid as ta, md5('zapiecek:t-darek')::uuid as td \gset
select admin_link_therapist_account(:'ta', 'ania@example.com');
select admin_link_therapist_account(:'td', 'darek@example.com');
select (now() at time zone 'Europe/Warsaw')::date + 1 as d1 \gset
-- sobota za 8–14 dni (klucz '6' w hoursByDay); pozostałe daty liczone względem niej:
--   zamknięcie całego obiektu: sat+3 … sat+6 (3 dni), gabinetów: sat+9, sauny: sat+10; rezerwacje poza zamknięciem: sat-3, sat-2
select (pg_temp.next_dow(6) + 7)::text as sat \gset
-- dyżury obojga masażystów: od jutra przez 30 dni, 10:00–22:00 (bez stałych godzin, żeby liczyć tylko dyżury)
delete from availability_rules where provider_id in (:'ta', :'td');
insert into provider_shifts (provider_id, during) select x, tstzrange(pg_temp.at(:'d1'::date + n, '10:00'), pg_temp.at(:'d1'::date + n, '22:00'), '[)')
  from unnest(array[:'ta', :'td']::uuid[]) x, generate_series(0, 29) n;
update providers set all_services = true where id in (:'ta', :'td');
select (array_agg(id order by name))[1] as room1, (array_agg(id order by name))[2] as room2 from resources where kind = 'massage_room' \gset
select s.id as sv from services s where s.category = 'masaz' and s.active and s.provider_id is null order by s.sort limit 1 \gset
-- od 0090 czasu z oferty bonu albo karnetu nie da się skasować, więc najpierw znikają oferty z danych startowych
delete from voucher_offers where service_id = :'sv';
delete from pass_offers where service_id = :'sv';
delete from service_variants v where v.service_id = :'sv' and not exists (select 1 from booking_items i where i.variant_id = v.id);
insert into service_variants (service_id, duration_minutes, price, sort) values (:'sv', 60, 150, 0) returning id as v60 \gset
-- wydarzenia 19:00–22:00: w dniach zamknięcia obiektu (sat+4), poza (sat-2), w dniu zamkniętych gabinetów (sat+9), zamkniętej sauny (sat+10)
select id as typ from services where category = 'wydarzenie' and location_id = current_location() and archived_at is null order by sort, name limit 1 \gset
insert into sessions (service_id, resource_id, title, starts_at, ends_at, capacity, price, kind, cancelled)
  values (:'typ', (select zone_id from sauna_config()), 'Noc w zamknięciu', pg_temp.at(:'sat'::date + 4, '19:00'), pg_temp.at(:'sat'::date + 4, '22:00'), 10, 50, 'event', false)
  returning id as ev_in \gset
insert into sessions (service_id, resource_id, title, starts_at, ends_at, capacity, price, kind, cancelled)
  values (:'typ', (select zone_id from sauna_config()), 'Noc poza zamknięciem', pg_temp.at(:'sat'::date - 2, '19:00'), pg_temp.at(:'sat'::date - 2, '22:00'), 10, 50, 'event', false)
  returning id as ev_out \gset
insert into sessions (service_id, resource_id, title, starts_at, ends_at, capacity, price, kind, cancelled)
  values (:'typ', (select zone_id from sauna_config()), 'Noc przy zamkniętych gabinetach', pg_temp.at(:'sat'::date + 9, '19:00'), pg_temp.at(:'sat'::date + 9, '22:00'), 10, 50, 'event', false)
  returning id as ev_mas \gset
insert into sessions (service_id, resource_id, title, starts_at, ends_at, capacity, price, kind, cancelled)
  values (:'typ', (select zone_id from sauna_config()), 'Noc przy zamkniętej saunie', pg_temp.at(:'sat'::date + 10, '19:00'), pg_temp.at(:'sat'::date + 10, '22:00'), 10, 50, 'event', false)
  returning id as ev_sau \gset
create function public.t_try(p_sql text) returns text language plpgsql as $f$ begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $f$;
create function public.t_state(p_sql text) returns text language plpgsql as $f$ begin execute p_sql; return 'bez błędu'; exception when others then return sqlstate; end $f$;
create function public.t_free(p_from timestamptz, p_to timestamptz) returns jsonb language sql as $f$ select app_availability(p_from, p_to) $f$;
-- prośba klienta o saunę na wyłączność (jak w aplikacji) i „czy termin jest wśród zajętych godzin wynajmu”
create function public.t_req(p_key text, p_date text, p_time text) returns jsonb language sql as
  $f$ select submit_private_sauna(jsonb_build_object('packages', jsonb_build_array(p_key), 'people', 4, 'date', p_date, 'time', p_time, 'name', 'Jan', 'phone', '600100200')) $f$;
create function public.t_busy(p_from timestamptz, p_to timestamptz) returns boolean language sql as
  $f$ select exists (select 1 from jsonb_array_elements(app_rental()->'busy') b where (b->>'start')::timestamptz = p_from and (b->>'end')::timestamptz = p_to) $f$;
grant execute on function public.t_try(text), public.t_state(text), public.t_free(timestamptz, timestamptz), public.t_req(text, text, text), public.t_busy(timestamptz, timestamptz) to public;

\c - tester
\ir _helpers.sql
set role authenticated;
-- psql nie podstawia zmiennych wewnątrz $$…$$, więc id usługi i wariantu idą przez tabelę tymczasową
create temp table t_ids as select :'sv'::uuid as sv, :'v60'::uuid as v60;
create function pg_temp.book(p_prov uuid, p_room uuid, p_date date, p_time time) returns text language sql as $$
  select t_try(format('select book_appointment(%L, %L, %L, %L, %L, null, %L)', (select sv from t_ids), p_room, p_prov, pg_temp.at(p_date, p_time), '{}', (select v60 from t_ids))) $$;
create function pg_temp.last_booking(p_uid uuid) returns uuid language sql as $$
  select id from bookings where client_id = p_uid order by created_at desc limit 1 $$;
create function pg_temp.closure(p_scope text, p_from date, p_to date, p_message text, p_note text) returns jsonb language sql as $$
  select jsonb_build_object('scope', p_scope, 'start', pg_temp.at(p_from, '00:00'), 'end', pg_temp.at(p_to, '00:00'), 'message', p_message, 'note', p_note) $$;

-- ===== a) właściciel zapisuje zamknięcie całego obiektu na 3 dni; klienci widzą komunikat, właściciel też notatkę
set test.uid = :'OWNER';
select admin_save_closure(pg_temp.closure('all', :'sat'::date + 3, :'sat'::date + 6, 'Wesołych Świąt!', 'Święta — nie odbieramy telefonu')) as c_all \gset
select (:'c_all'::jsonb->>'id') as c_all_id \gset
select pg_temp.check(:'c_all_id' is not null and :'c_all'::jsonb->>'scope' = 'all' and :'c_all'::jsonb->>'message' = 'Wesołych Świąt!'
  and :'c_all'::jsonb->>'note' = 'Święta — nie odbieramy telefonu' and (:'c_all'::jsonb->>'end')::timestamptz = pg_temp.at(:'sat'::date + 6, '00:00'),
  'właściciel zapisuje zamknięcie całego obiektu na 3 dni (zwraca wpis z notatką)');
select pg_temp.check((select count(*) from jsonb_array_elements(admin_closures()) e where e->>'id' = :'c_all_id' and e->>'note' = 'Święta — nie odbieramy telefonu') = 1,
  'lista właściciela pokazuje zamknięcie z notatką');
reset role; reset test.uid;
set role anon;
select pg_temp.check((select count(*) from jsonb_array_elements(app_closures()) e where e->>'id' = :'c_all_id' and e->>'scope' = 'all' and e->>'message' = 'Wesołych Świąt!'
  and (e->>'start')::timestamptz = pg_temp.at(:'sat'::date + 3, '00:00') and (e->>'end')::timestamptz = pg_temp.at(:'sat'::date + 6, '00:00')) = 1,
  'bez logowania: lista zamknięć z komunikatem i godzinami');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_closures()) e where e ? 'note'), 'bez logowania: bez prywatnej notatki właściciela');
select pg_temp.expect_error($q$select admin_closures()$q$, 'permission denied', 'lista właściciela niedostępna bez logowania');
reset role;

-- ===== b) masaż w dniach zamknięcia: klientka nie, właściciel tak; poza zamknięciem przechodzi
set role authenticated;
set test.uid = :'ALA';
select pg_temp.check(pg_temp.book(:'ta', :'room1', :'sat'::date + 4, '12:00') like '%Wesołych Świąt!%', 'Ala: masaż w dniach zamknięcia odrzucony z komunikatem właściciela');
select pg_temp.check(pg_temp.book(:'ta', :'room1', :'sat'::date - 3, '12:00') = 'ok', 'Ala: masaż poza zamknięciem przechodzi');
select pg_temp.last_booking(:'ALA') as b_out \gset
set test.uid = :'OWNER';
select pg_temp.check(pg_temp.book(:'td', :'room2', :'sat'::date + 4, '12:00') = 'ok', 'właściciel wpisuje masaż z telefonu mimo zamknięcia');

-- ===== c) bilet na wydarzenie w dniach zamknięcia: klientka nie, właściciel tak; poza zamknięciem przechodzi
set test.uid = :'ALA';
select pg_temp.check(t_try(format('select book_session(%L, 1)', :'ev_in')) like '%Wesołych Świąt!%', 'Ala: bilet na wydarzenie w dniach zamknięcia odrzucony z komunikatem');
select pg_temp.check(t_try(format('select book_session(%L, 1)', :'ev_out')) = 'ok', 'Ala: bilet poza zamknięciem przechodzi');
set test.uid = :'OWNER';
select pg_temp.check(t_try(format('select admin_add_guest(%L, null, 1, %L)', :'ev_in', 'Gość z telefonu')) = 'ok', 'właściciel dopisuje gościa na wydarzenie mimo zamknięcia');

-- ===== d) prośba o saunę na wyłączność w dniach zamknięcia: klient nie (z kontem i bez), właściciel wpisuje wynajem; poza zamknięciem przechodzi
set test.uid = :'ALA';
select pg_temp.check(t_try(format('select t_req(%L, %L, %L)', 'dry', (:'sat'::date + 4)::text, '12:00')) like '%Wesołych Świąt!%', 'Ala: prośba o wynajem w dniach zamknięcia odrzucona z komunikatem');
select pg_temp.check((t_req('dry', (:'sat'::date - 2)::text, '12:00')->>'id') is not null, 'Ala: prośba poza zamknięciem przechodzi');
reset role; reset test.uid;
set role anon;
select pg_temp.check(t_try(format('select t_req(%L, %L, %L)', 'jacuzzi', (:'sat'::date + 5)::text, '12:00')) like '%Wesołych Świąt!%', 'bez logowania: prośba w dniach zamknięcia też odrzucona');
reset role;
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.check(t_try(format('select admin_add_rental(%L::jsonb)', jsonb_build_object('start', pg_temp.at(:'sat'::date + 5, '12:00'), 'end', pg_temp.at(:'sat'::date + 5, '15:00'),
  'name', 'Jan Telefon', 'phone', '600 100 200', 'people', 4, 'packages', jsonb_build_array('dry'), 'whisks', 0))) = 'ok', 'właściciel wpisuje wynajem z telefonu w dniach zamknięcia');

-- ===== e) zakres zamknięcia: gabinety (sat+9) blokują tylko masaże, sauna (sat+10) tylko bilety i wynajem
select admin_save_closure(pg_temp.closure('massage', :'sat'::date + 9, :'sat'::date + 10, '', 'remont gabinetów'))->>'id' as c_mas \gset
select admin_save_closure(pg_temp.closure('sauna', :'sat'::date + 10, :'sat'::date + 11, 'Serwis pieca', ''))->>'id' as c_sau \gset
set test.uid = :'OLA';
select pg_temp.check(pg_temp.book(:'ta', :'room1', :'sat'::date + 9, '12:00') like '%gabinety masażu są nieczynne%', 'zamknięte gabinety: masaż odrzucony z domyślnym tekstem (bez komunikatu)');
select pg_temp.check(t_try(format('select book_session(%L, 1)', :'ev_mas')) = 'ok', 'zamknięte gabinety: bilet przechodzi');
select pg_temp.check((t_req('dry', (:'sat'::date + 9)::text, '12:00')->>'id') is not null, 'zamknięte gabinety: prośba o wynajem przechodzi');
select pg_temp.check(t_try(format('select book_session(%L, 1)', :'ev_sau')) like '%Serwis pieca%', 'zamknięta sauna: bilet odrzucony z komunikatem');
select pg_temp.check(t_try(format('select t_req(%L, %L, %L)', 'dry', (:'sat'::date + 10)::text, '12:00')) like '%Serwis pieca%', 'zamknięta sauna: prośba o wynajem odrzucona z komunikatem');
select pg_temp.check(pg_temp.book(:'ta', :'room1', :'sat'::date + 10, '12:00') = 'ok', 'zamknięta sauna: masaż przechodzi');

-- ===== f) aplikacja widzi zamknięcie gabinetów jako zajętość (gabinet bez masażysty), a zamknięcie sauny w Wynajmie
select pg_temp.check((select count(*) from jsonb_array_elements(t_free(pg_temp.at(:'sat'::date + 3, '00:00'), pg_temp.at(:'sat'::date + 6, '00:00'))->'busy') b
  where b->>'roomId' = :'room1' and b->>'therapistId' is null and not (b ? 'breakMin')
    and (b->>'start')::timestamptz = pg_temp.at(:'sat'::date + 3, '00:00') and (b->>'end')::timestamptz = pg_temp.at(:'sat'::date + 6, '00:00')) = 1,
  'zajętość: zamknięcie obiektu jako zajęty gabinet bez masażysty, od początku do końca zamknięcia');
select pg_temp.check((select count(*) from jsonb_array_elements(t_free(pg_temp.at(:'sat'::date + 3, '00:00'), pg_temp.at(:'sat'::date + 6, '00:00'))->'busy') b
  where b->>'therapistId' is null and (b->>'start')::timestamptz = pg_temp.at(:'sat'::date + 3, '00:00')) = 2, 'zajętość: po jednym wpisie na każdy z 2 gabinetów');
select pg_temp.check((select count(*) from jsonb_array_elements(t_free(pg_temp.at(:'sat'::date + 10, '00:00'), pg_temp.at(:'sat'::date + 11, '00:00'))->'busy') b
  where (b->>'start')::timestamptz = pg_temp.at(:'sat'::date + 10, '00:00')) = 0, 'zajętość: zamknięcie samej sauny nie zajmuje gabinetów');
reset role; reset test.uid;
set role anon;
select pg_temp.check(t_busy(pg_temp.at(:'sat'::date + 3, '00:00'), pg_temp.at(:'sat'::date + 6, '00:00')), 'Wynajem: zamknięcie obiektu wśród zajętych godzin');
select pg_temp.check(t_busy(pg_temp.at(:'sat'::date + 10, '00:00'), pg_temp.at(:'sat'::date + 11, '00:00')), 'Wynajem: zamknięcie sauny wśród zajętych godzin');
select pg_temp.check(not t_busy(pg_temp.at(:'sat'::date + 9, '00:00'), pg_temp.at(:'sat'::date + 10, '00:00')), 'Wynajem: zamknięcie gabinetów nie zajmuje sauny');
select pg_temp.check(not (app_rental()->'busy'->0 ? 'message'), 'Wynajem: zajęte godziny bez komunikatu i notatki');
reset role;

-- ===== g) zamknięcie na dni z rezerwacjami: kod ZC001 z liczbą rezerwacji; force zapisuje mimo to
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.closure('all', :'sat'::date - 3, :'sat'::date - 1, 'Przerwa', '') as c_busy \gset
select pg_temp.check(t_state(format('select admin_save_closure(%L::jsonb)', :'c_busy'::jsonb)) = 'ZC001', 'zamknięcie na dni z rezerwacjami: kod ZC001 (aplikacja pyta)');
select pg_temp.expect_error(format('select admin_save_closure(%L::jsonb)', :'c_busy'::jsonb),
  'W tym terminie są już rezerwacje: 1 masaż, 1 bilet, 1 wynajem. Zapisz mimo to', 'komunikat liczy masaż, bilet i wynajem');
select pg_temp.expect_error(format('select admin_save_closure(%L::jsonb)', pg_temp.closure('massage', :'sat'::date + 4, :'sat'::date + 5, '', '')),
  'rezerwacje: 1 masaż.', 'zamknięcie gabinetów liczy tylko masaże (bilet gościa pominięty)');
select pg_temp.expect_error(format('select admin_save_closure(%L::jsonb)', pg_temp.closure('sauna', :'sat'::date + 4, :'sat'::date + 5, '', '')),
  'rezerwacje: 1 bilet.', 'zamknięcie sauny liczy tylko bilety i wynajmy (masaż pominięty)');
select pg_temp.check((select count(*) from jsonb_array_elements(admin_closures()) e where e->>'message' = 'Przerwa') = 0, 'odrzucone zamknięcie nie zostało zapisane');
select admin_save_closure(:'c_busy'::jsonb || '{"force": true}')->>'id' as c_forced \gset
select pg_temp.check(:'c_forced' is not null and (select count(*) from jsonb_array_elements(admin_closures()) e where e->>'id' = :'c_forced') = 1,
  'z force: true zamknięcie zapisane mimo rezerwacji');
select pg_temp.check(admin_save_closure(:'c_busy'::jsonb || jsonb_build_object('id', :'c_forced', 'force', true, 'message', 'Przerwa świąteczna'))->>'message' = 'Przerwa świąteczna',
  'zmiana komunikatu istniejącego zamknięcia');
select pg_temp.check((select count(*) from jsonb_array_elements(admin_closures()) e where e->>'message' = 'Przerwa świąteczna') = 1
  and (select count(*) from jsonb_array_elements(admin_closures()) e where e->>'message' = 'Przerwa') = 0, 'zmiana nie tworzy drugiego wpisu');
select pg_temp.expect_error(format('select admin_save_closure(%L::jsonb)', :'c_busy'::jsonb || jsonb_build_object('id', gen_random_uuid(), 'force', true)),
  'Nie ma takiego zamknięcia', 'zmiana nieistniejącego zamknięcia odrzucona');

-- ===== h) sprawdzenia pól, uprawnienia, usuwanie
select pg_temp.expect_error($q$select admin_save_closure('{"scope": "all", "start": "2030-01-05T00:00:00Z", "end": "2030-01-04T00:00:00Z"}')$q$, 'po początku', 'koniec przed początkiem odrzucony');
select pg_temp.expect_error($q$select admin_save_closure('{"scope": "all", "start": "2030-01-01T00:00:00Z", "end": "2030-06-01T00:00:00Z"}')$q$, '92 dni', 'dłużej niż 92 dni odrzucone');
select pg_temp.expect_error(format('select admin_save_closure(%L::jsonb)', jsonb_build_object('scope', 'all', 'start', '2030-01-01T00:00:00Z', 'end', '2030-01-02T00:00:00Z', 'message', repeat('a', 201))),
  'Komunikat dla klientów może mieć najwyżej 200', 'komunikat 201 znaków odrzucony');
select pg_temp.expect_error(format('select admin_save_closure(%L::jsonb)', jsonb_build_object('scope', 'all', 'start', '2030-01-01T00:00:00Z', 'end', '2030-01-02T00:00:00Z', 'note', repeat('a', 201))),
  'Notatka może mieć najwyżej 200', 'notatka 201 znaków odrzucona');
select pg_temp.expect_error($q$select admin_save_closure('{"scope": "basen", "start": "2030-01-01T00:00:00Z", "end": "2030-01-02T00:00:00Z"}')$q$, 'czego dotyczy zamknięcie', 'zły zakres odrzucony');
select pg_temp.expect_error($q$select admin_save_closure('{"scope": "all", "end": "2030-01-02T00:00:00Z"}')$q$, 'początek i koniec', 'bez początku odrzucone');
select pg_temp.expect_error($q$select admin_save_closure('{"scope": "all", "start": "kiedyś", "end": "2030-01-02T00:00:00Z"}')$q$, 'początek i koniec', 'nieczytelna data odrzucona');
select pg_temp.expect_error($q$select admin_save_closure('{"scope": "all", "start": "2020-01-01T00:00:00Z", "end": "2020-01-02T00:00:00Z"}')$q$, 'już minęło', 'zamknięcie w przeszłości odrzucone');
set test.uid = :'ALA';
select pg_temp.expect_error($q$select admin_save_closure('{"scope": "all", "start": "2030-01-01T00:00:00Z", "end": "2030-01-02T00:00:00Z"}')$q$, 'Tylko właściciel', 'klientka nie zapisze zamknięcia');
select pg_temp.expect_error(format('select admin_delete_closure(%L)', :'c_forced'), 'Tylko właściciel', 'klientka nie usunie zamknięcia');
select pg_temp.expect_error($q$select admin_closures()$q$, 'Tylko właściciel', 'klientka nie widzi listy właściciela');
set test.uid = :'OWNER';
select admin_delete_closure(:'c_forced');
select pg_temp.expect_error(format('select admin_delete_closure(%L)', :'c_forced'), 'Nie ma takiego zamknięcia', 'drugie usunięcie: nie ma takiego zamknięcia');
select pg_temp.check((select count(*) from jsonb_array_elements(admin_closures()) e where e->>'id' = :'c_forced') = 0, 'usunięte zamknięcie znika z listy właściciela');
reset role; reset test.uid;
set role anon;
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_closures()) e where e->>'id' = :'c_forced'), 'usunięte zamknięcie znika z listy dla klientów');
reset role;

-- ===== i) masażystka: zamknięcie blokuje też wpisy z jej grafiku (nowa wizyta i przeniesienie); właściciel tą samą funkcją wpisuje
set role authenticated;
set test.uid = :'ANIA';
select pg_temp.check(t_try(format('select therapist_add_visit(%L)', jsonb_build_object('serviceId', :'sv', 'variantId', :'v60', 'start', pg_temp.at(:'sat'::date + 5, '15:00'), 'name', 'Pan Jan'))) like '%Wesołych Świąt!%',
  'Ania: klient z telefonu w dniach zamknięcia odrzucony z komunikatem właściciela');
select therapist_add_visit(jsonb_build_object('serviceId', :'sv', 'variantId', :'v60', 'start', pg_temp.at(:'sat'::date - 3, '15:00'), 'name', 'Pan Jan')) as b_ania \gset
select pg_temp.check(:'b_ania' is not null, 'Ania: klient z telefonu poza zamknięciem zapisany');
select pg_temp.check(t_try(format('select therapist_edit_visit(%L, %L)', :'b_ania', jsonb_build_object('start', pg_temp.at(:'sat'::date + 5, '17:00')))) like '%Wesołych Świąt!%',
  'Ania: przeniesienie wizyty w dni zamknięcia odrzucone z komunikatem');
set test.uid = :'OWNER';
select pg_temp.check(t_try(format('select therapist_add_visit(%L)', jsonb_build_object('id', :'ta', 'serviceId', :'sv', 'variantId', :'v60', 'start', pg_temp.at(:'sat'::date + 5, '15:00'), 'name', 'Pani Ewa'))) = 'ok',
  'właściciel wpisuje klientkę Ani mimo zamknięcia (ta sama funkcja)');

-- ===== j) właściciel przenosi wizytę klientki w dni zamknięcia (zmiana terminu rezerwacji), klientka może ją odwołać
select pg_temp.check(t_try(format('select admin_edit_booking(%L, %L)', :'b_out', jsonb_build_object('start', pg_temp.at(:'sat'::date + 5, '12:00')))) = 'ok',
  'właściciel przenosi wizytę klientki w dni zamknięcia');
set test.uid = :'ALA';
select pg_temp.check(t_try(format('select cancel_booking(%L)', :'b_out')) = 'ok', 'Ala odwołuje wizytę przeniesioną w dni zamknięcia');

-- ===== k) zmiana istniejącego zamknięcia bez force: znów kod ZC001 (w środku są rezerwacje właściciela) z odmianą liczebnika; z force zapisana
set test.uid = :'OWNER';
select (:'c_all'::jsonb || jsonb_build_object('id', :'c_all_id', 'note', 'Święta — dzwonić tylko w nagłych sprawach')) as c_all_edit \gset
select pg_temp.check(t_state(format('select admin_save_closure(%L::jsonb)', :'c_all_edit'::jsonb)) = 'ZC001', 'zmiana zamknięcia z rezerwacjami w środku bez force: kod ZC001');
select pg_temp.expect_error(format('select admin_save_closure(%L::jsonb)', :'c_all_edit'::jsonb),
  'W tym terminie są już rezerwacje: 2 masaże, 1 bilet, 1 wynajem. Zapisz mimo to', 'komunikat odmienia liczebnik (2 masaże) i liczy wpisy właściciela');
select pg_temp.check(admin_save_closure(:'c_all_edit'::jsonb || '{"force": true}')->>'note' = 'Święta — dzwonić tylko w nagłych sprawach', 'z force: zmiana notatki zapisana');
select pg_temp.check((select count(*) from jsonb_array_elements(admin_closures()) e where e->>'id' = :'c_all_id') = 1
  and (select e->>'note' from jsonb_array_elements(admin_closures()) e where e->>'id' = :'c_all_id') = 'Święta — dzwonić tylko w nagłych sprawach'
  and (select e->>'message' from jsonb_array_elements(admin_closures()) e where e->>'id' = :'c_all_id') = 'Wesołych Świąt!', 'zmiana nie tworzy drugiego wpisu, komunikat bez zmian');
reset role; reset test.uid;

-- ===== l) godziny wynajmu na dni tygodnia
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.check(admin_rental_settings()->'hoursByDay' = '{}'::jsonb, 'na start: bez godzin na dni (wszędzie godziny ogólne)');
select pg_temp.check(admin_save_rental_settings('{"hoursByDay": {"6": ["12:00", "20:00"], "7": null}}')->'hoursByDay' = '{"6": ["12:00", "20:00"], "7": null}'::jsonb,
  'właściciel: sobota 12:00–20:00, niedziela bez wynajmu');
select pg_temp.check(admin_rental_settings()->>'openFrom' = '10:00' and admin_rental_settings()->>'openTo' = '23:00' and jsonb_array_length(admin_rental_settings()->'packages') = 3,
  'godziny ogólne i cennik bez zmian');
select pg_temp.expect_error($q$select admin_save_rental_settings('{"hoursByDay": {"6": ["09:00", "20:00"]}}')$q$, 'muszą mieścić się w ogólnych godzinach wynajmu 10:00–23:00',
  'sobota od 9:00 przy ogólnych od 10:00 — odrzucone');
select pg_temp.expect_error($q$select admin_save_rental_settings('{"openFrom": "13:00", "hoursByDay": {"6": ["12:00", "20:00"]}}')$q$, 'muszą mieścić się w ogólnych godzinach wynajmu 13:00–23:00',
  'godziny dnia sprawdzane względem nowych godzin ogólnych z tego samego zapisu');
select pg_temp.check(admin_rental_settings()->>'openFrom' = '10:00', 'odrzucony zapis nie zmienił godzin ogólnych');
select pg_temp.expect_error($q$select admin_save_rental_settings('{"hoursByDay": {"6": ["20:00", "12:00"]}}')$q$, 'dla dnia „sobota” są nieprawidłowe', 'godziny odwrotnie — odrzucone');
select pg_temp.expect_error($q$select admin_save_rental_settings('{"hoursByDay": {"3": ["dwunasta", "20:00"]}}')$q$, 'dla dnia „środa” są nieprawidłowe', 'godzina słowem — odrzucona');
select pg_temp.expect_error($q$select admin_save_rental_settings('{"hoursByDay": {"1": ["12:00"]}}')$q$, 'dla dnia „poniedziałek” są nieprawidłowe', 'jedna godzina zamiast dwóch — odrzucona');
select pg_temp.expect_error($q$select admin_save_rental_settings('{"hoursByDay": {"8": ["12:00", "20:00"]}}')$q$, 'zły format', 'dzień 8 — odrzucony');
select pg_temp.expect_error($q$select admin_save_rental_settings('{"hoursByDay": [1, 2]}')$q$, 'zły format', 'lista zamiast dni — odrzucona');
select pg_temp.check(admin_save_rental_settings('{"minHoursAhead": 24}')->'hoursByDay' = '{"6": ["12:00", "20:00"], "7": null}'::jsonb,
  'zapis bez klucza hoursByDay (stara aplikacja) zachowuje godziny na dni');
select pg_temp.check(admin_save_rental_settings('{"openFrom": "13:00"}')->'hoursByDay' = '{"6": ["13:00", "20:00"], "7": null}'::jsonb,
  'zmiana godzin ogólnych bez klucza hoursByDay przycina sobotę do nowych godzin (niedziela bez wynajmu zostaje)');
select pg_temp.check(admin_save_rental_settings('{"openFrom": "10:00", "openTo": "12:00"}')->'hoursByDay' = '{"7": null}'::jsonb,
  'sobota bez ani jednej godziny w nowych godzinach ogólnych wraca do godzin ogólnych');
select admin_save_rental_settings('{"openFrom": "10:00", "openTo": "23:00"}');
select pg_temp.check(admin_save_rental_settings('{"hoursByDay": {"6": ["12:00:00", "20:00"]}}')->'hoursByDay' = '{"6": ["12:00", "20:00"]}'::jsonb,
  'zapis samej soboty zdejmuje niedzielę i porządkuje zapis godziny');
select admin_save_rental_settings('{"hoursByDay": {"6": ["12:00", "20:00"], "7": null}}');
reset role; reset test.uid;
set role anon;
select pg_temp.check(app_rental()->'hoursByDay' = '{"6": ["12:00", "20:00"], "7": null}'::jsonb, 'klienci dostają godziny na dni tygodnia');
reset role;
set role authenticated;
set test.uid = :'ALA';
select pg_temp.check(t_try(format('select t_req(%L, %L, %L)', 'dry', :'sat', '10:00')) like '%wynajem jest możliwy w godzinach 12:00–20:00%', 'sobota 10:00: poza godzinami soboty — odrzucone');
select pg_temp.check((t_req('dry', :'sat', '14:00')->>'id') is not null, 'sobota 14:00–17:00: przechodzi');
select pg_temp.check(t_try(format('select t_req(%L, %L, %L)', 'dry', (:'sat'::date + 1)::text, '14:00')) like '%nie wynajmujemy sauny%', 'niedziela: nie wynajmujemy — odrzucone');
select pg_temp.check(t_try(format('select t_req(%L, %L, %L)', 'dry', (:'sat'::date + 2)::text, '10:00')) = 'ok', 'poniedziałek 10:00: godziny ogólne — przechodzi');
set test.uid = :'OWNER';
select pg_temp.check(t_try(format('select admin_add_rental(%L::jsonb)', jsonb_build_object('start', pg_temp.at(:'sat'::date + 1, '14:00'), 'end', pg_temp.at(:'sat'::date + 1, '17:00'),
  'name', 'Ewa Telefon', 'phone', '600 100 300', 'people', 4, 'packages', jsonb_build_array('dry'), 'whisks', 0))) = 'ok', 'właściciel wpisuje wynajem w niedzielę mimo braku godzin');
reset role; reset test.uid;

\c - postgres
\ir _helpers.sql
select pg_temp.check(has_function_privilege('anon', 'app_closures()', 'execute') and has_function_privilege('authenticated', 'app_closures()', 'execute')
  and not has_function_privilege('anon', 'admin_closures()', 'execute') and has_function_privilege('authenticated', 'admin_closures()', 'execute')
  and not has_function_privilege('anon', 'admin_save_closure(jsonb)', 'execute') and has_function_privilege('authenticated', 'admin_save_closure(jsonb)', 'execute')
  and not has_function_privilege('anon', 'admin_delete_closure(uuid)', 'execute') and has_function_privilege('authenticated', 'admin_delete_closure(uuid)', 'execute'),
  'uprawnienia: lista publiczna, funkcje właściciela tylko dla zalogowanych (dalej sprawdzają właściciela)');
select pg_temp.check(not has_function_privilege('authenticated', 'closure_hit(text, tstzrange)', 'execute') and not has_function_privilege('authenticated', 'closure_text(closures)', 'execute')
  and not has_function_privilege('authenticated', 'rental_day_hours(date)', 'execute') and not has_function_privilege('authenticated', 'rental_check_day_hours(tstzrange)', 'execute')
  and not has_function_privilege('authenticated', 'rental_defaults()', 'execute') and not has_function_privilege('anon', 'block_rental_on_event()', 'execute'),
  'uprawnienia: funkcje pomocnicze schowane');
select pg_temp.check(not has_table_privilege('anon', 'closures', 'select') and not has_table_privilege('authenticated', 'closures', 'select')
  and (select relrowsecurity from pg_class where relname = 'closures' and relnamespace = 'public'::regnamespace), 'tabela closures: bez dostępu z aplikacji, RLS włączone');
select pg_temp.check((select count(*) from closures) = 3, 'w bazie zostały 3 zamknięcia (obiekt, gabinety, sauna)');
select pg_temp.check((select updated_at > created_at from closures where id = :'c_all_id') and (select updated_at = created_at from closures where id = :'c_mas'),
  'zmiana zamknięcia odświeża updated_at (niezmienione ma updated_at z zapisu)');
-- okna list: lista właściciela sięga 30 dni wstecz, lista klientów rok do przodu (minione wpisy wprost w tabeli — funkcje ich nie zapisują)
insert into closures (location_id, scope, during, message, note) values
  (current_location(), 'all', tstzrange(now() - interval '12 days', now() - interval '10 days', '[)'), 'Minione 10 dni temu', 'sprzed 10 dni'),
  (current_location(), 'all', tstzrange(now() - interval '42 days', now() - interval '40 days', '[)'), 'Minione 40 dni temu', 'sprzed 40 dni'),
  (current_location(), 'sauna', tstzrange(now() + interval '400 days', now() + interval '401 days', '[)'), 'Za 400 dni', 'daleko');
select pg_temp.check((select count(*) from jsonb_array_elements(admin_closures()) e where e->>'message' in ('Minione 10 dni temu', 'Za 400 dni')) = 2
  and not exists (select 1 from jsonb_array_elements(admin_closures()) e where e->>'message' = 'Minione 40 dni temu'),
  'lista właściciela: zamknięcie sprzed 10 dni i za 400 dni tak, sprzed 40 dni nie');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_closures()) e where e->>'message' in ('Minione 10 dni temu', 'Minione 40 dni temu', 'Za 400 dni'))
  and exists (select 1 from jsonb_array_elements(app_closures()) e where e->>'id' = :'c_all_id'), 'lista klientów: tylko nadchodzące, najdalej rok do przodu');
-- zajętość: zamknięcie tylko dla czynnych gabinetów
update resources set active = false where id = :'room2';
select pg_temp.check((select count(*) from jsonb_array_elements(t_free(pg_temp.at(:'sat'::date + 3, '00:00'), pg_temp.at(:'sat'::date + 6, '00:00'))->'busy') b
  where b->>'therapistId' is null and (b->>'start')::timestamptz = pg_temp.at(:'sat'::date + 3, '00:00')) = 1
  and (select b->>'roomId' from jsonb_array_elements(t_free(pg_temp.at(:'sat'::date + 3, '00:00'), pg_temp.at(:'sat'::date + 6, '00:00'))->'busy') b
       where b->>'therapistId' is null and (b->>'start')::timestamptz = pg_temp.at(:'sat'::date + 3, '00:00')) = :'room1',
  'zajętość: wyłączony gabinet nie dostaje wpisu zamknięcia (został tylko czynny)');
update resources set active = true where id = :'room2';
