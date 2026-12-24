-- Testy migracji 0096: co rola „Recepcja / Menedżer” (0094) może w funkcjach z 0095. Uwagi klienta i notatka obsługi, ukryte telefony,
-- odwołanie jednej części pakietu, to, co zostaje u właściciela, i historia zmian bez treści. Bez 0096 większość pada.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{"full_name": "Paweł Właściciel"}', '{"provider": "google"}'),
  ('00000000-0000-0000-0000-00000000b001', 'recepcja@example.com', now(), '{"full_name": "Renata Recepcja"}', '{"provider": "google"}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}', '{"provider": "email"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}', '{"provider": "google"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set REC '00000000-0000-0000-0000-00000000b001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set ANIA '00000000-0000-0000-0000-00000000d001'
select (now() at time zone 'Europe/Warsaw')::date as today \gset
select (:'today'::date + 3)::text as d3, (:'today'::date + 4)::text as d4, (:'today'::date + 9)::text as d9, (:'today'::date + 11)::text as d11, (:'today'::date + 12)::text as d12,
       (:'today'::date + 13)::text as d13, (:'today'::date + 14)::text as d14, (:'today'::date + 15)::text as d15, (:'today'::date + 16)::text as d16,
       md5('zapiecek:t-ania')::uuid as tania, md5('zapiecek:t-darek')::uuid as tdarek, md5('zapiecek:g1')::uuid as g1, md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60 \gset
select admin_link_therapist_account(:'tania', 'ania@example.com') as x \gset
delete from availability_rules where provider_id in (:'tania', :'tdarek');
insert into provider_shifts (provider_id, during) select p, tstzrange(pg_temp.at(d, '08:00'), pg_temp.at(d, '21:00'), '[)') from unnest(array[:'d3'::date, :'d4'::date]) d, unnest(array[:'tania', :'tdarek']::uuid[]) p;
-- odczyt tabel w testach (bez uprawnień aplikacji)
create function public.t_b(p uuid) returns bookings language sql security definer set search_path = public as 'select * from bookings where id = p';
create function public.t_edits(p uuid) returns text language sql security definer set search_path = public as
  $$ select string_agg(l.role || ':' || (l.detail->'fields')::text, ' ' order by l.id) from change_log l where l.item_id = p and l.action = 'edited' $$;
create function public.t_log(p uuid) returns setof change_log language sql security definer set search_path = public as 'select * from change_log where item_id = p order by id';
create function public.t_logs() returns bigint language sql security definer set search_path = public as 'select count(*) from change_log';
create function public.t_logtext() returns text language sql security definer set search_path = public as $$ select string_agg(c::text, ' ') from change_log c $$;
create function public.t_late(p uuid, p_ago interval) returns void language sql security definer set search_path = public as
  $$ update resource_reservations set during = tstzrange(now() - p_ago, now() - p_ago + interval '1 hour', '[)') where booking_id = p and provider_id is not null $$;
create function public.t_back(p uuid, p_days int) returns void language sql security definer set search_path = public as
  $$ update resource_reservations set active = false, during = tstzrange(now() - make_interval(days => p_days, hours => 1), now() - make_interval(days => p_days), '[)') where booking_id = p $$;
create function public.t_nightly() returns int language sql security definer set search_path = public as 'select erase_due_inquiries()';
create function public.t_settle(p uuid) returns void language sql security definer set search_path = public as 'update bookings set settled_at = now() where id = p';
create function public.t_inq(p uuid) returns uuid language sql security definer set search_path = public as 'select booking_id from venue_inquiries where id = p';
create function public.t_rent(p uuid) returns venue_inquiries language sql security definer set search_path = public as 'select * from venue_inquiries where id = p';
create function public.t_msgs(p_user uuid, p_like text) returns int language sql security definer set search_path = public as $$
  select count(*)::int from push_messages where user_id = p_user and (title || ' ' || body) like p_like $$;
create function public.t_tasks(p_like text) returns int language sql security definer set search_path = public as 'select count(*)::int from tasks where title like p_like and not done';
-- pakiet masaż + wieczór w saunie, jak w package_by_us.sql
create function public.t_pack(p_client uuid, p_day date, out m uuid, out w uuid) language plpgsql security definer set search_path = public as $$
declare r uuid; p uuid; s uuid;
begin
  insert into resources (location_id, kind, name) values (current_location(), 'massage_room', 'Gabinet ' || gen_random_uuid()) returning id into r;
  insert into providers (location_id, display_name) values (current_location(), 'Basia') returning id into p;
  insert into bookings (location_id, client_id, status) values (current_location(), p_client, 'confirmed') returning id into m;
  insert into booking_items (booking_id, service_id, variant_id, unit_price) values (m, md5('zapiecek:s-relaks')::uuid, md5('zapiecek:v-relaks-60')::uuid, 250);
  insert into resource_reservations (booking_id, resource_id, provider_id, during) values (m, r, p, tstzrange((p_day + time '14:00') at time zone 'Europe/Warsaw', (p_day + time '15:00') at time zone 'Europe/Warsaw', '[)'));
  insert into sessions (service_id, resource_id, starts_at, ends_at, capacity, price, kind, evening_date)
    select md5('zapiecek:s-sauna-wieczor')::uuid, c.zone_id, (p_day + time '17:00') at time zone 'Europe/Warsaw', (p_day + time '23:00') at time zone 'Europe/Warsaw', 20, 60, 'sauna_evening', p_day from sauna_config() c returning id into s;
  insert into bookings (location_id, client_id, status) values (current_location(), p_client, 'confirmed') returning id into w;
  insert into booking_items (booking_id, service_id, session_id, seats, unit_price) select w, x.service_id, x.id, 2, 0 from sessions x where x.id = s;
  update bookings set promotion_group = m, promotion_main = (id = m) where id in (m, w);
end $$;

\c - tester
\ir _helpers.sql
create function pg_temp.split(p uuid) returns jsonb language sql as $$ select booking_remarks(jsonb_build_array(p))->0 $$;
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.check(admin_invite_desk('recepcja@example.com') = 'added', 'kontrola testu: rola nadana, wszystkie przełączniki wyłączone');
set test.uid = :'ALA';
select book_appointment(:'relaks', :'g1', :'tania', pg_temp.at(:'d3'::date, '09:00'), '{}', null, :'v60') as b1 \gset
select book_appointment(:'relaks', :'g1', :'tania', pg_temp.at(:'d3'::date, '11:00'), '{}', null, :'v60') as b2 \gset
select book_appointment(:'relaks', :'g1', :'tdarek', pg_temp.at(:'d3'::date, '13:00'), '{}', null, :'v60') as b3 \gset
select set_my_booking_note(:'b1', 'Uraz barku, tel. 600 700 811, ala@example.com');
select set_my_booking_note(:'b2', 'Zimne stopy');
set test.uid = :'OWNER';
select set_staff_note(:'b1', 'Dzwonić do męża: 600 700 822');
select pg_temp.check(t_edits(:'b1') = 'owner:["note"]', 'historia: notatka właściciela to jeden wpis, uwagi wpisane przez klientkę żadnego');

-- ===== 1. Czytanie: osobno uwagi klienta, osobno notatka obsługi =====
set test.uid = :'REC';
select pg_temp.check(pg_temp.split(:'b2') = jsonb_build_object('bookingId', :'b2', 'clientNote', 'Zimne stopy', 'staffNote', null), 'recepcja widzi uwagi klientki osobno');
select pg_temp.check(pg_temp.split(:'b1')->>'clientNote' = 'Uraz barku, tel. (telefon ukryty), (e-mail ukryty)' and pg_temp.split(:'b1')->>'staffNote' = 'Dzwonić do męża: (telefon ukryty)', 'bez przełącznika numery i e-maile są zakryte w obu tekstach');
set test.uid = :'OWNER';
select pg_temp.check(pg_temp.split(:'b1')->>'clientNote' like '%600 700 811%' and pg_temp.split(:'b1')->>'staffNote' like '%600 700 822', 'właściciel widzi je jak dotąd');
set test.uid = :'ANIA';
select pg_temp.check(pg_temp.split(:'b1')->>'staffNote' like '%600 700 822' and booking_remarks(jsonb_build_array(:'b3')) = '[]'::jsonb, 'masażystka: swoją wizytę tak, cudzej nie');
set test.uid = :'ALA';
select pg_temp.check(booking_remarks(jsonb_build_array(:'b1', :'b2')) = '[]'::jsonb, 'klientka tą drogą nie przeczyta notatek obsługi');

-- ===== 2. Zapis notatki =====
set test.uid = :'REC';
select set_staff_note(:'b2', 'Woli cichą muzykę');
select pg_temp.check((t_b(:'b2')).staff_note = 'Woli cichą muzykę' and (t_b(:'b2')).client_note = 'Zimne stopy' and (t_b(:'b2')).notes = 'Zimne stopy · Woli cichą muzykę', 'recepcja zapisuje notatkę, uwagi klientki zostają');
select pg_temp.check(t_edits(:'b2') = 'desk:["note"]' and (select actor = :'REC' from t_log(:'b2') where action = 'edited'), 'historia: jeden wpis, z osobą z recepcji');
select set_staff_note(:'b2', '');
select pg_temp.check((t_b(:'b2')).staff_note is null and (t_b(:'b2')).client_note = 'Zimne stopy', 'własną notatkę bez numeru może też usunąć');
select set_staff_note(:'b1', 'Dzwonić do męża: (telefon ukryty)');
select pg_temp.check((t_b(:'b1')).staff_note = 'Dzwonić do męża: 600 700 822', 'odesłana zakryta notatka zostawia prawdziwy numer');
select pg_temp.expect_error(format('select set_staff_note(%L, %L)', :'b1', 'Dzwonić do męża: (telefon ukryty) po 17'), 'ukryty telefon', 'dopisek do zakrytej notatki: komunikat');
select pg_temp.expect_error(format('select set_staff_note(%L, %L)', :'b1', 'Zupełnie inny tekst'), 'ukryty telefon', 'inny tekst nie skasuje zakrytego numeru');
select pg_temp.expect_error(format('select set_staff_note(%L, %L)', :'b1', ''), 'ukryty telefon', 'puste pole też nie');
select pg_temp.expect_error(format('select set_staff_note(%L, null)', :'b1'), 'ukryty telefon', 'ani brak tekstu');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b1', '{"note": "Zupełnie inny tekst"}'), 'ukryty telefon', 'stara droga zapisu też go nie skasuje');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b1', '{"note": ""}'), 'ukryty telefon', 'stara droga, puste pole: też nie');
select pg_temp.check((t_b(:'b1')).staff_note = 'Dzwonić do męża: 600 700 822' and (t_b(:'b1')).client_note like '%600 700 811%' and t_edits(:'b1') = 'owner:["note"]', 'po tych próbach nic nie zginęło i nic nie doszło do historii');
select pg_temp.expect_error(format('select set_staff_note(%L, %L)', :'b2', repeat('x', 501)), 'najwyżej 500', 'limit długości');
-- skopiowane słowa „(telefon ukryty)” tam, gdzie pod spodem nie ma numeru: komunikat, co poprawić, a nie ciche „Zapisano”
select pg_temp.check((t_b(:'b2')).staff_note is null and (t_b(:'b2')).booked_for_name is null, 'kontrola testu: pusta notatka i puste imię');
select pg_temp.expect_error(format('select set_staff_note(%L, %L)', :'b2', 'Dzwonić (telefon ukryty)'), 'Usuń te słowa', 'pusta notatka i skopiowany „telefon ukryty”: komunikat');
select pg_temp.expect_error(format('select set_staff_note(%L, %L)', :'b2', 'Pisać na (e-mail ukryty)'), 'Usuń te słowa', 'tak samo „e-mail ukryty”');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b2', '{"note": "Dzwonić (telefon ukryty)"}'), 'Usuń te słowa', 'stara droga zapisu: tak samo');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b2', '{"forName": "Ala (telefon ukryty)"}'), 'Usuń te słowa', 'puste imię: tak samo');
select set_staff_note(:'b2', 'Woli ciszę');
select pg_temp.expect_error(format('select set_staff_note(%L, %L)', :'b2', 'Woli ciszę, dzwonić (telefon ukryty)'), 'Usuń te słowa', 'notatka bez numeru: nie każe zostawić jej bez zmian');
select pg_temp.check((t_b(:'b2')).staff_note = 'Woli ciszę' and (t_b(:'b2')).client_note = 'Zimne stopy' and (t_b(:'b2')).booked_for_name is null, 'po tych próbach wszystko zostaje, jak było');
select set_staff_note(:'b2', 'Woli ciszę, dzwonić po 17');
select pg_temp.check((t_b(:'b2')).staff_note = 'Woli ciszę, dzwonić po 17', 'po usunięciu tych słów zapis przechodzi');
-- telefon wpisany w imię: tak samo
set test.uid = :'OWNER';
select admin_edit_booking(:'b2', '{"forName": "Ala 600 700 833"}');
set test.uid = :'REC';
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b2', '{"forName": "Ala"}'), 'ukryty telefon', 'numeru wpisanego w imię też nie skasuje');
set test.uid = :'OWNER';
select admin_edit_booking(:'b2', '{"forName": "Ala"}');
-- z przełącznikiem „Widzi telefony klientów”
select admin_save_desk(jsonb_build_object('id', :'REC', 'phones', true)) as x \gset
set test.uid = :'REC';
select pg_temp.check(pg_temp.split(:'b1')->>'clientNote' like '%600 700 811, ala@example.com' and pg_temp.split(:'b1')->>'staffNote' like '%600 700 822', 'z przełącznikiem telefony widać');
select set_staff_note(:'b1', 'Dzwonić do męża: (telefon ukryty)');
select pg_temp.check((t_b(:'b1')).staff_note = 'Dzwonić do męża: 600 700 822', 'ekran otwarty przed włączeniem przełącznika też nie zepsuje numeru');
select set_staff_note(:'b1', 'Mąż odbierze o 12');
select pg_temp.check((t_b(:'b1')).staff_note = 'Mąż odbierze o 12', 'kto widzi numer, ten może notatkę zmienić');
set test.uid = :'OWNER';
select admin_save_desk(jsonb_build_object('id', :'REC', 'phones', false)) as x \gset

-- ===== 3. Czego recepcja nie zmieni =====
set test.uid = :'REC';
select book_appointment(:'relaks', :'g1', :'tdarek', pg_temp.at(:'d4'::date, '10:00'), '{}', null, :'v60') as bme \gset
select pg_temp.expect_error(format('select set_staff_note(%L, ''x'')', :'bme'), 'własne konto', 'notatki przy własnej wizycie');
select set_my_booking_note(:'bme', 'Moje uwagi');
select delete_booking_remarks(:'bme');
select pg_temp.check((t_b(:'bme')).client_note is null and t_edits(:'bme') is null, 'własne uwagi usuwa jak klientka, bez wpisu w historii');
select cancel_booking(:'bme');
select pg_temp.expect_error(format('select set_staff_note(%L, ''x'')', :'bme'), 'już odwołana', 'notatki przy odwołanej wizycie');
select pg_temp.check(booking_remarks(jsonb_build_array(:'bme')) = '[]'::jsonb, 'uwag z odwołanych wizyt nie czyta');
select admin_add_rental(jsonb_build_object('name', 'Wynajem Testowy', 'phone', '600700801', 'people', 4, 'packages', jsonb_build_array('dry'), 'start', pg_temp.at(:'d9'::date, '10:00'), 'end', pg_temp.at(:'d9'::date, '13:00'))) as rent \gset
select pg_temp.expect_error(format('select set_staff_note(%L, ''x'')', t_inq(:'rent')), 'To wynajem', 'notatki przy wynajmie');
select pg_temp.check(booking_remarks(jsonb_build_array(t_inq(:'rent'))) = '[]'::jsonb, 'notatek wynajmu tą drogą nie czyta');
select pg_temp.expect_error(format('select admin_edit_rental(%L, %L)', :'rent', '{"name": "Wynajem (e-mail ukryty)"}'), 'Usuń te słowa', 'nazwa wynajmu ze skopiowanym „e-mail ukryty”: ten sam komunikat');
select admin_edit_rental(:'rent', '{"name": "Wynajem Poprawiony"}');
select pg_temp.check((select contact_name from t_rent(:'rent')) = 'Wynajem Poprawiony', 'a zwykła zmiana nazwy przechodzi');
-- wizyta, która się skończyła
select t_late(:'b3', interval '3 hours') as x \gset
select pg_temp.expect_error(format('select set_staff_note(%L, ''x'')', :'b3'), 'już się odbyła', 'notatki po wizycie');
select pg_temp.expect_error(format('select admin_edit_booking(%L, ''{"note": "x"}'')', :'b3'), 'już się odbyła', 'ani starą drogą');
select pg_temp.expect_error(format('select admin_edit_booking(%L, ''{"forName": "Inna"}'')', :'b3'), 'już się odbyła', 'ani imienia');
select pg_temp.expect_error(format('select admin_edit_massage(%L, %L)', :'b3', jsonb_build_object('serviceId', :'relaks', 'variantId', :'v60')), 'już się odbyła', 'ani rodzaju masażu, bo to zmieniałoby kwotę do rozliczenia');
select pg_temp.check((select x ? 'due' from jsonb_array_elements(app_day_agenda((now() at time zone 'Europe/Warsaw' - interval '3 hours')::date)->'massages') x where x->>'bookingId' = :'b3'), 'rozliczyć taką wizytę dalej może');
set test.uid = :'OWNER';
select set_staff_note(:'b3', 'Zapomniany szalik');
select admin_edit_massage(:'b3', '{"price": 150}');
select pg_temp.check((t_b(:'b3')).staff_note = 'Zapomniany szalik', 'właściciel zmienia zakończoną wizytę jak dotąd');
-- usunięcia uwag nie da się cofnąć, więc robi to klient, masażysta tej wizyty albo właściciel
set test.uid = :'REC';
select pg_temp.expect_error(format('select delete_booking_remarks(%L)', :'b1'), 'Nie ma takiej rezerwacji', 'uwag klientki nie usunie');
select pg_temp.check((t_b(:'b1')).client_note is not null, 'uwagi klientki zostały');
set test.uid = :'ANIA';
select delete_booking_remarks(:'b1');
select pg_temp.check((t_b(:'b1')).client_note is null and t_edits(:'b1') = 'owner:["note"] desk:["note"] therapist:["clientNote"]', 'masażystka usuwa je jak dotąd, a historia mówi kto');
set test.uid = :'OWNER';
select delete_booking_remarks(:'b2');
select pg_temp.check((t_b(:'b2')).client_note is null and t_edits(:'b2') like '%owner:["clientNote"]', 'właściciel też');
-- decyzje na forum, ostrzeżenie, blokada, zadania i najniższa cena promocji zostają u właściciela
set test.uid = :'ALA';
select forum_accept_rules();
select (forum_new_topic('{"section": "luzne", "title": "Pierwszy temat Ali", "body": "Treść tematu"}')::text) as t1 \gset
set test.uid = :'OWNER';
select admin_save_promotion(jsonb_build_object('title', 'Relaks taniej', 'serviceId', :'relaks', 'variantId', :'v60', 'eveningMode', 'none', 'price', 129)) as p1 \gset
set test.uid = :'REC';
select pg_temp.expect_error(format('select admin_forum_decide(''topic'', %L, ''hide'', ''Powód testowy'')', :'t1'), 'łaściciel', 'forum: recepcja nie decyduje o wpisach');
select pg_temp.expect_error(format('select admin_client_notice(%L)', :'ALA'), 'łaściciel', 'ostrzeżeń klientki nie czyta');
select pg_temp.expect_error(format('select admin_warn_client(%L, ''Spóźnienia'')', :'ALA'), 'łaściciel', 'klientki nie ostrzeże');
select pg_temp.expect_error(format('select admin_block_client(%L, ''Spóźnienia'')', :'ALA'), 'łaściciel', 'ani nie zablokuje');
select pg_temp.expect_error(format('select set_promotion_lowest(%L, ''{"": 165}'')', :'p1'), 'Nie ma takiej promocji', 'najniższej ceny promocji nie wpisze');
select pg_temp.expect_error('select admin_tasks(false)', 'łaściciel', 'zadania z cenami do ustalenia widzi tylko właściciel');
select pg_temp.check(t_msgs(:'ALA', '%Spóźnienia%') = 0, 'klientka nic z tego nie dostała');

-- ===== 4. My odwołujemy jedną część pakietu =====
select m as m1, w as w1 from t_pack(:'ALA', :'d11') \gset
select m as m2, w as w2 from t_pack(:'ALA', :'d12') \gset
select m as m3, w as w3 from t_pack(:'ALA', :'d13') \gset
select m as m4, w as w4 from t_pack(:'REC', :'d14') \gset
select m as m5, w as w5 from t_pack(:'ALA', :'d15') \gset
select m as m6, w as w6 from t_pack(:'ALA', :'d16') \gset
select pg_temp.expect_error(format('select admin_cancel_package_part(%L, ''Choroba masażystki'')', :'m1'), 'dopisek dodaje tylko właściciel', 'własny dopisek do klientki: tylko właściciel');
select pg_temp.expect_error(format('select admin_cancel_package_part(%L, null, false)', :'m1'), 'zawsze dostaje wiadomość', 'odwołanie po cichu: tylko właściciel');
select pg_temp.check((t_b(:'m1')).status = 'confirmed' and (t_b(:'w1')).status = 'confirmed', 'po odmowie pakiet stoi');
select admin_cancel_package_part(:'m1');
select pg_temp.check((t_b(:'m1')).status = 'cancelled' and (t_b(:'w1')).status = 'confirmed', 'recepcja odwołuje masaż, wieczór zostaje');
select pg_temp.check(t_msgs(:'ALA', 'Wizyta odwołana%Druga część pakietu zostaje: %' || to_char(:'d11'::date, 'DD.MM') || ', 17:00%bez kosztów%') = 1, 'klientka dostaje jedną wiadomość: co zostaje i że wybiera');
select pg_temp.check(t_tasks('%Ala Nowak%' || to_char(:'d11'::date, 'DD.MM') || ', 17:00%') = 1 and t_msgs(:'OWNER', '%Druga część została%zadania%') = 1, 'właściciel dostaje zadanie: zapytać i ustalić cenę');
select pg_temp.check((select role = 'desk' and actor = :'REC' from t_log(:'m1') where action = 'cancelled'), 'historia: odwołała recepcja');
select admin_cancel_package_part(:'w2', '  ', true);
select pg_temp.check((t_b(:'w2')).status = 'cancelled' and (t_b(:'m2')).status = 'confirmed', 'tak samo wieczór: masaż zostaje');
-- zaraz potem zwykłe odwołanie dalej zdejmuje obie części
select cancel_booking(:'m3', true);
select pg_temp.check((t_b(:'m3')).status = 'cancelled' and (t_b(:'w3')).status = 'cancelled', 'zrezygnowała klientka: odwołane obie części');
-- te same granice co w cancel_booking
select pg_temp.expect_error(format('select admin_cancel_package_part(%L)', :'m4'), 'własne konto', 'części własnego pakietu nie odwoła');
select pg_temp.check((t_b(:'m4')).status = 'confirmed' and (t_b(:'w4')).status = 'confirmed', 'własny pakiet stoi');
select t_settle(:'w5') as x \gset
select pg_temp.expect_error(format('select admin_cancel_package_part(%L)', :'m5'), 'rozliczona', 'rozliczona druga część zatrzymuje odwołanie');
select t_late(:'m6', interval '3 hours') as x \gset
select pg_temp.expect_error(format('select admin_cancel_package_part(%L)', :'m6'), 'już się odbyła', 'części, która się odbyła, nie odwoła');
select pg_temp.expect_error(format('select admin_cancel_package_part(%L)', :'b2'), 'To nie jest część pakietu', 'zwykła wizyta: zwykłe odwołanie');
set test.uid = :'ALA';
select pg_temp.expect_error(format('select admin_cancel_package_part(%L)', :'w1'), 'łaściciel', 'klientka tą drogą nie odwoła');
set test.uid = :'ANIA';
select pg_temp.expect_error(format('select admin_cancel_package_part(%L)', :'w1'), 'łaściciel', 'masażystka też nie');
set test.uid = :'OWNER';
select admin_cancel_package_part(:'m4', 'Choroba masażystki');
select pg_temp.check((t_b(:'m4')).status = 'cancelled' and (t_b(:'w4')).status = 'confirmed' and t_msgs(:'REC', 'Wizyta odwołana%Choroba masażystki%') = 1, 'właściciel jak dotąd: z własnym dopiskiem');

-- ===== 5. Historia zmian: sam fakt, nigdy treść =====
set test.uid = :'ALA';
select set_my_booking_note(:'b2', 'Alergia na lawendę');
select t_back(:'b2', 31) as x \gset
select t_logs() as before \gset
set test.uid = '';
select t_nightly() as x \gset
set test.uid = :'OWNER';
select pg_temp.check((t_b(:'b2')).client_note is null, 'po 30 dniach baza kasuje uwagi');
select pg_temp.check(t_logs() = :before, 'nocne kasowanie nie zostawia wpisu w historii');
select pg_temp.check(t_logtext() !~* 'uraz|zimne|cichą|dzwonić|odbierze|szalik|lawend|600 700|ala@', 'w całej historii nie ma ani słowa z uwag i notatek');
select pg_temp.check((select bool_and(l.detail - 'fields' - 'name' - 'title' - 'start' = '{}'::jsonb) from t_log(:'b1') l where l.action = 'edited'), 'wpis o zmianie to tylko nazwy pól');

-- ===== 6. Odebrana rola i osoby spoza obsługi =====
select admin_revoke_desk(:'REC') as x \gset
set test.uid = :'REC';
select pg_temp.check(booking_remarks(jsonb_build_array(:'b1')) = '[]'::jsonb, 'po odebraniu roli uwag już nie czyta');
select pg_temp.expect_error(format('select set_staff_note(%L, ''x'')', :'b1'), 'Nie ma takiej rezerwacji', 'ani nie pisze notatek');
select pg_temp.expect_error(format('select admin_cancel_package_part(%L)', :'w1'), 'łaściciel', 'ani nie odwołuje części pakietu');
select pg_temp.expect_error(format('select desk_staff_note(%L, ''x'')', :'b1'), 'permission denied', 'funkcji pomocniczej nikt nie woła z aplikacji');
reset role; set role anon;
select pg_temp.expect_error(format('select booking_remarks(%L)', jsonb_build_array(:'b1')), 'permission denied', 'niezalogowany nic nie przeczyta');
reset role;
