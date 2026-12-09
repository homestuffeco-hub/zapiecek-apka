-- Testy migracji 0025: własne ceny i czasy masażysty, sprawdzane przy rezerwacji.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set ANIA '00000000-0000-0000-0000-00000000d001'
select md5('zapiecek:t-ania')::uuid as tania, md5('zapiecek:t-siergiej')::uuid as tsier,
       md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60, md5('zapiecek:v-relaks-90')::uuid as v90,
       (select id from services where category = 'masaz' and id <> md5('zapiecek:s-relaks')::uuid and active and archived_at is null
          and exists (select 1 from service_variants v where v.service_id = services.id and v.active) order by sort limit 1) as other,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 13 hours') at time zone 'Europe/Warsaw' as mon13,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 15 hours') at time zone 'Europe/Warsaw' as mon15 \gset
select (select id from service_variants where service_id = :'other' and active order by sort, duration_minutes limit 1) as ov \gset
-- Siergiej dochodzi: dyżur w poniedziałek 12–18
insert into provider_shifts (provider_id, during) values (md5('zapiecek:t-siergiej')::uuid, tstzrange(:'mon13'::timestamptz - interval '1 hour', :'mon13'::timestamptz + interval '5 hours'));
create function public.t_unit(b uuid) returns numeric language sql security definer as
  'select unit_price from booking_items where booking_id = b and service_id is not null';

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_link_therapist_account(:'tania', 'ania@example.com') as x \gset

-- ===== Masażystka ustawia swój cennik =====
set test.uid = :'ANIA';
select therapist_set_price(jsonb_build_object('variantId', :'v60', 'price', 150))->>'price' as p60 \gset
select pg_temp.check(:'p60'::numeric = 150, 'masażystka: własna cena masażu 60 min (150 zł zamiast 170 zł)');
select therapist_set_price(jsonb_build_object('variantId', :'v90', 'offered', false)) is not null as x \gset
select pg_temp.check((select (t->'prices'->:'v60'->>'price')::numeric = 150 and t->'prices'->:'v90'->>'offered' = 'false'
  from jsonb_array_elements(app_catalog()->'therapists') t where t->>'id' = :'tania'), 'katalog dla klientów pokazuje cennik masażystki');
select pg_temp.check((select t->'prices' = '{}'::jsonb from jsonb_array_elements(app_catalog()->'therapists') t where t->>'id' = :'tsier'),
  'inny masażysta bez zmian — ceny Zapiecka');
select pg_temp.expect_error(format('select therapist_set_price(%L)', jsonb_build_object('id', :'tsier', 'variantId', :'v60', 'price', 1)), 'tylko swój cennik', 'cudzego cennika nie zmieni');
select pg_temp.expect_error(format('select therapist_set_price(%L)', jsonb_build_object('variantId', :'v60', 'price', -5)), 'od 0 do 5000', 'cena ujemna odrzucona');
select pg_temp.expect_error(format('select therapist_set_price(%L)', jsonb_build_object('variantId', :'v60', 'price', 6000)), 'od 0 do 5000', 'cena ponad 5000 zł odrzucona');
select pg_temp.expect_error(format('select therapist_set_price(%L)', jsonb_build_object('variantId', :'v60', 'price', 'dużo')), 'liczbą', 'cena musi być liczbą');
select pg_temp.expect_error($q$select therapist_set_price('{"variantId": "00000000-0000-0000-0000-000000000000", "price": 1}')$q$, 'Nie ma takiego wariantu', 'nieistniejący wariant odrzucony');

-- ===== Rezerwacja liczy cenę masażystki =====
set test.uid = :'A';
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, :'tania'::uuid, :'mon13'::timestamptz, '{}', null, :'v60'::uuid) as b1 \gset
select pg_temp.check(t_unit(:'b1') = 150, 'rezerwacja u Ani: zapisana cena 150 zł');
select book_appointment(:'relaks'::uuid, md5('zapiecek:g2')::uuid, :'tsier'::uuid, :'mon13'::timestamptz, '{}', null, :'v60'::uuid) as b2 \gset
select pg_temp.check(t_unit(:'b2') = 170, 'rezerwacja u Siergieja: cena Zapiecka 170 zł');
select pg_temp.expect_error(format('select book_appointment(%L, %L, %L, %L, %L, null, %L)', :'relaks', md5('zapiecek:g1')::uuid, :'tania', :'mon15', '{}', :'v90'),
  'nie robi masażu 90 min', 'Ania nie robi 90 min — rezerwacja odrzucona');

-- ===== Zmiana cennika nie rusza zarezerwowanych wizyt =====
set test.uid = :'ANIA';
select therapist_set_price(jsonb_build_object('variantId', :'v60', 'price', 199)) is not null as x \gset
select pg_temp.check(t_unit(:'b1') = 150, 'podwyżka po rezerwacji: wizyta zostaje za 150 zł');
select therapist_set_price(jsonb_build_object('variantId', :'v60', 'price', null)) is not null as x \gset
select pg_temp.check((select t->'prices' ? :'v60' from jsonb_array_elements(app_catalog()->'therapists') t where t->>'id' = :'tania') = false,
  'pusta cena = powrót do ceny Zapiecka');

-- ===== Które masaże robię =====
select therapist_set_service(jsonb_build_object('serviceId', :'other', 'on', false)) is null as x \gset
select pg_temp.check((select not (t->>'allServices')::boolean and not (t->'serviceIds' ? :'other') and t->'serviceIds' ? :'relaks'
  from jsonb_array_elements(app_catalog()->'therapists') t where t->>'id' = :'tania'), 'masażystka wyłącza jeden masaż, reszta zostaje');
set test.uid = :'A';
select pg_temp.expect_error(format('select book_appointment(%L, %L, %L, %L, %L, null, %L)', :'other', md5('zapiecek:g1')::uuid, :'tania', :'mon15', '{}', :'ov'),
  'nie wykonuje', 'masażu, którego nie robi, nie da się zarezerwować');
set test.uid = :'ANIA';
select therapist_set_service(jsonb_build_object('serviceId', :'other', 'on', true)) is null as x \gset
select pg_temp.check((select (t->>'allServices')::boolean from jsonb_array_elements(app_catalog()->'therapists') t where t->>'id' = :'tania'),
  'włączony z powrotem — znów „wszystkie masaże”');

-- ===== Klient, właściciel, bez logowania =====
set test.uid = :'A';
select pg_temp.expect_error(format('select therapist_set_price(%L)', jsonb_build_object('variantId', :'v60', 'price', 1)), 'nie jest kontem masażysty', 'klient nie ma cennika');
select pg_temp.expect_error(format('select provider_price(%L, %L)', :'tania', :'v60'), 'permission denied', 'funkcje wewnętrzne niedostępne');
set test.uid = :'OWNER';
select therapist_set_price(jsonb_build_object('id', :'tsier', 'variantId', :'v60', 'price', 160))->>'price' as sp \gset
select pg_temp.check(:'sp'::numeric = 160, 'właściciel ustawia cenę masażysty');
reset role; reset test.uid;
set role anon;
select pg_temp.expect_error(format('select therapist_set_price(%L)', jsonb_build_object('variantId', :'v60', 'price', 1)), 'permission denied', 'niezalogowany nie zmieni cennika');
reset role;
