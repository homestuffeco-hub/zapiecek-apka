-- Testy migracji 0057: promocja z biletem na wydarzenie, kilka cen (1 osoba / para), masaż tego samego dnia albo przed wydarzeniem.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
select ((now() at time zone 'Europe/Warsaw')::date + 5)::text as d5 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 6)::text as d6 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 7)::text as d7 \gset
select id as p1 from providers where active order by sort, display_name limit 1 \gset
select id as room1 from resources where kind = 'massage_room' and active order by name limit 1 \gset
select s.id as svc from services s where s.category = 'masaz' and s.active and s.archived_at is null and provider_does_service(:'p1', s.id)
    and exists (select 1 from service_variants v where v.service_id = s.id and v.active and v.duration_minutes = 60) order by s.sort limit 1 \gset
select id as v1 from service_variants where service_id = :'svc' and active and duration_minutes = 60 limit 1 \gset
insert into provider_shifts (provider_id, during) select :'p1', tstzrange(pg_temp.at(d, '08:00'), pg_temp.at(d, '22:00'), '[)') from unnest(array[:'d5'::date, :'d6'::date, :'d7'::date]) d;
create function public.t_promo(p_id text) returns jsonb language sql as $f$ select x from jsonb_array_elements(app_promotions()) x where x->>'id' = p_id $f$;
create function public.t_item(p_booking uuid) returns text language sql security definer set search_path = public as
  $f$ select string_agg(coalesce(seats, 1) || 'x' || unit_price, ',' order by unit_price desc) from booking_items where booking_id = p_booking $f$;
create function public.t_note(p_booking uuid) returns text language sql security definer set search_path = public as $f$ select notes from bookings where id = p_booking $f$;
create function public.t_status(p_booking uuid) returns text language sql security definer set search_path = public as $f$ select status::text from bookings where id = p_booking $f$;
grant execute on function public.t_promo(text), public.t_item(uuid), public.t_note(uuid), public.t_status(uuid) to public;

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select app_events()->'types'->0->>'id' as t1 \gset
select app_events()->'types'->1->>'id' as t2 \gset
select admin_save_event(jsonb_build_object('typeId', :'t1', 'title', 'Noc', 'start', pg_temp.at(:'d5'::date, '18:00'), 'end', pg_temp.at(:'d5'::date, '23:00'), 'capacity', 10, 'price', 50)) as e1 \gset
select admin_save_event(jsonb_build_object('typeId', :'t2', 'title', 'Warsztat', 'start', pg_temp.at(:'d6'::date, '18:00'), 'end', pg_temp.at(:'d6'::date, '23:00'), 'capacity', 10, 'price', 50)) as e2 \gset
select admin_save_event(jsonb_build_object('typeId', :'t1', 'title', 'Mała', 'start', pg_temp.at(:'d7'::date, '18:00'), 'end', pg_temp.at(:'d7'::date, '23:00'), 'capacity', 1, 'price', 50)) as e3 \gset

-- ---------- walidacja ----------
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "X", "price": 10, "eveningMode": "any", "eventMode": "any"}')$q$, 'nie oba naraz', 'wieczór i wydarzenie naraz — odrzucone');
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "X", "price": 10, "eventMode": "types", "eventTypes": []}')$q$, 'rodzaj wydarzenia', 'wybrane rodzaje: pusta lista');
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "X", "price": 10, "eventMode": "events", "eventIds": ["00000000-0000-0000-0000-000000000999"]}')$q$, 'jedno wydarzenie', 'wybrane wydarzenia: nieistniejące');
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "X", "eventMode": "any", "options": [{"label": "", "people": 1, "price": 10}]}')$q$, 'Nazwa wariantu', 'wariant bez nazwy');
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "X", "eventMode": "any", "options": [{"label": "Para", "people": 0, "price": 10}]}')$q$, 'od 1 do 20', 'wariant dla 0 osób');
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "X", "eventMode": "any", "options": [{"label": "Para", "people": 2, "price": "dużo"}]}')$q$, 'muszą być liczbami', 'cena słowem');
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "X", "eventMode": "any", "options": [{"label": "Para", "people": 2, "price": 1}, {"label": "para", "people": 2, "price": 2}]}')$q$, 'dwa razy', 'dwa takie same warianty');

-- ---------- masaż przed wydarzeniem, 1 osoba 250 / para 450 ----------
select jsonb_build_object('title', 'Masaż przed wydarzeniem', 'serviceId', :'svc', 'variantId', :'v1', 'eveningMode', 'none', 'eventMode', 'any', 'massageTiming', 'before',
  'options', '[{"label": "Para", "people": 2, "price": 450}, {"label": "1 osoba", "people": 1, "price": 250}]'::jsonb) as base \gset
select admin_save_promotion(:'base'::jsonb) as pr \gset
select pg_temp.check((t_promo(:'pr')->>'price')::numeric = 250 and (t_promo(:'pr')->>'eveningSeats')::int = 1 and jsonb_array_length(t_promo(:'pr')->'options') = 2
  and t_promo(:'pr')->>'eventMode' = 'any' and t_promo(:'pr')->>'massageTiming' = 'before', 'zapis: warianty, wydarzenia i pora masażu; cena na karcie od najtańszej');
set test.uid = :'A';
select format('select book_promotion(p_promo => %L, p_resource => %L, p_provider => %L, p_start => %L, p_event => %L, p_option => %%s, p_price => %%s)', :'pr', :'room1', :'p1', pg_temp.at(:'d5'::date, '16:00'), :'e1') as q \gset
select pg_temp.expect_error(format(:'q', 'null', 'null'), 'Wybierz wariant', 'bez wariantu — odrzucone (starsza aplikacja dostaje podpowiedź)');
select pg_temp.expect_error(format(:'q', '7', 'null'), 'Wybierz wariant', 'nieistniejący wariant');
select pg_temp.expect_error(format(:'q', '0', '250'), 'Cena tej promocji', 'cena inna, niż widział klient — odrzucone');
select pg_temp.expect_error(format('select book_promotion(p_promo => %L, p_resource => %L, p_provider => %L, p_start => %L, p_option => 0)', :'pr', :'room1', :'p1', pg_temp.at(:'d5'::date, '16:00')), 'Wybierz wydarzenie', 'bez wydarzenia — odrzucone');
select pg_temp.expect_error(format('select book_promotion(p_promo => %L, p_resource => %L, p_provider => %L, p_start => %L, p_event => %L, p_option => 0)', :'pr', :'room1', :'p1', pg_temp.at(:'d6'::date, '10:00'), :'e1'), 'wybierz godzinę tego dnia', 'masaż innego dnia niż wydarzenie — odrzucony');
select pg_temp.expect_error(format('select book_promotion(p_promo => %L, p_resource => %L, p_provider => %L, p_start => %L, p_event => %L, p_option => 0)', :'pr', :'room1', :'p1', pg_temp.at(:'d5'::date, '17:30'), :'e1'), 'przed 18:00', 'masaż kończący się po początku wydarzenia — odrzucony');
select pg_temp.expect_error(format('select book_promotion(p_promo => %L, p_resource => %L, p_provider => %L, p_start => %L, p_event => %L, p_option => 0)', :'pr', :'room1', :'p1', pg_temp.at(:'d7'::date, '10:00'), :'e3'), 'Wolnych miejsc', 'para na wydarzenie z 1 miejscem — odrzucona');
select pg_temp.check((select count(*) from jsonb_array_elements(app_my_bookings())) = 0, 'odrzucone próby nie zostawiają samego masażu');
select book_promotion(p_promo => :'pr', p_resource => :'room1', p_provider => :'p1', p_start => pg_temp.at(:'d5'::date, '17:00'), p_event => :'e1', p_option => 0, p_price => 450) as r \gset
select :'r'::jsonb->>'bookingId' as bm, :'r'::jsonb->>'eveningBookingId' as be \gset
select pg_temp.check(t_item(:'bm') = '1x450.00' and t_item(:'be') = '2x0.00' and (:'r'::jsonb->>'price')::numeric = 450, 'para: masaż 450 zł, 2 bilety w cenie; masaż kończy się równo z początkiem wydarzenia');
select pg_temp.check(t_note(:'bm') = 'Promocja: Para' and t_note(:'be') = 'Promocja: Para', 'obsługa widzi wariant w notatce');
select pg_temp.check((select (x->>'mine')::int from jsonb_array_elements(app_events()->'events') x where x->>'id' = :'e1') = 2, 'bilety klienta liczą się na wydarzeniu');
select cancel_booking(:'be');
select pg_temp.check(t_status(:'bm') = 'cancelled' and t_status(:'be') = 'cancelled', 'odwołanie biletu odwołuje też masaż z pakietu');

-- ---------- wybór wydarzeń ----------
set test.uid = :'OWNER';
select admin_save_promotion(jsonb_build_object('title', 'Tylko rodzaj', 'price', 80, 'eveningSeats', 1, 'eventMode', 'types', 'eventTypes', jsonb_build_array(:'t1'))) as ptype \gset
select admin_save_promotion(jsonb_build_object('title', 'Tylko wybrane', 'price', 100, 'eveningSeats', 3, 'eventMode', 'events', 'eventIds', jsonb_build_array(:'e2'))) as pone \gset
select admin_save_promotion(jsonb_build_object('title', 'Do jutra', 'price', 80, 'eveningSeats', 1, 'eventMode', 'any', 'validTo', (now() at time zone 'Europe/Warsaw')::date + 1)) as pshort \gset
set test.uid = :'A';
select pg_temp.expect_error(format('select book_promotion(p_promo => %L, p_event => %L)', :'ptype', :'e2'), 'nie obejmuje', 'wybrane rodzaje: inny rodzaj odrzucony');
select pg_temp.check(book_promotion(p_promo => :'ptype', p_event => :'e1') is not null, 'wybrane rodzaje: właściwy rodzaj przechodzi');
select pg_temp.expect_error(format('select book_promotion(p_promo => %L, p_event => %L)', :'pone', :'e1'), 'nie obejmuje', 'wybrane wydarzenia: inne odrzucone');
select pg_temp.check(t_item((book_promotion(p_promo => :'pone', p_event => :'e2')->>'bookingId')::uuid) = '3x33.33,1x0.01', 'sam bilet dla 3 osób: razem dokładnie 100 zł');
select pg_temp.expect_error(format('select book_promotion(p_promo => %L, p_event => %L)', :'pshort', :'e1'), 'nie obejmuje', 'wydarzenie po końcu promocji — odrzucone');

-- ---------- ten sam dzień, także z wieczorem w saunie ----------
set test.uid = :'OWNER';
select admin_save_promotion(:'base'::jsonb || jsonb_build_object('title', 'Ten sam dzień', 'eventMode', 'none', 'eveningMode', 'any', 'massageTiming', 'same_day', 'options', '[]'::jsonb, 'price', 199, 'eveningSeats', 2)) as psame \gset
set test.uid = :'A';
select ((now() at time zone 'Europe/Warsaw')::date + 8)::text as d8 \gset
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
insert into provider_shifts (provider_id, during) values (:'p1', tstzrange(pg_temp.at(:'d8'::date, '08:00'), pg_temp.at(:'d8'::date, '22:00'), '[)'));
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error(format('select book_promotion(p_promo => %L, p_resource => %L, p_provider => %L, p_start => %L, p_evening => %L)', :'psame', :'room1', :'p1', pg_temp.at(:'d7'::date, '12:00'), :'d8'), 'wybierz godzinę tego dnia', 'wieczór: masaż innego dnia odrzucony');
select pg_temp.check((book_promotion(p_promo => :'psame', p_resource => :'room1', p_provider => :'p1', p_start => pg_temp.at(:'d8'::date, '19:00'), p_evening => :'d8')->>'price')::numeric = 199, 'ten sam dzień: masaż w trakcie wieczoru przechodzi');

-- ---------- starsza aplikacja, kopia, stan ----------
set test.uid = :'OWNER';
select admin_save_promotion(jsonb_build_object('id', :'pr', 'title', 'Nowy tytuł', 'serviceId', :'svc', 'variantId', :'v1', 'eveningMode', 'none', 'price', 1));
select pg_temp.check(t_promo(:'pr')->>'eventMode' = 'any' and t_promo(:'pr')->>'massageTiming' = 'before' and jsonb_array_length(t_promo(:'pr')->'options') = 2 and (t_promo(:'pr')->>'price')::numeric = 250,
  'zapis ze starszej aplikacji nie kasuje nowych ustawień');
select admin_duplicate_promotion(:'pr') as pc \gset
select pg_temp.check((select x->>'eventMode' = 'any' and x->>'massageTiming' = 'before' and jsonb_array_length(x->'options') = 2 from jsonb_array_elements(admin_promotions()) x where x->>'id' = :'pc'), 'kopia ma te same ustawienia');
select admin_remove_event(:'e2');
select pg_temp.check((select x->>'state' from jsonb_array_elements(admin_promotions()) x where x->>'id' = :'pone') = 'expired', 'odwołane jedyne wydarzenie: promocja zakończona');
set test.uid = :'A';
select pg_temp.expect_error($q$select promotion_options('[]')$q$, 'permission denied', 'funkcja pomocnicza niedostępna z aplikacji');
reset role; reset test.uid;
