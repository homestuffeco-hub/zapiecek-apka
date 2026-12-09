-- Testy migracji 0027: karnety u konkretnego masażysty.
\ir _helpers.sql
create function public.t_msgs() returns setof push_messages language sql security definer as 'select * from push_messages';
create function public.t_balp(p uuid, pr uuid) returns int language sql security definer as 'select dukat_balance(p, pr)';
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}'),
  ('00000000-0000-0000-0000-00000000d002', 'sergiej@example.com', now(), '{"full_name": "Siergiej"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set ANIA '00000000-0000-0000-0000-00000000d001'
\set SER '00000000-0000-0000-0000-00000000d002'
select md5('zapiecek:t-ania')::uuid as tania, md5('zapiecek:t-siergiej')::uuid as tsier,
       md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60,
       md5('zapiecek:s-sauna-wieczor')::uuid as sauna,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 13 hours') at time zone 'Europe/Warsaw' as mon13,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 15 hours') at time zone 'Europe/Warsaw' as mon15 \gset
insert into provider_shifts (provider_id, during) values (md5('zapiecek:t-siergiej')::uuid, tstzrange(:'mon13'::timestamptz - interval '1 hour', :'mon13'::timestamptz + interval '5 hours'));

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_link_therapist_account(:'tania', 'ania@example.com') as x \gset
select admin_link_therapist_account(:'tsier', 'sergiej@example.com') as x \gset

-- ===== Masażystka układa swój karnet =====
set test.uid = :'ANIA';
select pg_temp.expect_error(format('select therapist_save_pass_offer(%L)', jsonb_build_object('title', 'Sauna', 'serviceId', :'sauna', 'entries', 5, 'price', 200)),
  'tylko na masaż', 'masażystka nie zrobi karnetu na saunę');
select therapist_save_pass_offer(jsonb_build_object('title', 'Ania: 5 × relaks 60 min', 'serviceId', :'relaks', 'variantId', :'v60',
  'entries', 5, 'price', 700, 'validMonths', 6)) as off \gset
select pg_temp.check((select (o->>'therapistId') = :'tania' and o->>'therapist' = 'Ania' from jsonb_array_elements(app_pass_shop()->'offers') o where o->>'id' = :'off'),
  'w sklepie: karnet „u: Ania”');
set test.uid = :'SER';
select pg_temp.expect_error(format('select therapist_save_pass_offer(%L)', jsonb_build_object('id', :'off', 'title', 'Moje', 'serviceId', :'relaks', 'entries', 5, 'price', 1)),
  'Nie ma takiego karnetu w Twojej ofercie', 'Siergiej nie zmieni karnetu Ani');
select pg_temp.expect_error(format('select therapist_pass_offer_action(%L, %L)', :'off', 'hide'), 'Nie ma takiego karnetu', 'Siergiej nie ukryje karnetu Ani');

-- ===== Klientka zamawia, masażystka oznacza jako opłacony =====
set test.uid = :'A';
select order_pass(jsonb_build_object('offerId', :'off'))->>'id' as ps \gset
set test.uid = :'ANIA';
select pg_temp.check(exists (select 1 from t_msgs() where user_id = :'ANIA' and title like 'Nowe zamówienie karnetu%' and route = '/moje-karnety'),
  'masażystka dostaje powiadomienie o zamówieniu jej karnetu');
select pg_temp.check((select jsonb_array_length(x->'pending') = 1 and x->'pending'->0->>'holderName' = 'Ala Nowak' from therapist_passes() x),
  'masażystka widzi zamówienie do opłacenia z imieniem klientki');
set test.uid = :'SER';
select pg_temp.expect_error(format('select therapist_mark_pass_paid(%L, %L)', :'ps', 'cash'), 'nie czeka na płatność', 'Siergiej nie oznaczy karnetu Ani jako opłacony');
set test.uid = :'ANIA';
select therapist_mark_pass_paid(:'ps', 'card')->>'status' as st \gset
select pg_temp.check(:'st' = 'active' and exists (select 1 from t_msgs() where user_id = :'A' and title like 'Karnet gotowy%'),
  'masażystka oznacza opłacony → klientka dostaje „Karnet gotowy”');
select pg_temp.check(t_balp(:'A', :'tania') = 700 and t_balp(:'A', null) = 50, 'zakup karnetu Ani: 700 dukatów w portfelu u Ani');

-- ===== Karnet działa tylko u Ani =====
set test.uid = :'A';
select pg_temp.check((select x->>'therapist' = 'Ania' from jsonb_array_elements(app_my_passes()) x where x->>'id' = :'ps'), 'Moje karnety: widać, że u Ani');
select pg_temp.expect_error(format('select book_appointment(%L, %L, %L, %L, %L, null, %L, %L)', :'relaks', md5('zapiecek:g2')::uuid, :'tsier', :'mon13', '{}', :'v60', :'ps'),
  'tylko u: Ania', 'karnet Ani nie działa na masaż u Siergieja');
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, :'tania'::uuid, :'mon13'::timestamptz, '{}', null, :'v60'::uuid, :'ps'::uuid) as b1 \gset
select pg_temp.check((select x->>'left' = '4' from jsonb_array_elements(app_my_passes()) x where x->>'id' = :'ps'), 'karnet Ani na masaż u Ani: zostały 4 wejścia');

-- ===== Właściciel =====
set test.uid = :'OWNER';
select admin_save_pass_offer(jsonb_build_object('title', 'Siergiej: 3 × relaks', 'serviceId', :'relaks', 'entries', 3, 'price', 450, 'providerId', :'tsier')) as off2 \gset
select pg_temp.check((select o->>'therapist' = 'Siergiej' from jsonb_array_elements(admin_pass_offers()) o where o->>'id' = :'off2'), 'właściciel układa karnet u wybranego masażysty');
select admin_save_pass_offer(jsonb_build_object('title', 'Zapiecek: 3 × relaks', 'serviceId', :'relaks', 'entries', 3, 'price', 480)) as off3 \gset
select pg_temp.check((select o->'therapistId' = 'null'::jsonb from jsonb_array_elements(admin_pass_offers()) o where o->>'id' = :'off3'), 'karnet Zapiecka: u każdego masażysty');
set test.uid = :'ANIA';
select pg_temp.check(therapist_pass_offer_action(:'off', 'delete') = 'archived', 'karnet ze sprzedażą trafia do archiwum, nie znika');

-- ===== Bezpieczeństwo =====
set test.uid = :'A';
select pg_temp.expect_error($q$select therapist_passes()$q$, 'nie jest kontem masażysty', 'klient nie ma panelu karnetów');
select pg_temp.expect_error(format('select pass_offer_save(%L, null)', '{}'), 'permission denied', 'funkcja wewnętrzna niedostępna');
reset role; reset test.uid;
set role anon;
select pg_temp.expect_error($q$select therapist_passes()$q$, 'permission denied', 'niezalogowany nic nie zobaczy');
reset role;
