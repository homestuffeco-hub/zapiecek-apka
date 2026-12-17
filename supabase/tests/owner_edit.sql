-- Testy migracji 0040–0043 (17.12.2026): właściciel edytuje wszystko, zwykli użytkownicy nic.
--   0040 Ławka: edycja tematu (tytuł, treść, dział) i odpowiedzi; 0041 rezerwacja (termin, masażysta, gabinet, osoby, imię, notatka),
--   zaplanowane powiadomienie, dane klienta; 0042 przeniesienie wieczoru; 0043 rodzaj, czas i cena masażu.
\ir _helpers.sql
\i seed_forum.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Zielińska"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
\set NOBODY '00000000-0000-0000-0000-000000000999'
select ((now() at time zone 'Europe/Warsaw')::date + 3)::text as d \gset
select ((now() at time zone 'Europe/Warsaw')::date + 5)::text as e1 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 6)::text as e2 \gset
-- dwoje masażystów, dwa gabinety, masaż z co najmniej dwoma czasami, oboje go robią
select id as p1 from providers where active order by sort, display_name limit 1 \gset
select id as p2 from providers where active and id <> :'p1' order by sort, display_name limit 1 \gset
select id as room1 from resources where kind = 'massage_room' and active order by name limit 1 \gset
select id as room2 from resources where kind = 'massage_room' and active order by name offset 1 limit 1 \gset
select s.id as svc from services s
  where s.category = 'masaz' and s.active and s.archived_at is null
    and provider_does_service(:'p1', s.id) and provider_does_service(:'p2', s.id)
    and (select count(*) from service_variants v where v.service_id = s.id and v.active) >= 2
  order by s.sort limit 1 \gset
select id as v1 from service_variants where service_id = :'svc' and active order by duration_minutes limit 1 \gset
select id as v2 from service_variants where service_id = :'svc' and active order by duration_minutes desc limit 1 \gset
select duration_minutes as dur2 from service_variants where id = :'v2' \gset
-- dyżury obojga masażystów 10:00–20:00
insert into provider_shifts (provider_id, during)
  select p, tstzrange(pg_temp.at(:'d'::date, '10:00'), pg_temp.at(:'d'::date, '20:00'), '[)') from unnest(array[:'p1'::uuid, :'p2'::uuid]) p;

-- ---------- klientki rezerwują ----------
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'A';
select book_appointment(:'svc', :'room1', :'p1', pg_temp.at(:'d'::date, '12:00'), '{}'::uuid[], null, :'v1') as b1 \gset
select book_appointment(:'svc', :'room1', :'p1', pg_temp.at(:'d'::date, '17:00'), '{}'::uuid[], null, :'v1') as b4 \gset
select book_sauna_evening(:'e1'::date, 2) as b3 \gset
set test.uid = :'B';
select book_appointment(:'svc', :'room2', :'p2', pg_temp.at(:'d'::date, '15:00'), '{}'::uuid[], null, :'v1') as b2 \gset
-- ---------- zwykły użytkownik nie edytuje niczego ----------
set test.uid = :'A';
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b1', '{"note": "x"}'), 'Tylko właściciel', 'klient nie zmienia rezerwacji');
select pg_temp.expect_error(format('select admin_edit_massage(%L, %L)', :'b1', '{"price": 1}'), 'Tylko właściciel', 'klient nie zmienia masażu ani ceny');
select pg_temp.expect_error(format('select admin_move_evening_booking(%L, %L)', :'b3', :'e2'), 'Tylko właściciel', 'klient nie przenosi wieczoru');
select pg_temp.expect_error(format('select admin_edit_push(%L, %L)', :'NOBODY', '{"title": "x"}'), 'Tylko właściciel', 'klient nie zmienia powiadomień');
select pg_temp.expect_error(format('select admin_update_client(%L, %L)', :'B', '{"fullName": "x"}'), 'Tylko właściciel', 'klient nie poprawia cudzych danych');
select app_forum_topics('luzne')->0->>'id' as ft \gset
select pg_temp.expect_error(format('select admin_forum_edit(%L, %L, %L)', 'topic', :'ft', '{"title": "Hacked"}'), 'Tylko właściciel', 'klient nie edytuje Ławki');
reset role;
set role anon;
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b1', '{}'), 'permission denied', 'niezalogowany: brak dostępu do edycji rezerwacji');
select pg_temp.expect_error(format('select admin_forum_edit(%L, %L, %L)', 'topic', :'ft', '{}'), 'permission denied', 'niezalogowany: brak dostępu do edycji Ławki');
reset role;

-- jedna wizyta jest już rozliczona
\c - postgres
update bookings set settled_at = now() where id = :'b4';

-- ---------- właściciel: masaż (0041) ----------
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_edit_booking(:'b1', jsonb_build_object('start', pg_temp.at(:'d'::date, '13:00')));
select admin_edit_booking(:'b1', jsonb_build_object('providerId', :'p2', 'resourceId', :'room1'));
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b1', jsonb_build_object('start', now() - interval '1 day')), 'w przeszłości', 'termin w przeszłości odrzucony');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b1', jsonb_build_object('start', pg_temp.at(:'d'::date, '19:50'))), 'nie pracuje', 'poza dyżurem masażysty odrzucone');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b1', jsonb_build_object('start', pg_temp.at(:'d'::date, '15:15'))), 'zajęty', 'nakładanie na wizytę tego masażysty odrzucone');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b1', jsonb_build_object('resourceId', :'p1')), 'gabinet', 'masażysta to nie gabinet');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b1', '{"seats": 3}'), 'nie jest rezerwacja na wieczór', 'masaż nie ma liczby osób');
select admin_edit_booking(:'b1', '{"forName": "Nowe Imię", "note": "tel. 600100200"}');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b4', jsonb_build_object('start', pg_temp.at(:'d'::date, '18:00'))), 'rozliczona', 'rozliczonej wizyty nie przenosi');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'NOBODY', '{"note": "x"}'), 'Nie ma takiej rezerwacji', 'nieistniejąca rezerwacja');
-- ---------- właściciel: rodzaj, czas i cena masażu (0043) ----------
select admin_edit_massage(:'b1', jsonb_build_object('serviceId', :'svc', 'variantId', :'v2'));
select pg_temp.expect_error(format('select admin_edit_massage(%L, %L)', :'b1', '{"serviceId": "00000000-0000-0000-0000-000000000999"}'), 'Wybierz masaż', 'nieistniejący masaż odrzucony');
select pg_temp.expect_error(format('select admin_edit_massage(%L, %L)', :'b1', '{"price": -5}'), 'Cena: od 0', 'ujemna cena odrzucona');
select pg_temp.expect_error(format('select admin_edit_massage(%L, %L)', :'b1', '{"price": 20000}'), 'Cena: od 0', 'za wysoka cena odrzucona');
select pg_temp.expect_error(format('select admin_edit_massage(%L, %L)', :'b4', '{"price": 10}'), 'rozliczona', 'rozliczonej wizyty nie zmienia (cena)');
select pg_temp.expect_error(format('select admin_edit_massage(%L, %L)', :'b3', '{"price": 10}'), 'nie jest wizyta masażu', 'wieczór w saunie to nie masaż');
select admin_edit_massage(:'b1', '{"price": 77.5}');
-- ---------- właściciel: wieczór (0041, 0042) ----------
select admin_edit_booking(:'b3', '{"seats": 5}');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b3', '{"seats": 500}'), 'od 1 do 200', 'liczba osób poza zakresem');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b3', '{"seats": 40}'), 'Wolnych miejsc', 'więcej osób niż wolnych miejsc');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b3', '{"start": "2031-01-01T10:00:00Z"}'), 'nie jest wizyta w gabinecie', 'wieczór nie ma terminu masażu');
select pg_temp.expect_error(format('select admin_move_evening_booking(%L, %L)', :'b1', :'e2'), 'nie jest rezerwacja na wieczór', 'masażu nie przeniesiesz na wieczór');
select admin_move_evening_booking(:'b3', :'e2'::date);
-- ---------- właściciel: powiadomienie (0041) ----------
select (admin_send_push(jsonb_build_object('topic', 'promotions', 'title', 'Stary tytuł', 'body', 'Stara treść', 'route', '/', 'audience', 'all',
  'scheduledFor', now() + interval '2 days'))->>'id') as pc \gset
select admin_edit_push(:'pc', jsonb_build_object('title', 'Nowy tytuł', 'body', 'Nowa treść', 'scheduledFor', now() + interval '3 days'));
select pg_temp.expect_error(format('select admin_edit_push(%L, %L)', :'pc', '{"title": ""}'), 'Tytuł: od 1 do 65', 'pusty tytuł odrzucony');
select pg_temp.expect_error(format('select admin_edit_push(%L, %L)', :'pc', jsonb_build_object('scheduledFor', now() - interval '1 day')), 'przyszłości', 'termin w przeszłości odrzucony (powiadomienie)');
-- ---------- właściciel: klient (0041) ----------
select admin_update_client(:'A', '{"fullName": "Alicja Nowak-Kowalska", "phone": "600 111 222", "birthDate": "1980-05-17"}');
select pg_temp.expect_error(format('select admin_update_client(%L, %L)', :'A', '{"birthDate": "2999-01-01"}'), 'Nieprawidłowa data', 'data urodzenia z przyszłości odrzucona');
select pg_temp.expect_error(format('select admin_update_client(%L, %L)', :'NOBODY', '{"phone": "1"}'), 'Nie ma takiego klienta', 'nieistniejący klient');
-- ---------- właściciel: Ławka (0040) ----------
select admin_forum_edit('topic', :'ft', jsonb_build_object('title', 'Zmieniony tytuł', 'body', 'Nowa treść tematu', 'section', 'pomysly'));
select pg_temp.check(app_forum_topic(:'ft')->>'title' = 'Zmieniony tytuł' and app_forum_topic(:'ft')->>'body' = 'Nowa treść tematu'
  and app_forum_topic(:'ft')->>'section' = 'pomysly' and app_forum_topic(:'ft')->>'editedAt' is not null, 'temat: tytuł, treść, dział i „edytowano”');
select (forum_reply(:'ft', 'Pierwsza odpowiedź', true)::text) as fp \gset
select admin_forum_edit('post', :'fp', '{"body": "Poprawiona odpowiedź"}');
select pg_temp.check(app_forum_topic(:'ft')->'posts'->-1->>'body' = 'Poprawiona odpowiedź' and app_forum_topic(:'ft')->'posts'->-1->>'editedAt' is not null,
  'odpowiedź: nowa treść i „edytowano”');
select pg_temp.expect_error(format('select admin_forum_edit(%L, %L, %L)', 'topic', :'ft', '{"title": "ab"}'), 'co najmniej 3', 'za krótki tytuł');
select pg_temp.expect_error(format('select admin_forum_edit(%L, %L, %L)', 'topic', :'ft', '{"section": "nie-ma"}'), 'Wybierz dział', 'nieistniejący dział');
select pg_temp.expect_error(format('select admin_forum_edit(%L, %L, %L)', 'post', :'fp', '{"body": "ty kurwa"}'), 'nie publikujemy', 'filtr wulgaryzmów działa też przy edycji');
select pg_temp.expect_error(format('select admin_forum_edit(%L, %L, %L)', 'post', :'fp', '{"title": "x"}'), 'Napisz coś w treści', 'odpowiedź wymaga treści');
reset role; reset test.uid;

-- ---------- stan w tabelach ----------
\c - postgres
\ir _helpers.sql
select pg_temp.check((select count(*) from resource_reservations where booking_id = :'b1' and active and provider_id = :'p2' and resource_id = :'room1'
                        and lower(during) = pg_temp.at(:'d'::date, '13:00')) = 1, 'masaż: nowa godzina 13:00, masażysta i gabinet');
select pg_temp.check((select upper(during) - lower(during) from resource_reservations where booking_id = :'b1' and active and provider_id is not null) = make_interval(mins => :dur2),
  'masaż: czas trwania z nowego wariantu');
select pg_temp.check((select count(*) from resource_reservations bf join resource_reservations mn on mn.booking_id = bf.booking_id and mn.provider_id is not null
                      where bf.booking_id = :'b1' and bf.active and bf.provider_id is null and lower(bf.during) = upper(mn.during) and bf.resource_id = :'room1') = 1,
  'masaż: bufor sprzątania zaraz po wizycie, w tym samym gabinecie');
select pg_temp.check((select count(*) from resource_reservations where booking_id = :'b1' and active) = 2, 'masaż: dokładnie dwa aktywne wiersze (wizyta + bufor)');
select pg_temp.check((select booked_for_name || '|' || notes from bookings where id = :'b1') = 'Nowe Imię|tel. 600100200', 'imię i notatka zapisane');
select pg_temp.check((select unit_price from booking_items where booking_id = :'b1' and service_id is not null) = 77.5
  and (select variant_id from booking_items where booking_id = :'b1' and service_id is not null) = :'v2', 'cena ręczna i nowy wariant zapisane');
select pg_temp.check((select bi.seats from booking_items bi where bi.booking_id = :'b3') = 5
  and (select s.evening_date::text from booking_items bi join sessions s on s.id = bi.session_id where bi.booking_id = :'b3') = :'e2', 'wieczór: 5 osób i przeniesiony na inny dzień');
select pg_temp.check((select title || '|' || body || '|' || status from push_campaigns where id = :'pc') = 'Nowy tytuł|Nowa treść|scheduled'
  and (select scheduled_for from push_campaigns where id = :'pc') > now() + interval '2 days 12 hours', 'powiadomienie: tytuł, treść i termin zmienione');
select pg_temp.check((select full_name || '|' || phone || '|' || birth_date from profiles where id = :'A') = 'Alicja Nowak-Kowalska|600 111 222|1980-05-17', 'dane klienta zapisane');
select pg_temp.check((select count(*) from push_messages where user_id = :'A' and title = 'Zmiana w Twojej rezerwacji') >= 2, 'klientka dostała powiadomienia o zmianach');
select pg_temp.check(not has_function_privilege('anon', 'admin_edit_booking(uuid,jsonb)', 'execute') and not has_function_privilege('anon', 'admin_edit_massage(uuid,jsonb)', 'execute')
  and not has_function_privilege('anon', 'admin_edit_push(uuid,jsonb)', 'execute') and not has_function_privilege('anon', 'admin_update_client(uuid,jsonb)', 'execute')
  and not has_function_privilege('anon', 'admin_forum_edit(text,uuid,jsonb)', 'execute') and not has_function_privilege('anon', 'admin_move_evening_booking(uuid,date)', 'execute'),
  'żadna funkcja edycji nie jest dostępna bez logowania');
-- wysłanego powiadomienia nie da się już zmienić
update push_campaigns set status = 'sent' where id = :'pc';

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.expect_error(format('select admin_edit_push(%L, %L)', :'pc', '{"title": "Za późno"}'), 'nie da się już zmienić', 'wysłanej wiadomości nie zmienisz');
reset role; reset test.uid;
