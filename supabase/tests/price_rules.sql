-- Testy migracji 0077: ceny zależne od dnia, okresu i godzin (Zapiecek i każdy masażysta) — edycja na maxa, partia 8.
-- Bez 0077 większość linii daje FAIL albo ERROR (nie ma tabeli price_rules ani funkcji reguł).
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
\set NOBODY '00000000-0000-0000-0000-000000000999'
select md5('zapiecek:t-ania')::uuid as ta, md5('zapiecek:t-darek')::uuid as td, md5('zapiecek:s-relaks')::uuid as relaks,
       md5('zapiecek:v-relaks-60')::uuid as v60, md5('zapiecek:v-relaks-90')::uuid as v90,
       md5('zapiecek:s-aroma')::uuid as aroma, md5('zapiecek:v-aroma-60')::uuid as va60,
       md5('zapiecek:g1')::uuid as g1, md5('zapiecek:g2')::uuid as g2 \gset
select admin_link_therapist_account(:'ta', 'ania@example.com') as x \gset
select admin_link_therapist_account(:'td', 'darek@example.com') as x \gset
-- dyżury obojga: od jutra przez 20 dni, 08:00–23:59 (żadnych stałych godzin)
select (now() at time zone 'Europe/Warsaw')::date + 1 as d1 \gset
delete from availability_rules where provider_id in (:'ta', :'td');
insert into provider_shifts (provider_id, during) select x, tstzrange(pg_temp.at(:'d1'::date + n, '08:00'), pg_temp.at(:'d1'::date + n, '23:59'), '[)')
  from unnest(array[:'ta', :'td']::uuid[]) x, generate_series(0, 19) n;
update providers set all_services = true where id in (:'ta', :'td');
select pg_temp.next_dow(1) as mon, pg_temp.next_dow(3) as wed, pg_temp.next_dow(6) as sat, pg_temp.next_dow(7) as sun, pg_temp.next_dow(6) + 7 as sat2 \gset
-- wiele wizyt jednej klientki i brak przerw: ten test liczy tylko ceny
update locations set settings = jsonb_set(coalesce(settings, '{}'), '{massage}', '{"maxOpen": 100, "breakMin": 0}');
update resources set buffer_minutes = 0 where kind = 'massage_room';
-- własny masaż Darka
insert into services (location_id, name, category, model, duration_minutes, price, active, provider_id)
  values (current_location(), 'Masaż Darka', 'masaz', 'appointment', 60, 200, true, :'td') returning id as ds \gset
insert into service_variants (service_id, duration_minutes, price, sort) values (:'ds', 60, 200, 0) returning id as dv \gset
-- masaż bez wariantów czasu i masaż bez ceny
insert into services (location_id, name, category, model, duration_minutes, price, active)
  values (current_location(), 'Masaż bez wariantów', 'masaz', 'appointment', 60, 100, true) returning id as plain \gset
insert into services (location_id, name, category, model, duration_minutes, price, active)
  values (current_location(), 'Masaż bez ceny', 'masaz', 'appointment', 60, null, true) returning id as nop \gset
create function public.t_unit(b uuid) returns numeric language sql security definer as
  'select unit_price from booking_items where booking_id = b and service_id is not null';
create function public.t_at(p_prov uuid, p_service uuid, p_variant uuid, p_at timestamptz) returns numeric language plpgsql security definer as
  $f$ begin return provider_price_at(p_prov, p_service, p_variant, p_at); end $f$;
create function public.t_cancel(b uuid) returns void language sql security definer as
  $f$ update bookings set status = 'cancelled' where id = b; update resource_reservations set active = false where booking_id = b $f$;
-- cena zapisana przy prawdziwej rezerwacji; wizyta jest potem odwołana, żeby termin był wolny dla następnej próby
create function public.t_book(p_prov uuid, p_room uuid, p_service uuid, p_variant uuid, p_at timestamptz) returns numeric language plpgsql as
  $f$ declare b uuid; n numeric; begin
    b := book_appointment(p_service, p_room, p_prov, p_at, '{}', null, p_variant);
    n := t_unit(b); perform t_cancel(b); return n;
  end $f$;

\c - tester
\ir _helpers.sql
set role authenticated;

-- ===== 1. Bez reguł: ceny jak dotąd
set test.uid = :'ALA';
select t_book(:'ta', :'g1', :'relaks', :'v60', pg_temp.at(:'mon'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 170, 'bez reguł: poniedziałek u Ani 170 zł');
select t_book(:'ta', :'g1', :'relaks', :'v60', pg_temp.at(:'sat'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 170, 'bez reguł: sobota u Ani 170 zł');
select pg_temp.check(app_catalog()->'priceRules' = '[]'::jsonb, 'katalog bez reguł: priceRules = []');

-- ===== 2. Zapiecek: weekend +20 zł
set test.uid = :'OWNER';
select admin_save_price_rule('{"rule": {"name": " Weekend ", "kind": "amount", "value": 20, "weekdays": [7, 6, 6]}}') as res \gset
select :'res'::jsonb->'rule' as rw, :'res'::jsonb->'rule'->>'id' as weekend \gset
select pg_temp.check((:'rw'::jsonb - 'id' - 'createdAt') = '{"providerId": null, "serviceId": null, "variantId": null, "name": "Weekend", "kind": "amount", "value": 20, "weekdays": [6, 7], "startsOn": null, "endsOn": null, "hourFrom": null, "hourTo": null, "active": true}'::jsonb,
  'reguła wraca z zapisu ze wszystkimi polami (nazwa przycięta, dni bez powtórzeń)');
select pg_temp.check((:'rw'::jsonb->>'createdAt')::timestamptz between now() - interval '1 minute' and now() + interval '1 minute', 'createdAt to prawdziwy czas');
select pg_temp.check(:'res'::jsonb->'rules' = jsonb_build_array(:'rw'::jsonb), 'zapis oddaje też całą listę');
select pg_temp.check(admin_price_rules()->'rules' = jsonb_build_array(:'rw'::jsonb), 'admin_price_rules: ta sama reguła');
set test.uid = :'ALA';
select t_book(:'ta', :'g1', :'relaks', :'v60', pg_temp.at(:'sat'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 190, 'weekend +20: sobota 190 zł');
select t_book(:'ta', :'g1', :'relaks', :'v60', pg_temp.at(:'sun'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 190, 'weekend +20: niedziela (7) 190 zł');
select t_book(:'ta', :'g1', :'relaks', :'v60', pg_temp.at(:'mon'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 170, 'weekend +20: poniedziałek bez zmian');
select pg_temp.check(t_at(:'ta', :'relaks', :'v60', pg_temp.at(:'sat'::date, '00:00')) = 190 and t_at(:'ta', :'relaks', :'v60', pg_temp.at(:'sat'::date, '00:00') - interval '1 minute') = 170,
  'granica dnia liczona w Polsce: piątek 23:59 zwykła cena, sobota 00:00 weekend');
select pg_temp.check(t_at(:'ta', :'relaks', :'v60', pg_temp.at(:'sun'::date, '23:30')) = 190 and t_at(:'ta', :'relaks', :'v60', pg_temp.at(:'mon'::date, '00:30')) = 170,
  'niedziela 23:30 to jeszcze weekend, poniedziałek 00:30 już nie');

-- ===== 3. Ania: poniedziałki −10 %
set test.uid = :'ANIA';
select therapist_save_price_rule('{"rule": {"name": "Poniedziałki", "kind": "percent", "value": -10, "weekdays": [1]}}') as res \gset
select :'res'::jsonb->'rule'->>'id' as amon \gset
select pg_temp.check(:'res'::jsonb->'rule'->>'providerId' = :'ta' and jsonb_array_length(:'res'::jsonb->'rules') = 1, 'reguła Ani należy do Ani');
select therapist_price_rules() as res \gset
select pg_temp.check(:'res'::jsonb->>'providerId' = :'ta' and (:'res'::jsonb->>'canEdit')::boolean and jsonb_array_length(:'res'::jsonb->'rules') = 1
  and :'res'::jsonb->'zapiecek'->0->>'id' = :'weekend', 'Ania widzi swoje reguły i reguły Zapiecka');
set test.uid = :'ALA';
select t_book(:'ta', :'g1', :'relaks', :'v60', pg_temp.at(:'mon'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 153, 'Ania w poniedziałek: 170 − 10 % = 153 zł');
select t_book(:'td', :'g2', :'relaks', :'v60', pg_temp.at(:'mon'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 170, 'Darek w poniedziałek: 170 zł (reguła Ani go nie dotyczy)');
select t_book(:'ta', :'g1', :'relaks', :'v60', pg_temp.at(:'sat'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 190, 'Ania w sobotę: jej reguła nie pasuje, działa weekend Zapiecka (190)');

-- ===== 4. Własna reguła masażystki wygrywa z regułą Zapiecka
set test.uid = :'ANIA';
select therapist_save_price_rule('{"rule": {"name": "Mój weekend", "kind": "amount", "value": 30, "weekdays": [6, 7]}}')->'rule'->>'id' as awe \gset
set test.uid = :'ALA';
select t_book(:'ta', :'g1', :'relaks', :'v60', pg_temp.at(:'sat'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 200, 'Ania w sobotę: jej +30 zamiast +20 Zapiecka, bez sumowania (200)');
select t_book(:'td', :'g2', :'relaks', :'v60', pg_temp.at(:'sat'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 190, 'Darek w sobotę dalej 190 zł');

-- ===== 5. Reguła dokładniejsza wygrywa z ogólną
set test.uid = :'OWNER';
select admin_save_price_rule(jsonb_build_object('rule', jsonb_build_object('name', 'Relaks 60', 'kind', 'amount', 'value', 5, 'serviceId', :'relaks', 'variantId', :'v60', 'weekdays', '[6]'::jsonb)))->'rule'->>'id' as rv60 \gset
set test.uid = :'ALA';
select t_book(:'td', :'g2', :'relaks', :'v60', pg_temp.at(:'sat'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 175, 'reguła na 60 min (+5) wygrywa z weekendem (+20): 175');
select t_book(:'td', :'g2', :'relaks', :'v90', pg_temp.at(:'sat'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 260, '90 min dalej z regułą weekendową: 240 + 20 = 260');
select t_book(:'ta', :'g1', :'relaks', :'v60', pg_temp.at(:'sat'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 200, 'ogólna reguła Ani wygrywa nawet z dokładniejszą regułą Zapiecka');
set test.uid = :'OWNER';
select admin_save_price_rule(jsonb_build_object('rule', jsonb_build_object('name', 'Relaks', 'kind', 'amount', 'value', 7, 'serviceId', :'relaks', 'weekdays', '[6]'::jsonb)))->'rule'->>'id' as rserv \gset
select pg_temp.check(t_at(:'td', :'relaks', :'v90', pg_temp.at(:'sat'::date, '13:00')) = 247 and t_at(:'td', :'relaks', :'v60', pg_temp.at(:'sat'::date, '13:00')) = 175
  and t_at(:'td', :'aroma', :'va60', pg_temp.at(:'sat'::date, '13:00')) = 200, 'kolejność: czas > masaż > wszystkie masaże');
select admin_delete_price_rule(jsonb_build_object('ruleId', :'rserv')) as res \gset
select pg_temp.check(jsonb_array_length(:'res'::jsonb->'rules') = 2, 'usunięcie oddaje listę bez tej reguły');
select admin_delete_price_rule(jsonb_build_object('ruleId', :'rv60')) is not null as x \gset

-- ===== 6. Reguła z datami przed bezterminową
select admin_save_price_rule(jsonb_build_object('rule', jsonb_build_object('name', 'Święta', 'kind', 'amount', 'value', 50, 'startsOn', :'sat', 'endsOn', :'sat')))->'rule' as rsw \gset
select :'rsw'::jsonb->>'id' as swieta \gset
select pg_temp.check(:'rsw'::jsonb->>'startsOn' = :'sat' and :'rsw'::jsonb->>'endsOn' = :'sat', 'daty wracają jako RRRR-MM-DD');
-- nowsza bezterminowa nie może wygrać z terminową
select admin_save_price_rule('{"rule": {"name": "Weekend nowszy", "kind": "amount", "value": 25, "weekdays": [6, 7]}}')->'rule'->>'id' as wnew \gset
set test.uid = :'ALA';
select t_book(:'td', :'g2', :'relaks', :'v60', pg_temp.at(:'sat'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 220, 'reguła na konkretną sobotę (+50) wygrywa z weekendem: 220');
select t_book(:'td', :'g2', :'relaks', :'v60', pg_temp.at(:'sat2'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 195, 'tydzień później: z dwóch równych reguł działa nowsza (+25)');
select pg_temp.check(t_at(:'td', :'relaks', :'v60', pg_temp.at(:'sat'::date, '00:00')) = 220 and t_at(:'td', :'relaks', :'v60', pg_temp.at(:'sat'::date, '23:59')) = 220
  and t_at(:'td', :'relaks', :'v60', pg_temp.at(:'sat'::date + 1, '00:00')) = 195, 'okres liczy się razem z ostatnim dniem');
set test.uid = :'OWNER';
select admin_delete_price_rule(jsonb_build_object('ruleId', :'wnew')) is not null as x \gset

-- ===== 7. Godziny [od, do)
select admin_save_price_rule('{"rule": {"name": "Wieczór", "kind": "amount", "value": 10, "hourFrom": "18:00", "hourTo": "22:00"}}')->'rule' as rh \gset
select :'rh'::jsonb->>'id' as evening \gset
select pg_temp.check(:'rh'::jsonb->>'hourFrom' = '18:00' and :'rh'::jsonb->>'hourTo' = '22:00' and :'rh'::jsonb->'weekdays' = '[]'::jsonb, 'godziny wracają jako GG:MM, brak dni = codziennie');
set test.uid = :'ALA';
select t_book(:'td', :'g2', :'relaks', :'v60', pg_temp.at(:'wed'::date, '19:00')) as p \gset
select pg_temp.check(:'p'::numeric = 180, 'wieczór +10: 19:00 za 180');
select t_book(:'td', :'g2', :'relaks', :'v60', pg_temp.at(:'wed'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 170, 'wieczór +10 nie działa o 13:00');
select t_book(:'td', :'g2', :'relaks', :'v60', pg_temp.at(:'wed'::date, '22:00')) as p \gset
select pg_temp.check(:'p'::numeric = 170, 'wieczór +10 nie działa już o 22:00');
select t_book(:'td', :'g2', :'relaks', :'v60', pg_temp.at(:'wed'::date, '18:00')) as p \gset
select pg_temp.check(:'p'::numeric = 180, 'wieczór +10 działa od 18:00');
set test.uid = :'OWNER';
select admin_save_price_rule(jsonb_build_object('rule', jsonb_build_object('id', :'evening', 'hourTo', '24:00')))->'rule' as rh \gset
select pg_temp.check(:'rh'::jsonb->>'hourTo' = '24:00' and t_at(:'td', :'relaks', :'v60', pg_temp.at(:'wed'::date, '23:59')) = 180, 'godzina „do” 24:00 = do północy');
-- 28.03.2027 (niedziela, zmiana na czas letni): 18:00 = 16:00 UTC, wcześniej tego dnia weekend +20; 02.11.2027 (wtorek, zimowy): 18:00 = 17:00 UTC
select pg_temp.check(t_at(:'td', :'relaks', :'v60', '2027-03-28 16:00+00') = 180 and t_at(:'td', :'relaks', :'v60', '2027-03-28 15:59+00') = 190
  and t_at(:'td', :'relaks', :'v60', '2027-11-02 17:00+00') = 180 and t_at(:'td', :'relaks', :'v60', '2027-11-02 16:59+00') = 170, 'zmiana czasu: 18:00 w Polsce latem i zimą');

-- ===== 8. Zmiana i wyłączenie reguły
select admin_save_price_rule(jsonb_build_object('rule', jsonb_build_object('id', :'evening', 'active', false)))->'rule' as rh \gset
select pg_temp.check(:'rh'::jsonb->>'active' = 'false' and :'rh'::jsonb->>'name' = 'Wieczór' and (:'rh'::jsonb->>'value')::numeric = 10 and :'rh'::jsonb->>'hourFrom' = '18:00',
  'zmiana jednego pola: reszta reguły zostaje');
set test.uid = :'ALA';
select t_book(:'td', :'g2', :'relaks', :'v60', pg_temp.at(:'wed'::date, '19:00')) as p \gset
select pg_temp.check(:'p'::numeric = 170, 'wyłączona reguła nie zmienia ceny');
set test.uid = :'ANIA';
select pg_temp.check(not exists (select 1 from jsonb_array_elements(therapist_price_rules()->'zapiecek') x where x->>'id' = :'evening'), 'wyłączonej reguły Zapiecka masażystka nie widzi');
set test.uid = :'OWNER';
select pg_temp.check(exists (select 1 from jsonb_array_elements(admin_price_rules()->'rules') x where x->>'id' = :'evening'), 'właściciel widzi także wyłączone');
select admin_save_price_rule(jsonb_build_object('rule', jsonb_build_object('id', :'swieta', 'endsOn', null)))->'rule' as rh \gset
select pg_temp.check(:'rh'::jsonb->'endsOn' = 'null'::jsonb and :'rh'::jsonb->>'startsOn' = :'sat', 'null czyści datę „do”');
select admin_delete_price_rule(jsonb_build_object('ruleId', :'swieta')) is not null as x \gset

-- ===== 9. Zaokrąglanie, dno 0 zł, masaż bez czasów i bez ceny
set test.uid = :'ANIA';
select therapist_set_price(jsonb_build_object('variantId', :'v60', 'price', 155)) is not null as x \gset
set test.uid = :'ALA';
select t_book(:'ta', :'g1', :'relaks', :'v60', pg_temp.at(:'mon'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 140, 'procent od własnej ceny masażystki: 155 − 10 % = 139,50 → 140');
set test.uid = :'ANIA';
select therapist_set_price(jsonb_build_object('variantId', :'v60', 'price', null)) is not null as x \gset
select therapist_save_price_rule('{"rule": {"name": "Gratis", "kind": "amount", "value": -500, "weekdays": [3]}}')->'rule'->>'id' as gratis \gset
select pg_temp.check(t_at(:'ta', :'relaks', :'v60', pg_temp.at(:'wed'::date, '13:00')) = 0, 'obniżka większa niż cena daje 0 zł, nie minus');
select therapist_delete_price_rule(jsonb_build_object('ruleId', :'gratis')) as res \gset
select pg_temp.check(jsonb_array_length(:'res'::jsonb->'rules') = 2, 'masażystka usuwa swoją regułę');
set test.uid = :'ALA';
select t_book(:'td', :'g2', :'plain', null, pg_temp.at(:'sat'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 120, 'masaż bez wariantów czasu też liczy regułę: 100 + 20');
select t_book(:'td', :'g2', :'nop', null, pg_temp.at(:'sat'::date, '13:00')) is null as x \gset
select pg_temp.check(:'x'::boolean, 'masaż bez ceny zostaje bez ceny');
select t_book(:'td', :'g2', :'ds', :'dv', pg_temp.at(:'sat'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 220, 'własny masaż Darka: ogólna reguła Zapiecka, gdy Darek nie ma swojej');

-- ===== 10. Właściciel rezerwuje bez osoby
set test.uid = :'OWNER';
select t_book(null, :'g1', :'relaks', :'v60', pg_temp.at(:'sat'::date, '13:00')) as p \gset
select pg_temp.check(:'p'::numeric = 190, 'rezerwacja właściciela bez masażysty: reguła Zapiecka (190)');

-- ===== 11. Wizyta z telefonu, zmiana masażu, przeniesienie, promocja
set test.uid = :'ANIA';
select therapist_add_visit(jsonb_build_object('serviceId', :'relaks', 'variantId', :'v60', 'start', pg_temp.at(:'sat'::date, '10:00'), 'resourceId', :'g1', 'name', 'Pani Ewa')) as av \gset
select pg_temp.check(t_unit(:'av') = 200, 'masażystka dopisuje wizytę w sobotę: cena z jej reguły (200)');
select therapist_add_visit(jsonb_build_object('serviceId', :'relaks', 'variantId', :'v60', 'start', pg_temp.at(:'sat'::date, '12:00'), 'resourceId', :'g1', 'name', 'Pani Iga', 'price', 111)) as av2 \gset
select pg_temp.check(t_unit(:'av2') = 111, 'cena wpisana ręcznie wygrywa z regułą');
select therapist_edit_visit(:'av', jsonb_build_object('variantId', :'v90')) is null as x \gset
select pg_temp.check(t_unit(:'av') = 270, 'masażystka zmienia czas na 90 min: 240 + 30');
select therapist_edit_visit(:'av', jsonb_build_object('start', pg_temp.at(:'mon'::date, '10:00'))) is null as x \gset
select pg_temp.check(t_unit(:'av') = 270, 'masażystka przenosi na poniedziałek: cena bez zmian');
select therapist_edit_visit(:'av', jsonb_build_object('start', pg_temp.at(:'sat'::date, '14:00'), 'variantId', :'v60')) is null as x \gset
select pg_temp.check(t_unit(:'av') = 200, 'zmiana masażu razem z terminem: liczy się nowy dzień');
set test.uid = :'ALA';
select book_appointment(:'relaks', :'g2', :'td', pg_temp.at(:'sat'::date, '16:00'), '{}', null, :'v60') as b1 \gset
select book_appointment(:'relaks', :'g2', :'td', pg_temp.at(:'wed'::date, '10:00'), '{}', null, :'v60') as b2 \gset
set test.uid = :'OWNER';
select admin_edit_massage(:'b1', jsonb_build_object('variantId', :'v90')) is null as x \gset
select pg_temp.check(t_unit(:'b1') = 260, 'właściciel zmienia czas sobotniej wizyty: 240 + 20');
select admin_edit_massage(:'b1', jsonb_build_object('variantId', :'v60', 'price', 99)) is null as x \gset
select pg_temp.check(t_unit(:'b1') = 99, 'ręczna cena właściciela wygrywa z regułą');
select admin_edit_booking(:'b2', jsonb_build_object('start', pg_temp.at(:'sat'::date, '18:00'))) is null as x \gset
select pg_temp.check(t_unit(:'b2') = 170, 'przeniesienie na sobotę nie zmienia ceny');
select book_appointment(:'relaks', :'g1', null, pg_temp.at(:'sat'::date, '20:00'), '{}', null, :'v60') as b3 \gset
select admin_edit_massage(:'b3', jsonb_build_object('variantId', :'v90')) is null as x \gset
select pg_temp.check(t_unit(:'b3') = 260, 'wizyta bez osoby: zmiana czasu też liczy regułę');
select admin_edit_massage(:'b3', jsonb_build_object('serviceId', :'plain')) is null as x \gset
select pg_temp.check(t_unit(:'b3') = 120, 'zmiana na masaż bez wariantów czasu: 100 + 20');
select admin_save_promotion(jsonb_build_object('title', 'Relaks taniej', 'serviceId', :'relaks', 'variantId', :'v60', 'eveningMode', 'none', 'price', 129,
  'validFrom', (now() at time zone 'Europe/Warsaw')::date, 'validTo', (now() at time zone 'Europe/Warsaw')::date + 30, 'dukaty', true)) as promo \gset
set test.uid = :'ALA';
select book_promotion(:'promo', :'g2', :'td', pg_temp.at(:'sat'::date, '10:00'))->>'bookingId' as bp \gset
select pg_temp.check(t_unit(:'bp') = 129, 'rezerwacja z promocji w sobotę: cena promocji, bez reguły');
set test.uid = :'OWNER';
select admin_edit_massage(:'bp', jsonb_build_object('variantId', :'v90')) is null as x \gset
select pg_temp.check(t_unit(:'bp') = 129, 'zmiana czasu wizyty z promocji: cena promocji zostaje');
-- zmiana reguły nie rusza zapisanych wizyt
select admin_save_price_rule(jsonb_build_object('rule', jsonb_build_object('id', :'weekend', 'value', 40))) is not null as x \gset
select pg_temp.check(t_unit(:'b3') = 120, 'zmiana reguły nie rusza zapisanych wizyt');
select admin_save_price_rule(jsonb_build_object('rule', jsonb_build_object('id', :'weekend', 'value', 20))) is not null as x \gset

-- ===== 12. Katalog
select admin_save_price_rule(jsonb_build_object('rule', jsonb_build_object('name', 'Przyszły tydzień', 'kind', 'percent', 'value', 5.5, 'serviceId', :'aroma', 'startsOn', :'sat2')))->'rule'->>'id' as future \gset
select admin_save_price_rule('{"rule": {"name": "Dawno temu", "kind": "amount", "value": 1, "startsOn": "2026-01-01", "endsOn": "2026-01-02"}}')->'rule'->>'id' as past \gset
reset role; reset test.uid;
set role anon;
select app_catalog() as cat \gset
select pg_temp.check((select jsonb_agg(x->>'id') from jsonb_array_elements(:'cat'::jsonb->'priceRules') x) = jsonb_build_array(:'future', :'awe', :'amon', :'weekend'),
  'katalog bez logowania: aktywne reguły Zapiecka i Ani we właściwej kolejności, bez wyłączonych i zakończonych');
select pg_temp.check((:'cat'::jsonb->'priceRules'->0->>'value')::numeric = 5.5 and :'cat'::jsonb->'priceRules'->1->>'providerId' = :'ta', 'katalog: wartość z częścią dziesiętną i właściciel reguły');
select pg_temp.check((select bool_and(t->'prices' = '{}'::jsonb) from jsonb_array_elements(:'cat'::jsonb->'therapists') t), 'katalog: reguły nie trafiają do „prices”');
select pg_temp.check((select (v->>'price')::numeric = 170 from jsonb_array_elements(:'cat'::jsonb->'services') s, jsonb_array_elements(s->'variants') v where v->>'id' = :'v60'), 'katalog: zwykła cena bez zmian');

-- ===== 13. Bez logowania
select pg_temp.expect_error('select ' || f, 'permission denied', 'bez logowania niedostępne: ' || f) from unnest(array['therapist_price_rules(''{}'')', 'therapist_save_price_rule(''{}'')',
  'therapist_delete_price_rule(''{}'')', 'admin_price_rules()', 'admin_save_price_rule(''{}'')', 'admin_delete_price_rule(''{}'')']) f;
select pg_temp.expect_error($q$delete from price_rules$q$, 'permission denied', 'bez logowania tabela tylko do odczytu');
reset role;

-- ===== 14. Komunikaty walidacji
set role authenticated;
set test.uid = :'OWNER';
create function pg_temp.bad(p_change jsonb, p_needle text, p_name text) returns text language sql as $$
  select pg_temp.expect_error(format('select admin_save_price_rule(%L)', jsonb_build_object('rule', '{"name": "Test", "kind": "amount", "value": 10}'::jsonb || p_change)), p_needle, p_name) $$;
select pg_temp.bad('{"name": "  "}', 'Podaj nazwę reguły (do 60 znaków).', 'pusta nazwa');
select pg_temp.bad(jsonb_build_object('name', repeat('a', 61)), 'Podaj nazwę reguły (do 60 znaków).', 'nazwa 61 znaków');
select pg_temp.bad('{"value": 0}', 'Podaj kwotę albo procent różny od zera.', 'wartość 0');
select pg_temp.bad('{"value": 0.001}', 'Podaj kwotę albo procent różny od zera.', 'wartość, która po zaokrągleniu jest zerem');
select pg_temp.bad('{"value": "dużo"}', 'Podaj kwotę albo procent różny od zera.', 'wartość tekstem');
select pg_temp.bad('{"kind": "mnożnik"}', 'Podaj kwotę albo procent różny od zera.', 'nieznany rodzaj');
select pg_temp.bad('{"kind": "percent", "value": -100}', 'Obniżka nie może być większa niż 100 %.', 'procent −100');
select pg_temp.bad('{"kind": "percent", "value": 1001}', 'Procent: najwyżej 1000.', 'procent 1001');
select pg_temp.bad('{"value": 5001}', 'Kwota: od -5000 do 5000 zł.', 'kwota 5001');
select pg_temp.bad('{"value": -1e30}', 'Kwota: od -5000 do 5000 zł.', 'kwota ogromna: komunikat, nie błąd bazy');
select pg_temp.bad('{"weekdays": [8]}', 'Dni tygodnia: liczby od 1 (poniedziałek) do 7 (niedziela).', 'dzień 8');
select pg_temp.bad('{"weekdays": [0]}', 'Dni tygodnia: liczby', 'dzień 0 (niedziela to 7)');
select pg_temp.bad('{"weekdays": "6"}', 'Dni tygodnia: liczby', 'dni nie jako lista');
select pg_temp.bad('{"startsOn": "2027-01-02", "endsOn": "2027-01-01"}', 'Data „do” nie może być wcześniejsza niż „od”.', 'daty odwrotnie');
select pg_temp.bad('{"startsOn": "2027-02-30"}', 'Sprawdź datę', 'dzień, którego nie ma');
select pg_temp.bad('{"hourFrom": "18:00", "hourTo": "18:00"}', 'Godzina „do” musi być późniejsza niż „od”.', 'godzina do = od');
select pg_temp.bad('{"hourFrom": "18:00"}', 'Podaj obie godziny albo żadnej.', 'jedna godzina');
select pg_temp.bad('{"hourFrom": "18:00", "hourTo": "25:00"}', 'Godziny wpisz tak: 18:00.', 'godzina 25:00');
select pg_temp.bad(jsonb_build_object('serviceId', :'aroma', 'variantId', :'v60'), 'Ten czas nie pasuje do wybranego masażu.', 'czas innego masażu');
select pg_temp.bad(jsonb_build_object('variantId', :'v60'), 'Ten czas nie pasuje do wybranego masażu.', 'czas bez masażu');
select pg_temp.bad('{"serviceId": "zepsute"}', 'Ten masaż nie należy do Ciebie ani do Zapiecka.', 'zły numer masażu nie zmienia się w „wszystkie masaże”');
select pg_temp.bad('{"cena": 5}', 'Nieznane pole: cena.', 'nieznane pole reguły');
select pg_temp.bad(jsonb_build_object('id', :'NOBODY'), 'Nie ma takiej reguły.', 'zmiana reguły, której nie ma');
select pg_temp.bad(jsonb_build_object('id', :'amon'), 'Nie ma takiej reguły.', 'reguły masażystki nie zmienia się jako reguły Zapiecka');
select pg_temp.expect_error($q$select admin_save_price_rule('{"rule": {}, "id": 1}')$q$, 'Nieznane pole: id.', 'nieznane pole obok reguły');
select pg_temp.expect_error($q$select admin_save_price_rule('{}')$q$, 'Nieprawidłowe dane.', 'brak reguły');
select pg_temp.expect_error(format('select admin_delete_price_rule(%L)', jsonb_build_object('ruleId', :'amon')), 'Nie ma takiej reguły.', 'cudzej reguły nie da się usunąć jako reguły Zapiecka');

-- ===== 15. Uprawnienia
set test.uid = :'ANIA';
select pg_temp.expect_error(format('select therapist_save_price_rule(%L)', jsonb_build_object('rule', jsonb_build_object('name', 'X', 'kind', 'amount', 'value', 1, 'serviceId', :'ds'))),
  'Ten masaż nie należy do Ciebie ani do Zapiecka.', 'Ania nie ustawi reguły na własny masaż Darka');
select pg_temp.expect_error(format('select therapist_save_price_rule(%L)', jsonb_build_object('rule', jsonb_build_object('id', :'weekend', 'value', 1))), 'Nie ma takiej reguły.', 'Ania nie zmieni reguły Zapiecka');
select pg_temp.expect_error(format('select therapist_delete_price_rule(%L)', jsonb_build_object('ruleId', :'weekend')), 'Nie ma takiej reguły.', 'Ania nie usunie reguły Zapiecka');
select pg_temp.expect_error($q$select admin_save_price_rule('{"rule": {"name": "X", "kind": "amount", "value": 1}}')$q$, 'Tylko właściciel', 'Ania nie dodaje reguł Zapiecka');
select pg_temp.expect_error('select admin_price_rules()', 'Tylko właściciel', 'Ania nie otwiera listy właściciela');
select pg_temp.expect_error(format('select admin_delete_price_rule(%L)', jsonb_build_object('ruleId', :'weekend')), 'Tylko właściciel', 'Ania nie usuwa jako właściciel');
select pg_temp.expect_error($q$update price_rules set value = 1$q$, 'permission denied', 'zapis wprost do tabeli odrzucony');
select pg_temp.expect_error(format('select provider_price(%L, %L)', :'ta', :'v60'), 'permission denied', 'provider_price istnieje i dalej jest wewnętrzna');
select pg_temp.expect_error(format('select provider_price_at(%L, %L, %L, now())', :'ta', :'relaks', :'v60'), 'permission denied', 'provider_price_at jest wewnętrzna');
select pg_temp.expect_error($q$select price_rule_save('{}', null)$q$, 'permission denied', 'price_rule_save jest wewnętrzna');
set test.uid = :'DAREK';
select pg_temp.expect_error(format('select therapist_price_rules(%L)', jsonb_build_object('id', :'ta')), 'tylko swój cennik', 'Darek nie otworzy reguł Ani');
select pg_temp.expect_error(format('select therapist_save_price_rule(%L)', jsonb_build_object('id', :'ta', 'rule', '{"name": "X", "kind": "amount", "value": 1}'::jsonb)), 'tylko swój cennik', 'Darek nie doda reguły Ani');
select pg_temp.expect_error(format('select therapist_delete_price_rule(%L)', jsonb_build_object('ruleId', :'amon')), 'Nie ma takiej reguły.', 'Darek nie usunie reguły Ani');
select therapist_save_price_rule(jsonb_build_object('rule', jsonb_build_object('name', 'Mój masaż', 'kind', 'amount', 'value', 15, 'serviceId', :'ds', 'variantId', :'dv')))->'rule'->>'id' as dr \gset
select pg_temp.check(t_at(:'td', :'ds', :'dv', pg_temp.at(:'mon'::date, '13:00')) = 215, 'Darek ustawia regułę na swój masaż');
set test.uid = :'ALA';
select pg_temp.expect_error('select therapist_price_rules()', 'nie jest kontem masażysty', 'klientka nie ma reguł');
set test.uid = :'OWNER';
select therapist_save_price_rule(jsonb_build_object('id', :'ta', 'rule', jsonb_build_object('id', :'amon', 'value', -20)))->'rule' as rh \gset
select pg_temp.check((:'rh'::jsonb->>'value')::numeric = -20 and :'rh'::jsonb->>'providerId' = :'ta', 'właściciel zmienia regułę Ani');
select admin_set_therapist_self(:'ta', false) is null as x \gset
set test.uid = :'ANIA';
select pg_temp.expect_error(format('select therapist_save_price_rule(%L)', jsonb_build_object('rule', jsonb_build_object('id', :'amon', 'value', -5))), 'Samodzielna zmiana oferty jest teraz wyłączona', 'wyłączone samodzielne zmiany: zapis odrzucony');
select pg_temp.expect_error(format('select therapist_delete_price_rule(%L)', jsonb_build_object('ruleId', :'amon')), 'Samodzielna zmiana oferty jest teraz wyłączona', 'wyłączone samodzielne zmiany: usunięcie odrzucone');
select pg_temp.check(not (therapist_price_rules()->>'canEdit')::boolean and jsonb_array_length(therapist_price_rules()->'rules') = 2, 'Ania dalej czyta swoje reguły (canEdit = false)');
set test.uid = :'OWNER';
select pg_temp.check((therapist_price_rules(jsonb_build_object('id', :'ta'))->>'canEdit')::boolean, 'właściciel dalej może zmieniać (canEdit = true)');
select therapist_delete_price_rule(jsonb_build_object('id', :'ta', 'ruleId', :'amon')) as res \gset
select pg_temp.check(jsonb_array_length(:'res'::jsonb->'rules') = 1, 'właściciel usuwa regułę Ani');
reset role; reset test.uid;

-- ===== 16. Usunięty czas masażu zabiera regułę, zamiast zrobić z niej regułę na wszystko; każde miejsce liczy cenę tą samą funkcją
\c - postgres
\ir _helpers.sql
insert into service_variants (service_id, duration_minutes, price, sort) values (:'relaks', 45, 130, 9) returning id as v45 \gset
insert into price_rules (location_id, service_id, variant_id, name, kind, value) values (current_location(), :'relaks', :'v45', 'Tylko 45', 'amount', 9);
delete from service_variants where id = :'v45';
select pg_temp.check(not exists (select 1 from price_rules where name = 'Tylko 45'), 'usunięty czas masażu usuwa swoją regułę');
select pg_temp.check((select count(*) = 4 and bool_and(prosrc like '%provider_price_at(%' and prosrc not like '%provider_price(%') from pg_proc
  where pronamespace = 'public'::regnamespace and proname in ('book_appointment', 'admin_edit_massage', 'therapist_edit_visit', 'therapist_add_visit')), 'cztery miejsca zapisu ceny używają provider_price_at');
select pg_temp.check((select not prosecdef from pg_proc where oid = 'app_catalog(boolean)'::regprocedure), 'app_catalog dalej działa z prawami pytającego');
