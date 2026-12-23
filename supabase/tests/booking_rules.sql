-- Testy migracji 0072: zasady rezerwacji właściciela (dni naprzód, limit na klienta, miejsca, pilnowane odwołanie)
-- i własne wolne, wyprzedzenie oraz limit dzienny masażysty — edycja na maxa, partia 4.
-- Bez 0072 kilkanaście linii daje FAIL albo ERROR (nie ma therapist_time_off_add, limity są wpisane na stałe).
\ir _helpers.sql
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
\set DAREK '00000000-0000-0000-0000-00000000d002'
select md5('zapiecek:t-ania')::uuid as ta, md5('zapiecek:t-darek')::uuid as td \gset
select admin_link_therapist_account(:'ta', 'ania@example.com');
select admin_link_therapist_account(:'td', 'darek@example.com');
-- dyżury obojga: od jutra przez 20 dni, 10:00–22:00 (żadnych stałych godzin, żeby liczyć tylko dyżury)
select (now() at time zone 'Europe/Warsaw')::date + 1 as d1 \gset
delete from availability_rules where provider_id in (:'ta', :'td');
insert into provider_shifts (provider_id, during) select x, tstzrange(pg_temp.at(:'d1'::date + n, '10:00'), pg_temp.at(:'d1'::date + n, '22:00'), '[)')
  from unnest(array[:'ta', :'td']::uuid[]) x, generate_series(0, 19) n;
update providers set all_services = true where id in (:'ta', :'td');
select (array_agg(id order by name))[1] as room1, (array_agg(id order by name))[2] as room2 from resources where kind = 'massage_room' \gset
select s.id as sv from services s where s.category = 'masaz' and s.active and s.provider_id is null order by s.sort limit 1 \gset
-- od 0090 czasu z oferty bonu albo karnetu nie da się skasować, więc najpierw znikają oferty z danych startowych
delete from voucher_offers where service_id = :'sv';
delete from pass_offers where service_id = :'sv';
delete from service_variants v where v.service_id = :'sv' and not exists (select 1 from booking_items i where i.variant_id = v.id);
insert into service_variants (service_id, duration_minutes, price, sort) values (:'sv', 60, 150, 0) returning id as v60 \gset
-- wydarzenie na 10 miejsc za 10 dni
select id as typ from services where category = 'wydarzenie' and location_id = current_location() and archived_at is null order by sort, name limit 1 \gset
insert into sessions (service_id, resource_id, title, starts_at, ends_at, capacity, price, kind, cancelled)
  values (:'typ', (select zone_id from sauna_config()), 'Noc testowa', pg_temp.at(:'d1'::date + 9, '19:00'), pg_temp.at(:'d1'::date + 9, '22:00'), 10, 50, 'event', false)
  returning id as ev \gset
create function public.t_try(p_sql text) returns text language plpgsql as $f$ begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $f$;
create function public.t_free(p_from timestamptz, p_to timestamptz) returns jsonb language sql as $f$ select app_availability(p_from, p_to) $f$;
grant execute on function public.t_try(text), public.t_free(timestamptz, timestamptz) to public;

\c - tester
\ir _helpers.sql
set role authenticated;
-- psql nie podstawia zmiennych wewnątrz $$…$$, więc id usługi i wariantu idą przez tabelę tymczasową
create temp table t_ids as select :'sv'::uuid as sv, :'v60'::uuid as v60;
create function pg_temp.book(p_prov uuid, p_room uuid, p_date date, p_time time) returns text language sql as $$
  select t_try(format('select book_appointment(%L, %L, %L, %L, %L, null, %L)', (select sv from t_ids), p_room, p_prov, pg_temp.at(p_date, p_time), '{}', (select v60 from t_ids))) $$;
create function pg_temp.last_booking(p_uid uuid) returns uuid language sql as $$
  select id from bookings where client_id = p_uid order by created_at desc limit 1 $$;

-- ===== Zasady domyślne
-- od 0088 (decyzja z 23.12.2026) odwołanie jest domyślnie pilnowane: najpóźniej 3 h przed; reszta bez zmian
set test.uid = :'ALA';
select pg_temp.check(t_free(now(), now() + interval '1 day')->'rules' @> '{"maxAheadDays": 180, "maxOpen": 8, "eventMaxSeats": 20, "anyPerson": true, "cancelHours": 3, "cancelEnforce": true}', 'domyślne zasady: 180 dni, 8 masaży, 20 miejsc, dowolna osoba, odwołanie do 3 h przed');
select pg_temp.check(t_free(now(), now() + interval '1 day')->'rules'->'therapists' = '[]'::jsonb, 'bez własnych zasad masażystów lista jest pusta');
select pg_temp.expect_error($q$select admin_save_massage_rules('{"maxOpen": 1}')$q$, '', 'klientka nie zmieni zasad');

-- ===== Właściciel: limit masaży na klienta i dni naprzód
set test.uid = :'OWNER';
select pg_temp.check(admin_save_massage_rules('{"maxOpen": 1, "maxAheadDays": 5}') @> '{"maxOpen": 1, "maxAheadDays": 5}', 'właściciel: 1 masaż na klienta, 5 dni naprzód');
select pg_temp.expect_error($q$select admin_save_massage_rules('{"maxOpen": 0}')$q$, 'od 1 do 100', 'limit 0 odrzucony');
select pg_temp.expect_error($q$select admin_save_massage_rules('{"anyPerson": "tak"}')$q$, 'tak albo nie', 'przełącznik jako tekst odrzucony');
select pg_temp.expect_error($q$select admin_save_massage_rules('{"eventMaxSeats": 500}')$q$, 'od 1 do 200', 'miejsca ponad 200 odrzucone');
set test.uid = :'ALA';
select pg_temp.check(pg_temp.book(:'ta', :'room1', :'d1'::date + 1, '12:00') = 'ok', 'Ala: pierwszy masaż za 2 dni przechodzi');
select pg_temp.check(pg_temp.book(:'ta', :'room1', :'d1'::date + 2, '12:00') like '%Masz już 1 zaplanowany masaż%', 'Ala: drugi masaż odrzucony (limit 1)');
set test.uid = :'OLA';
select pg_temp.check(pg_temp.book(:'ta', :'room1', :'d1'::date + 7, '12:00') like '%najwyżej 5 dni%', 'Ola: za 8 dni odrzucone (limit 5 dni naprzód)');
set test.uid = :'OWNER';
select admin_save_massage_rules('{"maxOpen": 8, "maxAheadDays": 180}');

-- ===== Masażysta: własne wyprzedzenie i limit dzienny
set test.uid = :'ANIA';
select pg_temp.check(therapist_save_rules('{"leadMin": 20160, "maxPerDay": 1}') = '{"leadMin": 20160, "maxPerDay": 1}'::jsonb, 'Ania: 14 dni wyprzedzenia i 1 wizyta dziennie');
select pg_temp.expect_error($q$select therapist_save_rules('{"maxPerDay": 0}')$q$, 'od 1 do 50', 'limit dzienny 0 odrzucony');
select pg_temp.expect_error($q$select therapist_save_rules('{"inne": 1}')$q$, 'Nieznane pole', 'nieznane pole odrzucone');
select pg_temp.check(t_free(now(), now() + interval '1 day')->'rules'->'therapists' @> format('[{"id": "%s", "leadMin": 20160, "maxPerDay": 1}]', :'ta')::jsonb, 'aplikacja dostaje własne zasady Ani');
set test.uid = :'OLA';
select pg_temp.check(pg_temp.book(:'ta', :'room1', :'d1'::date + 3, '12:00') like '%zbyt blisko%', 'Ola u Ani za 4 dni: za blisko przy 14 dniach wyprzedzenia');
select pg_temp.check(pg_temp.book(:'td', :'room1', :'d1'::date + 3, '12:00') = 'ok', 'Ola u Darka za 4 dni: przechodzi (jego zasady bez zmian)');
set test.uid = :'ANIA';
select therapist_save_rules('{"leadMin": null}');
set test.uid = :'OLA';
select pg_temp.check(pg_temp.book(:'ta', :'room2', :'d1'::date + 1, '15:00') like '%komplet wizyt tego dnia%', 'Ola u Ani w dniu Ali: komplet (1 dziennie)');
select pg_temp.check(pg_temp.book(:'ta', :'room2', :'d1'::date + 4, '15:00') = 'ok', 'Ola u Ani innego dnia: przechodzi');
set test.uid = :'OWNER';
select pg_temp.check(pg_temp.book(:'ta', :'room2', :'d1'::date + 1, '18:00') = 'ok', 'właściciel wpisuje wizytę mimo limitu dziennego');
set test.uid = :'DAREK';
select pg_temp.expect_error(format('select therapist_save_rules(%L)', jsonb_build_object('id', :'ta', 'maxPerDay', 5)), '', 'Darek nie zmieni zasad Ani');
set test.uid = :'ANIA';
select therapist_save_rules('{"maxPerDay": null}');
select pg_temp.check(therapist_time_offs('{}')->'rules' = '{"leadMin": null, "maxPerDay": null}'::jsonb, 'po wyczyszczeniu zasady Ani są domyślne');

-- ===== Wolne masażysty
set test.uid = :'ANIA';
select pg_temp.expect_error(format('select therapist_time_off_add(%L)', jsonb_build_object('start', pg_temp.at(:'d1'::date + 1, '00:00'), 'end', pg_temp.at(:'d1'::date + 2, '00:00'), 'reason', 'urlop')), 'umówione wizyty', 'wolne w dniu z wizytami odrzucone');
select pg_temp.expect_error($q$select therapist_time_off_add('{"start": "2030-01-05T00:00:00Z", "end": "2030-01-04T00:00:00Z"}')$q$, 'po początku', 'koniec przed początkiem odrzucony');
select pg_temp.expect_error($q$select therapist_time_off_add('{"start": "2030-01-01T00:00:00Z", "end": "2030-06-01T00:00:00Z"}')$q$, '92 dni', 'wolne dłuższe niż 92 dni odrzucone');
select pg_temp.expect_error($q$select therapist_time_off_add('{"start": "2020-01-01T00:00:00Z", "end": "2020-01-02T00:00:00Z"}')$q$, 'już minęło', 'wolne w przeszłości odrzucone');
select pg_temp.expect_error(format('select therapist_time_off_add(%L)', jsonb_build_object('start', pg_temp.at(:'d1'::date + 5, '00:00'), 'end', pg_temp.at(:'d1'::date + 6, '00:00'), 'reason', repeat('a', 121))), 'najwyżej 120', 'za długi powód odrzucony');
select therapist_time_off_add(jsonb_build_object('start', pg_temp.at(:'d1'::date + 5, '00:00'), 'end', pg_temp.at(:'d1'::date + 6, '00:00'), 'reason', 'lekarz')) as off1 \gset
select pg_temp.check(jsonb_array_length(therapist_time_offs('{}')->'timeOffs') = 1 and therapist_time_offs('{}')->'timeOffs'->0->>'reason' = 'lekarz' and therapist_time_offs('{}')->'timeOffs'->0->>'source' = 'own', 'wolne na liście Ani z powodem');
set test.uid = :'OLA';
select pg_temp.check(pg_temp.book(:'ta', :'room1', :'d1'::date + 5, '12:00') like '%nie pracuje w tym czasie%', 'klientka nie zarezerwuje Ani w dniu wolnym');
select pg_temp.check((select count(*) from jsonb_array_elements(t_free(pg_temp.at(:'d1'::date + 5, '00:00'), pg_temp.at(:'d1'::date + 6, '00:00'))->'busy') b where b->>'roomId' is null and b->>'therapistId' = :'ta') = 1, 'aplikacja widzi wolne jako zajętość bez gabinetu');
select pg_temp.expect_error($q$select therapist_time_off_add('{"start": "2030-01-01T00:00:00Z", "end": "2030-01-02T00:00:00Z"}')$q$, '', 'klientka nie wpisze wolnego');
set test.uid = :'DAREK';
select pg_temp.expect_error(format('select therapist_time_off_remove(%L)', jsonb_build_object('timeOffId', :'off1')), 'Nie ma takiego wolnego', 'Darek nie usunie wolnego Ani');
set test.uid = :'ANIA';
select therapist_time_off_remove(jsonb_build_object('timeOffId', :'off1'));
select pg_temp.check(jsonb_array_length(therapist_time_offs('{}')->'timeOffs') = 0, 'po usunięciu lista pusta');
set test.uid = :'OLA';
select pg_temp.check(pg_temp.book(:'ta', :'room1', :'d1'::date + 5, '12:00') = 'ok', 'po usunięciu wolnego rezerwacja przechodzi');
set test.uid = :'OWNER';
select therapist_time_off_add(jsonb_build_object('id', :'ta', 'start', pg_temp.at(:'d1'::date + 8, '00:00'), 'end', pg_temp.at(:'d1'::date + 9, '00:00'), 'reason', 'urlop')) as off2 \gset
select pg_temp.check(jsonb_array_length(therapist_time_offs(jsonb_build_object('id', :'ta'))->'timeOffs') = 1, 'właściciel wpisuje i widzi wolne Ani (id)');
select therapist_time_off_remove(jsonb_build_object('id', :'ta', 'timeOffId', :'off2'));

-- ===== Odwołanie pilnowane przez bazę (godziny i przełącznik właściciela)
set test.uid = :'OWNER';
select admin_save_massage_rules('{"cancelHours": 72, "cancelEnforce": true}');
set test.uid = :'ALA';
select pg_temp.check(pg_temp.book(:'td', :'room2', :'d1'::date, '12:00') = 'ok', 'Ala: masaż jutro u Darka');
select pg_temp.last_booking(:'ALA') as b_near \gset
select pg_temp.expect_error(format('select cancel_booking(%L)', :'b_near'), 'do 72 h przed wizytą', 'klientka nie odwoła w aplikacji później niż 72 h przed wizytą');
select pg_temp.check((select status from bookings where id = :'b_near') = 'confirmed', 'rezerwacja zostaje');
set test.uid = :'OWNER';
select cancel_booking(:'b_near');
select pg_temp.check((select status from bookings where id = :'b_near') = 'cancelled', 'właściciel odwołuje mimo okna');
select admin_save_massage_rules('{"cancelEnforce": false}');
set test.uid = :'ALA';
select pg_temp.check(pg_temp.book(:'td', :'room2', :'d1'::date, '14:00') = 'ok', 'Ala: znowu masaż jutro');
select pg_temp.last_booking(:'ALA') as b_near2 \gset
select cancel_booking(:'b_near2');
select pg_temp.check((select status from bookings where id = :'b_near2') = 'cancelled', 'bez pilnowania klientka odwołuje jak dotąd');

-- ===== Miejsca na wydarzeniu
set test.uid = :'OWNER';
select admin_save_massage_rules('{"eventMaxSeats": 3}');
set test.uid = :'ALA';
select pg_temp.expect_error(format('select book_session(%L, 4)', :'ev'), 'od 1 do 3 osób', '4 bilety odrzucone przy limicie 3');
select pg_temp.check(t_try(format('select book_session(%L, 2)', :'ev')) = 'ok', '2 bilety przechodzą');
select pg_temp.expect_error(format('select book_session(%L, 2)', :'ev'), 'najwyżej 3 miejsc', 'łącznie ponad 3 miejsca na jeden termin odrzucone');
