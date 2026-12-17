-- Testy migracji 0026: masażysta rozlicza swoje wizyty, ma swój utarg, osobny portfel dukatów i własne zasady programu.
\ir _helpers.sql
create function public.t_balp(p uuid, pr uuid) returns int language sql security definer as 'select dukat_balance(p, pr)';
create function public.t_vouchers() returns setof vouchers language sql security definer as 'select * from vouchers';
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
       (now() at time zone 'Europe/Warsaw')::date as today, (now() at time zone 'Europe/Warsaw')::date + 2 as d2,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 13 hours') at time zone 'Europe/Warsaw' as mon13,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 15 hours') at time zone 'Europe/Warsaw' as mon15,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '8 days 13 hours') at time zone 'Europe/Warsaw' as tue13 \gset
insert into provider_shifts (provider_id, during) values (md5('zapiecek:t-siergiej')::uuid, tstzrange(:'mon13'::timestamptz - interval '1 hour', :'mon13'::timestamptz + interval '5 hours'));

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_save_sauna_settings('{"price": 60}') is not null as x \gset
select admin_link_therapist_account(:'tania', 'ania@example.com') as x \gset
select admin_link_therapist_account(:'tsier', 'sergiej@example.com') as x \gset
set test.uid = :'A';
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, :'tania'::uuid, :'mon13'::timestamptz, '{}', null, :'v60'::uuid) as ba \gset
select book_appointment(:'relaks'::uuid, md5('zapiecek:g2')::uuid, :'tsier'::uuid, :'mon13'::timestamptz, '{}', null, :'v60'::uuid) as bs \gset
select book_sauna_evening(:'d2', 1) as bsa \gset
select pg_temp.check((select b->>'therapistId' = :'tania' from jsonb_array_elements(app_my_bookings()) b where b->>'id' = :'ba'),
  'Moje wizyty: wiadomo, u kogo masaż (portfel dukatów)');

-- ===== Masażystka rozlicza swoje wizyty =====
set test.uid = :'ANIA';
select pg_temp.check((select (m->>'due')::numeric = 170 and m->'settled' = 'null'::jsonb
  from jsonb_array_elements(app_day_agenda(:'mon13'::date)->'massages') m where m->>'bookingId' = :'ba'), 'plan dnia masażystki: do zapłaty 170 zł');
select pg_temp.expect_error(format('select admin_settle_booking(%L, 150, %L)', :'bs', 'cash'), 'Nie ma takiej rezerwacji', 'cudzej wizyty (Siergieja) nie rozliczy');
select pg_temp.expect_error(format('select admin_settle_booking(%L, 60, %L)', :'bsa', 'cash'), 'Nie ma takiej rezerwacji', 'sauny nie rozliczy');
select admin_settle_booking(:'ba', 170, 'card') as s1 \gset
select pg_temp.check((:'s1'::jsonb->>'points')::int = 170 and :'s1'::jsonb->>'wallet' = 'Ania' and (:'s1'::jsonb->'card'->>'count')::int = 1,
  'masażystka rozlicza swój masaż: +170 dukatów u Ani, pieczątka 1/7');
select pg_temp.check(t_balp(:'A', :'tania') = 170 and t_balp(:'A', null) = 50, 'dukaty w portfelu u Ani; portfel Zapiecka bez zmian (50 powitalnych)');
select pg_temp.check((select (x->>'total')::numeric = 170 and (x->>'count')::int = 1 and (x->'byMethod'->>'card')::numeric = 170 and x->'therapists' = 'null'::jsonb
  from therapist_revenue(:'today'::date, :'today'::date) x), 'utarg masażystki: tylko jej wizyty');
select pg_temp.check((select (x->'revenue'->>'total')::numeric = 170 from app_day_agenda(:'today'::date) x), 'plan dnia masażystki: jej utarg dnia');
select admin_unsettle_booking(:'ba') is not null as x \gset
select pg_temp.check(t_balp(:'A', :'tania') = 0, 'masażystka cofa swoje rozliczenie: dukaty cofnięte');
select admin_settle_booking(:'ba', 170, 'card') is not null as x \gset
select pg_temp.expect_error($q$select admin_revenue(current_date, current_date)$q$, 'Tylko właściciel', 'masażystka nie widzi utargu całego obiektu');

-- ===== Właściciel: utarg z podziałem na masażystów =====
set test.uid = :'OWNER';
select admin_settle_booking(:'bs', 170, 'cash') is not null as x \gset
select admin_settle_booking(:'bsa', 60, 'cash') is not null as x \gset
select pg_temp.check((select (x->>'total')::numeric = 400
  and (select (t->>'total')::numeric from jsonb_array_elements(x->'therapists') t where t->>'id' = :'tania') = 170
  and (select (t->>'total')::numeric from jsonb_array_elements(x->'therapists') t where t->>'id' = :'tsier') = 170
  from admin_revenue(:'today'::date, :'today'::date) x), 'utarg właściciela: całość 400 zł, osobno Ania 170 i Siergiej 170');
select pg_temp.check(t_balp(:'A', :'tsier') = 170 and t_balp(:'A', null) = 50 + 60, 'trzy portfele: u Ani, u Siergieja, w Zapiecku');

-- ===== Masażystka ustala zasady swojego programu =====
set test.uid = :'ANIA';
select pg_temp.expect_error($q$select therapist_save_loyalty('{"earnPerZloty": 0}')$q$, 'większa od zera', 'zero dukatów za 1 zł odrzucone (od 0048 bez górnego limitu)');
select pg_temp.expect_error($q$select therapist_save_loyalty('{"welcomePoints": 500}')$q$, 'Nieznane ustawienie', 'powitania masażysta nie ustawia (tylko Zapiecek)');
select pg_temp.expect_error(format('select therapist_save_loyalty(%L)', jsonb_build_object('id', :'tsier', 'enabled', false)), 'tylko swój', 'cudzego programu nie zmieni');
select therapist_save_loyalty('{"earnPerZloty": 2, "stampsVisits": 2, "rewardValue": 120, "rewardTitle": "Masaż gratis"}') as tl \gset
select pg_temp.check((:'tl'::jsonb->'settings'->>'earnPerZloty')::numeric = 2 and (:'tl'::jsonb->>'cardSizeToday')::int = 2,
  'masażystka: 2 dukaty za 1 zł, karta 2 wizyt');
select pg_temp.check((select count(*) from t_vouchers() where holder_id = :'A' and source = 'reward' and provider_id = :'tania' and value = 120) = 0,
  'z 1 pieczątką na karcie 2 — jeszcze bez nagrody');
set test.uid = :'A';
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, :'tania'::uuid, :'mon15'::timestamptz, '{}', null, :'v60'::uuid) as ba2 \gset
set test.uid = :'ANIA';
select admin_settle_booking(:'ba2', 100, 'cash') as s2 \gset
select pg_temp.check((:'s2'::jsonb->>'points')::int = 200 and (:'s2'::jsonb->>'rewards')::int = 1, 'nowe zasady: 100 zł = 200 dukatów, komplet 2 pieczątek → nagroda');
select id as vr from t_vouchers() where holder_id = :'A' and source = 'reward' and provider_id = :'tania' \gset
select pg_temp.check((select title like 'Masaż gratis u: Ania%' and value = 120 from t_vouchers() where id = :'vr'), 'nagroda: bon „Masaż gratis u: Ania” 120 zł');

-- ===== Nagroda masażystki tylko u niej; dukaty u niej tylko na jej wizyty =====
set test.uid = :'A';
select book_appointment(:'relaks'::uuid, md5('zapiecek:g2')::uuid, :'tsier'::uuid, :'mon15'::timestamptz, '{}', null, :'v60'::uuid) as bs2 \gset
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'bs2', :'vr'), 'tylko u: Ania', 'bon-nagroda Ani nie działa u Siergieja');
select pg_temp.expect_error(format('select pay_booking_with_dukaty(%L, 200)', :'bs2'), 'Masz tylko 170 dukatów u: Siergiej', 'masaż u Siergieja płaci się tylko dukatami u Siergieja (370 u Ani się nie liczy)');
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, :'tania'::uuid, :'tue13'::timestamptz, '{}', null, :'v60'::uuid) as ba3 \gset
select pg_temp.check((pay_booking_with_dukaty(:'ba3', 300)->>'wallet') = 'Ania' and t_balp(:'A', :'tania') = 170 + 200 - 300,
  'dukaty u Ani płacą za masaż u Ani');
select unpay_booking_dukaty(:'ba3') is null as x \gset
select pg_temp.check((pay_booking_with_voucher(:'ba3', :'vr')->>'paid')::numeric = 120, 'bon-nagroda Ani działa u Ani');
select app_my_wallet() as w \gset
select pg_temp.check((select (t->>'balance')::int = 370 and (t->'rules'->>'earnPerZloty')::numeric = 2
  from jsonb_array_elements(:'w'::jsonb->'therapists') t where t->>'id' = :'tania') and (:'w'::jsonb->>'balance')::int = 110,
  'portfel klienta: Zapiecek 110 dukatów, u Ani 370 (z jej zasadami)');

-- ===== Wyłączony program masażysty =====
set test.uid = :'SER';
select therapist_save_loyalty('{"enabled": false}') is not null as x \gset
set test.uid = :'OWNER';
select admin_unsettle_booking(:'bs') is not null as x \gset
select admin_settle_booking(:'bs', 170, 'cash') as s3 \gset
select pg_temp.check((:'s3'::jsonb->>'points')::int = 0 and not (:'s3'::jsonb->>'stamp')::boolean, 'program Siergieja wyłączony: bez dukatów i pieczątek');
select pg_temp.check((select count(*) from jsonb_array_elements(admin_loyalty()->'therapists') t where t->>'id' = :'tsier' and not (t->>'enabled')::boolean) = 1,
  'właściciel widzi, kto ma program wyłączony');

-- ===== Bezpieczeństwo =====
set test.uid = :'A';
select pg_temp.expect_error($q$select therapist_revenue(current_date, current_date)$q$, 'nie jest kontem masażysty', 'klient nie ma utargu');
select pg_temp.expect_error($q$select therapist_save_loyalty('{"enabled": false}')$q$, 'nie jest kontem masażysty', 'klient nie zmieni zasad masażysty');
select pg_temp.expect_error(format('select loyalty_settings_for(%L)', :'tania'), 'permission denied', 'funkcje wewnętrzne niedostępne');
reset role; reset test.uid;
set role anon;
select pg_temp.check((select jsonb_array_length(x->'therapists') >= 1 from app_my_wallet() x), 'niezalogowany widzi programy masażystów');
select pg_temp.expect_error($q$select therapist_revenue(current_date, current_date)$q$, 'permission denied', 'niezalogowany nic nie rozlicza');
reset role;

-- ===== Ważność: dukaty u masażysty też przepadają po 12 miesiącach =====
\c - postgres
\ir _helpers.sql
select set_config('push.test_now', pg_temp.at((:'today'::date + interval '13 months')::date, '10:00')::text, false) as x \gset
select push_tick() is not null as x \gset
select pg_temp.check(t_balp(:'A', :'tania') = 0 and t_balp(:'A', null) = 0, 'po 12 miesiącach przepadają dukaty w każdym portfelu');
reset push.test_now;
