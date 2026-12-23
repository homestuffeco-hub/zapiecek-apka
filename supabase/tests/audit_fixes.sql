-- Testy migracji 0049 (poprawki po audycie zadań 1–4) i 0050 (uwagi Pawła o powiadomieniach).
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Zielińska"}'),
  ('00000000-0000-0000-0000-00000000d001', 'masazysta1@example.com', now(), '{"full_name": "Masażysta Jeden"}'),
  ('00000000-0000-0000-0000-00000000d002', 'masazysta2@example.com', now(), '{"full_name": "Masażysta Dwa"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
\set T1 '00000000-0000-0000-0000-00000000d001'
\set T2 '00000000-0000-0000-0000-00000000d002'
select ((now() at time zone 'Europe/Warsaw')::date)::text as today \gset
select (:'today'::date - 2)::text as past2 \gset
select (:'today'::date + 3)::text as d \gset
select (:'today'::date + 5)::text as e1 \gset
select (:'today'::date + 6)::text as e2 \gset
select (:'today'::date + 7)::text as e3 \gset
select (:'today'::date + 8)::text as e4 \gset
select (:'today'::date + 30)::text as plus30 \gset
select s.id as svc from services s where s.category = 'masaz' and s.active and s.archived_at is null
    and (select count(*) from service_variants v where v.service_id = s.id and v.active) >= 2
    and (select count(*) from providers p where p.active and provider_does_service(p.id, s.id)) >= 2
  order by s.sort limit 1 \gset
select id as p1 from providers where active and provider_does_service(id, :'svc') order by sort, display_name limit 1 \gset
select id as p2 from providers where active and provider_does_service(id, :'svc') and id <> :'p1' order by sort, display_name limit 1 \gset
select id as room1 from resources where kind = 'massage_room' and active order by name limit 1 \gset
select id as v1 from service_variants where service_id = :'svc' and active order by duration_minutes limit 1 \gset
select id as v2 from service_variants where service_id = :'svc' and active order by duration_minutes desc limit 1 \gset
update providers set profile_id = :'T1' where id = :'p1';
update providers set profile_id = :'T2' where id = :'p2';
insert into provider_shifts (provider_id, during)
  select p, tstzrange(pg_temp.at(x, '08:00'), pg_temp.at(x, '21:00'), '[)')
  from unnest(array[:'p1'::uuid, :'p2'::uuid]) p, unnest(array[:'d'::date, :'e1'::date]) x;

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_save_sauna_settings('{"price": 60}') is not null as x \gset
select admin_save_promotion(jsonb_build_object('title', 'Pakiet', 'serviceId', :'svc', 'variantId', :'v1', 'eveningMode', 'any', 'eveningSeats', 2,
  'price', 199, 'validFrom', :'today', 'validTo', :'plus30', 'maxUses', 2, 'photos', jsonb_build_array('site/promocje/a.jpg'))) as pak \gset
select admin_save_promotion(jsonb_build_object('title', 'Trójka', 'eveningMode', 'any', 'eveningSeats', 3, 'price', 100)) as tri \gset
select pg_temp.check((select x->'photos' from jsonb_array_elements(admin_promotions()) x where x->>'id' = :'pak') = '["site/promocje/a.jpg"]', 'zdjęcia promocji zapisują się razem z nią');
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "Nie zapisuj", "eveningMode": "any", "price": 10, "photos": ["http://zly"]}')$q$, 'Nieprawidłowe zdjęcie', 'złe zdjęcie odrzuca całość');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(admin_promotions()) x where x->>'title' = 'Nie zapisuj'), 'po błędzie zdjęć nie zostaje promocja-sierota');
select pg_temp.expect_error($q$select admin_save_promotion('{"title": "X", "eveningMode": "any", "price": 10, "validTo": "2026-02-31"}')$q$, 'Nie ma takiej daty', 'nieistniejąca data: zrozumiały komunikat');

-- ---------- pakiet: odwołanie jednej części odwołuje drugą ----------
set test.uid = :'A';
select book_promotion(:'pak', :'room1', :'p1', pg_temp.at(:'d'::date, '10:00'), :'e1'::date, 'Babcia Zosia') as r \gset
select (:'r'::jsonb->>'bookingId') as m1, (:'r'::jsonb->>'eveningBookingId') as ev1 \gset
select pg_temp.check(booking_package_info(:'m1')->>'promotion' = 'Pakiet' and booking_package_info(:'ev1') is not null, 'okienko odwołania wie o drugiej części pakietu');
select pg_temp.check((select (x->>'package')::boolean and x->>'promotion' = 'Pakiet' from jsonb_array_elements(app_my_bookings()) x where x->>'id' = :'ev1'), 'Moje wizyty: wieczór oznaczony jako część pakietu');
select pg_temp.expect_error(format($q$insert into voucher_redemptions (voucher_id) values (%L)$q$, :'m1'), 'permission denied', 'klient nie pisze wprost do realizacji bonów');
set test.uid = :'B';
select pg_temp.check(booking_package_info(:'m1') is null, 'cudzej rezerwacji nie widać');
set test.uid = :'A';
select cancel_booking(:'ev1');
\c - postgres
\ir _helpers.sql
select pg_temp.check((select bool_and(status = 'cancelled') from bookings where id in (:'m1', :'ev1')), 'odwołany wieczór odwołuje też masaż z pakietu');
select pg_temp.check((select not bool_or(active) from resource_reservations where booking_id = :'m1'), 'gabinet i masażysta są znowu wolni');
select pg_temp.check((promotion_json(p)->>'used')::int = 0, 'limit użyć wraca') from promotions p where id = :'pak';
select pg_temp.check((select bool_and(booked_for_name = 'Babcia Zosia') from bookings where id in (:'m1', :'ev1')), 'imię gościa jest na obu częściach');
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'A';
select book_promotion(:'pak', :'room1', :'p1', pg_temp.at(:'d'::date, '10:00'), :'e1'::date) as r \gset
select (:'r'::jsonb->>'bookingId') as m2, (:'r'::jsonb->>'eveningBookingId') as ev2 \gset
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
-- wieczór „już trwa”: klient nie wykręci się z masażu z darmową sauną
update sessions set starts_at = now() - interval '1 hour', ends_at = now() + interval '4 hours' where id = (select session_id from booking_items where booking_id = :'ev2');
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error(format('select cancel_booking(%L)', :'m2'), 'Część tego pakietu już się odbyła', 'po wejściu na saunę klient nie odwoła samego masażu');
set test.uid = :'OWNER';
select cancel_booking(:'m2');
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check((select status from bookings where id = :'ev2') = 'confirmed' and booking_price(:'ev2') = 120, 'właściciel odwołał masaż w trakcie wieczoru: sauna zostaje, w zwykłej cenie 2 × 60 zł');

-- ---------- bon na usługę nie opłaca pakietu, dokładna cena dla grupy ----------
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'A';
select book_promotion(:'pak', :'room1', :'p1', pg_temp.at(:'d'::date, '12:00'), :'e2'::date) as r \gset
select (:'r'::jsonb->>'bookingId') as m3, (:'r'::jsonb->>'eveningBookingId') as ev3 \gset
select (book_promotion(:'tri', null, null, null, :'e3'::date)->>'bookingId') as t3 \gset
select pg_temp.check((select (x->>'due')::numeric from jsonb_array_elements(app_my_bookings()) x where x->>'id' = :'t3') = 100, 'promocja 100 zł na 3 osoby: do zapłaty dokładnie 100 zł');
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check(session_taken((select session_id from booking_items where booking_id = :'t3' and session_id is not null)) = 3, 'wyrównanie grosza nie zajmuje miejsca');
insert into vouchers (location_id, kind, title, value, people, code, status, source, paid_with, paid_at, valid_until, holder_id, service_id, variant_id)
  values (current_location(), 'service', 'Masaż', 170, 1, 'ZAP-TEST-TEST', 'active', 'admin', 'cash', now(), :'plus30', :'A', :'svc', :'v1') returning id as vs \gset
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'m3', :'vs'), 'pakiet promocyjny', 'bon na masaż nie opłaca masażu z sauną');

-- ---------- zmiana rezerwacji z promocji, przypomnienia, masażyści ----------
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
insert into push_messages (user_id, kind, title, body, dedupe_key) values (:'A', 'reminder', 'stare', 'stare', 'r24:' || :'m3'), (:'A', 'reminder', 'stare', 'stare', 'r24:' || :'ev3');
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_move_evening_booking(:'ev3', :'e4'::date);
select admin_edit_booking(:'m3', jsonb_build_object('start', pg_temp.at(:'d'::date, '14:00'), 'providerId', :'p2'));
select admin_edit_massage(:'m3', jsonb_build_object('serviceId', :'svc', 'variantId', :'v2'));
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check(booking_price(:'ev3') = 0, 'przeniesiony wieczór z pakietu zostaje w cenie pakietu');
select pg_temp.check(booking_price(:'m3') = 199, 'zmieniony masaż z promocji zostaje w cenie pakietu');
select pg_temp.check(not exists (select 1 from push_messages where dedupe_key in ('r24:' || :'m3', 'r24:' || :'ev3')), 'po zmianie terminu przypomnienie przyjdzie jeszcze raz');
select pg_temp.check(exists (select 1 from push_messages where user_id = :'T1' and title = 'Wizyta przeszła do innej osoby'), 'dotychczasowy masażysta wie, że nie ma już wizyty');
select pg_temp.check(exists (select 1 from push_messages where user_id = :'T2' and title like 'Nowa wizyta%' and dedupe_key like 'staffch:%'), 'nowy masażysta wie, że ma wizytę');
select pg_temp.check(exists (select 1 from push_messages where user_id = :'A' and body like '%termin, masażystę%'), 'klientka wie, co się zmieniło');

-- ---------- oferta zmienia się pod promocją ----------
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_save_service(jsonb_build_object('name', 'Masaż testowy', 'variants', '[{"minutes": 30, "price": 100}, {"minutes": 60, "price": 180}]'::jsonb)) as sx \gset
reset role; reset test.uid;
\c - postgres
select id as vx30 from service_variants where service_id = :'sx' and duration_minutes = 30 \gset
select id as vx60 from service_variants where service_id = :'sx' and duration_minutes = 60 \gset
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_save_promotion(jsonb_build_object('title', 'Na godzinę', 'serviceId', :'sx', 'variantId', :'vx60', 'price', 150)) as psx \gset
select pg_temp.check(admin_save_service(jsonb_build_object('id', :'sx', 'name', 'Masaż testowy', 'variants', jsonb_build_array(jsonb_build_object('id', :'vx30', 'minutes', 30, 'price', 100)))) = :'sx',
  'usunięcie czasu masażu używanego w promocji nie kończy się błędem bazy');
select pg_temp.check((select x->>'state' from jsonb_array_elements(admin_promotions()) x where x->>'id' = :'psx') = 'unavailable', 'taka promocja ma stan „masaż niedostępny”');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_promotions()) x where x->>'id' = :'psx'), 'i klient jej nie widzi');
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
insert into promotions (location_id, title, evening_mode, evening_dates, price) values (current_location(), 'Stare wieczory', 'dates', array[:'past2'::date], 50) returning id as pold \gset
select pg_temp.check(promotion_json(p)->>'state' = 'expired', 'wszystkie wybrane wieczory minęły: zakończona') from promotions p where id = :'pold';

-- ---------- wydarzenia i zdjęcia ----------
insert into services (location_id, name, category, model, duration_minutes, active, archived_at) values (current_location(), 'Stary rodzaj', 'wydarzenie', 'event', 120, false, now()) returning id as told \gset
insert into sessions (service_id, resource_id, title, starts_at, ends_at, capacity, kind)
  select :'told', zone_id, 'Dawna noc', now() - interval '3 days', now() - interval '2 days 20 hours', 10, 'event' from sauna_config() returning id as eold \gset
insert into storage.objects (bucket_id, name, created_at) values
  ('media', 'site/promocje/a.jpg', now() - interval '3 days'), ('media', 'site/promocje/sierota.jpg', now() - interval '3 days'),
  ('media', 'site/wydarzenia/nowe.jpg', now()), ('media', 'site/home/panel.jpg', now() - interval '3 days');
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.check(admin_save_event(jsonb_build_object('id', :'eold', 'typeId', :'told', 'title', 'Dawna noc — relacja', 'description', 'Było pięknie',
  'start', now(), 'end', now() + interval '1 hour', 'capacity', 1, 'photos', jsonb_build_array('site/wydarzenia/x.jpg'))) = :'eold', 'minione wydarzenie z rodzajem w archiwum da się poprawić');
select pg_temp.expect_error(format('select admin_duplicate_event(%L)', :'eold'), 'w archiwum', 'powielenie z rodzajem w archiwum: jasny komunikat');
select pg_temp.check(admin_unused_photos() = '["site/promocje/sierota.jpg"]', 'do skasowania: tylko stare, nieużywane zdjęcie z folderów wydarzeń i promocji');
set test.uid = :'A';
select pg_temp.expect_error('select admin_unused_photos()', 'Tylko właściciel', 'klient nie widzi listy plików');
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check(title = 'Dawna noc — relacja' and capacity = 10 and photos = array['site/wydarzenia/x.jpg'] and starts_at < now() - interval '2 days', 'minione: zmienia nazwę i zdjęcia, nie termin ani limit') from sessions where id = :'eold';

-- ---------- dukaty: granice techniczne ----------
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.expect_error($q$select admin_save_loyalty_settings('{"validMonths": 2000000000}')$q$, 'Ważność dukatów', 'ważność, która zepsułaby rozliczanie, odrzucona');
select pg_temp.expect_error($q$select admin_save_loyalty_settings('{"rewardValue": 50000}')$q$, 'Wartość nagrody', 'nagroda ponad limit bonu odrzucona');
select pg_temp.check(admin_save_loyalty_settings('{"validMonths": 1200, "rewardValidMonths": 120, "rewardValue": 10000, "stampsVisits": 2, "valuePer100": 100}') is not null, 'duże, ale możliwe wartości przechodzą');
select pg_temp.check(therapist_save_loyalty(jsonb_build_object('id', :'p1', 'rewardTitle', repeat('N', 60), 'stampsVisits', 2, 'rewardValidMonths', 120)) is not null, 'masażysta: nazwa nagrody 60 znaków');
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
insert into loyalty_stamps (location_id, client_id, provider_id) select current_location(), :'B', :'p1' from generate_series(1, 2);
select pg_temp.check(loyalty_check_card(:'B', :'p1') = 1, 'komplet pieczątek z długą nazwą i długą ważnością daje nagrodę (wcześniej błąd)');

-- ---------- dni masażu w promocji (0051) ----------
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_save_promotion(jsonb_build_object('title', 'Dni Pawła', 'serviceId', :'svc', 'variantId', :'v1', 'price', 99, 'massageDates', jsonb_build_array(:'e1'))) as pday \gset
select admin_save_promotion(jsonb_build_object('title', 'Krótka', 'serviceId', :'svc', 'variantId', :'v1', 'price', 99, 'validTo', :'d')) as pshort \gset
select pg_temp.check((select x->'massageDates' from jsonb_array_elements(admin_promotions()) x where x->>'id' = :'pday') = jsonb_build_array(:'e1'), 'dni masażu zapisane');
select admin_save_promotion(jsonb_build_object('id', :'pday', 'title', 'Dni Pawła', 'serviceId', :'svc', 'variantId', :'v1', 'price', 99)) as x \gset
select pg_temp.check((select x->'massageDates' from jsonb_array_elements(admin_promotions()) x where x->>'id' = :'pday') = jsonb_build_array(:'e1'), 'starsza aplikacja (bez klucza) nie kasuje dni');
set test.uid = :'B';
select pg_temp.expect_error(format('select book_promotion(%L, %L, %L, %L::timestamptz)', :'pday', :'room1', :'p1', pg_temp.at(:'d'::date, '17:00')), 'nie ma masażu w tym dniu', 'dzień niewyznaczony przez właściciela — odrzucony');
select pg_temp.expect_error(format('select book_promotion(%L, %L, %L, %L::timestamptz)', :'pshort', :'room1', :'p1', pg_temp.at(:'e1'::date, '17:00')), 'nie ma masażu w tym dniu', 'masaż po końcu promocji — odrzucony');
select pg_temp.check(book_promotion(:'pday', :'room1', :'p1', pg_temp.at(:'e1'::date, '17:00')) is not null, 'wyznaczony dzień przechodzi');
select cancel_booking((x->>'id')::uuid) from jsonb_array_elements(app_my_bookings()) x where x->>'promotion' = 'Dni Pawła';
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql

-- ---------- powiadomienia: usuwanie ----------
insert into push_campaigns (location_id, topic, title, body, status, automation, scheduled_for) values
  (current_location(), 'last_minute', 'Wysłana', 'x', 'sent', 'last_minute', now()) returning id as c1 \gset
insert into push_campaigns (location_id, topic, title, body, status, scheduled_for) values (current_location(), 'events', 'Druga', 'x', 'cancelled', now());
insert into push_campaigns (location_id, topic, title, body, status, scheduled_for) values (current_location(), 'events', 'Zaplanowana', 'x', 'scheduled', now() + interval '1 day') returning id as c3 \gset
delete from push_messages where user_id in (:'A', :'B');
insert into push_messages (user_id, campaign_id, kind, title, body, status) values (:'A', :'c1', 'campaign', 'Pierwsza', 'x', 'inbox') returning id as im1 \gset
insert into push_messages (user_id, kind, title, body, status) values (:'A', 'info', 'Druga', 'x', 'inbox');
insert into push_messages (user_id, kind, title, body, status) values (:'B', 'info', 'Oli', 'x', 'inbox') returning id as ib \gset
\c - tester
\ir _helpers.sql
set role anon;
select pg_temp.expect_error('select delete_my_message()', 'permission denied', 'niezalogowany nic nie usuwa');
reset role;
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error('select admin_delete_push()', 'Tylko właściciel', 'klient nie czyści historii właściciela');
select pg_temp.check(delete_my_message(:'ib') = 0, 'cudzej wiadomości nie da się usunąć');
select pg_temp.check(delete_my_message(:'im1') = 1, 'klientka usuwa jedną wiadomość');
select pg_temp.check(jsonb_array_length(app_my_inbox()->'items') = 1 and (app_my_inbox()->>'unread')::int = 1, 'znika z listy i z licznika');
select delete_my_message() as x \gset
select pg_temp.check(jsonb_array_length(app_my_inbox()->'items') = 0 and (app_my_inbox()->>'unread')::int = 0, 'usunięte wszystkie');
set test.uid = :'B';
select pg_temp.check(jsonb_array_length(app_my_inbox()->'items') = 1, 'skrzynka drugiej osoby bez zmian');
set test.uid = :'OWNER';
select pg_temp.expect_error(format('select admin_delete_push(%L)', :'c3'), 'najpierw ją odwołaj', 'zaplanowanej nie usuwa się z historii');
select admin_delete_push(:'c1') as x \gset
select pg_temp.check(:x = 1 and not exists (select 1 from jsonb_array_elements(admin_push_campaigns()) x where x->>'id' = :'c1'), 'właściciel usuwa jedną');
select admin_delete_push() as x \gset
select pg_temp.check(jsonb_array_length(admin_push_campaigns()) = 1 and admin_push_campaigns()->0->>'title' = 'Zaplanowana', 'wyczyszczona historia, zaplanowana zostaje');
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check(exists (select 1 from push_campaigns where id = :'c1' and automation = 'last_minute'), 'wpis zostaje w bazie: automat nie wyśle tej samej wiadomości drugi raz');

-- ---------- powiadomienia: Paweł i masażyści osobno ----------
delete from push_messages;
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.check((admin_push_overview()->'automations'->'staff_therapist'->>'enabled')::boolean, 'przełącznik masażystów domyślnie włączony');
select admin_set_push_automation('staff_massage', false);
set test.uid = :'B';
select book_appointment(:'svc', :'room1', :'p1', pg_temp.at(:'e1'::date, '09:00'), '{}', null, :'v1') as b1 \gset
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check((select count(*) from push_messages where user_id = :'T1') = 1 and not exists (select 1 from push_messages where user_id = :'OWNER'), 'właściciel wyłączył swoje: masażysta dalej dostaje');
select pg_temp.check(not exists (select 1 from push_messages where user_id = :'T2'), 'drugi masażysta nie dostaje cudzej wizyty');
delete from push_messages;
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_set_push_automation('staff_massage', true);
select admin_set_push_automation('staff_therapist', false);
set test.uid = :'B';
select book_appointment(:'svc', :'room1', :'p1', pg_temp.at(:'e1'::date, '12:00'), '{}', null, :'v1') as b2 \gset
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check((select count(*) from push_messages where user_id = :'OWNER') = 1 and not exists (select 1 from push_messages where user_id = :'T1'), 'wyłączeni masażyści: wszystko dostaje tylko właściciel');
select pg_temp.check(not has_function_privilege('authenticated', 'booking_package_sibling(uuid)', 'execute') and not has_function_privilege('authenticated', 'staff_change_notice(uuid,uuid,text,text)', 'execute')
  and not has_function_privilege('authenticated', 'reset_booking_reminders(uuid)', 'execute') and not has_function_privilege('anon', 'admin_delete_push(uuid)', 'execute')
  and not has_function_privilege('anon', 'cancel_booking(uuid, boolean)', 'execute') and not has_function_privilege('authenticated', 'loyalty_check_card(uuid,uuid)', 'execute'), 'funkcje wewnętrzne nie wystają');
