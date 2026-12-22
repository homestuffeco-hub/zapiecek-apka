-- Testy migracji 0083: promocja dla grupy większej niż limit miejsc na klienta, okno odwołania pilnowane także od strony
-- sauny w pakiecie, liczba dni z ręcznym limitem po zamknięciu dnia tygodnia. Do tego wynajem do 24:00 (bez zmian w bazie).
-- Bez 0083 padają punkty 3, 7 i 10; punkt 8 przechodzi od razu, bo ograniczał go tylko ekran.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Kot"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set OLA '00000000-0000-0000-0000-00000000c002'
select (now() at time zone 'Europe/Warsaw')::date::text as today \gset
select (:'today'::date + 2)::text as d2, (:'today'::date + 5)::text as d5, (:'today'::date + 6)::text as d6, (:'today'::date + 8)::text as d8 \gset
select id as p1 from providers where active order by sort, display_name limit 1 \gset
select id as room1 from resources where kind = 'massage_room' and active order by name limit 1 \gset
select s.id as svc from services s where s.category = 'masaz' and s.active and s.archived_at is null and provider_does_service(:'p1', s.id)
    and exists (select 1 from service_variants v where v.service_id = s.id and v.active and v.duration_minutes = 60) order by s.sort limit 1 \gset
select id as v1 from service_variants where service_id = :'svc' and active and duration_minutes = 60 limit 1 \gset
delete from availability_rules where provider_id = :'p1';
insert into provider_shifts (provider_id, during) select :'p1', tstzrange(pg_temp.at(d, '08:00'), pg_temp.at(d, '22:00'), '[)')
  from unnest(array[:'d2'::date, :'d5'::date, :'d6'::date, :'d8'::date]) d;
create function public.t_try(p_sql text) returns text language plpgsql as $f$ begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $f$;
create function public.t_item(p_booking uuid) returns text language sql security definer set search_path = public as
  $f$ select string_agg(coalesce(seats, 1) || 'x' || unit_price, ',' order by unit_price desc) from booking_items where booking_id = p_booking $f$;
create function public.t_status(p_booking uuid) returns text language sql security definer set search_path = public as $f$ select status::text from bookings where id = p_booking $f$;
create function public.t_mine(p_booking uuid) returns jsonb language sql as $f$ select x from jsonb_array_elements(app_my_bookings()) x where x->>'id' = p_booking::text $f$;
create function public.t_req(p_date date, p_time text) returns jsonb language sql as
  $f$ select submit_private_sauna(jsonb_build_object('packages', jsonb_build_array('dry'), 'people', 4, 'date', p_date::text, 'time', p_time, 'name', 'Jan', 'phone', '600100200')) $f$;
grant execute on function public.t_try(text), public.t_item(uuid), public.t_status(uuid), public.t_mine(uuid), public.t_req(date, text) to public;

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select app_events()->'types'->0->>'id' as typ \gset
select admin_save_event(jsonb_build_object('typeId', :'typ', 'title', 'Noc', 'start', pg_temp.at(:'d5'::date, '18:00'), 'end', pg_temp.at(:'d5'::date, '23:00'), 'capacity', 12, 'price', 50)) as e1 \gset
select admin_save_event(jsonb_build_object('typeId', :'typ', 'title', 'Mała', 'start', pg_temp.at(:'d6'::date, '18:00'), 'end', pg_temp.at(:'d6'::date, '23:00'), 'capacity', 4, 'price', 50)) as e2 \gset
select admin_save_massage_rules('{"eventMaxSeats": 3}') is not null as x \gset
select admin_save_promotion(jsonb_build_object('title', 'Grupa na wydarzenie', 'price', 200, 'eveningSeats', 5, 'eventMode', 'any')) as pev \gset
select admin_save_promotion(jsonb_build_object('title', 'Grupa na wieczór', 'price', 300, 'eveningSeats', 6, 'eveningMode', 'any')) as pwe \gset
select admin_save_promotion(jsonb_build_object('title', 'Warianty', 'eventMode', 'any', 'options', '[{"label": "Para", "people": 2, "price": 90}, {"label": "Paczka", "people": 4, "price": 160}]'::jsonb)) as pop \gset
select jsonb_build_object('title', 'Masaż i sauna', 'serviceId', :'svc', 'variantId', :'v1', 'price', 250, 'eveningSeats', 2) as base \gset
select admin_save_promotion(:'base'::jsonb || jsonb_build_object('title', 'Masaż i wieczór', 'eveningMode', 'any')) as pmw \gset
select admin_save_promotion(:'base'::jsonb || jsonb_build_object('title', 'Masaż i wydarzenie', 'eventMode', 'any', 'eveningSeats', 5)) as pme \gset
select admin_save_promotion(:'base'::jsonb || jsonb_build_object('title', 'Masaż przed wieczorem', 'eveningMode', 'any', 'massageTiming', 'before')) as pbf \gset

-- ===== Pkt 3: liczba osób z promocji przechodzi mimo mniejszego limitu miejsc na klienta
set test.uid = :'ALA';
select pg_temp.expect_error(format('select book_session(%L, 4)', :'e1'), 'od 1 do 3 osób', 'zwykłe bilety: limit 3 na klienta dalej działa');
select pg_temp.check(t_try(format('select book_promotion(p_promo => %L, p_event => %L)', :'pev', :'e1')) = 'ok', 'promocja dla 5 osób na wydarzenie przechodzi przy limicie 3');
select pg_temp.check((select (x->>'mine')::int from jsonb_array_elements(app_events()->'events') x where x->>'id' = :'e1') = 5, 'klientka ma 5 biletów z promocji');
select pg_temp.check(t_try(format('select book_promotion(p_promo => %L, p_event => %L)', :'pev', :'e1')) like '%najwyżej 5 miejsc (masz już 5)%', 'druga taka promocja na ten sam termin odrzucona (jedna osoba nie wykupi sali)');
select pg_temp.check(t_try(format('select book_session(%L, 1)', :'e1')) like '%najwyżej 3 miejsc%', 'dokupienie zwykłego biletu ponad limit odrzucone');
select pg_temp.expect_error(format('select book_promotion(p_promo => %L, p_event => %L)', :'pev', :'e2'), 'Wolnych miejsc jest mniej', 'promocja dla 5 osób nie przekroczy miejsc na wydarzeniu');
select pg_temp.check(t_try(format('select book_promotion(p_promo => %L, p_evening => %L)', :'pwe', :'d8')) = 'ok', 'promocja dla 6 osób na wieczór przechodzi przy limicie 3');
select pg_temp.expect_error(format('select book_promotion(p_promo => %L, p_evening => %L)', :'pwe', :'today'::date - 1), 'Ten wieczór już minął', 'wieczór z przeszłości dalej odrzucony');
select pg_temp.expect_error(format('select book_promotion(p_promo => %L, p_evening => %L)', :'pwe', :'today'::date + 200), 'pół roku', 'wieczór za ponad pół roku dalej odrzucony');
-- wieczór, którego nikt jeszcze nie rezerwował (nie ma go w tabeli): godzina masażu i tak jest pilnowana
select pg_temp.expect_error(format('select book_promotion(p_promo => %L, p_resource => %L, p_provider => %L, p_start => %L, p_evening => %L)', :'pbf', :'room1', :'p1', pg_temp.at(:'d6'::date, '18:00'), :'d6'), 'przed 17:00', 'masaż „przed wieczorem” o 18:00 odrzucony także przy pierwszej rezerwacji wieczoru');
set test.uid = :'OLA';
select pg_temp.check(t_try(format('select book_promotion(p_promo => %L, p_event => %L, p_option => 1, p_price => 160)', :'pop', :'e2')) = 'ok', 'wariant dla 4 osób przechodzi przy limicie 3');
select pg_temp.check(t_try(format('select book_promotion(p_promo => %L, p_resource => %L, p_provider => %L, p_start => %L, p_event => %L)', :'pme', :'room1', :'p1', pg_temp.at(:'d5'::date, '12:00'), :'e1')) = 'ok', 'pakiet masaż + 5 biletów przechodzi przy limicie 3');
select pg_temp.expect_error(format('select session_book(%L, 9, auth.uid(), null, null, ''app'', false, 50)', :'e1'), 'permission denied', 'funkcja z własnym limitem niedostępna z aplikacji');
set test.uid = :'OWNER';
select admin_save_massage_rules('{"eventMaxSeats": 20}') is not null as x \gset
set test.uid = :'OLA';
select pg_temp.check(t_try(format('select book_session(%L, 1)', :'e1')) = 'ok', 'przy limicie 20 promocja nie zmniejsza limitu klienta');

-- ===== Pkt 7: okno bezpłatnego odwołania w pakiecie liczy się od masażu, z której strony by nie odwoływać
set test.uid = :'ALA';
-- masaż pojutrze, wieczór za 8 dni
select book_promotion(p_promo => :'pmw', p_resource => :'room1', p_provider => :'p1', p_start => pg_temp.at(:'d2'::date, '12:00'), p_evening => :'d8') as r \gset
select :'r'::jsonb->>'bookingId' as bm, :'r'::jsonb->>'eveningBookingId' as be \gset
-- masaż za 8 dni, wieczór pojutrze
select book_promotion(p_promo => :'pmw', p_resource => :'room1', p_provider => :'p1', p_start => pg_temp.at(:'d8'::date, '12:00'), p_evening => :'d2') as r \gset
select :'r'::jsonb->>'bookingId' as fm, :'r'::jsonb->>'eveningBookingId' as fe \gset
select pg_temp.check((t_mine(:'be')->>'packageMassageStart')::timestamptz = pg_temp.at(:'d2'::date, '12:00'), 'aplikacja zna początek masażu przy rezerwacji sauny z pakietu');
select pg_temp.check(t_mine(:'bm') ? 'packageMassageStart' and t_mine(:'bm')->>'packageMassageStart' is null, 'przy samym masażu początek masażu z drugiej części jest pusty');
set test.uid = :'OWNER';
select admin_save_massage_rules('{"cancelHours": 72, "cancelEnforce": true}') is not null as x \gset
set test.uid = :'ALA';
select pg_temp.expect_error(format('select cancel_booking(%L)', :'be'), 'do 72 h przed masażem', 'odwołanie sauny z pakietu nie omija okna masażu');
select pg_temp.check(t_status(:'be') = 'confirmed' and t_status(:'bm') = 'confirmed', 'obie części pakietu zostają');
select pg_temp.expect_error(format('select cancel_booking(%L)', :'bm'), 'do 72 h przed wizytą', 'odwołanie masażu z pakietu: okno jak dotąd');
select pg_temp.check(t_try(format('select cancel_booking(%L)', :'fe')) = 'ok', 'masaż za 8 dni: saunę z pakietu wolno odwołać');
select pg_temp.check(t_status(:'fe') = 'cancelled' and t_status(:'fm') = 'cancelled', 'razem z sauną odwołany jest masaż');
-- sam wieczór z promocji (bez masażu) nie ma okna
select book_promotion(p_promo => :'pwe', p_evening => :'d2')->>'bookingId' as solo \gset
select pg_temp.check(t_mine(:'solo')->>'packageMassageStart' is null and t_try(format('select cancel_booking(%L)', :'solo')) = 'ok', 'promocja bez masażu: odwołanie jak dotąd');
set test.uid = :'OWNER';
select admin_save_massage_rules('{"cancelEnforce": false}') is not null as x \gset
set test.uid = :'ALA';
select pg_temp.check(t_try(format('select cancel_booking(%L)', :'be')) = 'ok' and t_status(:'bm') = 'cancelled', 'bez pilnowania klientka odwołuje pakiet od strony sauny');
select book_promotion(p_promo => :'pmw', p_resource => :'room1', p_provider => :'p1', p_start => pg_temp.at(:'d2'::date, '12:00'), p_evening => :'d8') as r \gset
select :'r'::jsonb->>'bookingId' as om, :'r'::jsonb->>'eveningBookingId' as oe \gset
set test.uid = :'OWNER';
select admin_save_massage_rules('{"cancelEnforce": true}') is not null as x \gset
select pg_temp.check(t_try(format('select cancel_booking(%L)', :'oe')) = 'ok' and t_status(:'om') = 'cancelled', 'właściciel odwołuje pakiet mimo okna');
set test.uid = :'ALA';
select pg_temp.expect_error(format('select booking_massage_start(%L)', :'oe'), 'permission denied', 'funkcja pomocnicza niedostępna z aplikacji');

-- ===== Pkt 10: zamknięty dzień tygodnia, a dni z ręcznym limitem zostają otwarte — właściciel dostaje ich liczbę
set test.uid = :'OWNER';
select (pg_temp.next_dow(3) + 14)::text as wed \gset
select admin_set_sauna_evening(:'wed', true, 30) is not null as x \gset
select admin_set_sauna_hours(:'wed'::date + 7, '12:00', '20:00') is not null as x \gset
select admin_set_sauna_evening(:'wed'::date + 14, false) is not null as x \gset
select admin_add_guest(null, :'wed'::date + 21, 2, 'Jan Telefon', '600100200') is not null as x \gset
select admin_set_sauna_evening(:'wed'::date + 1, true, 30) is not null as x \gset
select pg_temp.check((admin_save_sauna_settings('{"capacity": 25}')->>'keptByHand')::int = 0, 'zapis samego limitu: żaden dzień nie zostaje po zamknięciu');
select admin_save_sauna_settings('{"hours": {"0": ["17:00", "23:00"], "1": ["17:00", "23:00"], "2": ["17:00", "23:00"], "4": ["17:00", "23:00"], "5": ["17:00", "23:00"], "6": ["17:00", "23:00"]}}') as w1 \gset
select pg_temp.check((:'w1'::jsonb->>'keptByHand')::int = 1, 'zamknięta środa: 1 dzień z ręcznym limitem zostaje otwarty (własne godziny, dzień zamknięty i czwartek się nie liczą)');
select pg_temp.check((:'w1'::jsonb->>'keptWithGuests')::int >= 1, 'dni z gośćmi liczone osobno jak dotąd');
select pg_temp.check(pg_temp.ev(:'wed')->>'status' = 'open' and pg_temp.ev(:'wed')->>'capacity' = '30', 'dzień z ręcznym limitem dalej otwarty, limit 30');
select pg_temp.check(pg_temp.ev(:'wed'::date + 28)->>'status' = 'closed', 'zwykła środa zamknięta');
select admin_set_sauna_evening(:'wed'::date + 28, true) is not null as x \gset
select admin_save_sauna_settings('{"hours": {"0": ["17:00", "23:00"], "1": ["17:00", "23:00"], "2": ["17:00", "23:00"], "4": ["17:00", "23:00"], "5": ["17:00", "23:00"], "6": ["17:00", "23:00"]}}') as w2 \gset
select pg_temp.check((:'w2'::jsonb->>'keptByHand')::int = 0 and pg_temp.ev(:'wed'::date + 28)->>'status' = 'open', 'środa otwarta celowo po zamknięciu tygodnia: zostaje otwarta i nie jest liczona');

-- ===== Pkt 8: wynajem do 24:00 (baza przyjmuje, ograniczał ekran)
select admin_save_sauna_settings('{"hours": {"0": ["10:00", "24:00"], "1": ["10:00", "24:00"], "2": ["10:00", "24:00"], "3": ["10:00", "24:00"], "4": ["10:00", "24:00"], "5": ["10:00", "24:00"], "6": ["10:00", "24:00"]}}') is not null as x \gset
select admin_save_rental_settings('{"openTo": "24:00", "hoursByDay": {"6": ["12:00", "24:00"], "7": null}}') as rs \gset
select pg_temp.check(:'rs'::jsonb->>'openTo' = '24:00' and :'rs'::jsonb->'hoursByDay'->'6' = '["12:00", "24:00"]' and app_rental()->>'openTo' = '24:00', 'wynajem do 24:00 zapisany, także dla dnia tygodnia');
select (pg_temp.next_dow(6) + 35)::text as sat \gset
reset role; reset test.uid; set role anon;
select pg_temp.check(t_try(format('select t_req(%L::date, ''21:00'')', :'sat')) = 'ok', 'prośba 21:00–24:00 przechodzi');
select pg_temp.expect_error(format('select t_req(%L::date, ''22:00'')', :'sat'), 'najpóźniej o 21:00', 'prośba kończąca się po północy odrzucona');
reset role;
