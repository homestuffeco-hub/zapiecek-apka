-- Testy migracji 0081: zasoby właściciela (gabinety, sauny, jacuzzi) — dodawanie, nazwa, kolejność, ukrywanie, powiązanie z cennikiem wynajmu.
-- Bez 0081 test pada: nie ma kolumny sort ani funkcji admin_resources / admin_save_resource / admin_move_resource / admin_archive_resource.
\ir _helpers.sql
-- sauna czynna całą dobę: godziny pracy ograniczają wynajem klienta (0075), sprawdza je sauna_hours.sql
update availability_rules set start_time = '00:00', end_time = '24:00' where resource_id = (select zone_id from sauna_config());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set ANIA '00000000-0000-0000-0000-00000000d001'
select md5('zapiecek:t-ania')::uuid as ta, md5('zapiecek:t-darek')::uuid as td \gset
select admin_link_therapist_account(:'ta', 'ania@example.com');
select (now() at time zone 'Europe/Warsaw')::date as d0 \gset
-- dyżury obojga masażystów: od jutra przez 20 dni, 10:00–22:00
delete from availability_rules where provider_id in (:'ta', :'td');
insert into provider_shifts (provider_id, during) select x, tstzrange(pg_temp.at(:'d0'::date + n, '10:00'), pg_temp.at(:'d0'::date + n, '22:00'), '[)')
  from unnest(array[:'ta', :'td']::uuid[]) x, generate_series(1, 20) n;
update providers set all_services = true, active = true where id in (:'ta', :'td');
select id as g1 from resources where name = 'Gabinet 1' \gset
select id as g2 from resources where name = 'Gabinet 2' \gset
select id as venue from resources where kind = 'venue' \gset
select zone_id as zone from sauna_config() \gset
select s.id as sv from services s where s.category = 'masaz' and s.active and s.provider_id is null order by s.sort limit 1 \gset
-- od 0090 czasu z oferty bonu albo karnetu nie da się skasować, więc najpierw znikają oferty z danych startowych
delete from voucher_offers where service_id = :'sv';
delete from pass_offers where service_id = :'sv';
delete from service_variants v where v.service_id = :'sv' and not exists (select 1 from booking_items i where i.variant_id = v.id);
insert into service_variants (service_id, duration_minutes, price, sort) values (:'sv', 60, 150, 0) returning id as v60 \gset
-- wizyta sprzed 2 dni w Gabinecie 1 (historia)
insert into bookings (location_id, client_id, status) values (current_location(), :'ALA', 'confirmed') returning id as b_past \gset
insert into booking_items (booking_id, service_id, variant_id, unit_price) values (:'b_past', :'sv', :'v60', 150);
insert into resource_reservations (booking_id, resource_id, provider_id, during)
  values (:'b_past', :'g1', :'ta', tstzrange(pg_temp.at(:'d0'::date - 2, '12:00'), pg_temp.at(:'d0'::date - 2, '13:00'), '[)'));
-- migracje idą przed danymi startowymi, więc numery nadajemy tak, jak robi to migracja na żywej bazie
select resource_renumber();
-- podgląd blokad (tabela rezerwacji nie jest widoczna dla klienta)
create function public.t_blocks(p_room uuid, p_from timestamptz, p_to timestamptz) returns int language sql security definer as
  $f$ select count(*)::int from resource_reservations where resource_id = p_room and active and provider_id is null and during = tstzrange(p_from, p_to, '[)') $f$;
create function public.t_try(p_sql text) returns text language plpgsql as $f$ begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $f$;
grant execute on function public.t_blocks(uuid, timestamptz, timestamptz), public.t_try(text) to public;

\c - tester
\ir _helpers.sql
set role authenticated;
create temp table t_ids as select :'sv'::uuid as sv, :'v60'::uuid as v60;
create function pg_temp.book(p_prov uuid, p_room uuid, p_date date, p_time time) returns text language sql as $$
  select t_try(format('select book_appointment(%L, %L, %L, %L, %L, null, %L)', (select sv from t_ids), p_room, p_prov, pg_temp.at(p_date, p_time), '{}', (select v60 from t_ids))) $$;
create function pg_temp.last_booking(p_uid uuid) returns uuid language sql as $$
  select id from bookings where client_id = p_uid order by created_at desc limit 1 $$;
create function pg_temp.save(p jsonb) returns text language sql as $$ select format('select admin_save_resource(%L::jsonb)', p) $$;
create function pg_temp.hide(p_id uuid, p_active boolean) returns text language sql as $$
  select format('select admin_archive_resource(%L::jsonb)', jsonb_build_object('id', p_id, 'active', p_active)) $$;
-- zasób z listy właściciela, nazwy gabinetów i saun w kolejności, w jakiej widzi je klient, pozycja cennika klienta
create function pg_temp.res(p_name text) returns jsonb language sql as $$ select e from jsonb_array_elements(admin_resources()->'items') e where e->>'name' = p_name $$;
create function pg_temp.rooms() returns text language sql as $$ select string_agg(e->>'name', ',' order by n) from jsonb_array_elements(app_catalog()->'rooms') with ordinality x(e, n) $$;
create function pg_temp.saunas() returns text language sql as $$ select string_agg(e->>'name', ',' order by n) from jsonb_array_elements(app_catalog()->'saunas') with ordinality x(e, n) $$;
create function pg_temp.pack(p_key text) returns jsonb language sql as $$ select e from jsonb_array_elements(app_rental()->'packages') e where e->>'key' = p_key $$;
-- cennik z jedną pozycją zmienioną (p_link = null: bez klucza resourceId w całym cenniku, jak starsza aplikacja)
create function pg_temp.prices(p_key text, p_link jsonb) returns jsonb language sql as $$
  select jsonb_build_object('packages', jsonb_agg(case when e->>'key' = p_key and p_link is not null then e || jsonb_build_object('resourceId', p_link)
                                                       when p_link is null then e - 'resourceId' else e end order by n))
  from jsonb_array_elements(admin_rental_settings()->'packages') with ordinality x(e, n) $$;

-- ===== 1) lista na start
set test.uid = :'OWNER';
select pg_temp.check(admin_resources()->'venue' = jsonb_build_object('id', :'venue', 'name', 'Cały obiekt'), 'lista: cały obiekt');
select pg_temp.check(admin_resources()->'zone' = jsonb_build_object('id', :'zone', 'name', 'Strefa saun', 'capacity', 23), 'lista: strefa saun z limitem wieczoru');
select pg_temp.check(jsonb_array_length(admin_resources()->'items') = 2, 'lista: tylko dwa gabinety (bez obiektu i strefy, bez saun)');
select pg_temp.check((pg_temp.res('Gabinet 1')->>'sort')::int = 1 and (pg_temp.res('Gabinet 2')->>'sort')::int = 2, 'gabinety mają kolejność 1, 2');
select pg_temp.check((pg_temp.res('Gabinet 1')->>'bufferMin')::int = 15 and (pg_temp.res('Gabinet 1')->>'active')::boolean and pg_temp.res('Gabinet 1')->>'kind' = 'massage_room'
  and pg_temp.res('Gabinet 1')->>'parentId' = :'venue' and pg_temp.res('Gabinet 1')->'packages' = '[]', 'gabinet: sprzątanie, rodzaj, rodzic, bez cennika');
select pg_temp.check((pg_temp.res('Gabinet 1')->>'futureVisits')::int = 0, 'miniona wizyta nie liczy się do przyszłych');
select pg_temp.check(app_catalog()->'saunas' = '[]' and pg_temp.rooms() = 'Gabinet 1,Gabinet 2', 'katalog: dwa gabinety, pusta lista saun');

-- ===== 2) dodawanie i zmiana
select admin_save_resource('{"kind": "massage_room", "name": "  Gabinet 3 ", "bufferMin": 20}') as r \gset
select pg_temp.check(jsonb_array_length(:'r'::jsonb->'items') = 3 and :'r'::jsonb ? 'venue', 'zapis oddaje całą listę');
select pg_temp.res('Gabinet 3')->>'id' as g3 \gset
select pg_temp.check(pg_temp.res('Gabinet 3')->>'parentId' = :'venue' and (pg_temp.res('Gabinet 3')->>'sort')::int = 3, 'nowy gabinet: pod całym obiektem, na końcu');
select pg_temp.check((pg_temp.res('Gabinet 3')->>'capacity')::int = 1 and (pg_temp.res('Gabinet 3')->>'bufferMin')::int = 20 and (pg_temp.res('Gabinet 3')->>'active')::boolean,
  'nowy gabinet: pojemność 1, sprzątanie 20 min, czynny');
select pg_temp.check(pg_temp.rooms() = 'Gabinet 1,Gabinet 2,Gabinet 3', 'katalog: trzy gabinety po kolei');
select admin_save_resource(jsonb_build_object('id', :'g3', 'name', 'Gabinet Zielony', 'capacity', 2, 'bufferMin', 0)) is not null as x \gset
select pg_temp.check(pg_temp.res('Gabinet Zielony')->>'id' = :'g3' and (pg_temp.res('Gabinet Zielony')->>'capacity')::int = 2
  and (pg_temp.res('Gabinet Zielony')->>'bufferMin')::int = 0, 'zmiana nazwy, pojemności i sprzątania');
select admin_save_resource(jsonb_build_object('id', :'g3', 'kind', 'massage_room', 'name', 'Gabinet 3', 'bufferMin', 25)) is not null as x \gset
select pg_temp.check((pg_temp.res('Gabinet 3')->>'capacity')::int = 2 and (pg_temp.res('Gabinet 3')->>'bufferMin')::int = 25, 'brak klucza = bez zmian; ten sam rodzaj przechodzi');
select pg_temp.expect_error(pg_temp.save('{"kind": "massage_room", "name": "gabinet 1"}'), 'Taki zasób już jest.', 'ta sama nazwa małymi literami odrzucona');
select pg_temp.expect_error(pg_temp.save(jsonb_build_object('id', :'g3', 'name', 'GABINET 2')), 'Taki zasób już jest.', 'zmiana nazwy na zajętą odrzucona');
select pg_temp.check(t_try(pg_temp.save(jsonb_build_object('id', :'g3', 'name', 'gabinet 3'))) = 'ok', 'własna nazwa innymi literami przechodzi');
select pg_temp.check(t_try(pg_temp.save(jsonb_build_object('id', :'g3', 'name', 'Gabinet 3'))) = 'ok', 'powrót do poprzedniej nazwy');
select pg_temp.expect_error(pg_temp.save('{"kind": "massage_room", "name": " A "}'), 'Nazwa: od 2 do 40 znaków.', 'za krótka nazwa');
select pg_temp.expect_error(pg_temp.save(jsonb_build_object('kind', 'massage_room', 'name', repeat('a', 41))), 'Nazwa: od 2 do 40 znaków.', 'za długa nazwa');
select pg_temp.expect_error(pg_temp.save('{"kind": "massage_room"}'), 'Nazwa: od 2 do 40 znaków.', 'nowy bez nazwy');
select pg_temp.expect_error(pg_temp.save('{"kind": "sauna", "name": "Test", "capacity": 0}'), 'Pojemność: wpisz liczbę od 1 do 200.', 'pojemność 0');
select pg_temp.expect_error(pg_temp.save('{"kind": "sauna", "name": "Test", "capacity": 201}'), 'Pojemność: wpisz liczbę od 1 do 200.', 'pojemność 201');
select pg_temp.expect_error(pg_temp.save('{"kind": "sauna", "name": "Test", "capacity": "dużo"}'), 'Pojemność: wpisz liczbę od 1 do 200.', 'pojemność słownie');
select pg_temp.expect_error(pg_temp.save('{"kind": "massage_room", "name": "Test", "bufferMin": 601}'), 'Czas sprzątania: od 0 do 600 minut.', 'sprzątanie 601 minut');
select pg_temp.expect_error(pg_temp.save('{"kind": "massage_room", "name": "Test", "bufferMin": -1}'), 'Czas sprzątania: od 0 do 600 minut.', 'sprzątanie ujemne');
select pg_temp.expect_error(pg_temp.save('{"kind": "zone", "name": "Druga strefa"}'), 'Nieznany rodzaj zasobu.', 'strefy nie da się dodać');
select pg_temp.expect_error(pg_temp.save('{"name": "Bez rodzaju"}'), 'Nieznany rodzaj zasobu.', 'nowy bez rodzaju');
select pg_temp.expect_error(pg_temp.save(jsonb_build_object('id', :'g3', 'kind', 'sauna', 'name', 'Gabinet 3')), 'Rodzaju zasobu nie da się zmienić.', 'zmiana rodzaju odrzucona');
select pg_temp.expect_error(pg_temp.save('{"kind": "sauna", "name": "Test", "parentId": "x"}'), 'Nieznane pole: parentId.', 'nieznane pole');
select pg_temp.expect_error(pg_temp.save('{"id": "00000000-0000-0000-0000-000000000001", "name": "Test"}'), 'Nie ma takiego zasobu.', 'nieznane id');
select pg_temp.expect_error(pg_temp.save('{"id": "abc", "name": "Test"}'), 'Nie ma takiego zasobu.', 'id, które nie jest identyfikatorem');
select pg_temp.expect_error(pg_temp.save(jsonb_build_object('id', :'zone', 'name', 'Test')), 'Nie ma takiego zasobu.', 'strefy saun nie zmienia się tutaj');
select pg_temp.expect_error(pg_temp.save(jsonb_build_object('id', :'venue', 'name', 'Test')), 'Nie ma takiego zasobu.', 'całego obiektu nie zmienia się tutaj');
select pg_temp.expect_error(pg_temp.save(jsonb_build_object('id', :'g3', 'name', 'Gabinet 3', 'active', false)), 'użyj „Ukryj”', 'zapis nie ukrywa zasobu');
select pg_temp.check(jsonb_array_length(admin_resources()->'items') = 3, 'po odrzuconych zapisach nic nie przybyło');

-- ===== 3) kolejność
select admin_move_resource(:'g3', -1) is not null as x \gset
select pg_temp.check(pg_temp.rooms() = 'Gabinet 1,Gabinet 3,Gabinet 2', 'wyżej: 1, 3, 2');
select admin_move_resource(:'g1', -1) is not null as x \gset
select admin_move_resource(:'g2', 1) is not null as x \gset
select pg_temp.check(pg_temp.rooms() = 'Gabinet 1,Gabinet 3,Gabinet 2', 'na brzegach nic się nie zmienia');
select admin_move_resource(:'g1', 1) is not null as x \gset
select pg_temp.check(pg_temp.rooms() = 'Gabinet 3,Gabinet 1,Gabinet 2', 'niżej: 3, 1, 2');
select pg_temp.expect_error(format('select admin_move_resource(%L, 2)', :'g1'), 'Nieprawidłowy kierunek.', 'zły kierunek');
select pg_temp.expect_error(format('select admin_move_resource(%L, 1)', :'zone'), 'Nie ma takiego zasobu.', 'strefy nie da się przesunąć');

-- ===== 4) nowy gabinet dziedziczy potwierdzony wynajem całego obiektu
select submit_venue_inquiry('{"name": "Jan Firma", "phone": "600100200", "people": "25", "message": "Wigilia"}') as q1 \gset
select admin_accept_inquiry(:'q1'::uuid, pg_temp.at(:'d0'::date + 5, '12:00'), pg_temp.at(:'d0'::date + 5, '16:00')) as b_venue \gset
select pg_temp.check(t_blocks(:'g1', pg_temp.at(:'d0'::date + 5, '12:00'), pg_temp.at(:'d0'::date + 5, '16:00')) = 1, 'wynajem obiektu blokuje istniejący gabinet');
select admin_save_resource('{"kind": "massage_room", "name": "Gabinet 4"}') is not null as x \gset
select pg_temp.res('Gabinet 4')->>'id' as g4 \gset
select pg_temp.check(t_blocks(:'g4', pg_temp.at(:'d0'::date + 5, '12:00'), pg_temp.at(:'d0'::date + 5, '16:00')) = 1, 'nowy gabinet dostaje blokadę tego wynajmu');
select pg_temp.check((pg_temp.res('Gabinet 4')->>'futureVisits')::int = 0, 'wynajem to nie wizyta (futureVisits 0)');
set test.uid = :'ALA';
select pg_temp.check(pg_temp.book(:'ta', :'g4', :'d0'::date + 5, '13:00') = 'Ten termin właśnie się zajął. Wybierz inny.', 'w czasie wynajmu nowego gabinetu nie da się zarezerwować');
select pg_temp.check(pg_temp.book(:'ta', :'g4', :'d0'::date + 5, '17:00') = 'ok', 'po wynajmie nowy gabinet przyjmuje rezerwację');
select pg_temp.last_booking(:'ALA') as b_g4 \gset

-- ===== 5) ukrywanie i przywracanie gabinetów
select pg_temp.check(pg_temp.book(:'ta', :'g1', :'d0'::date + 6, '12:00') = 'ok', 'Ala rezerwuje Gabinet 1');
select pg_temp.last_booking(:'ALA') as b_g1 \gset
set test.uid = :'OWNER';
select pg_temp.check((pg_temp.res('Gabinet 1')->>'futureVisits')::int = 1, 'futureVisits = 1 (sprzątanie się nie liczy)');
select pg_temp.expect_error(pg_temp.hide(:'g1', false), 'Na ten gabinet są jeszcze 1 wizyt. Przenieś je albo odwołaj.', 'gabinet z przyszłą wizytą zostaje');
select cancel_booking(:'b_g1');
select admin_archive_resource(jsonb_build_object('id', :'g1', 'active', false)) as r \gset
select pg_temp.check(:'r'::jsonb->'unlinkedPackages' = '[]' and :'r'::jsonb ? 'items' and not (pg_temp.res('Gabinet 1')->>'active')::boolean, 'po odwołaniu wizyty gabinet ukryty');
select pg_temp.check(pg_temp.rooms() = 'Gabinet 3,Gabinet 2,Gabinet 4', 'klienci nie widzą ukrytego gabinetu');
select pg_temp.check(exists (select 1 from jsonb_array_elements(app_day_agenda(:'d0'::date - 2)->'massages') e where e->>'room' = 'Gabinet 1'), 'plan minionego dnia dalej pokazuje nazwę ukrytego gabinetu');
set test.uid = :'ALA';
select pg_temp.check(pg_temp.book(:'ta', :'g1', :'d0'::date + 6, '14:00') = 'Usługa lub gabinet niedostępne', 'ukrytego gabinetu nie da się zarezerwować');
select pg_temp.check((select count(*) from resources where id = :'g1') = 0 and (select count(*) from resources where id = :'g3') = 1, 'klientka czyta tylko czynne zasoby');
set test.uid = :'OWNER';
select pg_temp.check(t_try(pg_temp.hide(:'g1', false)) = 'ok', 'ponowne ukrycie nic nie psuje');
select cancel_booking(:'b_g4');
select pg_temp.check(t_try(pg_temp.hide(:'g3', false)) = 'ok' and t_try(pg_temp.hide(:'g4', false)) = 'ok', 'ukryte kolejne gabinety');
select pg_temp.expect_error(pg_temp.hide(:'g2', false), 'Musi zostać przynajmniej jeden gabinet.', 'ostatni czynny gabinet zostaje');
select pg_temp.expect_error(pg_temp.hide(:'venue', false), 'Tego zasobu nie da się ukryć.', 'całego obiektu nie da się ukryć');
select pg_temp.expect_error(pg_temp.hide(:'zone', false), 'Tego zasobu nie da się ukryć.', 'strefy saun nie da się ukryć');
select pg_temp.expect_error('select admin_archive_resource(''{"id": "abc", "active": false}'')', 'Nie ma takiego zasobu.', 'ukrywanie: nieznane id');
select pg_temp.expect_error(format('select admin_archive_resource(%L)', jsonb_build_object('id', :'g1')), 'Nieprawidłowe dane.', 'ukrywanie bez active odrzucone');
-- wynajem całego obiektu przyjęty, gdy gabinet jest ukryty, blokuje go także po przywróceniu
select submit_venue_inquiry('{"name": "Ewa Firma", "phone": "600100300", "people": "20", "message": "Urodziny"}') as q2 \gset
select admin_accept_inquiry(:'q2'::uuid, pg_temp.at(:'d0'::date + 7, '12:00'), pg_temp.at(:'d0'::date + 7, '16:00')) is not null as x \gset
select admin_archive_resource(jsonb_build_object('id', :'g1', 'active', true)) as r \gset
select pg_temp.check((pg_temp.res('Gabinet 1')->>'active')::boolean and :'r'::jsonb->'unlinkedPackages' = '[]' and pg_temp.rooms() = 'Gabinet 1,Gabinet 2', 'przywrócony gabinet wraca na swoje miejsce');
select pg_temp.check(t_blocks(:'g1', pg_temp.at(:'d0'::date + 7, '12:00'), pg_temp.at(:'d0'::date + 7, '16:00')) = 1, 'wynajem z czasu ukrycia dalej blokuje przywrócony gabinet');
-- nazwa zajęta w międzyczasie
select admin_save_resource('{"kind": "massage_room", "name": "gabinet 3"}') is not null as x \gset
select pg_temp.expect_error(pg_temp.hide(:'g3', true), 'Taki zasób już jest.', 'przywrócenie: nazwa jest już zajęta');
select pg_temp.expect_error(pg_temp.save(jsonb_build_object('id', :'g3', 'active', true)), 'Taki zasób już jest.', 'przywrócenie zapisem: nazwa jest już zajęta');
select admin_save_resource(jsonb_build_object('id', :'g3', 'name', 'Gabinet Trzeci', 'active', true)) is not null as x \gset
select pg_temp.check((pg_temp.res('Gabinet Trzeci')->>'active')::boolean, 'zapis z nową nazwą i active = true przywraca');

-- ===== 6) sauny i cennik wynajmu
select admin_save_resource('{"kind": "sauna", "name": "Sauna sucha", "capacity": 15}') is not null as x \gset
select admin_save_resource('{"kind": "other", "name": "Jacuzzi"}') is not null as x \gset
select admin_save_resource('{"kind": "sauna", "name": "Sauna mokra", "capacity": 8}') is not null as x \gset
select pg_temp.res('Sauna sucha')->>'id' as dry, pg_temp.res('Sauna mokra')->>'id' as wet, pg_temp.res('Jacuzzi')->>'id' as jac \gset
select pg_temp.check(pg_temp.res('Sauna sucha')->>'parentId' = :'zone' and pg_temp.res('Jacuzzi')->>'parentId' = :'zone', 'sauna i jacuzzi: pod strefą saun');
select pg_temp.check((pg_temp.res('Sauna sucha')->>'sort')::int = 1 and (pg_temp.res('Sauna mokra')->>'sort')::int = 2 and (pg_temp.res('Jacuzzi')->>'sort')::int = 1, 'kolejność liczona osobno w każdym rodzaju');
select pg_temp.check(pg_temp.saunas() = 'Jacuzzi,Sauna sucha,Sauna mokra', 'katalog: sauny wg kolejności, potem nazwy');
select pg_temp.check(app_catalog()->'saunas'->1 = jsonb_build_object('id', :'dry', 'name', 'Sauna sucha', 'kind', 'sauna', 'capacity', 15), 'katalog: sauna z rodzajem i pojemnością');
select pg_temp.check((admin_resources()->'zone'->>'capacity')::int = 23 and admin_resources()->'zone'->>'id' = :'zone', 'limit wieczoru i strefa bez zmian');
select admin_save_rental_settings(pg_temp.prices('dry', to_jsonb(:'dry'::text))) is not null as x \gset
select pg_temp.check(pg_temp.pack('dry')->>'resourceId' = :'dry', 'cennik: pozycja powiązana z sauną');
select pg_temp.check(not (pg_temp.pack('wet') ? 'resourceId') and pg_temp.pack('dry')->>'price' = '240', 'reszta cennika bez zmian');
select pg_temp.check(pg_temp.res('Sauna sucha')->'packages' = '["dry"]' and pg_temp.res('Sauna mokra')->'packages' = '[]', 'lista zasobów pokazuje powiązane pozycje');
select pg_temp.expect_error(format('select admin_save_rental_settings(%L)', pg_temp.prices('wet', to_jsonb(:'g2'::text))), 'Wybierz saunę albo jacuzzi z listy zasobów.', 'gabinetu nie da się powiązać');
select pg_temp.expect_error(format('select admin_save_rental_settings(%L)', pg_temp.prices('wet', to_jsonb(:'zone'::text))), 'Wybierz saunę albo jacuzzi z listy zasobów.', 'strefy nie da się powiązać');
select pg_temp.expect_error(format('select admin_save_rental_settings(%L)', pg_temp.prices('wet', '"abc"')), 'Wybierz saunę albo jacuzzi z listy zasobów.', 'zły identyfikator odrzucony');
select admin_save_rental_settings(pg_temp.prices('dry', null)) is not null as x \gset
select pg_temp.check(pg_temp.pack('dry')->>'resourceId' = :'dry', 'zapis bez klucza (starsza aplikacja) zostawia powiązanie');
select admin_save_rental_settings('{"minHoursAhead": 12}') is not null as x \gset
select pg_temp.check(pg_temp.pack('dry')->>'resourceId' = :'dry', 'zapis samych godzin zostawia powiązanie');
select admin_save_rental_settings(pg_temp.prices('dry', 'null')) is not null as x \gset
select pg_temp.check(pg_temp.pack('dry')->>'resourceId' is null and pg_temp.res('Sauna sucha')->'packages' = '[]', 'null czyści powiązanie');
select admin_save_rental_settings(pg_temp.prices('dry', to_jsonb(:'dry'::text))) is not null as x \gset
select admin_save_rental_settings(pg_temp.prices('jacuzzi', to_jsonb(:'jac'::text))) is not null as x \gset
select pg_temp.check(pg_temp.pack('jacuzzi')->>'resourceId' = :'jac', 'jacuzzi (rodzaj „inne”) też da się powiązać');
select admin_archive_resource(jsonb_build_object('id', :'dry', 'active', false)) as r \gset
select pg_temp.check(:'r'::jsonb->'unlinkedPackages' = '["dry"]' and pg_temp.pack('dry')->>'resourceId' is null, 'ukryta sauna: pozycja cennika odpięta i wymieniona');
select pg_temp.check(pg_temp.pack('jacuzzi')->>'resourceId' = :'jac' and pg_temp.pack('dry')->>'price' = '240' and jsonb_array_length(app_rental()->'packages') = 3
  and (admin_rental_settings()->>'minHoursAhead')::int = 12, 'inne powiązania i ceny zostają');
select pg_temp.check(pg_temp.saunas() = 'Jacuzzi,Sauna mokra', 'katalog bez ukrytej sauny');
select pg_temp.expect_error(format('select admin_save_rental_settings(%L)', pg_temp.prices('dry', to_jsonb(:'dry'::text))), 'Wybierz saunę albo jacuzzi z listy zasobów.', 'ukrytej sauny nie da się powiązać');
select admin_archive_resource(jsonb_build_object('id', :'dry', 'active', true)) is not null as x \gset
select pg_temp.check((pg_temp.res('Sauna sucha')->>'active')::boolean and pg_temp.res('Sauna sucha')->'packages' = '[]', 'przywrócona sauna wraca bez powiązania');
-- wynajem sauny dalej blokuje całą strefę, a nowa sauna dostaje jego blokadę; gabinety wolne
select admin_add_rental(jsonb_build_object('start', pg_temp.at(:'d0'::date + 8, '16:00'), 'end', pg_temp.at(:'d0'::date + 8, '19:00'), 'name', 'Ola Telefon', 'phone', '600700800',
  'people', 4, 'packages', '["wet"]'::jsonb)) as q3 \gset
select pg_temp.check(t_blocks(:'zone', pg_temp.at(:'d0'::date + 8, '16:00'), pg_temp.at(:'d0'::date + 8, '19:00')) = 1
  and t_blocks(:'dry', pg_temp.at(:'d0'::date + 8, '16:00'), pg_temp.at(:'d0'::date + 8, '19:00')) = 1
  and t_blocks(:'g2', pg_temp.at(:'d0'::date + 8, '16:00'), pg_temp.at(:'d0'::date + 8, '19:00')) = 0, 'wynajem mokrej blokuje całą strefę, nie gabinety');
select pg_temp.expect_error(format('select submit_private_sauna(%L)', jsonb_build_object('packages', '["dry"]'::jsonb, 'people', 4, 'date', :'d0'::date + 8, 'time', '17:00', 'name', 'Jan', 'phone', '600100200')),
  'zajęty', 'druga sauna w tym czasie zajęta');
select admin_save_resource('{"kind": "other", "name": "Balia", "capacity": 6}') is not null as x \gset
select pg_temp.res('Balia')->>'id' as balia \gset
select pg_temp.check(t_blocks(:'balia', pg_temp.at(:'d0'::date + 8, '16:00'), pg_temp.at(:'d0'::date + 8, '19:00')) = 1
  and t_blocks(:'balia', pg_temp.at(:'d0'::date + 7, '12:00'), pg_temp.at(:'d0'::date + 7, '16:00')) = 1, 'nowa balia: blokada wynajmu sauny i całego obiektu');

-- ===== 7) uprawnienia
set test.uid = :'ALA';
select pg_temp.expect_error('select admin_resources()', 'Tylko właściciel', 'klientka: lista');
select pg_temp.expect_error(pg_temp.save('{"kind": "sauna", "name": "Moja"}'), 'Tylko właściciel', 'klientka: zapis');
select pg_temp.expect_error(format('select admin_move_resource(%L, 1)', :'g1'), 'Tylko właściciel', 'klientka: kolejność');
select pg_temp.expect_error(pg_temp.hide(:'g1', false), 'Tylko właściciel', 'klientka: ukrywanie');
select pg_temp.expect_error('select resource_renumber()', 'permission denied', 'funkcja pomocnicza niedostępna z aplikacji');
set test.uid = :'ANIA';
select pg_temp.expect_error('select admin_resources()', 'Tylko właściciel', 'masażystka: lista');
select pg_temp.expect_error(pg_temp.save('{"kind": "sauna", "name": "Moja"}'), 'Tylko właściciel', 'masażystka: zapis');
select pg_temp.expect_error(format('select admin_move_resource(%L, 1)', :'g1'), 'Tylko właściciel', 'masażystka: kolejność');
select pg_temp.expect_error(pg_temp.hide(:'g1', false), 'Tylko właściciel', 'masażystka: ukrywanie');
reset role; reset test.uid;
set role anon;
select pg_temp.expect_error('select admin_resources()', 'permission denied', 'bez logowania: lista');
select pg_temp.expect_error('select admin_save_resource(''{}'')', 'permission denied', 'bez logowania: zapis');
select pg_temp.expect_error(format('select admin_move_resource(%L, 1)', :'g1'), 'permission denied', 'bez logowania: kolejność');
select pg_temp.expect_error('select admin_archive_resource(''{}'')', 'permission denied', 'bez logowania: ukrywanie');
select pg_temp.check(jsonb_array_length(app_catalog()->'rooms') = 4 and jsonb_array_length(app_catalog()->'saunas') = 4 and (select count(*) from resources where id = :'g4') = 0,
  'bez logowania: katalog tylko z czynnymi zasobami');
