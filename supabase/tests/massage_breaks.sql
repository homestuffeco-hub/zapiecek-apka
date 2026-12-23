-- Testy migracji 0065: przerwa masażysty między masażami (uwaga Pawła z 19.12.2026) — ogólna, u osoby i po zabiegu.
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
select pg_temp.next_dow(3) + 7 as d \gset
delete from availability_rules where provider_id in (:'ta', :'td');
insert into provider_shifts (provider_id, during) select x, tstzrange(pg_temp.at(:'d'::date + n, '10:00'), pg_temp.at(:'d'::date + n, '22:00'), '[)') from unnest(array[:'ta', :'td']::uuid[]) x, generate_series(0, 4) n;
update providers set all_services = true where id in (:'ta', :'td');
select (array_agg(id order by name))[1] as room1, (array_agg(id order by name))[2] as room2 from resources where kind = 'massage_room' \gset
-- masaż z czasem 60 i 90 min oraz reiki 180 min
select s.id as sv from services s where s.category = 'masaz' and s.active and s.provider_id is null order by s.sort limit 1 \gset
-- od 0090 czasu z oferty bonu albo karnetu nie da się skasować, więc najpierw znikają oferty z danych startowych
delete from voucher_offers where service_id = :'sv';
delete from pass_offers where service_id = :'sv';
delete from service_variants v where v.service_id = :'sv' and not exists (select 1 from booking_items i where i.variant_id = v.id);
insert into service_variants (service_id, duration_minutes, price, sort) values (:'sv', 60, 150, 0) returning id as v60 \gset
insert into service_variants (service_id, duration_minutes, price, sort) values (:'sv', 90, 200, 1) returning id as v90 \gset
create function public.t_try(p_sql text) returns text language plpgsql as $f$ begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $f$;
create function public.t_clean(p_date date) returns void language sql security definer as $f$
  update resource_reservations set active = false where active and provider_id is not null and (lower(during) at time zone 'Europe/Warsaw')::date = p_date;
  update resource_reservations set active = false where active and provider_id is null and (lower(during) at time zone 'Europe/Warsaw')::date = p_date;
  update bookings set status = 'cancelled' where status = 'confirmed' $f$;
create function public.t_free(p_from timestamptz, p_to timestamptz) returns jsonb language sql as $f$ select app_availability(p_from, p_to) $f$;
grant execute on function public.t_try(text), public.t_clean(date), public.t_free(timestamptz, timestamptz) to public;

\c - tester
\ir _helpers.sql
set role authenticated;
create function pg_temp.book(p_var uuid, p_prov uuid, p_room uuid, p_date date, p_time time, p_service uuid) returns text language sql as $$
  select t_try(format('select book_appointment(%L, %L, %L, %L, %L, null, %L)', p_service, p_room, p_prov, pg_temp.at(p_date, p_time), '{}', p_var)) $$;

-- przykłady Pawła, słowo w słowo
set test.uid = :'ALA';
select pg_temp.check(pg_temp.book(:'v90', :'ta', :'room1', :'d', '12:00', :'sv') = 'ok', '90 min o 12:00');
set test.uid = :'OLA';
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room2', :'d', '13:30', :'sv') like '%przerwę między masażami%14:00%', 'następny o 13:30: za wcześnie, komunikat podaje 14:00');
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room2', :'d', '13:45', :'sv') like '%14:00%', 'następny o 13:45: za wcześnie');
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room2', :'d', '14:00', :'sv') = 'ok', 'następny o 14:00: przechodzi');
select t_clean(:'d');
set test.uid = :'ALA';
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room1', :'d', '12:00', :'sv') = 'ok', '60 min o 12:00');
set test.uid = :'OLA';
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room2', :'d', '13:00', :'sv') like '%13:30%', 'następny o 13:00: za wcześnie');
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room2', :'d', '13:30', :'sv') = 'ok', 'następny o 13:30: przechodzi');
-- przerwa działa też w drugą stronę i tylko u tej osoby
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room2', :'d', '11:00', :'sv') like '%nie miałby przerwy%', 'wcześniejsza wizyta nie może się kończyć tuż przed następną');
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room2', :'d', '10:30', :'sv') = 'ok', 'wcześniejsza z przerwą przechodzi');
select pg_temp.check(pg_temp.book(:'v60', :'td', :'room2', :'d', '15:00', :'sv') = 'ok', 'inna osoba w tym czasie: przechodzi');
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room1', :'d', '12:00', :'sv') like '%właśnie się zajął%', 'ten sam termin: dotychczasowy komunikat');

-- aplikacja dostaje przerwy; cancelHours od 0088 domyślnie 3 (wcześniej puste), a zapisane puste godziny dalej działają (niżej)
select pg_temp.check((select count(*) from jsonb_array_elements(t_free(pg_temp.at(:'d'::date, '00:00'), pg_temp.at(:'d'::date, '23:00'))->'busy') b where b->>'therapistId' is not null and (b->>'breakMin')::int = 30) = 4, 'każda wizyta ma swoją przerwę');
select pg_temp.check(t_free(now(), now() + interval '1 day')->'rules' @> '{"breakMin": 30, "stepMin": 30, "leadMin": 120, "cancelHours": 3, "breaks": []}', 'zasady domyślne');

-- masażysta ustawia u siebie, ktoś inny nie
set test.uid = :'DAREK';
select pg_temp.check(therapist_save_break('{"minutes": 45}') = 45, 'Darek: własna przerwa 45 min');
select pg_temp.expect_error(format('select therapist_save_break(%L)', jsonb_build_object('id', :'ta', 'minutes', 5)), '', 'Darek nie zmieni przerwy Ani');
set test.uid = :'ALA';
select pg_temp.expect_error($q$select therapist_save_break('{"minutes": 5}')$q$, '', 'klient nie ustawi przerwy');
select pg_temp.expect_error($q$select admin_save_massage_rules('{"breakMin": 5}')$q$, '', 'klient nie zmieni zasad');
select pg_temp.expect_error($q$select * from massage_breaks$q$, 'permission denied', 'tabela zamknięta, tylko przez funkcje');
reset role; set role anon; set test.uid = '';
select pg_temp.expect_error($q$select admin_save_massage_rules('{"breakMin": 5}')$q$, 'permission denied', 'gość nie zmieni zasad');
select pg_temp.check(t_free(now(), now() + interval '1 day') ? 'rules', 'gość widzi zasady (liczy wolne godziny)');
reset role; set role authenticated;

-- zwykły masaż godzina u Ani, reiki 3 godziny u Darka z przerwą 60 min po reiki
set test.uid = :'DAREK';
select therapist_save_variant(jsonb_build_object('serviceId', :'sv', 'minutes', 180, 'price', 400)) as v180 \gset
select pg_temp.check(therapist_save_break(jsonb_build_object('variantId', :'v180', 'minutes', 60)) = 60, 'Darek: po reiki 60 min');
select pg_temp.expect_error(format('select therapist_save_break(%L)', jsonb_build_object('variantId', gen_random_uuid(), 'minutes', 60)), 'Nie ma takiego zabiegu', 'nieznany zabieg');
set test.uid = :'ANIA';
select pg_temp.expect_error(format('select therapist_save_break(%L)', jsonb_build_object('variantId', :'v180', 'minutes', 60)), 'Nie ma takiego zabiegu', 'Ania nie ustawi przerwy po zabiegu Darka');
select :'d'::date + 1 as d2 \gset
set test.uid = :'ALA';
select pg_temp.check(pg_temp.book(:'v180', :'td', :'room1', :'d2', '12:00', :'sv') = 'ok', 'reiki 3 h o 12:00 u Darka');
select pg_temp.check(pg_temp.book(:'v60', :'td', :'room2', :'d2', '15:30', :'sv') like '%16:00%', 'po reiki 15:30 za wcześnie, możliwe od 16:00');
select pg_temp.check(pg_temp.book(:'v60', :'td', :'room2', :'d2', '16:00', :'sv') = 'ok', 'po reiki o 16:00 przechodzi');
select pg_temp.check(pg_temp.book(:'v60', :'td', :'room2', :'d2', '17:30', :'sv') like '%17:45%', 'po zwykłym masażu u Darka obowiązuje jego 45 min');
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room1', :'d2', '18:00', :'sv') = 'ok', 'Ania: zwykły masaż godzina');
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room2', :'d2', '19:30', :'sv') = 'ok', 'Ania: u niej nadal 30 min');
set test.uid = :'DAREK';
select pg_temp.check(therapist_save_break(jsonb_build_object('variantId', :'v180', 'minutes', null)) = 45, 'puste pole po zabiegu = przerwa tej osoby');
select pg_temp.check(therapist_save_break('{"minutes": ""}') = 30, 'puste pole u osoby = przerwa ogólna');

-- właściciel: wszystko i zawsze
set test.uid = :'OWNER';
select pg_temp.check(therapist_save_break(jsonb_build_object('id', :'ta', 'minutes', 0)) = 0, 'właściciel ustawia przerwę Ani (0 = bez przerwy)');
select :'d'::date + 2 as d3 \gset
set test.uid = :'ALA';
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room1', :'d3', '12:00', :'sv') = 'ok' , 'Ania bez przerwy: 12:00');
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room2', :'d3', '13:00', :'sv') = 'ok', 'Ania bez przerwy: 13:00 od razu po');
set test.uid = :'OWNER';
select therapist_save_break(jsonb_build_object('id', :'ta', 'minutes', null));
select pg_temp.check((admin_save_massage_rules('{"breakMin": 20, "stepMin": 10, "leadMin": 0, "cancelHours": 24}') @> '{"breakMin": 20, "stepMin": 10, "leadMin": 0, "cancelHours": 24}'), 'właściciel zmienia wszystkie zasady');
select pg_temp.check((admin_save_massage_rules('{"stepMin": 15}') @> '{"breakMin": 20, "stepMin": 15, "leadMin": 0, "cancelHours": 24}'), 'brak klucza = bez zmian');
select pg_temp.check((admin_save_massage_rules('{"cancelHours": null}')->'cancelHours') = 'null', 'puste godziny odwołania');
select pg_temp.check((admin_save_massage_rules(jsonb_build_object('rooms', jsonb_build_array(jsonb_build_object('id', :'room1', 'bufferMin', 0))))) ? 'breakMin', 'sprzątanie gabinetu');
select pg_temp.check((select (r->>'bufferMin')::int from jsonb_array_elements(app_catalog()->'rooms') r where r->>'id' = :'room1') = 0, 'nowy czas sprzątania w katalogu');
select pg_temp.expect_error($q$select admin_save_massage_rules('{"breakMin": -5}')$q$, 'od 0 do 600', 'ujemna przerwa');
select pg_temp.expect_error($q$select admin_save_massage_rules('{"breakMin": "dużo"}')$q$, 'od 0 do 600', 'tekst zamiast liczby');
select pg_temp.expect_error($q$select admin_save_massage_rules('{"stepMin": 0}')$q$, 'od 5 do 480', 'krok 0 zawiesiłby listę godzin');
select pg_temp.expect_error($q$select admin_save_massage_rules('{"inne": 1}')$q$, 'Nieznane pole', 'nieznane pole');
select pg_temp.expect_error(format('select admin_save_massage_rules(%L)', jsonb_build_object('rooms', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'bufferMin', 5)))), 'Nie ma takiego gabinetu', 'nieznany gabinet');
-- właściciel i masażysta wpisują klienta bez przerwy, ale nigdy dwóch naraz
select :'d'::date + 3 as d4 \gset
set test.uid = :'ALA';
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room1', :'d4', '12:00', :'sv') = 'ok', 'klientka o 12:00');
set test.uid = :'ANIA';
select pg_temp.check(t_try(format('select therapist_add_visit(%L)', jsonb_build_object('serviceId', :'sv', 'variantId', :'v60', 'start', pg_temp.at(:'d4'::date, '13:00'), 'name', 'Pan Jan'))) = 'ok', 'masażysta może wpisać klienta bez przerwy');
set test.uid = :'OWNER';
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room2', :'d4', '14:00', :'sv') = 'ok', 'właściciel rezerwuje bez przerwy');
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room2', :'d4', '14:30', :'sv') like '%właśnie się zajął%', 'dwóch klientów naraz nie wpisze nawet właściciel');

-- długa przerwa obowiązuje, nawet gdy właściciel wstawi w nią krótką wizytę; 30 min zapasu na formularz
select :'d'::date + 4 as d5 \gset
select therapist_save_break(jsonb_build_object('id', :'ta', 'variantId', :'v90', 'minutes', 180));
set test.uid = :'OLA';
select pg_temp.check(pg_temp.book(:'v90', :'ta', :'room1', :'d5', '12:00', :'sv') = 'ok', '90 min z przerwą 180 min');
set test.uid = :'OWNER';
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room2', :'d5', '13:30', :'sv') = 'ok', 'właściciel wstawia wizytę w przerwę');
set test.uid = :'OLA';
select pg_temp.check(pg_temp.book(:'v60', :'ta', :'room1', :'d5', '15:00', :'sv') like '%do 16:30%', 'klient nadal nie wejdzie w długą przerwę');
-- zmiana zasad dotyczy też wizyt już umówionych
set test.uid = :'OWNER';
select admin_save_massage_rules('{"breakMin": 90}');
select pg_temp.check((select bool_and((b->>'breakMin')::int = 90) from jsonb_array_elements(t_free(pg_temp.at(:'d4'::date, '00:00'), pg_temp.at(:'d4'::date, '23:00'))->'busy') b where b->>'therapistId' = :'ta'), 'nowa przerwa liczy się od razu');
