-- Testy migracji 0084: bon „masaż + wejście na saunę tego samego dnia” z podziałem kwoty, który ustala właściciel.
\ir _helpers.sql
create function public.t_vouchers() returns setof vouchers language sql security definer as 'select * from vouchers';
create function public.t_bookings() returns setof bookings language sql security definer as 'select * from bookings';
create function public.t_items() returns setof booking_items language sql security definer as 'select * from booking_items';
create function public.t_balp(p uuid, pr uuid) returns int language sql security definer as 'select dukat_balance(p, pr)';
create function public.t_due(p uuid) returns numeric language sql security definer as 'select booking_due(p)';
create function public.t_price(p uuid) returns numeric language sql security definer as 'select booking_price(p)';
create function public.t_taken(d date) returns int language sql security definer as
  $$select coalesce((select session_taken(id) from sessions where kind = 'sauna_evening' and evening_date = d), 0)$$;
create function public.t_evenings(d date) returns bigint language sql security definer as
  $$select count(distinct b.id) from bookings b join booking_items i on i.booking_id = b.id join sessions s on s.id = i.session_id where s.kind = 'sauna_evening' and s.evening_date = d and b.status <> 'cancelled'$$;
create function public.t_live(p uuid) returns bigint language sql security definer as 'select count(*) from voucher_redemptions where voucher_id = p and undone_at is null';
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'bartek@example.com', now(), '{"full_name": "Bartek"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}'),
  ('00000000-0000-0000-0000-00000000d002', 'sergiej@example.com', now(), '{"full_name": "Siergiej"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
\set ANIA '00000000-0000-0000-0000-00000000d001'
\set SER '00000000-0000-0000-0000-00000000d002'
select md5('zapiecek:t-ania')::uuid as tania, md5('zapiecek:t-siergiej')::uuid as tsier, md5('zapiecek:g1')::uuid as g1, md5('zapiecek:g2')::uuid as g2,
       md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60, md5('zapiecek:s-sauna-wieczor')::uuid as sauna,
       (now() at time zone 'Europe/Warsaw')::date as today,
       (select id from voucher_offers where kind = 'service' and variant_id = md5('zapiecek:v-relaks-60')::uuid limit 1) as offer60,
       (select id from services where category = 'wydarzenie' and archived_at is null order by sort limit 1) as evtype,
       date_trunc('week', now() at time zone 'Europe/Warsaw')::date + 7 as mon, date_trunc('week', now() at time zone 'Europe/Warsaw')::date + 8 as tue,
       date_trunc('week', now() at time zone 'Europe/Warsaw')::date + 9 as wed, date_trunc('week', now() at time zone 'Europe/Warsaw')::date + 11 as fri \gset
insert into provider_shifts (provider_id, during)
  select p, tstzrange(pg_temp.at(d, '08:00'), pg_temp.at(d, '22:00'), '[)')
  from unnest(array[:'tania'::uuid, :'tsier'::uuid]) p, unnest(array[:'mon'::date, :'tue'::date, :'wed'::date]) d;

\c - tester
\ir _helpers.sql
create function pg_temp.q(fn text, p jsonb) returns text language sql as $$ select format('select %I(%L::jsonb)', fn, p) $$;
-- oferta tak, jak widzi ją właściciel (z podziałem)
create function pg_temp.offer(p text) returns jsonb language sql as $$ select o from jsonb_array_elements(admin_voucher_offers()->'offers') o where o->>'id' = p $$;
create function pg_temp.parts(p text, m numeric, s numeric) returns boolean language sql as $$
  select (o->>'massagePart')::numeric = m and (o->>'saunaPart')::numeric = s and m + s = (o->>'price')::numeric and (o->>'evening')::boolean from pg_temp.offer(p) o $$;
set role authenticated;
set test.uid = :'OWNER';
select admin_save_sauna_settings('{"price": 60}') is not null as x \gset
select admin_link_therapist_account(:'tania', 'ania@example.com') as x \gset
select admin_link_therapist_account(:'tsier', 'sergiej@example.com') as x \gset
select admin_save_loyalty_settings('{"earnPerZloty": 3}') is not null as x \gset
select therapist_save_loyalty(jsonb_build_object('id', :'tania', 'earnPerZloty', 2)) is not null as x \gset

-- ===== 1. Oferta i podział =====
select jsonb_build_object('kind', 'service', 'title', 'Relaks + sauna u Ani', 'price', 170, 'serviceId', :'relaks', 'variantId', :'v60', 'people', 1) as base \gset
select admin_save_voucher_offer(:'base'::jsonb || jsonb_build_object('evening', true, 'providerId', :'tania')) as oe \gset
select pg_temp.check(pg_temp.parts(:'oe', 110, 60), 'bez podziału: sauna 60 zł (cena wejścia), masaż reszta 110 zł');
select :'base'::jsonb || jsonb_build_object('id', :'oe', 'evening', true) as eb \gset
select admin_save_voucher_offer(:'eb'::jsonb || '{"massagePart": 100, "saunaPart": "70,00"}') as x \gset
select pg_temp.check(pg_temp.parts(:'oe', 100, 70), 'właściciel ustala podział 100 / 70');
select pg_temp.expect_error(pg_temp.q('admin_save_voucher_offer', :'eb'::jsonb || '{"massagePart": 100, "saunaPart": 60}'), 'Za masaż i za saunę muszą razem dać cenę bonu.', 'suma inna niż cena odrzucona');
select pg_temp.expect_error(pg_temp.q('admin_save_voucher_offer', :'eb'::jsonb || '{"massagePart": 170}'), 'muszą razem dać cenę bonu', 'tylko jedna część odrzucona');
select pg_temp.expect_error(pg_temp.q('admin_save_voucher_offer', :'eb'::jsonb || '{"massagePart": 180, "saunaPart": -10}'), 'muszą razem dać cenę bonu', 'część ujemna odrzucona');
select pg_temp.expect_error(pg_temp.q('admin_save_voucher_offer', '{"kind": "amount", "title": "X", "price": 100, "evening": true}'), 'Bon z sauną musi być bonem na masaż.', 'sauna przy bonie na kwotę odrzucona');
select pg_temp.expect_error(pg_temp.q('admin_save_voucher_offer', '{"kind": "service", "title": "X", "price": 100, "evening": true}'), 'musi być bonem na masaż', 'sauna przy bonie bez wskazanego masażu odrzucona');
select pg_temp.expect_error(pg_temp.q('admin_save_voucher_offer', jsonb_build_object('kind', 'service', 'title', 'X', 'price', 100, 'evening', true, 'serviceId', :'sauna')),
  'musi być bonem na masaż', 'sauna przy bonie na sam wieczór odrzucona');
select pg_temp.expect_error(pg_temp.q('admin_save_voucher_offer', :'eb'::jsonb || '{"evening": "tak"}'), 'Nieprawidłowe dane', 'evening: tylko tak albo nie');
select admin_save_voucher_offer(:'base'::jsonb || jsonb_build_object('id', :'oe', 'title', 'Relaks i sauna')) as x \gset
select pg_temp.check(pg_temp.parts(:'oe', 100, 70) and pg_temp.offer(:'oe')->>'title' = 'Relaks i sauna' and pg_temp.offer(:'oe')->>'therapistId' = :'tania',
  'zapis ze starej aplikacji (bez nowych pól) zostawia saunę i podział');
set test.uid = :'ANIA';
select jsonb_build_object('id', :'oe', 'kind', 'service', 'title', 'Relaks z sauną', 'serviceId', :'relaks', 'variantId', :'v60') as at \gset
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', jsonb_build_object('offer', :'at'::jsonb || '{"massagePart": 170, "saunaPart": 0}')), 'Podział kwoty na masaż i saunę ustala właściciel.', 'Ania nie zmieni podziału');
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', jsonb_build_object('offer', :'at'::jsonb || '{"price": 170, "evening": false}')), 'ustala właściciel', 'Ania nie wyłączy sauny');
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', jsonb_build_object('offer', :'base'::jsonb || '{"evening": true}')), 'ustala właściciel', 'Ania nie utworzy bonu z sauną');
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', jsonb_build_object('offer', :'at'::jsonb || '{"price": 200}')), 'Cenę bonu z sauną ustala właściciel.', 'Ania nie zmieni ceny bonu z sauną');
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', jsonb_build_object('offer', :'at'::jsonb || '{"people": 5}')), 'ustala właściciel', 'Ania nie doda osób (więcej osób = więcej wejść na saunę)');
select therapist_save_voucher_offer(jsonb_build_object('offer', :'at'::jsonb)) as x \gset
select pg_temp.check((select o->>'title' = 'Relaks z sauną' and (o->>'massagePart')::numeric = 100 and (o->>'saunaPart')::numeric = 70 and (o->>'price')::numeric = 170
  from jsonb_array_elements(therapist_voucher_offers()->'offers') o where o->>'id' = :'oe'), 'Ania zmienia nazwę: cena i podział zostają, Ania je widzi');
select therapist_save_voucher_offer(jsonb_build_object('offer', :'at'::jsonb || '{"price": 170, "people": 1}')) as x \gset
select pg_temp.check((select (o->>'massagePart')::numeric = 100 from jsonb_array_elements(therapist_voucher_offers()->'offers') o where o->>'id' = :'oe'), 'ta sama cena odesłana przez Anię przechodzi');
select therapist_save_voucher_offer(jsonb_build_object('offer', '{"kind": "amount", "title": "Bon 100 zł u Ani", "price": 100}'::jsonb)) as oam \gset
select pg_temp.check((select not (o->>'evening')::boolean and o->'massagePart' = 'null'::jsonb from jsonb_array_elements(therapist_voucher_offers()->'offers') o where o->>'id' = :'oam'),
  'zwykły bon Ani bez zmian');
set test.uid = :'OWNER';
select admin_save_voucher_offer(:'base'::jsonb || jsonb_build_object('id', :'oe', 'price', 200)) as x \gset
select pg_temp.check(pg_temp.parts(:'oe', 140, 60), 'nowa cena 200 zł bez podziału: liczy się od nowa 140 / 60');
select admin_save_voucher_offer(:'base'::jsonb || jsonb_build_object('id', :'oe', 'evening', false)) as x \gset
select pg_temp.check((select not (o->>'evening')::boolean and o->'massagePart' = 'null'::jsonb and o->'saunaPart' = 'null'::jsonb from pg_temp.offer(:'oe') o), 'bez sauny nie ma podziału');
select admin_save_voucher_offer(:'eb'::jsonb || '{"price": 170.50, "massagePart": 110.25, "saunaPart": 60.25}') as x \gset
select pg_temp.check(pg_temp.parts(:'oe', 110.25, 60.25), 'podział z groszami');
select admin_save_voucher_offer(:'base'::jsonb || '{"title": "Dla dwojga z sauną", "price": 100, "people": 2, "evening": true}') as oz \gset
select pg_temp.check(pg_temp.parts(:'oz', 0, 100), 'sauna nigdy nie przekracza ceny bonu (2 × 60 zł, bon 100 zł)');
select admin_save_voucher_offer(:'base'::jsonb || jsonb_build_object('id', :'oz', 'title', 'Dla dwojga z sauną', 'price', 300, 'people', 2)) as x \gset
select pg_temp.check(pg_temp.parts(:'oz', 180, 120) and pg_temp.offer(:'oz')->'therapistId' = 'null'::jsonb, 'bon Zapiecka dla 2 osób: 180 / 120');
-- zmiana samej liczby osób: podział liczy się od nowa, chyba że właściciel poda własny
select admin_save_voucher_offer(:'base'::jsonb || '{"title": "Zmiana liczby osób", "evening": true}') as op \gset
select :'base'::jsonb || jsonb_build_object('id', :'op', 'title', 'Zmiana liczby osób') as pb \gset
select pg_temp.check(pg_temp.parts(:'op', 110, 60), 'przed zmianą liczby osób: 110 / 60');
select admin_save_voucher_offer(:'pb'::jsonb || '{"people": 2}') as x \gset
select pg_temp.check(pg_temp.parts(:'op', 50, 120) and (pg_temp.offer(:'op')->>'people')::int = 2, '1 → 2 osoby bez podziału: sauna 2 × 60 zł, masaż reszta 50 zł');
select admin_save_voucher_offer(:'pb'::jsonb || '{"people": 3}') as x \gset
select pg_temp.check(pg_temp.parts(:'op', 0, 170), '3 osoby: sauna najwyżej tyle, ile cena bonu');
select admin_save_voucher_offer(:'pb'::jsonb || '{"people": 2, "massagePart": 100, "saunaPart": 70}') as x \gset
select pg_temp.check(pg_temp.parts(:'op', 100, 70) and (pg_temp.offer(:'op')->>'people')::int = 2, 'zmiana liczby osób z własnym podziałem: zostaje 100 / 70');

-- ===== 2. Sklep i uprawnienia kolumn =====
set test.uid = :'A';
select pg_temp.check((select (o->>'evening')::boolean and not (o ? 'massagePart') and not (o ? 'saunaPart') from jsonb_array_elements(app_voucher_shop()->'offers') o where o->>'id' = :'oe'), 'sklep: z sauną, bez podziału kwoty');
select pg_temp.check((select not (o->>'evening')::boolean from jsonb_array_elements(app_voucher_shop()->'offers') o where o->>'id' = :'offer60'), 'sklep: zwykły bon bez sauny');
select pg_temp.expect_error('select massage_part from voucher_offers', 'permission denied', 'klient nie odczyta części za masaż z tabeli');
select pg_temp.expect_error('select sauna_part from voucher_offers', 'permission denied', 'klient nie odczyta części za saunę z tabeli');
select pg_temp.check((select count(*) > 0 from (select id, title, price, evening from voucher_offers) q), 'pozostałe kolumny oferty czytelne jak dotąd');
reset role;
set role anon;
select pg_temp.expect_error('select massage_part from voucher_offers', 'permission denied', 'niezalogowany nie odczyta podziału');
reset role;
set role authenticated;

-- ===== 3. Zamówienie, zapłata, dukaty =====
set test.uid = :'A';
select order_voucher(jsonb_build_object('offerId', :'oe')) as ord \gset
select :'ord'::jsonb->>'id' as v1 \gset
select pg_temp.check((:'ord'::jsonb->>'evening')::boolean and not (:'ord'::jsonb ? 'massagePart') and not (:'ord'::jsonb ? 'eveningBookingId'), 'klientka widzi „z sauną”, nie widzi podziału');
select pg_temp.check((select evening and massage_part = 110.25 and sauna_part = 60.25 and provider_id = :'tania' from t_vouchers() where id = :'v1'), 'bon zapamiętuje saunę, podział i masażystkę z oferty');
set test.uid = :'ANIA';
select therapist_mark_voucher_paid(jsonb_build_object('voucherId', :'v1', 'with', 'cash')) as paid \gset
select pg_temp.check((:'paid'::jsonb->>'massagePart')::numeric = 110.25 and (:'paid'::jsonb->>'saunaPart')::numeric = 60.25, 'Ania widzi podział na sprzedanym bonie');
select pg_temp.check(t_balp(:'A', :'tania') = 220, 'dukaty u Ani: 110,25 zł × 2 = 220');
select pg_temp.check(t_balp(:'A', null) = 50 + 180, 'dukaty w Zapiecku: 60,25 zł × 3 = 180 (+50 powitalnych)');
set test.uid = :'A';
select order_voucher(jsonb_build_object('offerId', :'oe'))->>'id' as v2 \gset
set test.uid = :'ANIA';
select therapist_mark_voucher_paid(jsonb_build_object('voucherId', :'v2', 'with', 'card')) as x \gset
select pg_temp.check(t_balp(:'A', :'tania') = 440 and t_balp(:'A', null) = 410, 'drugi bon: znowu dwa portfele');
set test.uid = :'OWNER';
select admin_cancel_voucher(:'v2', 'zwrot') as x \gset
select pg_temp.check(t_balp(:'A', :'tania') = 220 and t_balp(:'A', null) = 230, 'anulowany bon: dukaty zabrane z obu portfeli');
set test.uid = :'A';
select order_voucher(jsonb_build_object('offerId', :'oz'))->>'id' as vz \gset
set test.uid = :'OWNER';
select admin_mark_voucher_paid(:'vz', 'cash') as x \gset
select pg_temp.check(t_balp(:'A', null) = 230 + 900 and t_balp(:'A', :'tania') = 220, 'bon Zapiecka z sauną: całość w portfelu Zapiecka');
-- zmiana oferty nie rusza sprzedanego bonu
select admin_save_voucher_offer(:'eb'::jsonb || '{"price": 180}') as x \gset
select pg_temp.check((select value = 170.50 and massage_part = 110.25 from t_vouchers() where id = :'v1') and pg_temp.parts(:'oe', 120, 60), 'nowa cena w ofercie nie zmienia sprzedanego bonu');

-- ===== 4. Zapłata za masaż: wieczór tego samego dnia =====
set test.uid = :'A';
select book_appointment(:'relaks'::uuid, :'g1'::uuid, :'tania'::uuid, pg_temp.at(:'mon', '13:00'), '{}', 'Babcia Zosia', :'v60'::uuid) as m1 \gset
select t_taken(:'mon') as taken0 \gset
select pay_booking_with_voucher(:'m1', :'v1') as pay \gset
select :'pay'::jsonb->>'evening' as e1 \gset
select pg_temp.check((:'pay'::jsonb->>'toPay')::numeric = 0 and :'pay'::jsonb->'paid' = 'null'::jsonb and :'pay'::jsonb->'voucher'->>'eveningBookingId' = :'e1' and not (:'pay'::jsonb->'voucher' ? 'massagePart'),
  'zapłacone w całości, wynik podaje rezerwację wieczoru');
select pg_temp.check((select status in ('pending', 'confirmed') and client_id = :'A' and booked_for_name = 'Babcia Zosia' and promotion_group = :'m1' and not promotion_main and promotion_id is null
  from t_bookings() where id = :'e1'), 'wieczór: na tę samą osobę, w pakiecie z masażem');
select pg_temp.check((select promotion_group = :'m1' and promotion_main and promotion_id is null from t_bookings() where id = :'m1'), 'masaż jest główną częścią pakietu');
select pg_temp.check((select count(*) = 1 and min(unit_price) = 0 and min(seats) = 1 from t_items() where booking_id = :'e1') and t_evenings(:'mon') = 1, 'wieczór tego dnia za 0 zł, 1 osoba');
select pg_temp.check(t_taken(:'mon') = :taken0 + 1, 'zajęte jedno miejsce w saunie');
select pg_temp.check((select status = 'used' and evening_booking_id = :'e1' from t_vouchers() where id = :'v1'), 'bon wykorzystany i pamięta wieczór');
select pg_temp.check(t_due(:'e1') = 0 and t_due(:'m1') = 0, 'nic do zapłaty na miejscu');
select pg_temp.check((select (x->>'package')::boolean and x->'promotion' is not distinct from 'null'::jsonb from jsonb_array_elements(app_my_bookings()) x where x->>'id' = :'e1'), 'Moje wizyty: część pakietu bez nazwy promocji');
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'m1', :'vz'), 'już opłacona bonem', 'drugi bon na tę samą wizytę odrzucony');

-- ===== 5. Rezygnacja z płatności bonem =====
select unpay_booking_voucher(:'m1') is null as x \gset
select pg_temp.check((select status = 'cancelled' and promotion_group is null and notes like '%Bon zwrócony%' from t_bookings() where id = :'e1') and t_taken(:'mon') = :taken0, 'wieczór odwołany, miejsce wolne');
select pg_temp.check((select status in ('pending', 'confirmed') and promotion_group is null and not promotion_main from t_bookings() where id = :'m1') and t_due(:'m1') = 170, 'masaż zostaje, do zapłaty 170 zł');
select pg_temp.check((select status = 'active' and evening_booking_id is null from t_vouchers() where id = :'v1') and t_live(:'v1') = 0, 'bon wraca');
select pay_booking_with_voucher(:'m1', :'v1')->>'evening' as e2 \gset
select pg_temp.check(:'e2' <> :'e1' and (select status in ('pending', 'confirmed') from t_bookings() where id = :'e2') and t_taken(:'mon') = :taken0 + 1, 'ponowna zapłata: nowy wieczór');

-- ===== 6. Właściciel przenosi wieczór: cena zostaje =====
set test.uid = :'OWNER';
select admin_move_evening_booking(:'e2', :'fri'::date) is null as x \gset
select pg_temp.check(t_price(:'e2') = 0 and t_taken(:'fri') = 1 and t_taken(:'mon') = :taken0, 'przeniesiony wieczór dalej za 0 zł');
set test.uid = :'A';
select book_sauna_evening(:'fri', 1) as plain \gset
set test.uid = :'OWNER';
select admin_move_evening_booking(:'plain', :'mon'::date) is null as x \gset
select pg_temp.check(t_price(:'plain') = 60, 'zwykły wieczór po przeniesieniu: normalna cena');
select cancel_booking(:'plain') is null as x \gset

-- ===== 7. Odwołania =====
set test.uid = :'A';
select cancel_booking(:'m1') is null as x \gset
select pg_temp.check((select bool_and(status = 'cancelled') from t_bookings() where id in (:'m1', :'e2')) and t_taken(:'fri') = 0, 'odwołany masaż odwołuje wieczór');
select pg_temp.check((select status = 'active' from t_vouchers() where id = :'v1') and t_live(:'v1') = 0, 'bon wraca po odwołaniu masażu');
select pg_temp.check((select not (x ? 'eveningBookingId') from jsonb_array_elements(app_my_vouchers()) x where x->>'id' = :'v1'), 'bon nie pokazuje odwołanego wieczoru');
select book_appointment(:'relaks'::uuid, :'g1'::uuid, :'tania'::uuid, pg_temp.at(:'mon', '13:00'), '{}', null, :'v60'::uuid) as m2 \gset
select pay_booking_with_voucher(:'m2', :'v1')->>'evening' as e3 \gset
select cancel_booking(:'e3') is null as x \gset
select pg_temp.check((select bool_and(status = 'cancelled') from t_bookings() where id in (:'m2', :'e3')), 'odwołany wieczór odwołuje masaż');
select pg_temp.check((select status = 'active' from t_vouchers() where id = :'v1') and t_live(:'v1') = 0, 'bon wraca po odwołaniu wieczoru');

-- ===== 8. Brak miejsc, dzień zamknięty, wydarzenie: nic się nie zmienia =====
set test.uid = :'OWNER';
select admin_set_sauna_evening(:'wed', true, 1) as x \gset
set test.uid = :'B';
select book_sauna_evening(:'wed', 1) as bb \gset
set test.uid = :'A';
select book_appointment(:'relaks'::uuid, :'g1'::uuid, :'tania'::uuid, pg_temp.at(:'wed', '13:00'), '{}', null, :'v60'::uuid) as mw \gset
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'mw', :'v1'), 'Brak wolnych miejsc', 'pełny wieczór: płatność bonem odrzucona');
select pg_temp.check((select status = 'active' and evening_booking_id is distinct from :'mw' from t_vouchers() where id = :'v1') and t_live(:'v1') = 0 and t_evenings(:'wed') = 1
  and (select promotion_group is null and status in ('pending', 'confirmed') from t_bookings() where id = :'mw'), 'po odmowie: bon aktywny, masaż bez zmian, bez wieczoru');
set test.uid = :'B';
select cancel_booking(:'bb') is null as x \gset
set test.uid = :'OWNER';
select admin_set_sauna_evening(:'wed', false) as x \gset
set test.uid = :'A';
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'mw', :'v1'), 'nieczynna', 'sauna zamknięta tego dnia: płatność odrzucona');
set test.uid = :'OWNER';
select admin_save_event(jsonb_build_object('typeId', :'evtype', 'title', 'Noc saunowa', 'start', pg_temp.at(:'tue', '18:00'), 'end', pg_temp.at(:'tue', '23:00'), 'capacity', 20, 'price', 90)) as ev \gset
set test.uid = :'A';
select book_appointment(:'relaks'::uuid, :'g1'::uuid, :'tania'::uuid, pg_temp.at(:'tue', '13:00'), '{}', null, :'v60'::uuid) as mt \gset
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'mt', :'v1'), 'wydarzenie', 'wydarzenie tego wieczoru: płatność odrzucona');
select pg_temp.check((select status = 'active' from t_vouchers() where id = :'v1') and t_live(:'v1') = 0 and t_evenings(:'tue') = 0, 'bon czeka na inny dzień');

-- ===== 9. Bon Zapiecka dla dwóch osób, bon Ani tylko u Ani =====
select book_appointment(:'relaks'::uuid, :'g2'::uuid, :'tsier'::uuid, pg_temp.at(:'mon', '15:00'), '{}', null, :'v60'::uuid) as ms \gset
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'ms', :'v1'), 'tylko u: Ania', 'bon Ani nie działa u Siergieja');
select pay_booking_with_voucher(:'ms', :'vz')->>'evening' as ez \gset
select pg_temp.check((select seats = 2 and unit_price = 0 from t_items() where booking_id = :'ez') and t_due(:'ez') = 0, 'bon Zapiecka dla 2 osób: 2 miejsca w saunie za 0 zł');

-- ===== 10. Obsługa cofa płatność zrobioną w aplikacji =====
select book_appointment(:'relaks'::uuid, :'g1'::uuid, :'tania'::uuid, pg_temp.at(:'mon', '13:00'), '{}', null, :'v60'::uuid) as m3 \gset
select pay_booking_with_voucher(:'m3', :'v1') as pay \gset
select :'pay'::jsonb->>'evening' as e4, :'pay'::jsonb->'voucher'->'redemptions'->-1->>'id' as r4 \gset
set test.uid = :'ANIA';
select therapist_undo_voucher_redemption(jsonb_build_object('redemptionId', :'r4')) as und \gset
select pg_temp.check(:'und'::jsonb->>'status' = 'active' and (select status = 'cancelled' from t_bookings() where id = :'e4')
  and (select status in ('pending', 'confirmed') and promotion_group is null from t_bookings() where id = :'m3'), 'Ania cofa realizację: wieczór odwołany, masaż zostaje');
-- wieczór już trwa, masaż jeszcze przed klientką
set test.uid = :'A';
select pay_booking_with_voucher(:'m3', :'v1') as pay \gset
select :'pay'::jsonb->>'evening' as e5, :'pay'::jsonb->'voucher'->'redemptions'->-1->>'id' as r5 \gset
reset role; reset test.uid;
\c - postgres
update sessions set starts_at = now() - interval '1 hour', ends_at = now() + interval '4 hours' where id = (select session_id from booking_items where booking_id = :'e5');
\c - tester
\ir _helpers.sql
create function pg_temp.q(fn text, p jsonb) returns text language sql as $$ select format('select %I(%L::jsonb)', fn, p) $$;
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error(format('select unpay_booking_voucher(%L)', :'m3'), 'Część tego pakietu już się zaczęła', 'po rozpoczęciu wieczoru klientka nie odzyska bonu');
select pg_temp.check((select status = 'used' from t_vouchers() where id = :'v1') and (select promotion_group = :'m3' from t_bookings() where id = :'e5'), 'po odmowie nic się nie zmienia');
set test.uid = :'OWNER';
select admin_undo_voucher_redemption(:r5) as x \gset
select pg_temp.check((select status in ('pending', 'confirmed') and promotion_group is null from t_bookings() where id = :'e5') and t_price(:'e5') = 60
  and (select status = 'active' and evening_booking_id is null from t_vouchers() where id = :'v1'), 'właściciel cofa w trakcie wieczoru: sauna zostaje w zwykłej cenie 60 zł');

-- ===== 11. Recepcja =====
select t_taken(:'mon') as taken1 \gset
set test.uid = :'ANIA';
select therapist_redeem_voucher(jsonb_build_object('voucherId', :'v1', 'note', 'w gabinecie')) as red \gset
select pg_temp.check(:'red'::jsonb->>'status' = 'used' and not (:'red'::jsonb ? 'eveningBookingId') and t_taken(:'mon') = :taken1, 'realizacja w gabinecie: bon wykorzystany, bez rezerwacji wieczoru');
select therapist_undo_voucher_redemption(jsonb_build_object('redemptionId', :'red'::jsonb->'redemptions'->-1->>'id')) as x \gset
select pg_temp.check(:'x'::jsonb->>'status' = 'active' and t_taken(:'mon') = :taken1, 'cofnięcie realizacji z gabinetu jak dotąd');
select therapist_redeem_voucher(jsonb_build_object('voucherId', :'v1', 'note', 'w gabinecie')) as red \gset
select :'red'::jsonb->'redemptions'->-1->>'id' as r6 \gset
set test.uid = :'OWNER';
select admin_undo_voucher_redemption(:r6) as x \gset
select pg_temp.check((select status = 'active' and evening_booking_id is null from t_vouchers() where id = :'v1') and t_live(:'v1') = 0 and t_taken(:'mon') = :taken1,
  'właściciel cofa realizację z gabinetu: bon wraca, sauna bez zmian');
select pg_temp.expect_error(format('select admin_undo_voucher_redemption(%s)', :r6), 'Nie ma czego cofać', 'drugie cofnięcie tej samej realizacji odrzucone');

-- ===== 12. Zwykłe bony po staremu =====
set test.uid = :'OWNER';
select x->>'id' as vs, x->>'code' as cs, x as sold from (select admin_sell_voucher(jsonb_build_object('offerId', :'offer60', 'paidWith', 'card')) x) t \gset
select x->>'id' as va, x->>'code' as ca from (select admin_sell_voucher('{"value": 200, "paidWith": "cash"}') x) t \gset
select pg_temp.check(not (:'sold'::jsonb->>'evening')::boolean and not (:'sold'::jsonb ? 'massagePart'), 'zwykły bon: bez sauny i podziału');
set test.uid = :'A';
select claim_voucher(:'cs')->>'ok' as x \gset
select claim_voucher(:'ca')->>'ok' as x \gset
select pay_booking_with_voucher(:'mw', :'vs') as ps \gset
select pg_temp.check(not (:'ps'::jsonb ? 'evening') and (select status = 'used' and evening_booking_id is null from t_vouchers() where id = :'vs') and t_evenings(:'wed') = 0
  and (select promotion_group is null from t_bookings() where id = :'mw'), 'zwykły bon na masaż płaci bez wieczoru');
select unpay_booking_voucher(:'mw') is null as x \gset
select pg_temp.check((select status = 'active' from t_vouchers() where id = :'vs') and (select status in ('pending', 'confirmed') from t_bookings() where id = :'mw'), 'zwykły bon: rezygnacja jak dotąd');
select pay_booking_with_voucher(:'mt', :'va') as pa \gset
select pg_temp.check((:'pa'::jsonb->>'paid')::numeric = 170 and not (:'pa'::jsonb ? 'evening') and (select balance = 30 from t_vouchers() where id = :'va'), 'bon na kwotę: 170 zł, zostaje 30 zł');

-- ===== 13. Utarg =====
-- opłacone: v1 170,50 (110,25 + 60,25) i zwykły bon Ani 100; Zapiecek: vz 300, vs 170, va 200; v2 anulowany
set test.uid = :'ANIA';
select therapist_sell_voucher(jsonb_build_object('sale', jsonb_build_object('offerId', :'oam', 'paidWith', 'blik'))) as x \gset
select therapist_revenue(:'today', :'today') as ra \gset
select pg_temp.check((:'ra'::jsonb->>'vouchersSold')::numeric = 210.25, 'utarg Ani: część za masaż 110,25 + zwykły bon 100');
select pg_temp.check(not (:'ra'::jsonb ? 'vouchersSaunaFromTherapists') and not (:'ra'::jsonb ? 'vouchersSoldTherapists'), 'utarg Ani bez sum właściciela');
set test.uid = :'OWNER';
select admin_revenue(:'today', :'today') as ro \gset
select pg_temp.check((:'ro'::jsonb->>'vouchersSold')::numeric = 940.50, 'utarg właściciela: pełne kwoty wszystkich bonów 940,50 zł');
select pg_temp.check((:'ro'::jsonb->>'vouchersSoldTherapists')::numeric = 210.25 and (:'ro'::jsonb->>'vouchersSaunaFromTherapists')::numeric = 60.25,
  'w tym masażyści 210,25 zł i sauna z ich bonów 60,25 zł (bon Zapiecka z sauną tu nie wchodzi)');

-- ===== 14. Uprawnienia =====
set test.uid = :'A';
select pg_temp.expect_error(q, 'permission denied', 'niedostępne dla klienta: ' || q)
  from unnest(array['select voucher_offer_save(''{}'', null, true)', 'select voucher_offer_save(''{}'', null)', 'select voucher_release_evening(null)', 'select voucher_undo_core(1, null)']) q;
select pg_temp.check((select count(*) = 0 from (select massage_part from vouchers) q) and (select count(*) > 0 from t_vouchers() where buyer_id = :'A'), 'klientka nie odczyta podziału swoich bonów wprost z tabeli (RLS)');
select pg_temp.expect_error(pg_temp.q('admin_save_voucher_offer', :'eb'::jsonb), 'Tylko właściciel', 'klient nie zmieni oferty');
select pg_temp.expect_error(format('select unpay_booking_voucher(%L)', :'bb'), 'Nie ma takiej rezerwacji', 'cudzej wizyty klientka nie zmieni');
reset role; reset test.uid;
set role anon;
select pg_temp.expect_error(q, 'permission denied', 'niezalogowany: ' || q)
  from unnest(array['select pay_booking_with_voucher(null, null)', 'select unpay_booking_voucher(null)', 'select admin_voucher_offers()', 'select therapist_voucher_offers()',
    'select admin_save_voucher_offer(''{}'')', 'select therapist_save_voucher_offer(''{}'')', 'select voucher_offer_save(''{}'', null, true)', 'select voucher_release_evening(null)']) q;
select pg_temp.check(exists (select 1 from jsonb_array_elements(app_voucher_shop()->'offers') o where (o->>'evening')::boolean), 'niezalogowany widzi bon z sauną w sklepie');
reset role;
