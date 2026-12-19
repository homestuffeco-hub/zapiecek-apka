-- Testy migracji 0061: masażysta zmienia, odwołuje i wpisuje swoje wizyty oraz robi własne promocje.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}'),
  ('00000000-0000-0000-0000-00000000d002', 'darek@example.com', now(), '{"full_name": "Darek"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set ANIA '00000000-0000-0000-0000-00000000d001'
\set DAREK '00000000-0000-0000-0000-00000000d002'
select md5('zapiecek:t-ania')::uuid as ta, md5('zapiecek:t-darek')::uuid as td \gset
select admin_link_therapist_account(:'ta', 'ania@example.com');
select admin_link_therapist_account(:'td', 'darek@example.com');
-- te testy sprawdzają inne zasady, więc wizyty stoją jedna po drugiej: przerwa z 0065 wyłączona
update locations set settings = jsonb_set(coalesce(settings, '{}'), '{massage}', '{"breakMin": 0}');
select pg_temp.next_dow(3) + 7 as d \gset
delete from availability_rules where provider_id in (:'ta', :'td');
insert into provider_shifts (provider_id, during) select x, tstzrange(pg_temp.at(:'d'::date, '10:00'), pg_temp.at(:'d'::date, '18:00'), '[)') from unnest(array[:'ta', :'td']::uuid[]) x;
select s.id as sv, v.id as v1, v.duration_minutes as m1 from services s join service_variants v on v.service_id = s.id where s.category = 'masaz' and s.active and v.active order by s.sort, v.duration_minutes limit 1 \gset
select s.id as sv2, v.id as v2, v.duration_minutes as m2 from services s join service_variants v on v.service_id = s.id where s.category = 'masaz' and s.active and v.active and s.id <> :'sv' and v.duration_minutes >= 60 order by s.sort, v.duration_minutes limit 1 \gset
select (array_agg(id order by name))[1] as room1, (array_agg(id order by name))[2] as room2 from resources where kind = 'massage_room' \gset
update providers set all_services = true where id in (:'ta', :'td');
create function public.t_b(p uuid) returns jsonb language sql security definer as $f$
  select jsonb_build_object('status', b.status, 'name', b.booked_for_name, 'phone', b.contact_phone, 'notes', b.notes, 'client', b.client_id, 'price', i.unit_price, 'service', i.service_id,
    'from', to_char(lower(r.during) at time zone 'Europe/Warsaw', 'HH24:MI'), 'mins', extract(epoch from upper(r.during) - lower(r.during)) / 60, 'room', r.resource_id, 'prov', r.provider_id,
    'active', (select count(*) from resource_reservations x where x.booking_id = b.id and x.active))
  from bookings b join booking_items i on i.booking_id = b.id and i.service_id is not null join resource_reservations r on r.booking_id = b.id and r.provider_id is not null where b.id = p $f$;
create function public.t_msgs(p_user uuid, p_like text) returns bigint language sql security definer as $f$ select count(*) from push_messages where user_id = p_user and (title || ' ' || body) like p_like $f$;
create function public.t_code(p_sql text) returns text language plpgsql as $f$ begin execute p_sql; return 'ok'; exception when others then return sqlstate; end $f$;
grant execute on function public.t_b(uuid), public.t_msgs(uuid, text), public.t_code(text) to public;

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'ALA';
select book_appointment(:'sv', :'room1', :'ta', pg_temp.at(:'d'::date, '12:00'), '{}', null, :'v1') as b1 \gset
select book_appointment(:'sv', :'room2', :'td', pg_temp.at(:'d'::date, '12:00'), '{}', null, :'v1') as bd \gset

-- zmiana terminu
set test.uid = :'ANIA';
select therapist_edit_visit(:'b1', jsonb_build_object('start', pg_temp.at(:'d'::date, '14:00'), 'clientNote', 'Przepraszam za zmianę'));
select pg_temp.check(t_b(:'b1')->>'from' = '14:00' and (t_b(:'b1')->>'active')::int >= 1, 'Ania przenosi swoją wizytę');
select pg_temp.check(t_msgs(:'ALA', 'Zmiana w Twojej wizycie%14:00%Ania%termin%Przepraszam za zmianę') = 1, 'klientka dostaje wiadomość z dopiskiem');
select pg_temp.check(t_msgs(:'OWNER', 'Zmiana wizyty: Ania%') = 1, 'właściciel wie o zmianie');
select pg_temp.check(t_code(format('select therapist_edit_visit(%L, %L)', :'b1', jsonb_build_object('start', pg_temp.at(:'d'::date, '19:00')))) = 'ZV001', 'poza grafikiem: kod, po którym aplikacja pyta');
select therapist_edit_visit(:'b1', jsonb_build_object('start', pg_temp.at(:'d'::date, '19:00'), 'allowOutside', true, 'notify', false));
select pg_temp.check(t_b(:'b1')->>'from' = '19:00' and t_msgs(:'ALA', 'Zmiana w Twojej wizycie%') = 1, 'po zgodzie przechodzi, bez wiadomości');
select therapist_edit_visit(:'b1', jsonb_build_object('start', pg_temp.at(:'d'::date, '12:00'), 'notify', false));
-- masaż i cena
select therapist_edit_visit(:'b1', jsonb_build_object('serviceId', :'sv2', 'variantId', :'v2'));
select pg_temp.check(t_b(:'b1')->>'service' = :'sv2' and (t_b(:'b1')->>'mins')::numeric = :m2, 'inny masaż i jego długość');
select therapist_edit_visit(:'b1', '{"price": "199.50"}');
select pg_temp.check((t_b(:'b1')->>'price')::numeric = 199.5 and t_msgs(:'ALA', '%cena (teraz 199,5 zł)%') = 1, 'własna cena i wiadomość');
select pg_temp.expect_error(format('select therapist_edit_visit(%L, %L)', :'b1', '{"price": "abc"}'), 'Cena: od 0', 'cena to liczba');
select therapist_edit_visit(:'b1', '{"note": "boli bark"}');
select pg_temp.check(t_b(:'b1')->>'notes' = 'boli bark' and t_msgs(:'ALA', 'Zmiana w Twojej wizycie%') = 3, 'sama notatka: bez wiadomości');
select pg_temp.expect_error(format('select therapist_edit_visit(%L, %L)', :'b1', '{"phone": "600100200"}'), 'ma konto', 'telefon klientki z kontem zostaje jej');
select pg_temp.expect_error(format('select therapist_edit_visit(%L, %L)', :'b1', '{"providerId": "x"}'), 'Nieznane pole', 'nie przepisze wizyty na kogoś innego');

-- klient z telefonu
select therapist_add_visit(jsonb_build_object('serviceId', :'sv', 'variantId', :'v1', 'start', pg_temp.at(:'d'::date, '15:00'), 'name', 'Pan Jan', 'phone', '600 100 200', 'note', 'pierwszy raz', 'price', '150')) as b2 \gset
select pg_temp.check(t_b(:'b2')->>'name' = 'Pan Jan' and t_b(:'b2')->>'phone' = '600 100 200' and t_b(:'b2')->>'client' is null and (t_b(:'b2')->>'price')::numeric = 150 and t_b(:'b2')->>'prov' = :'ta', 'klient z telefonu zapisany');
select pg_temp.check((select m->>'phone' = '600 100 200' and (m->>'walkIn')::boolean from jsonb_array_elements(app_day_agenda(:'d'::date)->'massages') m where m->>'bookingId' = :'b2'), 'plan dnia: telefon i znacznik');
select pg_temp.check(t_msgs(:'OWNER', 'Nowa wizyta%Pan Jan%') = 1, 'właściciel wie o nowej wizycie');
select pg_temp.expect_error(format('select therapist_add_visit(%L)', jsonb_build_object('serviceId', :'sv', 'variantId', :'v1', 'start', pg_temp.at(:'d'::date, '15:00'), 'name', 'Ktoś')), 'już zajęty', 'nie wpisze dwóch osób naraz');
select pg_temp.expect_error(format('select therapist_add_visit(%L)', jsonb_build_object('serviceId', :'sv', 'variantId', :'v1', 'start', pg_temp.at(:'d'::date, '17:00'), 'name', 'J')), 'imię klienta', 'imię wymagane');
select pg_temp.expect_error(format('select therapist_add_visit(%L)', jsonb_build_object('serviceId', :'sv', 'variantId', :'v1', 'start', pg_temp.at(:'d'::date, '17:00'), 'name', 'Jan', 'phone', 'abc')), 'numer telefonu', 'zły telefon');
select pg_temp.expect_error(format('select therapist_add_visit(%L)', jsonb_build_object('serviceId', :'sv', 'variantId', :'v1', 'start', now() - interval '2 days', 'name', 'Jan')), 'w przeszłości', 'nie wczoraj');
select therapist_edit_visit(:'b2', '{"forName": "Jan Kowalski", "phone": "700800900"}');
select pg_temp.check(t_b(:'b2')->>'name' = 'Jan Kowalski' and t_b(:'b2')->>'phone' = '700800900', 'poprawia dane klienta z telefonu');
select admin_settle_booking(:'b2', 150, 'cash') is not null as x \gset
select pg_temp.expect_error(format('select therapist_edit_visit(%L, %L)', :'b2', '{"price": "1"}'), 'rozliczona', 'rozliczonej nie zmienia');
select pg_temp.expect_error(format('select therapist_cancel_visit(%L)', :'b2'), 'rozliczona', 'rozliczonej nie odwołuje');

-- gabinet zajęty → drugi wolny
set test.uid = :'DAREK';
select therapist_edit_visit(:'bd', jsonb_build_object('resourceId', :'room1', 'start', pg_temp.at(:'d'::date, '16:30')));
set test.uid = :'ANIA';
select therapist_add_visit(jsonb_build_object('serviceId', :'sv', 'variantId', :'v1', 'start', pg_temp.at(:'d'::date, '16:30'), 'name', 'Pani Ewa')) as b3 \gset
select pg_temp.check(t_b(:'b3')->>'room' = :'room2' and t_b(:'bd')->>'room' = :'room1', 'sama znajduje wolny gabinet');

-- granice
select pg_temp.expect_error(format('select therapist_edit_visit(%L, %L)', :'bd', '{"price": "1"}'), 'nie jest Twoja', 'cudzej wizyty nie zmieni');
select pg_temp.expect_error(format('select therapist_cancel_visit(%L)', :'bd'), 'nie jest Twoja', 'cudzej nie odwoła');
select pg_temp.expect_error(format('select therapist_add_visit(%L)', jsonb_build_object('id', :'td', 'serviceId', :'sv', 'variantId', :'v1', 'start', pg_temp.at(:'d'::date, '10:00'), 'name', 'Jan')), 'tylko swój', 'nie wpisze klienta innej osobie');
set test.uid = :'ALA';
select pg_temp.expect_error(format('select therapist_edit_visit(%L, %L)', :'b1', '{"price": "1"}'), 'nie jest Twoja', 'klientka nie zmieni ceny');
select pg_temp.expect_error('select therapist_add_visit(''{}'')', 'kontem masażysty', 'klientka nie wpisze wizyty');

-- odwołanie
set test.uid = :'ANIA';
select therapist_cancel_visit(:'b1', 'Choroba');
select pg_temp.check(t_b(:'b1')->>'status' = 'cancelled' and (t_b(:'b1')->>'active')::int = 0, 'odwołana, termin wolny');
select pg_temp.check(t_msgs(:'ALA', 'Wizyta odwołana%Wiadomość: Choroba') = 1, 'klientka wie o odwołaniu');
select pg_temp.expect_error(format('select therapist_cancel_visit(%L)', :'b1'), 'już odwołana', 'drugi raz: jasny komunikat');

-- promocje
select jsonb_build_object('title', 'Zimowy relaks', 'body', 'Tylko u mnie', 'serviceId', :'sv', 'variantId', :'v1', 'price', 99, 'massageDates', jsonb_build_array(:'d'), 'maxUses', 1, 'photos', jsonb_build_array('providers/' || :'ta' || '/a.jpg')) as base \gset
select therapist_save_promotion(jsonb_build_object('promotion', :'base'::jsonb)) as p1 \gset
select pg_temp.check((select e->>'providerName' = 'Ania' and e->>'state' = 'live' and e->>'eveningMode' = 'none' from jsonb_array_elements(app_promotions()) e where e->>'id' = :'p1'), 'promocja Ani widoczna dla klientów');
select pg_temp.expect_error(format('select therapist_save_promotion(%L)', jsonb_build_object('promotion', :'base'::jsonb || '{"photos": ["providers/00000000-0000-0000-0000-000000000000/a.jpg"]}')), 'zdjęcie', 'cudze zdjęcie');
select pg_temp.expect_error(format('select therapist_save_promotion(%L)', jsonb_build_object('promotion', :'base'::jsonb || '{"price": -1}')), 'Cena: od 0', 'zła cena');
select pg_temp.expect_error(format('select therapist_save_promotion(%L)', jsonb_build_object('promotion', :'base'::jsonb || '{"serviceId": null}')), 'Wybierz masaż', 'bez masażu nie ma promocji');
select pg_temp.expect_error(format('select therapist_save_promotion(%L)', jsonb_build_object('promotion', :'base'::jsonb || '{"maxUses": 0}')), 'Limit', 'limit od 1');
set test.uid = :'DAREK';
select pg_temp.check(therapist_promotions() = '[]'::jsonb, 'Darek nie widzi promocji Ani u siebie');
select pg_temp.expect_error(format('select therapist_save_promotion(%L)', jsonb_build_object('promotion', :'base'::jsonb || jsonb_build_object('id', :'p1', 'photos', '[]'::jsonb))), 'Nie ma takiej promocji', 'Darek nie zmieni promocji Ani');
select pg_temp.expect_error(format('select therapist_promotion_action(%L)', jsonb_build_object('promotionId', :'p1', 'action', 'delete')), 'Nie ma takiej promocji', 'ani jej nie usunie');
-- klient
set test.uid = :'ALA';
select pg_temp.expect_error(format('select book_promotion(%L, %L, %L, %L)', :'p1', :'room2', :'td', pg_temp.at(:'d'::date, '10:30')), 'tylko u: Ania', 'promocja Ani nie u Darka');
select book_promotion(:'p1', :'room2', :'ta', pg_temp.at(:'d'::date, '10:30'))->>'bookingId' as bp \gset
select pg_temp.check((t_b(:'bp')->>'price')::numeric = 99 and t_b(:'bp')->>'prov' = :'ta', 'rezerwacja w cenie promocji u Ani');
select pg_temp.expect_error(format('select book_promotion(%L, %L, %L, %L)', :'p1', :'room2', :'ta', pg_temp.at(:'d'::date, '13:00')), 'wyprzedana', 'limit działa');
set test.uid = :'ANIA';
select therapist_edit_visit(:'bp', '{"price": "89", "notify": false}');
select pg_temp.check((t_b(:'bp')->>'price')::numeric = 89, 'cenę z własnej promocji zmienia');
select therapist_promotion_action(jsonb_build_object('promotionId', :'p1', 'action', 'duplicate')) as p2 \gset
select pg_temp.check((select not (e->>'visible')::boolean and e->>'title' = 'Zimowy relaks (kopia)' and (e->>'used')::int = 0 from jsonb_array_elements(therapist_promotions()) e where e->>'id' = :'p2'), 'kopia jest ukryta');
select pg_temp.check(therapist_promotion_action(jsonb_build_object('promotionId', :'p2', 'action', 'delete')) = 'deleted' , 'kopię usuwa');
select pg_temp.check(therapist_unused_photos() is not null, 'sprzątanie zdjęć działa');

-- właściciel: widzi, poprawia (zostaje u Ani), kopiuje; promocja z sauną i promocja Zapiecka poza zasięgiem masażysty
set test.uid = :'OWNER';
select admin_save_promotion(:'base'::jsonb || jsonb_build_object('id', :'p1', 'title', 'Poprawione', 'maxUses', 5, 'eveningMode', 'none')) is not null as x \gset
select pg_temp.check((select e->>'title' = 'Poprawione' and e->>'providerId' = :'ta' from jsonb_array_elements(admin_promotions()) e where e->>'id' = :'p1'), 'właściciel poprawia, promocja dalej Ani');
select admin_duplicate_promotion(:'p1') as p3 \gset
select pg_temp.check((select e->>'providerId' = :'ta' from jsonb_array_elements(admin_promotions()) e where e->>'id' = :'p3'), 'kopia właściciela też u Ani');
select admin_save_promotion(:'base'::jsonb || jsonb_build_object('id', :'p3', 'eveningMode', 'any', 'eveningSeats', 2, 'visible', true, 'maxUses', null)) is not null as x \gset
select admin_save_promotion(jsonb_build_object('title', 'Zapiecek', 'serviceId', :'sv', 'variantId', :'v1', 'price', 120, 'eveningMode', 'none')) as pz \gset
select admin_save_sauna_settings('{"price": 60}') is not null as x \gset
set test.uid = :'ANIA';
select pg_temp.expect_error(format('select therapist_save_promotion(%L)', jsonb_build_object('promotion', :'base'::jsonb || jsonb_build_object('id', :'p3'))), 'dodał do tej promocji saunę', 'promocję z sauną zmienia właściciel');
set test.uid = :'ALA';
select book_promotion(:'p3', :'room2', :'ta', pg_temp.at(:'d'::date, '13:00'), :'d'::date)->>'bookingId' as bs \gset
select book_promotion(:'pz', :'room1', :'ta', pg_temp.at(:'d'::date, '11:45'))->>'bookingId' as bz \gset
set test.uid = :'ANIA';
select pg_temp.expect_error(format('select therapist_edit_visit(%L, %L)', :'bs', jsonb_build_object('start', pg_temp.at(:'d'::date, '17:00'))), 'w pakiecie z sauną', 'pakietu z sauną nie przenosi');
select pg_temp.expect_error(format('select therapist_cancel_visit(%L)', :'bs'), 'w pakiecie z sauną', 'ani nie odwołuje');
select pg_temp.expect_error(format('select therapist_edit_visit(%L, %L)', :'bz', '{"price": "1"}'), 'promocja Zapiecka', 'ceny z promocji Zapiecka nie zmienia');
select pg_temp.check((select (m->>'package')::boolean and not (m->>'promoLocked')::boolean from jsonb_array_elements(app_day_agenda(:'d'::date)->'massages') m where m->>'bookingId' = :'bs')
  and (select (m->>'promoLocked')::boolean from jsonb_array_elements(app_day_agenda(:'d'::date)->'massages') m where m->>'bookingId' = :'bz'), 'plan dnia mówi aplikacji, co jest zablokowane');

-- wyłącznik „Sam zarządza”, potem właściciel za masażystę
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
update providers set self_manage = false where id = :'ta';
\c - tester
\ir _helpers.sql
set role authenticated; set test.uid = :'ANIA';
select pg_temp.expect_error(format('select therapist_edit_visit(%L, %L)', :'bz', '{"note": "x"}'), 'wyłączona', 'wyłącznik: wizyty');
select pg_temp.expect_error(format('select therapist_save_promotion(%L)', jsonb_build_object('promotion', :'base'::jsonb)), 'wyłączona', 'wyłącznik: promocje');
select pg_temp.check(jsonb_array_length(therapist_promotions()) = 2, 'swoje promocje dalej widzi');
set test.uid = :'OWNER';
select therapist_edit_visit(:'bz', '{"price": "111", "notify": false}');
select pg_temp.check((t_b(:'bz')->>'price')::numeric = 111 and t_msgs(:'ANIA', 'Zmiana wizyty%cena%') = 1, 'właściciel zmienia wizytę Ani, ona dostaje wiadomość');
select pg_temp.check(therapist_add_visit(jsonb_build_object('id', :'td', 'serviceId', :'sv', 'variantId', :'v1', 'start', pg_temp.at(:'d'::date, '10:00'), 'name', 'Pan Adam')) is not null, 'właściciel wpisuje klienta Darkowi');
reset role; reset test.uid; set role anon;
select pg_temp.expect_error(format('select therapist_cancel_visit(%L)', :'bz'), 'permission denied', 'bez logowania brak dostępu');
reset role;
\c - postgres
\ir _helpers.sql
-- masażysta przestaje robić ten masaż albo znika
update providers set active = false where id = :'ta';
select pg_temp.check((select promotion_json(pr)->>'state' from promotions pr where id = :'p1') = 'unavailable', 'nieaktywna osoba: promocja znika klientom');
select pg_temp.check(not (select bool_or(has_function_privilege('authenticated', oid, 'execute')) from pg_proc where proname in ('visit_for_edit', 'visit_tell', 'visit_phone')), 'pomocnicze niedostępne z aplikacji');
