-- Testy migracji 0060: teksty i włączniki wiadomości o wynajmie, wybór przy jednej sprawie, zmiana potwierdzonego wynajmu.
\ir _helpers.sql
-- sauna czynna całą dobę: godziny pracy ograniczają wynajem klienta (0075), sprawdza je sauna_hours.sql
update availability_rules set start_time = '00:00', end_time = '24:00' where resource_id = (select zone_id from sauna_config());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
select ((now() at time zone 'Europe/Warsaw')::date + 6)::text as d \gset
create function public.t_ask(p_day date) returns text language sql as
  $f$ select submit_private_sauna(jsonb_build_object('packages', jsonb_build_array('dry'), 'people', 4, 'date', p_day, 'time', '12:00', 'name', 'Alicja', 'phone', '600100200'))->>'id' $f$;
create function public.t_msgs(p_id text) returns table (id bigint, title text, body text) language sql security definer as
  $f$ select m.id, m.title, m.body from push_messages m where m.dedupe_key ~ ('^rent(ok|chg|no|off):' || p_id || ':') order by m.id $f$;
create function public.t_q(p_id text) returns jsonb language sql security definer as $f$
  select to_jsonb(q) || jsonb_build_object('from', to_char(lower(q.wanted) at time zone 'Europe/Warsaw', 'YYYY-MM-DD HH24:MI'), 'to', to_char(upper(q.wanted) at time zone 'Europe/Warsaw', 'HH24:MI'),
    'blocked', (select count(*) from resource_reservations rr where rr.booking_id = q.booking_id and rr.active and rr.during = q.wanted),
    'stale', (select count(*) from resource_reservations rr where rr.booking_id = q.booking_id and rr.during <> q.wanted),
    'unit', (select unit_price from booking_items where booking_id = q.booking_id), 'bnotes', b.notes, 'bname', b.booked_for_name)
  from venue_inquiries q left join bookings b on b.id = q.booking_id where q.id = p_id::uuid $f$;
grant execute on function public.t_ask(date), public.t_msgs(text), public.t_q(text) to public;

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'A';
select t_ask(:'d'::date) as r1 \gset
select t_ask(:'d'::date + 1) as r2 \gset
select t_ask(:'d'::date + 2) as r3 \gset
select t_ask(:'d'::date + 3) as r4 \gset

-- teksty
set test.uid = :'OWNER';
select pg_temp.check(admin_rental_messages()->'messages' = admin_rental_messages()->'defaults' and admin_rental_messages()->'messages'->'accepted'->>'on' = 'true', 'na start teksty domyślne, włączone');
select pg_temp.check(admin_save_rental_messages('{"accepted": {"title": "Mamy to!", "text": "Widzimy się {termin}. {co}, {osoby}, {cena}."}}')->'messages'->'accepted'->>'title' = 'Mamy to!', 'własny tekst zapisany');
select pg_temp.check(admin_rental_messages()->'messages'->'rejected' = admin_rental_messages()->'defaults'->'rejected' and admin_rental_messages()->'messages'->'accepted'->>'on' = 'true', 'reszta bez zmian');
select pg_temp.expect_error('select admin_save_rental_messages(''{"accepted": {"title": "x"}}'')', 'od 3 do 80', 'za krótki tytuł');
select pg_temp.expect_error(format('select admin_save_rental_messages(%L)', jsonb_build_object('accepted', jsonb_build_object('text', repeat('a', 401)))), 'od 3 do 400', 'za długa treść');
select pg_temp.expect_error('select admin_save_rental_messages(''{"cos": {"on": true}}'')', 'Nieznana wiadomość', 'nieznana wiadomość');
select pg_temp.expect_error('select admin_save_rental_messages(''{"accepted": {"on": "tak"}}'')', 'Nieprawidłowe ustawienia', 'włącznik musi być tak/nie');
-- zapis cennika nie kasuje tekstów
select admin_save_rental_settings('{"minHoursAhead": 12}') is not null as x \gset
select pg_temp.check(admin_rental_messages()->'messages'->'accepted'->>'title' = 'Mamy to!', 'zapis cennika nie kasuje tekstów');

-- potwierdzenie: tekst właściciela z uzupełnionymi polami, wywołanie jak w starszej aplikacji
select admin_accept_inquiry(:'r1', pg_temp.at(:'d'::date, '12:00'), pg_temp.at(:'d'::date, '15:00'), 250.5) as b1 \gset
select pg_temp.check((select title = 'Mamy to!' and body = 'Widzimy się ' || to_char(:'d'::date, 'DD.MM.YYYY') || ', 12:00–15:00. Duża sauna sucha, 4 osoby, 250,50 zł.' from t_msgs(:'r1')), 'potwierdzenie: własny tekst z uzupełnionymi polami');
select pg_temp.check((t_q(:'r1')->>'blocked')::int > 0 and t_q(:'r1')->>'bname' = 'Alicja' and t_q(:'r1')->>'bnotes' = '600100200 · 4 os. · Duża sauna sucha', 'potwierdzenie: termin i plan dnia jak dotąd');

-- wyłączona wiadomość i wybór przy jednej sprawie
select admin_save_rental_messages('{"rejected": {"on": false}}') is not null as x \gset
select admin_update_inquiry(:'r2', '{"status": "rejected"}');
select pg_temp.check((select count(*) from t_msgs(:'r2')) = 0, 'wyłączona odmowa: cisza');
select admin_update_inquiry(:'r2', '{"status": "new"}');
select admin_update_inquiry(:'r2', '{"status": "rejected", "notify": true, "clientNote": "Remont"}');
select pg_temp.check((select count(*) = 1 and min(body) like '%Wiadomość od Zapiecka: Remont' from t_msgs(:'r2')), 'przy jednej sprawie można wysłać mimo wyłączenia');
select admin_accept_inquiry(:'r3', pg_temp.at(:'d'::date + 2, '12:00'), pg_temp.at(:'d'::date + 2, '15:00'), p_notify => false) as b3 \gset
select admin_cancel_rental(:'r3', p_notify => false);
select pg_temp.check((select count(*) from t_msgs(:'r3')) = 0, 'potwierdzenie i odwołanie bez wiadomości');

-- zmiana potwierdzonego wynajmu
select admin_edit_rental(:'r1', jsonb_build_object('start', pg_temp.at(:'d'::date, '16:00'), 'end', pg_temp.at(:'d'::date, '20:00'), 'price', '300', 'clientNote', 'Jak ustaliliśmy'));
select pg_temp.check(t_q(:'r1')->>'from' = :'d' || ' 16:00' and t_q(:'r1')->>'to' = '20:00' and (t_q(:'r1')->>'blocked')::int > 0 and (t_q(:'r1')->>'stale')::int = 0, 'zmiana: nowy termin zablokowany, stary zwolniony');
select pg_temp.check((t_q(:'r1')->>'price')::numeric = 300 and (t_q(:'r1')->>'unit')::numeric = 300, 'zmiana: cena w zapytaniu i rezerwacji');
select pg_temp.check((select count(*) = 2 and max(title) filter (where id = (select max(id) from t_msgs(:'r1'))) = 'Zmiana wynajmu sauny' from t_msgs(:'r1')), 'zmiana: klient dostaje wiadomość');
select pg_temp.check((select body like '%16:00–20:00%300 zł%Wiadomość od Zapiecka: Jak ustaliliśmy' from t_msgs(:'r1') order by id desc limit 1), 'zmiana: nowe dane w wiadomości');
select admin_edit_rental(:'r1', '{"packages": ["dry", "jacuzzi"], "people": 6, "price": "700"}');
select pg_temp.check(t_q(:'r1')->'packages'->1->>'name' = 'Jacuzzi' and (t_q(:'r1')->>'quote')::numeric = 660 and t_q(:'r1')->>'bnotes' like '%6 os. · Duża sauna sucha + Jacuzzi', 'dołożone jacuzzi: pozycje, cennik i plan dnia');
select admin_edit_rental(:'r1', '{"name": "Alicja Nowak", "phone": "700800900"}');
select pg_temp.check(t_q(:'r1')->>'bname' = 'Alicja Nowak' and t_q(:'r1')->>'bnotes' like '700800900%' and (select count(*) from t_msgs(:'r1')) = 3, 'sam kontakt: zapisany, bez wiadomości');
select admin_edit_rental(:'r1', '{}');
select pg_temp.check((select count(*) from t_msgs(:'r1')) = 3 and (t_q(:'r1')->>'price')::numeric = 700, 'pusty zapis nic nie zmienia');
select admin_edit_rental(:'r1', '{"price": "650", "notify": false}');
select pg_temp.check((select count(*) from t_msgs(:'r1')) = 3 and (t_q(:'r1')->>'unit')::numeric = 650, 'zmiana bez zawiadamiania');

-- kolizje: po odmowie wszystko zostaje po staremu
select admin_accept_inquiry(:'r4', pg_temp.at(:'d'::date + 3, '12:00'), pg_temp.at(:'d'::date + 3, '15:00')) as b4 \gset
select pg_temp.expect_error(format('select admin_edit_rental(%L::uuid, %L)', :'r1', jsonb_build_object('start', pg_temp.at(:'d'::date + 3, '14:00'), 'end', pg_temp.at(:'d'::date + 3, '17:00'))), 'już wynajęta', 'nie wejdzie na inny wynajem');
select pg_temp.check(t_q(:'r1')->>'from' = :'d' || ' 16:00' and (t_q(:'r1')->>'blocked')::int > 0, 'po odmowie stary termin dalej zablokowany');
select app_events()->'types'->0->>'id' as t \gset
select admin_save_event(jsonb_build_object('typeId', :'t', 'title', 'Noc', 'description', '', 'start', pg_temp.at(:'d'::date + 4, '18:00'), 'end', pg_temp.at(:'d'::date + 4, '22:00'), 'capacity', 20, 'price', 50)) as ev \gset
select pg_temp.expect_error(format('select admin_edit_rental(%L::uuid, %L)', :'r1', jsonb_build_object('start', pg_temp.at(:'d'::date + 4, '17:00'), 'end', pg_temp.at(:'d'::date + 4, '20:00'))), 'jest wydarzenie', 'nie wejdzie na wydarzenie');
-- wydarzenie dodane za zgodą w czasie wynajmu nie blokuje poprawki ceny
select admin_save_event(jsonb_build_object('typeId', :'t', 'title', 'Razem', 'description', '', 'start', pg_temp.at(:'d'::date, '17:00'), 'end', pg_temp.at(:'d'::date, '21:00'), 'capacity', 20, 'price', 50, 'allowRental', true)) as ev2 \gset
select admin_edit_rental(:'r1', '{"price": "600", "notify": false}');
select pg_temp.check((t_q(:'r1')->>'price')::numeric = 600, 'cena zmienia się także przy wydarzeniu za zgodą');
select pg_temp.expect_error(format('select admin_edit_rental(%L::uuid, %L)', :'r1', jsonb_build_object('end', pg_temp.at(:'d'::date, '15:00'))), 'później niż początek', 'koniec przed początkiem');
select pg_temp.expect_error(format('select admin_edit_rental(%L::uuid, %L)', :'r1', jsonb_build_object('start', now() - interval '2 hours', 'end', now() + interval '2 hours')), 'musi być w przyszłości', 'nie w przeszłość');
select pg_temp.expect_error(format('select admin_edit_rental(%L::uuid, %L)', :'r1', '{"price": "abc"}'), 'musi być liczbą', 'cena to liczba');
select pg_temp.expect_error(format('select admin_edit_rental(%L::uuid, %L)', :'r1', '{"packages": []}'), 'Wybierz, co chcesz', 'coś musi być wynajęte');
select pg_temp.expect_error(format('select admin_edit_rental(%L::uuid, %L)', :'r1', '{"phone": "abc"}'), 'numer telefonu', 'zły telefon');
select pg_temp.expect_error(format('select admin_edit_rental(%L::uuid, %L)', :'r1', '{"status": "new"}'), 'Nieznane pole', 'tylko znane pola');
select pg_temp.expect_error(format('select admin_edit_rental(%L::uuid, %L)', :'r2', '{"price": "1"}'), 'tylko przyjęty', 'odrzuconej prośby nie zmienia się tą drogą');

-- wynajem całego obiektu też można zmienić
reset role; set role anon; set test.uid = '';
select submit_venue_inquiry('{"name": "Firma Jan", "phone": "600700800", "people": "20", "when": "styczeń"}');
reset role; set role authenticated; set test.uid = :'OWNER';
select e->>'id' as v1 from jsonb_array_elements(admin_inquiries()) e where e->>'name' = 'Firma Jan' \gset
select admin_accept_inquiry(:'v1', pg_temp.at(:'d'::date + 8, '12:00'), pg_temp.at(:'d'::date + 8, '18:00'), 2500) as bv \gset
select admin_edit_rental(:'v1', jsonb_build_object('start', pg_temp.at(:'d'::date + 9, '12:00'), 'end', pg_temp.at(:'d'::date + 9, '18:00'), 'people', 30));
select pg_temp.check((t_q(:'v1')->>'blocked')::int > 2 and (t_q(:'v1')->>'stale')::int = 0 and t_q(:'v1')->>'bnotes' like '%30 os.%', 'cały obiekt: nowy termin i liczba osób');

-- klient widzi nowe dane; uprawnienia
set test.uid = :'A';
select pg_temp.check((select (e->>'price')::numeric = 600 and (e->>'people')::int = 6 from jsonb_array_elements(app_my_rentals()) e where e->>'id' = :'r1'), 'klient widzi zmieniony wynajem');
select pg_temp.expect_error(format('select admin_edit_rental(%L::uuid, %L)', :'r1', '{"price": "1"}'), 'Tylko właściciel', 'klient nie zmieni wynajmu');
select pg_temp.expect_error('select admin_rental_messages()', 'Tylko właściciel', 'klient nie widzi ustawień');
select pg_temp.expect_error('select admin_save_rental_messages(''{}'')', 'Tylko właściciel', 'klient nie zmieni tekstów');
select pg_temp.expect_error('select rental_messages()', 'permission denied', 'funkcje pomocnicze niedostępne');
select pg_temp.expect_error(format('select rental_notify_client(%L::uuid, %L, %L, true)', :'r1', 'accepted', 'x'), 'permission denied', 'wysyłka niedostępna z aplikacji');
reset role; reset test.uid; set role anon;
select pg_temp.expect_error(format('select admin_edit_rental(%L::uuid, %L)', :'r1', '{}'), 'permission denied', 'bez logowania brak dostępu');
reset role;
\c - postgres
\ir _helpers.sql
select pg_temp.check((select count(*) from pg_proc where proname in ('admin_cancel_rental', 'admin_accept_inquiry', 'rental_notify_client')) = 3, 'bez przeciążonych funkcji');
