-- Testy migracji 0090: sprzedany czas masażu nie znika (Z29), numer zapisu requestId (n2-8), cofnięcie płatności bonem (n2-6),
-- anulowanie bonu i karnetu z przyszłymi wizytami, kwota do oddania (n2-7). Bez 0090 pada większość linii.
-- Równoległe zapisy z tym samym numerem sprawdza osobny skrypt node (jedna sesja psql nie zrobi dwóch naraz).
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{"full_name": "Paweł Właściciel"}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'bartek@example.com', now(), '{"full_name": "Bartek Lis"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
\set ANIA '00000000-0000-0000-0000-00000000d001'
select (now() at time zone 'Europe/Warsaw')::date as today \gset
select (:'today'::date + 2)::text as d2, (:'today'::date + 3)::text as d3, (:'today'::date + 4)::text as d4, (:'today'::date + 5)::text as d5,
       md5('zapiecek:t-ania')::uuid as tania, md5('zapiecek:g1')::uuid as g1, md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60,
       md5('zapiecek:s-sauna-wieczor')::uuid as sauna, (select id from pass_offers where variant_id = md5('zapiecek:v-relaks-60')::uuid limit 1) as po60 \gset
delete from availability_rules where provider_id = :'tania';
insert into provider_shifts (provider_id, during)
  select :'tania', tstzrange(pg_temp.at(d, '08:00'), pg_temp.at(d, '22:00'), '[)') from unnest(array[:'d2'::date, :'d3'::date, :'d4'::date, :'d5'::date]) d;

create function public.t_var(p uuid) returns service_variants language sql security definer as 'select v from service_variants v where id = p';
create function public.t_vid(p_service uuid, p_min int) returns uuid language sql security definer as
  'select id from service_variants where service_id = p_service and duration_minutes = p_min and provider_id is null order by active desc limit 1';
create function public.t_n(p_service uuid, p_min int) returns bigint language sql security definer as 'select count(*) from service_variants where service_id = p_service and duration_minutes = p_min';
create function public.t_active(p_service uuid) returns text language sql security definer as
  $$ select string_agg(duration_minutes::text, ',' order by duration_minutes) from service_variants where service_id = p_service and active and provider_id is null $$;
-- własna cena osoby za ten czas (null = nie ma)
create function public.t_own(p_service uuid, p_min int, p_provider uuid) returns numeric language sql security definer as
  $$ select p.price from provider_variant_prices p join service_variants v on v.id = p.variant_id where v.service_id = p_service and v.duration_minutes = p_min and v.active and p.provider_id = p_provider $$;
create function public.t_rules(p_service uuid, p_min int) returns bigint language sql security definer as
  $$ select (select count(*) from price_rules r join service_variants v on v.id = r.variant_id where v.service_id = p_service and v.duration_minutes = p_min)
          + (select count(*) from massage_breaks r join service_variants v on v.id = r.variant_id where v.service_id = p_service and v.duration_minutes = p_min) $$;
create function public.t_vouchers() returns setof vouchers language sql security definer as 'select * from vouchers';
create function public.t_passes() returns setof passes language sql security definer as 'select * from passes';
create function public.t_uses() returns setof pass_uses language sql security definer as 'select * from pass_uses';
create function public.t_red() returns setof voucher_redemptions language sql security definer as 'select * from voucher_redemptions';
create function public.t_bookings() returns setof bookings language sql security definer as 'select * from bookings';
create function public.t_msgs() returns setof push_messages language sql security definer as 'select * from push_messages';
create function public.t_pay() returns setof online_payments language sql security definer as 'select * from online_payments';
create function public.t_dukaty(p text) returns bigint language sql security definer as 'select count(*) from dukat_entries where ref = p';
create function public.t_archived(p uuid) returns boolean language sql security definer as 'select archived_at is not null and not active from services where id = p';
-- bon albo karnet bez swojej oferty: na czas wskazuje już tylko on
create function public.t_drop_offers(p uuid) returns void language sql security definer as $$
  update vouchers set offer_id = null where offer_id = p; delete from voucher_offers where id = p;
  update passes set offer_id = null where offer_id = p; delete from pass_offers where id = p; $$;
create function public.t_settings(p_variant uuid, p_provider uuid) returns void language sql security definer as $$
  insert into massage_breaks (provider_id, variant_id, minutes) values (p_provider, p_variant, 25);
  insert into price_rules (location_id, name, kind, value, service_id, variant_id) select current_location(), 'Dopłata do czasu', 'amount', 10, service_id, id from service_variants where id = p_variant; $$;
create function public.t_moved(p_variant uuid, p_provider uuid) returns boolean language sql security definer as $$
  select exists (select 1 from massage_breaks where provider_id = p_provider and variant_id = p_variant and minutes = 25)
     and exists (select 1 from price_rules where name = 'Dopłata do czasu' and variant_id = p_variant)
     and exists (select 1 from provider_variant_prices where provider_id = p_provider and variant_id = p_variant and price = 77) $$;
-- opłacenie zamówienia online: rozpoczęcie jako klient, potwierdzenie operatora
create function public.t_paid_online(p_user uuid, p_kind text, p_item uuid, p_ext text) returns uuid language plpgsql security definer as $$
declare s jsonb;
begin
  perform set_config('test.uid', p_user::text, true);
  s := start_online_payment(jsonb_build_object('kind', p_kind, 'id', p_item, 'provider', 'payu', 'method', 'blik', 'terms', '2026-12-24'));
  perform payment_started((s->>'id')::uuid, p_ext, 'https://operator.example/' || p_ext, false);
  perform payment_settle((s->>'id')::uuid, jsonb_build_object('state', 'paid', 'grosze', (s->>'grosze')::int, 'currency', 'PLN', 'with', 'blik'));
  return (s->>'id')::uuid;
end $$;
create function public.t_refunded(p_pay uuid, p_grosze int) returns void language sql security definer as
  $$ select payment_refund_result(p_pay, jsonb_build_object('state', 'done', 'grosze', p_grosze)) $$;
create function public.t_reward(p_client uuid) returns uuid language sql security definer as $$
  insert into vouchers (location_id, code, kind, title, value, balance, people, service_id, status, source, paid_with, paid_at, valid_months, valid_until, holder_id, buyer_id)
    select current_location(), 'ZAP-TEST-2345', 'service', 'Nagroda', 170, 170, 1, md5('zapiecek:s-relaks')::uuid, 'active', 'reward', 'other', now(), 6, voucher_today() + 100, p_client, p_client returning id $$;

\c - tester
\ir _helpers.sql
create function pg_temp.q(fn text, p jsonb) returns text language sql as $$ select format('select %I(%L::jsonb)', fn, p) $$;
-- czasy masażu w katalogu klienta
create function pg_temp.mins(p text) returns text language sql as $$
  select string_agg(v->>'minutes', ',' order by (v->>'minutes')::int) from jsonb_array_elements(app_catalog(false)->'services') s, jsonb_array_elements(s->'variants') v where s->>'id' = p $$;
create function pg_temp.inshop(p text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(app_voucher_shop()->'offers') o where o->>'id' = p) or exists (select 1 from jsonb_array_elements(app_pass_shop()->'offers') o where o->>'id' = p) $$;
create function pg_temp.off(p text) returns text language sql as $$
  select coalesce((select o->>'timeOff' from jsonb_array_elements(admin_voucher_offers()->'offers') o where o->>'id' = p), (select o->>'timeOff' from jsonb_array_elements(admin_pass_offers()) o where o->>'id' = p)) $$;
set role authenticated;
set test.uid = :'OWNER';
select admin_save_sauna_settings('{"price": 60}') is not null as x \gset
select admin_link_therapist_account(:'tania', 'ania@example.com') as x \gset

-- ===== 1. Czas masażu, do którego coś się odwołuje, jest tylko wyłączany =====
select admin_save_service('{"name": "Test czasów", "variants": [{"minutes": 40, "price": 100}, {"minutes": 50, "price": 110}, {"minutes": 60, "price": 120}, {"minutes": 70, "price": 130}, {"minutes": 80, "price": 140}, {"minutes": 90, "price": 150}, {"minutes": 100, "price": 160}]}') as s1 \gset
select t_vid(:'s1', 40) as t40, t_vid(:'s1', 50) as t50, t_vid(:'s1', 60) as t60, t_vid(:'s1', 70) as t70, t_vid(:'s1', 80) as t80, t_vid(:'s1', 90) as t90, t_vid(:'s1', 100) as t100 \gset
select admin_save_voucher_offer(jsonb_build_object('kind', 'service', 'title', 'Bon 40', 'price', 100, 'serviceId', :'s1', 'variantId', :'t40')) as o40 \gset
select admin_save_voucher_offer(jsonb_build_object('kind', 'service', 'title', 'Bon 60', 'price', 120, 'serviceId', :'s1', 'variantId', :'t60')) as o60 \gset
select admin_save_pass_offer(jsonb_build_object('title', 'Karnet 50', 'serviceId', :'s1', 'variantId', :'t50', 'entries', 4, 'price', 400)) as o50 \gset
select admin_save_pass_offer(jsonb_build_object('title', 'Karnet 70', 'serviceId', :'s1', 'variantId', :'t70', 'entries', 4, 'price', 400)) as o70 \gset
select admin_save_promotion(jsonb_build_object('title', 'Promo 80', 'serviceId', :'s1', 'variantId', :'t80', 'price', 99, 'visible', true)) is not null as x \gset
select x->>'id' as b40, x->>'code' as c40 from (select admin_sell_voucher(jsonb_build_object('offerId', :'o40', 'paidWith', 'cash')) x) t \gset
select admin_sell_pass(jsonb_build_object('offerId', :'o50', 'clientId', :'A', 'paidWith', 'cash'))->>'id' as k50 \gset
select t_drop_offers(:'o40'), t_drop_offers(:'o50') \g /dev/null
set test.uid = :'A';
select claim_voucher(:'c40')->>'ok' as x \gset
select pg_temp.check(pg_temp.mins(:'s1') = '40,50,60,70,80,90,100' and pg_temp.inshop(:'o60') and pg_temp.inshop(:'o70')
  and exists (select 1 from jsonb_array_elements(app_promotions()) x where x->>'title' = 'Promo 80'), 'na początku: wszystkie czasy, bon, karnet i promocja widoczne');
set test.uid = :'OWNER';
-- właściciel zostawia tylko 100 min, a 90 zmienia na 95 (nikt go nie kupił)
select admin_save_service(jsonb_build_object('id', :'s1', 'name', 'Test czasów', 'variants', jsonb_build_array(jsonb_build_object('id', :'t90', 'minutes', 95, 'price', 150), jsonb_build_object('id', :'t100', 'minutes', 100, 'price', 160)))) as x \gset
select pg_temp.check((select not active from t_var(:'t40')) and (select variant_id = :'t40' from t_vouchers() where id = :'b40'), 'czas ze sprzedanego bonu: wyłączony, bon dalej na ten czas');
select pg_temp.check((select not active from t_var(:'t50')) and (select variant_id = :'t50' from t_passes() where id = :'k50'), 'czas z karnetu: wyłączony, karnet dalej na ten czas');
select pg_temp.check((select not active from t_var(:'t60')) and (select not active from t_var(:'t70')) and (select not active from t_var(:'t80')), 'czas z oferty bonu, oferty karnetu i promocji: wyłączony, nie skasowany');
select pg_temp.check((select active and duration_minutes = 95 from t_var(:'t90')) and t_n(:'s1', 90) = 0, 'czas, którego nikt nie kupił: minuty zmienione w miejscu');
select pg_temp.check(admin_voucher(:'b40')->>'variantId' = :'t40' and (admin_pass(:'k50')->>'minutes')::int = 50, 'Panel dalej wie, na jaki czas jest bon i karnet');
select pg_temp.check(pg_temp.off(:'o60') = 'true' and pg_temp.off(:'o70') = 'true' and pg_temp.off(:'po60') is null, 'właściciel widzi przy ofercie, że jej czas jest wyłączony');
select pg_temp.check((select x->>'state' from jsonb_array_elements(admin_promotions()) x where x->>'title' = 'Promo 80') = 'unavailable', 'promocja na wyłączony czas: „masaż niedostępny”');
set test.uid = :'A';
select pg_temp.check(pg_temp.mins(:'s1') = '95,100', 'klient widzi w katalogu tylko włączone czasy');
select pg_temp.check(not pg_temp.inshop(:'o60') and not pg_temp.inshop(:'o70'), 'sklep: oferty na wyłączony czas zniknęły');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_promotions()) x where x->>'title' = 'Promo 80'), 'promocja na wyłączony czas zniknęła');
select pg_temp.expect_error(pg_temp.q('order_voucher', jsonb_build_object('offerId', :'o60')), 'nie ma już w ofercie', 'zamówienie bonu na wyłączony czas odrzucone');
select pg_temp.expect_error(pg_temp.q('order_pass', jsonb_build_object('offerId', :'o70')), 'nie ma już w ofercie', 'zamówienie karnetu na wyłączony czas odrzucone');
select pg_temp.expect_error(format('select book_appointment(%L, %L, %L, %L, %L, null, %L)', :'s1', :'g1', :'tania', pg_temp.at(:'d2', '09:00'), '{}', :'t40'), 'Wybrany wariant jest niedostępny', 'wyłączonego czasu nie da się zarezerwować');
select book_appointment(:'s1'::uuid, :'g1'::uuid, :'tania'::uuid, pg_temp.at(:'d2', '09:00'), '{}', null, :'t100'::uuid) as m1 \gset
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'m1', :'b40'), 'nie obejmuje tej wizyty', 'bon na 40 min nie zapłaci za 100 min');
select pg_temp.expect_error(format('select book_appointment(%L, %L, %L, %L, %L, null, %L, %L)', :'s1', :'g1', :'tania', pg_temp.at(:'d2', '12:00'), '{}', :'t100', :'k50'), 'karnet', 'karnet na 50 min nie zapłaci za 100 min');
-- recepcja przyjmuje jedno i drugie
set test.uid = :'OWNER';
select admin_redeem_voucher(:'b40') as r40 \gset
select pg_temp.check(:'r40'::jsonb->>'status' = 'used', 'recepcja realizuje bon na wyłączony czas');
select pg_temp.check((admin_use_pass(:'k50', 1)->>'left')::int = 3, 'recepcja odbija wejście z karnetu na wyłączony czas');
select admin_undo_voucher_redemption((:'r40'::jsonb->'redemptions'->0->>'id')::bigint) is not null as x \gset
-- te same minuty dodane jeszcze raz
select jsonb_build_object('id', :'s1', 'name', 'Test czasów', 'variants', jsonb_build_array('{"minutes": 40, "price": 105}'::jsonb, '{"minutes": 60, "price": 125}'::jsonb, jsonb_build_object('id', :'t90', 'minutes', 95, 'price', 150), jsonb_build_object('id', :'t100', 'minutes', 100, 'price', 160))) as again \gset
select admin_save_service(:'again'::jsonb) as x \gset
select pg_temp.check((select active and price = 105 from t_var(:'t40')) and (select active from t_var(:'t60')) and t_n(:'s1', 40) = 1 and t_n(:'s1', 60) = 1, 'dodany jeszcze raz czas 40 i 60 min to ten sam czas, z nową ceną');
select pg_temp.check(pg_temp.off(:'o60') is null, 'oferta na 60 min wraca');
-- usunięty i dodany w jednym zapisie (telefon nie przysłał numeru czasu)
select admin_save_service(:'again'::jsonb) as x \gset
select pg_temp.check((select active from t_var(:'t40')) and t_n(:'s1', 40) = 1, 'usunięty i dodany w jednym zapisie: dalej ten sam czas');
set test.uid = :'A';
select pg_temp.check(pg_temp.mins(:'s1') = '40,60,95,100' and pg_temp.inshop(:'o60'), 'klient znowu widzi 40 i 60 min oraz bon');
select book_appointment(:'s1'::uuid, :'g1'::uuid, :'tania'::uuid, pg_temp.at(:'d2', '12:00'), '{}', null, :'t40'::uuid) as m2 \gset
select pg_temp.check(pay_booking_with_voucher(:'m2', :'b40')->'voucher'->>'status' = 'used', 'bon na 40 min znowu płaci za 40 min w aplikacji');
select unpay_booking_voucher(:'m2') is null as x \gset

-- ===== 2. Zmiana minut sprzedanego czasu =====
set test.uid = :'OWNER';
select therapist_set_price(jsonb_build_object('id', :'tania', 'variantId', :'t40', 'price', 77)) is not null as x \gset
select t_settings(:'t40', :'tania') \g /dev/null
select jsonb_build_object('id', :'s1', 'name', 'Test czasów', 'variants', jsonb_build_array(jsonb_build_object('id', :'t40', 'minutes', 120, 'price', 200), jsonb_build_object('id', :'t100', 'minutes', 100, 'price', 160))) as longer \gset
select admin_save_service(:'longer'::jsonb) as x \gset
select t_vid(:'s1', 120) as t120 \gset
select pg_temp.check(:'t120' <> :'t40' and (select active and price = 200 from t_var(:'t120')) and (select not active and duration_minutes = 40 from t_var(:'t40')), '40 → 120 min: nowy czas, stary wyłączony i dalej ma 40 min');
select pg_temp.check(t_moved(:'t120', :'tania'), 'cena, przerwa i reguła ceny z tej pozycji przechodzą na nowy czas');
-- odpowiedź zginęła i telefon wysyła ten sam zapis jeszcze raz (dalej z numerem starego czasu)
select admin_save_service(:'longer'::jsonb) as x \gset
select pg_temp.check(t_vid(:'s1', 120) = :'t120' and t_n(:'s1', 120) = 1 and t_moved(:'t120', :'tania') and (select not active from t_var(:'t40')), 'ten sam zapis wysłany drugi raz: nowy czas i jego ustawienia zostają');
set test.uid = :'A';
select book_appointment(:'s1'::uuid, :'g1'::uuid, :'tania'::uuid, pg_temp.at(:'d2', '15:00'), '{}', null, :'t120'::uuid) as m3 \gset
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'m3', :'b40'), 'nie obejmuje tej wizyty', 'bon na 40 min nie zapłaci za 120 min');
set test.uid = :'OWNER';
select admin_save_service(jsonb_build_object('id', :'s1', 'name', 'Test czasów', 'variants', jsonb_build_array(jsonb_build_object('id', :'t120', 'minutes', 40, 'price', 100), jsonb_build_object('id', :'t100', 'minutes', 100, 'price', 160)))) as x \gset
select pg_temp.check((select active and price = 100 from t_var(:'t40')) and t_n(:'s1', 40) = 1 and t_moved(:'t40', :'tania'), 'powrót do 40 min: stary czas wraca razem z ustawieniami');
select pg_temp.check((select not active from t_var(:'t120')), 'czas 120 min z wizytą w historii zostaje wyłączony');

-- ===== 2b. Kilka czasów zmienionych w jednym zapisie: żaden nie znika, własne ceny zostają przy swoich minutach =====
create function pg_temp.svc(p_name text, variadic p_minutes int[]) returns uuid language sql as $$
  select admin_save_service(jsonb_build_object('name', p_name, 'variants', (select jsonb_agg(jsonb_build_object('minutes', m, 'price', m * 2)) from unnest(p_minutes) m))) $$;
-- zapis istniejącego masażu: pary „minuty teraz” → „minuty po zmianie”, null = czas właśnie dodany
create function pg_temp.resave(p_id uuid, p_name text, p_from int[], p_to int[]) returns text language plpgsql as $$
begin
  perform admin_save_service(jsonb_build_object('id', p_id, 'name', p_name, 'variants',
    (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', t_vid(p_id, f), 'minutes', t, 'price', t * 2))) from unnest(p_from, p_to) x(f, t))));
  return t_active(p_id);
end $$;
create function pg_temp.own(p_id uuid, p_min int, p_price int) returns void language sql as $$
  select therapist_set_price(jsonb_build_object('id', md5('zapiecek:t-ania')::uuid, 'variantId', t_vid(p_id, p_min), 'price', p_price)) $$;
create function pg_temp.sold(p_id uuid, p_min int) returns void language sql as $$
  select admin_save_voucher_offer(jsonb_build_object('kind', 'service', 'title', 'Oferta ' || p_min, 'price', 100, 'serviceId', p_id, 'variantId', t_vid(p_id, p_min))) $$;
-- to samo raz bez ofert (nikt nie kupił), raz z ofertą bonu na pierwszy czas
create function pg_temp.case_shift(p_sold boolean) returns text language plpgsql as $$
declare s uuid := pg_temp.svc('Przesunięte ' || p_sold, 60, 90); r text;
begin
  perform pg_temp.own(s, 60, 77), pg_temp.own(s, 90, 88);
  if p_sold then perform pg_temp.sold(s, 60); end if;
  r := pg_temp.resave(s, 'Przesunięte ' || p_sold, '{60,90}', '{90,120}');
  return concat_ws(' ', r, t_own(s, 90, md5('zapiecek:t-ania')::uuid), coalesce(t_own(s, 120, md5('zapiecek:t-ania')::uuid)::text, 'brak'));
end $$;
create function pg_temp.case_added(p_sold boolean) returns text language plpgsql as $$
declare s uuid := pg_temp.svc('Dodane ' || p_sold, 60); r text;
begin
  perform pg_temp.own(s, 60, 77);
  if p_sold then perform pg_temp.sold(s, 60); end if;
  r := pg_temp.resave(s, 'Dodane ' || p_sold, '{60,null}', '{90,60}');
  return concat_ws(' ', r, t_own(s, 60, md5('zapiecek:t-ania')::uuid), coalesce(t_own(s, 90, md5('zapiecek:t-ania')::uuid)::text, 'brak'));
end $$;
create function pg_temp.case_swap(p_sold boolean) returns text language plpgsql as $$
declare s uuid := pg_temp.svc('Zamienione ' || p_sold, 60, 90); r text;
begin
  perform pg_temp.own(s, 60, 77), pg_temp.own(s, 90, 88);
  if p_sold then perform pg_temp.sold(s, 60); end if;
  r := pg_temp.resave(s, 'Zamienione ' || p_sold, '{60,90}', '{90,60}');
  return concat_ws(' ', r, t_own(s, 60, md5('zapiecek:t-ania')::uuid), t_own(s, 90, md5('zapiecek:t-ania')::uuid));
end $$;
create function pg_temp.case_chain(p_sold boolean) returns text language plpgsql as $$
declare s uuid := pg_temp.svc('Łańcuch ' || p_sold, 30, 45, 60); r text;
begin
  perform pg_temp.own(s, 30, 71), pg_temp.own(s, 45, 72), pg_temp.own(s, 60, 73);
  if p_sold then perform pg_temp.sold(s, 45); end if;
  r := pg_temp.resave(s, 'Łańcuch ' || p_sold, '{30,45,60}', '{45,60,75}');
  return concat_ws(' ', r, t_own(s, 45, md5('zapiecek:t-ania')::uuid), t_own(s, 60, md5('zapiecek:t-ania')::uuid), coalesce(t_own(s, 75, md5('zapiecek:t-ania')::uuid)::text, 'brak'));
end $$;
select pg_temp.check(pg_temp.case_shift(x) = '90,120 88.00 brak', '60 i 90 → 90 i 120, ' || case when x then 'z ofertą bonu' else 'bez bonu' end || ': są oba czasy, cena Ani za 90 min bez zmian') from unnest(array[false, true]) x;
select pg_temp.check(pg_temp.case_added(x) = '60,90 77.00 brak', '60 → 90 i nowe 60, ' || case when x then 'z ofertą bonu' else 'bez bonu' end || ': są oba czasy, cena Ani zostaje przy 60 min') from unnest(array[false, true]) x;
select pg_temp.check(pg_temp.case_swap(x) = '60,90 77.00 88.00', '60 ↔ 90, ' || case when x then 'z ofertą bonu' else 'bez bonu' end || ': ceny Ani zostają przy swoich minutach') from unnest(array[false, true]) x;
select pg_temp.check(pg_temp.case_chain(x) = '45,60,75 72.00 73.00 brak', '30, 45, 60 → 45, 60, 75, ' || case when x then 'z ofertą bonu' else 'bez bonu' end || ': są trzy czasy, ceny Ani przy swoich minutach') from unnest(array[false, true]) x;
-- czas usunięty i dodany od nowa wraca ze wszystkim, co miał (właściciel widzi te reguły na liście, a „nie robię tego czasu” dalej chroni masażystkę)
select pg_temp.svc('Po przerwie', 60, 90) as sp \gset
select pg_temp.sold(:'sp', 60), pg_temp.own(:'sp', 60, 77), t_settings(t_vid(:'sp', 60), :'tania') \g /dev/null
select t_vid(:'sp', 60) as sp60 \gset
select pg_temp.resave(:'sp', 'Po przerwie', '{90}', '{90}') as x \gset
select pg_temp.resave(:'sp', 'Po przerwie', '{90,null}', '{90,60}') as x \gset
select pg_temp.check(t_vid(:'sp', 60) = :'sp60' and t_active(:'sp') = '60,90' and t_own(:'sp', 60, :'tania') = 77 and t_rules(:'sp', 60) = 2, 'czas dodany od nowa: ten sam czas, z ceną Ani, przerwą i dopłatą');

-- ===== 3. Własny czas masażystki =====
set test.uid = :'ANIA';
select therapist_save_variant(jsonb_build_object('serviceId', :'relaks', 'minutes', 75, 'price', 190)) as w75 \gset
select therapist_save_voucher_offer(jsonb_build_object('offer', jsonb_build_object('kind', 'service', 'title', '75 min u Ani', 'price', 190, 'serviceId', :'relaks', 'variantId', :'w75'))) as ow \gset
select therapist_sell_voucher(jsonb_build_object('sale', jsonb_build_object('offerId', :'ow', 'paidWith', 'cash')))->>'id' as bw \gset
select therapist_save_variant(jsonb_build_object('serviceId', :'relaks', 'variantId', :'w75', 'minutes', 80, 'price', 195)) as w80 \gset
select pg_temp.check(:'w80' <> :'w75' and (select active and provider_id = :'tania' and price = 195 from t_var(:'w80')) and (select not active and duration_minutes = 75 from t_var(:'w75')),
  'Ania zmienia 75 → 80 min: nowy czas, stary wyłączony');
select pg_temp.check((select variant_id = :'w75' from t_vouchers() where id = :'bw') and therapist_redeem_voucher(jsonb_build_object('voucherId', :'bw'))->>'status' = 'used', 'bon na 75 min zostaje na 75 min i da się go zrealizować w gabinecie');
select therapist_save_variant(jsonb_build_object('serviceId', :'relaks', 'variantId', :'w80', 'minutes', 85, 'price', 195)) as w85 \gset
select pg_temp.check(:'w85' = :'w80', 'czas bez bonów: minuty zmienione w miejscu');
select therapist_save_variant(jsonb_build_object('serviceId', :'relaks', 'variantId', :'w85', 'minutes', 75, 'price', 199)) as wback \gset
select pg_temp.check(:'wback' = :'w75' and (select active and price = 199 from t_var(:'w75')) and t_n(:'relaks', 85) = 0, 'powrót do 75 min: stary czas wraca, niepotrzebny znika');
select therapist_save_variant(jsonb_build_object('serviceId', :'relaks', 'variantId', :'w75', 'remove', true)) is null as x \gset
select pg_temp.check((select not active from t_var(:'w75')) and (select variant_id = :'w75' from t_vouchers() where id = :'bw'), 'usunięty czas ze sprzedanego bonu jest tylko wyłączony');
set test.uid = :'OWNER';
select t_settings(:'w75', :'tania') \g /dev/null
set test.uid = :'ANIA';
select pg_temp.check(therapist_save_variant(jsonb_build_object('serviceId', :'relaks', 'minutes', 75, 'price', 201)) = :'w75' and t_rules(:'relaks', 75) = 2, 'własny czas dodany od nowa: ten sam, z przerwą i dopłatą');
select therapist_save_variant(jsonb_build_object('serviceId', :'relaks', 'variantId', :'w75', 'remove', true)) is null as x \gset
select therapist_save_variant(jsonb_build_object('serviceId', :'relaks', 'minutes', 35, 'price', 90)) as w35 \gset
select therapist_save_variant(jsonb_build_object('serviceId', :'relaks', 'variantId', :'w35', 'remove', true)) is null as x \gset
select pg_temp.check(t_n(:'relaks', 35) = 0, 'czas bez bonów znika całkiem');

-- ===== 4. Usunięcie całego masażu i rodzaju wydarzenia =====
set test.uid = :'OWNER';
select admin_save_service('{"name": "Do usunięcia", "variants": [{"minutes": 60, "price": 100}]}') as s2 \gset
select admin_save_voucher_offer(jsonb_build_object('kind', 'service', 'title', 'Do usunięcia', 'price', 100, 'serviceId', :'s2', 'variantId', t_vid(:'s2', 60))) as o2 \gset
select admin_sell_voucher(jsonb_build_object('offerId', :'o2', 'paidWith', 'cash'))->>'id' as b2 \gset
select t_drop_offers(:'o2') \g /dev/null
select remove_service(:'s2') as r2 \gset
select pg_temp.check(:'r2' = 'archived' and t_archived(:'s2') and (select service_id = :'s2' and variant_id is not null from t_vouchers() where id = :'b2'), 'masaż ze sprzedanym bonem idzie do archiwum, bon bez zmian');
select pg_temp.check(admin_redeem_voucher(:'b2')->>'status' = 'used', 'recepcja realizuje bon na masaż z archiwum');
select admin_save_service('{"name": "Bez historii", "variants": [{"minutes": 60, "price": 100}]}') as s3 \gset
select pg_temp.check(remove_service(:'s3') = 'deleted', 'masaż bez bonów i wizyt znika jak dotąd');
select admin_save_event_type('{"name": "Rodzaj z bonem"}') as x \gset
select id as et from services where name = 'Rodzaj z bonem' \gset
select admin_save_voucher_offer(jsonb_build_object('kind', 'service', 'title', 'Bon na wydarzenie', 'price', 90, 'serviceId', :'et')) as oet \gset
select pg_temp.check(admin_delete_event_type(:'et') = 'archived', 'rodzaj wydarzenia z ofertą bonu idzie do archiwum');
set test.uid = :'ANIA';
select therapist_save_service('{"service": {"name": "Autorski Ani", "variants": [{"minutes": 60, "price": 150}]}}') as s4 \gset
select therapist_save_voucher_offer(jsonb_build_object('offer', jsonb_build_object('kind', 'service', 'title', 'Autorski', 'price', 150, 'serviceId', :'s4', 'variantId', t_vid(:'s4', 60)))) as o4 \gset
select pg_temp.check(therapist_service_action(jsonb_build_object('serviceId', :'s4', 'action', 'delete')) = 'archived' and t_archived(:'s4'), 'własny masaż Ani z ofertą bonu idzie do archiwum');

-- ===== 5. Numer zapisu: sprzedaż =====
set test.uid = :'OWNER';
select gen_random_uuid() as n1, gen_random_uuid() as n2, gen_random_uuid() as n3, gen_random_uuid() as n4, gen_random_uuid() as n5, gen_random_uuid() as n6, gen_random_uuid() as n7, gen_random_uuid() as n8 \gset
select count(*) as c0 from t_vouchers() \gset
select admin_sell_voucher(jsonb_build_object('value', 200, 'paidWith', 'cash', 'requestId', :'n1')) as v1 \gset
select admin_sell_voucher(jsonb_build_object('value', 200, 'paidWith', 'cash', 'requestId', :'n1')) as v1b \gset
select :'v1'::jsonb->>'id' as v1id \gset
select pg_temp.check(:'v1'::jsonb = :'v1b'::jsonb and (select count(*) from t_vouchers()) = :c0 + 1, 'sprzedaż bonu powtórzona z tym samym numerem: ten sam bon, jeden wiersz');
select pg_temp.check(admin_sell_voucher(jsonb_build_object('value', 200, 'paidWith', 'cash', 'requestId', :'n2'))->>'id' <> :'v1id', 'inny numer: następny bon');
select pg_temp.check((select count(distinct admin_sell_voucher('{"value": 200, "paidWith": "cash"}')->>'id') from generate_series(1, 2)) = 2, 'bez numeru (stary telefon): dwa zapisy, dwa bony');
select pg_temp.check((select count(distinct admin_sell_voucher('{"value": 200, "paidWith": "cash", "requestId": "abc"}')->>'id') from generate_series(1, 2)) = 2, 'numer, który nie jest uuid, jest pomijany');
select admin_sell_pass(jsonb_build_object('offerId', :'po60', 'clientId', :'B', 'paidWith', 'cash', 'requestId', :'n1')) as k1 \gset
select admin_sell_pass(jsonb_build_object('offerId', :'po60', 'clientId', :'B', 'paidWith', 'cash', 'requestId', :'n1')) as k1b \gset
select :'k1'::jsonb->>'id' as k1id \gset
select pg_temp.check(:'k1'::jsonb = :'k1b'::jsonb and (select count(*) from t_passes() where client_id = :'B') = 1, 'sprzedaż karnetu powtórzona: jeden karnet');
select pg_temp.check((select count(*) from t_msgs() where user_id = :'B' and title like 'Karnet gotowy%') = 1 and t_dukaty('pass:' || :'k1id') <= 1, 'klient dostał jedną wiadomość, dukaty najwyżej raz');
set test.uid = :'ANIA';
select jsonb_build_object('sale', jsonb_build_object('value', 100, 'paidWith', 'cash', 'requestId', :'n1')) as sa \gset
select therapist_sell_voucher(:'sa'::jsonb)->>'id' as va1 \gset
select pg_temp.check(therapist_sell_voucher(:'sa'::jsonb)->>'id' = :'va1' and :'va1' <> :'v1id', 'Ania z numerem właściciela: własny bon, powtórka oddaje ten sam');

-- ===== 6. Numer zapisu: wejście z karnetu i realizacja bonu =====
set test.uid = :'OWNER';
select (admin_use_pass(:'k1id', 1, 'raz', :'n3')->>'left')::int as l1 \gset
select (admin_use_pass(:'k1id', 1, 'raz', :'n3')->>'left')::int as l2 \gset
select pg_temp.check(:l1 = 4 and :l2 = 4 and (select count(*) from t_uses() where pass_id = :'k1id') = 1, 'odbicie wejścia powtórzone: zdjęte jedno wejście');
select pg_temp.check((admin_use_pass(:'k1id', 1, 'dwa', :'n4')->>'left')::int = 3 and (admin_use_pass(:'k1id')->>'left')::int = 2, 'nowy numer i wywołanie ze starego telefonu zdejmują następne wejścia');
select pg_temp.expect_error(format('select admin_use_pass(%L, 1, null, %L)', :'k50', :'n3'), 'przy innym karnecie', 'ten sam numer przy innym karnecie: odmowa po polsku');
select admin_use_pass(:'k1id', 2, null, :'n5') as last \gset
select pg_temp.check(:'last'::jsonb->>'status' = 'used' and admin_use_pass(:'k1id', 2, null, :'n5') = :'last'::jsonb, 'powtórka ostatniego wejścia: wynik zamiast „nie ma już wejść”');
select pg_temp.check((select count(*) from t_msgs() where user_id = :'B' and title like 'Karnet wykorzystany%') = 1, 'jedna wiadomość o wykorzystanym karnecie');
set test.uid = :'A';
select claim_voucher(:'v1'::jsonb->>'code')->>'ok' as x \gset
set test.uid = :'OWNER';
select (admin_redeem_voucher(:'v1id', 50, null, :'n3')->>'balance')::numeric as b1 \gset
select (admin_redeem_voucher(:'v1id', 50, null, :'n3')->>'balance')::numeric as b1b \gset
select pg_temp.check(:b1 = 150 and :b1b = 150 and (select count(*) from t_red() where voucher_id = :'v1id') = 1, 'realizacja powtórzona: z bonu zeszło 50 zł raz');
select pg_temp.check((select count(*) from t_msgs() where user_id = :'A' and title like 'Wykorzystano 50 zł%') = 1, 'jedna wiadomość do właścicielki bonu');
select pg_temp.expect_error(format('select admin_redeem_voucher(%L, 50, null, %L)', (select id from t_vouchers() where request_id = :'n2'), :'n3'), 'przy innym bonie', 'ten sam numer przy innym bonie: odmowa po polsku');
select pg_temp.check((admin_redeem_voucher(:'v1id', 50)->>'balance')::numeric = 100, 'wywołanie ze starego telefonu działa jak dotąd');
select pg_temp.check((select count(*) from jsonb_array_elements(admin_voucher(:'v1id')->'redemptions') r where r->>'requestId' = :'n3') = 1
  and (select count(*) from jsonb_array_elements(admin_pass(:'k1id')->'uses') u where u->>'requestId' = :'n3') = 1, 'historia bonu i karnetu: telefon znajdzie po numerze swój zapis');
set test.uid = :'ANIA';
select jsonb_build_object('voucherId', :'va1', 'amount', 30, 'requestId', :'n3') as ra \gset
select therapist_redeem_voucher(:'ra'::jsonb)->>'balance' as x \gset
select pg_temp.check((therapist_redeem_voucher(:'ra'::jsonb)->>'balance')::numeric = 70 and (select count(*) from t_red() where voucher_id = :'va1') = 1, 'realizacja u Ani powtórzona: 30 zł raz');

-- ===== 7. Numer zapisu: zamówienie klienta =====
set test.uid = :'OWNER';
select admin_save_voucher_settings('{"transferName": "Sauna Zapiecek", "transferAccount": "PL61109010140000071219812874"}') is not null as x \gset
select admin_save_payment_settings('{"payu": "on"}') is not null as x \gset
set test.uid = :'A';
select order_voucher(jsonb_build_object('amount', 150, 'payChoice', 'transfer', 'requestId', :'n1')) as z1 \gset
select order_voucher(jsonb_build_object('amount', 150, 'payChoice', 'transfer', 'requestId', :'n1')) as z1b \gset
select :'z1'::jsonb->>'id' as z1id \gset
select pg_temp.check(:'z1'::jsonb = :'z1b'::jsonb and :'z1b'::jsonb->'transfer'->>'title' = 'Bon nr ' || (:'z1'::jsonb->>'number') and (:'z1b'::jsonb->'transfer'->>'amount')::numeric = 150, 'zamówienie przelewem powtórzone: to samo zamówienie z danymi do przelewu');
select pg_temp.check(:'z1id' <> :'v1id' and (select created_by = :'A' and buyer_id = :'A' from t_vouchers() where id = :'z1id'), 'numer użyty wcześniej przez właściciela nie oddaje klientce jego bonu');
select pg_temp.check((select count(*) from t_msgs() where user_id = :'OWNER' and dedupe_key like 'vord:%' and body like '%Ala Nowak%') = 1, 'właściciel dostał jedną wiadomość o zamówieniu');
set test.uid = :'B';
select pg_temp.check(order_voucher(jsonb_build_object('amount', 150, 'requestId', :'n1'))->>'id' not in (:'z1id', :'v1id'), 'cudzy numer: Bartek dostaje własne zamówienie');
set test.uid = :'A';
select order_voucher(jsonb_build_object('amount', 160, 'payChoice', 'online', 'requestId', :'n2')) as z2 \gset
select :'z2'::jsonb->>'id' as z2id \gset
select pg_temp.check(order_voucher(jsonb_build_object('amount', 160, 'payChoice', 'online', 'requestId', :'n2')) = :'z2'::jsonb and not :'z2'::jsonb ? 'transfer', 'zamówienie online powtórzone: to samo zamówienie');
select t_paid_online(:'A', 'voucher', :'z2id', 'EXTR1') as pz2 \gset
select pg_temp.check((select x->>'id' = :'z2id' and x->>'status' = 'active' from order_voucher(jsonb_build_object('amount', 160, 'payChoice', 'online', 'requestId', :'n2')) x) and (select count(*) from t_pay()) = 1,
  'powtórka po opłaceniu: opłacony bon, bez drugiej wpłaty');
select order_pass(jsonb_build_object('offerId', :'po60', 'payChoice', 'transfer', 'requestId', :'n1')) as kz1 \gset
select pg_temp.check(order_pass(jsonb_build_object('offerId', :'po60', 'payChoice', 'transfer', 'requestId', :'n1')) = :'kz1'::jsonb and :'kz1'::jsonb->'transfer'->>'title' = 'Karnet nr ' || (:'kz1'::jsonb->>'number')
  and (select count(*) from t_passes() where client_id = :'A' and source = 'app') = 1, 'zamówienie karnetu przelewem powtórzone: jeden karnet, dane do przelewu');
select order_pass(jsonb_build_object('offerId', :'po60', 'payChoice', 'online', 'requestId', :'n2')) as kz2 \gset
select pg_temp.check(order_pass(jsonb_build_object('offerId', :'po60', 'payChoice', 'online', 'requestId', :'n2')) = :'kz2'::jsonb, 'zamówienie karnetu online powtórzone: to samo zamówienie');
select order_pass(jsonb_build_object('offerId', :'po60', 'payChoice', 'onsite', 'requestId', :'n3')) as kz3 \gset
select pg_temp.expect_error(pg_temp.q('order_pass', jsonb_build_object('offerId', :'po60', 'requestId', :'n4')), 'już 3 karnety', 'limit nieopłaconych zamówień działa jak dotąd');
select pg_temp.check(order_pass(jsonb_build_object('offerId', :'po60', 'payChoice', 'onsite', 'requestId', :'n3')) = :'kz3'::jsonb, 'powtórka przy pełnym limicie oddaje zamówienie zamiast błędu');
select pg_temp.check(not (app_my_vouchers()::text like '%request%') and not (app_my_passes()::text like '%request%') and not (:'z1'::jsonb ? 'refundAmount') and not (:'kz1'::jsonb ? 'refundAmount') and not (:'kz1'::jsonb ? 'paidOnline'), 'klient nie dostaje numeru zapisu ani kwot dla właściciela');

-- ===== 8. Cofnięcie płatności bonem =====
set test.uid = :'OWNER';
select admin_save_voucher_offer(jsonb_build_object('kind', 'service', 'title', 'Relaks + sauna', 'price', 230, 'serviceId', :'relaks', 'variantId', :'v60', 'evening', true)) as oe \gset
select x->>'id' as ve, x->>'code' as ce from (select admin_sell_voucher(jsonb_build_object('offerId', :'oe', 'paidWith', 'cash')) x) t \gset
set test.uid = :'A';
select claim_voucher(:'ce')->>'ok' as x \gset
select book_appointment(:'relaks'::uuid, :'g1'::uuid, :'tania'::uuid, pg_temp.at(:'d3', '10:00'), '{}', null, :'v60'::uuid) as mp \gset
select pay_booking_with_voucher(:'mp', :'ve') as pay \gset
select :'pay'::jsonb->>'evening' as e1, :'pay'::jsonb->'voucher'->'redemptions'->-1->>'id' as r1 \gset
select pg_temp.check(not (:'pay'::jsonb->'voucher'->'redemptions'->0 ? 'bookingId'), 'klientka nie widzi numeru rezerwacji w historii bonu');
set test.uid = :'OWNER';
select pg_temp.check(admin_voucher(:'ve')->'redemptions'->0->>'bookingId' = :'mp' and not (admin_voucher(:'v1id')->'redemptions'->0 ? 'bookingId'), 'właściciel widzi, która realizacja jest z rezerwacji, a która z recepcji');
select admin_settle_booking(:'mp', 0) is not null as x \gset
select pg_temp.expect_error(format('select admin_undo_voucher_redemption(%s)', :r1), 'Ta wizyta jest już rozliczona — najpierw cofnij rozliczenie.', 'rozliczona wizyta: cofnięcie płatności bonem odrzucone');
select pg_temp.check((select status = 'used' from t_vouchers() where id = :'ve') and (select status in ('pending', 'confirmed') from t_bookings() where id = :'e1'), 'po odmowie bon i wieczór bez zmian');
select admin_unsettle_booking(:'mp') is not null as x \gset
select admin_undo_voucher_redemption(:r1) as und \gset
select pg_temp.check(:'und'::jsonb->>'status' = 'active' and :'und'::jsonb->'cancelledVisit'->>'id' = :'e1' and :'und'::jsonb->'cancelledVisit'->>'title' <> ''
  and ((:'und'::jsonb->'cancelledVisit'->>'start')::timestamptz at time zone 'Europe/Warsaw')::date = :'d3'::date, 'po cofnięciu rozliczenia: odpowiedź mówi, które wejście na saunę zostało odwołane');
select pg_temp.check((select status = 'cancelled' from t_bookings() where id = :'e1') and (select status in ('pending', 'confirmed') from t_bookings() where id = :'mp'), 'wieczór odwołany, masaż zostaje');
select pg_temp.check((select count(*) = 1 and min(body) like '%płatność bonem została cofnięta. Masaż relaksacyjny, ' || to_char(:'d3'::date, 'DD.MM') || ', 10:00, zostaje bez zmian, zapłacisz na miejscu.'
  from t_msgs() where user_id = :'A' and title = 'Rezerwacja odwołana'), 'klientka dostaje jedną wiadomość: sauna odwołana, masaż zostaje');
select pg_temp.check((select count(*) from t_msgs() where user_id = :'A' and body like '%Ta wizyta jest już%') = 0, 'odmowa niczego nie wysłała');
-- klientka rezygnuje sama: nie piszemy do niej o tym, co właśnie zrobiła
set test.uid = :'A';
select pay_booking_with_voucher(:'mp', :'ve')->>'evening' as e2 \gset
select unpay_booking_voucher(:'mp') is null as x \gset
select pg_temp.check((select status = 'cancelled' from t_bookings() where id = :'e2') and (select count(*) from t_msgs() where user_id = :'A' and title = 'Rezerwacja odwołana') = 1, 'własna rezygnacja klientki bez wiadomości');
-- masażystka: ta sama odmowa i ta sama wiadomość
set test.uid = :'OWNER';
select admin_save_voucher_offer(jsonb_build_object('kind', 'service', 'title', 'Relaks + sauna u Ani', 'price', 230, 'serviceId', :'relaks', 'variantId', :'v60', 'evening', true, 'providerId', :'tania')) as oea \gset
select x->>'id' as vea, x->>'code' as cea from (select admin_sell_voucher(jsonb_build_object('offerId', :'oea', 'paidWith', 'cash', 'providerId', :'tania')) x) t \gset
set test.uid = :'A';
select claim_voucher(:'cea')->>'ok' as x \gset
select pay_booking_with_voucher(:'mp', :'vea')->'voucher'->'redemptions'->-1->>'id' as r2 \gset
set test.uid = :'ANIA';
select admin_settle_booking(:'mp', 0) is not null as x \gset
select pg_temp.expect_error(format('select therapist_undo_voucher_redemption(%L)', jsonb_build_object('redemptionId', :'r2')), 'najpierw cofnij rozliczenie', 'Ania też nie cofnie płatności rozliczonej wizyty');
select admin_unsettle_booking(:'mp') is not null as x \gset
select pg_temp.check(therapist_undo_voucher_redemption(jsonb_build_object('redemptionId', :'r2')) ? 'cancelledVisit', 'Ania cofa płatność: odpowiedź podaje odwołane wejście');
select pg_temp.check((select count(*) from t_msgs() where user_id = :'A' and title = 'Rezerwacja odwołana') = 2, 'klientka dostaje wiadomość także od Ani');
-- zwykły bon: nic się nie odwołuje, więc nie ma o czym pisać
set test.uid = :'A';
select pay_booking_with_voucher(:'mp', :'v1id')->'voucher'->'redemptions'->-1->>'id' as r3 \gset
set test.uid = :'OWNER';
select admin_undo_voucher_redemption(:r3) as und \gset
select pg_temp.check((:'und'::jsonb->>'balance')::numeric = 100 and not (:'und'::jsonb ? 'cancelledVisit') and (select count(*) from t_msgs() where user_id = :'A' and title = 'Rezerwacja odwołana') = 2, 'bon bez sauny: saldo wraca, bez wiadomości o odwołaniu');

-- ===== 9. Anulowanie i kwota do oddania: karnet =====
select admin_save_pass_offer(jsonb_build_object('title', 'Sauna 3 wejścia', 'serviceId', :'sauna', 'entries', 3, 'price', 100)) as os \gset
select admin_sell_pass(jsonb_build_object('offerId', :'os', 'clientId', :'A', 'paidWith', 'cash')) as ks \gset
select :'ks'::jsonb->>'id' as ksid \gset
select pg_temp.check((:'ks'::jsonb->>'refundAmount')::numeric = 100 and :'ks'::jsonb->'futureVisits' = '0' and :'ks'::jsonb->'paidOnline' = 'false', 'nowy karnet: do oddania cała cena, bez wizyt, nie online');
set test.uid = :'A';
select book_sauna_evening(:'d3', 1, null, :'ksid') as w1 \gset
select book_sauna_evening(:'d4', 1, null, :'ksid') as w2 \gset
set test.uid = :'OWNER';
select pg_temp.check((admin_pass(:'ksid')->>'refundAmount')::numeric = 33.33 and admin_pass(:'ksid')->'futureVisits' = '2', 'po dwóch rezerwacjach: 1/3 ceny = 33,33 zł i dwie przyszłe wizyty');
select pg_temp.expect_error(format('select admin_cancel_pass(%L)', :'ksid'), 'Tym karnetem opłacone są przyszłe wizyty: 2, najbliższa ' || to_char(:'d3'::date, 'DD.MM.YYYY') || ', 17:00. Najpierw odwołaj wizyty, potem anuluj karnet.', 'karnet z przyszłymi wizytami: odmowa z liczbą i datą');
select pg_temp.check((select status = 'active' from t_passes() where id = :'ksid'), 'po odmowie karnet dalej działa');
select cancel_booking(:'w1') is null as x \gset
select admin_settle_booking(:'w2', 0) is not null as x \gset
select pg_temp.check((admin_pass(:'ksid')->>'refundAmount')::numeric = 66.67 and admin_pass(:'ksid')->'futureVisits' = '0', 'odwołana oddała wejście, rozliczona już się nie liczy');
select admin_cancel_pass(:'ksid', 'Zwrot') as cp \gset
select pg_temp.check(:'cp'::jsonb->>'status' = 'cancelled' and (:'cp'::jsonb->>'refundAmount')::numeric = 66.67, 'karnet anulowany, kwota do oddania 66,67 zł');
select admin_sell_pass(jsonb_build_object('offerId', :'os', 'clientId', :'A', 'paid', false)) as kp \gset
select pg_temp.check((:'kp'::jsonb->>'refundAmount')::numeric = 0, 'nieopłacony karnet: nic do oddania');
select pg_temp.check(admin_cancel_pass((:'kp'::jsonb->>'id')::uuid)->>'status' = 'cancelled', 'nieopłacone zamówienie anuluje się jak dotąd');
-- w pełni wykorzystany na przyszłe wizyty
select admin_save_pass_offer(jsonb_build_object('title', 'Sauna 2 wejścia', 'serviceId', :'sauna', 'entries', 2, 'price', 100)) as os2 \gset
select admin_sell_pass(jsonb_build_object('offerId', :'os2', 'clientId', :'A', 'paidWith', 'cash'))->>'id' as kf \gset
set test.uid = :'A';
select book_sauna_evening(:'d5', 2, null, :'kf') as w3 \gset
set test.uid = :'OWNER';
select pg_temp.expect_error(format('select admin_cancel_pass(%L)', :'kf'), 'przyszłe wizyty: 1, najbliższa', 'karnet w całości na przyszłe wizyty: najpierw wizyty');
select cancel_booking(:'w3') is null as x \gset
select pg_temp.check((admin_cancel_pass(:'kf')->>'refundAmount')::numeric = 100, 'po odwołaniu wizyty: cała cena do oddania');

-- ===== 10. Anulowanie i kwota do oddania: bon =====
select pg_temp.check((admin_voucher(:'v1id')->>'refundAmount')::numeric = 100 and admin_voucher(:'v1id')->'futureVisits' = '0', 'bon 200 zł po dwóch realizacjach po 50 zł: do oddania 100 zł');
set test.uid = :'A';
select pay_booking_with_voucher(:'mp', :'v1id') is not null as x \gset
set test.uid = :'OWNER';
select pg_temp.check((admin_voucher(:'v1id')->>'refundAmount')::numeric = 0 and admin_voucher(:'v1id')->'futureVisits' = '1', 'resztą opłacona przyszła wizyta: 0 zł i jedna wizyta');
select pg_temp.expect_error(format('select admin_cancel_voucher(%L)', :'v1id'), 'Tym bonem opłacone są przyszłe wizyty: 1, najbliższa ' || to_char(:'d3'::date, 'DD.MM.YYYY') || ', 10:00. Najpierw odwołaj wizyty, potem anuluj bon.', 'bon z przyszłą wizytą: odmowa z liczbą i datą');
set test.uid = :'A';
select unpay_booking_voucher(:'mp') is null as x \gset
select pay_booking_with_voucher(:'mp', :'ve') is not null as x \gset
set test.uid = :'OWNER';
select pg_temp.check(admin_voucher(:'ve')->'futureVisits' = '2' and (admin_voucher(:'ve')->>'refundAmount')::numeric = 0, 'bon z sauną: liczy się masaż i wieczór');
select pg_temp.expect_error(format('select admin_cancel_voucher(%L)', :'ve'), 'przyszłe wizyty: 2, najbliższa ' || to_char(:'d3'::date, 'DD.MM.YYYY') || ', 10:00', 'bon z sauną: odmowa liczy obie wizyty');
select cancel_booking(:'mp') is null as x \gset
select pg_temp.check((admin_voucher(:'ve')->>'refundAmount')::numeric = 230 and admin_voucher(:'ve')->'futureVisits' = '0', 'po odwołaniu wizyt: cała cena bonu');
select pg_temp.check(admin_cancel_voucher(:'ve', 'Zwrot')->>'status' = 'cancelled' and admin_cancel_voucher(:'v1id', 'Zwrot')->>'status' = 'cancelled', 'bony bez przyszłych wizyt anulują się jak dotąd');
select pg_temp.expect_error(format('select admin_cancel_voucher(%L)', :'b2'), 'nie da się anulować', 'wykorzystany bon: dawny komunikat');
select pg_temp.check((admin_voucher(:'b2')->>'refundAmount')::numeric = 0, 'wykorzystany bon na usługę: nic do oddania');
select t_reward(:'A') as rw \gset
select pg_temp.check((admin_voucher(:'rw')->>'refundAmount')::numeric = 0 and admin_voucher(:'rw')->>'status' = 'active', 'bon-nagroda: nic do oddania');
select pg_temp.check((admin_voucher(:'z1id')->>'refundAmount')::numeric = 0, 'nieopłacone zamówienie: nic do oddania');
-- wpłata online i zwrot
select pg_temp.check((admin_voucher(:'z2id')->>'refundAmount')::numeric = 160 and admin_voucher(:'z2id')->'paidOnline' = 'true' and admin_voucher(:'v1id')->'paidOnline' = 'false', 'bon opłacony online: 160 zł i znak wpłaty online');
select pg_temp.check(exists (select 1 from jsonb_array_elements(admin_vouchers('all', null)) x where x->>'id' = :'z2id' and x->'paidOnline' = 'true'), 'te same klucze są na liście bonów');
select admin_cancel_voucher(:'z2id', 'Zwrot') as cz \gset
select pg_temp.check((select problem = 'item_cancelled' and resolved_at is null from t_pay() where id = :'pz2') and (:'cz'::jsonb->>'refundAmount')::numeric = 160 and :'cz'::jsonb->'paidOnline' = 'true',
  'anulowanie dalej wrzuca wpłatę na listę „Do wyjaśnienia”');
select t_refunded(:'pz2', 6000) \g /dev/null
select pg_temp.check((admin_voucher(:'z2id')->>'refundAmount')::numeric = 100, 'oddane online 60 zł zmniejsza kwotę do 100 zł');
select t_refunded(:'pz2', 16000) \g /dev/null
select pg_temp.check((admin_voucher(:'z2id')->>'refundAmount')::numeric = 0, 'wszystko oddane online: 0 zł');
select t_paid_online(:'A', 'pass', (:'kz2'::jsonb->>'id')::uuid, 'EXTR2') as pk2 \gset
select pg_temp.check((admin_pass((:'kz2'::jsonb->>'id')::uuid)->>'refundAmount')::numeric = 765 and admin_pass((:'kz2'::jsonb->>'id')::uuid)->'paidOnline' = 'true', 'karnet opłacony online');

-- ===== 11. Uprawnienia =====
set test.uid = :'A';
select pg_temp.expect_error(q, 'permission denied', 'niedostępne z aplikacji: ' || q)
  from unnest(array['select variant_sold(null)', 'select variant_for_minutes(null, null, null, 60, null)', 'select variant_move_settings(null, null)', 'select variant_off(null)',
    'select request_begin(null, null)', 'select voucher_order_json(null)', 'select pass_order_json(null)', 'select item_future_visits(null)', 'select assert_no_future_visits(null, ''bon'')',
    'select item_refund_info(null, 0)', 'select voucher_redeem_core(null, 1, null, null, null)', 'select voucher_undo_core(1, null)', 'select voucher_sell_core(''{}'', null, null)',
    'select service_save(''{}'', null)']) q;
select pg_temp.expect_error(q, 'Tylko właściciel', 'klient: ' || q)
  from unnest(array['select admin_use_pass(null, 1, null, gen_random_uuid())', 'select admin_redeem_voucher(null, 1, null, gen_random_uuid())', 'select admin_sell_voucher(''{}'')', 'select admin_sell_pass(''{}'')',
    'select admin_cancel_pass(null)', 'select admin_cancel_voucher(null)']) q;
select pg_temp.check((select count(*) from pass_uses) + (select count(*) from voucher_redemptions) + (select count(*) from vouchers) + (select count(*) from passes) = 0, 'klient nie czyta numerów zapisu wprost z tabel');
reset role; reset test.uid;
set role anon;
select pg_temp.expect_error(q, 'permission denied', 'niezalogowany: ' || q)
  from unnest(array['select admin_use_pass(null, 1, null, null)', 'select admin_redeem_voucher(null, 1, null, null)', 'select order_voucher(''{}'')', 'select order_pass(''{}'')', 'select voucher_undo_core(1, null)']) q;
reset role;

-- ===== 11b. „Cofnij” kończy zapis: ten sam numer może przyjść jeszcze raz =====
set role authenticated;
set test.uid = :'OWNER';
select gen_random_uuid() as f1, gen_random_uuid() as f2, gen_random_uuid() as f3, gen_random_uuid() as f4 \gset
select admin_sell_pass(jsonb_build_object('offerId', :'po60', 'clientId', :'B', 'paidWith', 'cash'))->>'id' as fk \gset
select admin_use_pass(:'fk', 1, null, :'f1') is not null as x \gset
select admin_undo_pass_use((select id from t_uses() where pass_id = :'fk' and undone_at is null)) is not null as x \gset
select pg_temp.check((admin_use_pass(:'fk', 1, null, :'f1')->>'left')::int = 4, 'wejście cofnięte i odbite jeszcze raz z tym samym numerem: schodzi z karnetu');
select admin_sell_voucher('{"value": 200, "paidWith": "cash"}')->>'id' as fv \gset
select admin_redeem_voucher(:'fv', 50, null, :'f2') is not null as x \gset
select admin_undo_voucher_redemption((select id from t_red() where voucher_id = :'fv' and undone_at is null)) is not null as x \gset
select pg_temp.check((admin_redeem_voucher(:'fv', 50, null, :'f2')->>'balance')::numeric = 150, 'realizacja bonu tak samo');
set test.uid = :'B';
select order_voucher(jsonb_build_object('amount', 100, 'payChoice', 'onsite', 'requestId', :'f3'))->>'id' as fo1 \gset
select cancel_my_voucher_order(:'fo1') is null as x \gset
select order_voucher(jsonb_build_object('amount', 100, 'payChoice', 'onsite', 'requestId', :'f3')) as fo2 \gset
select pg_temp.check(:'fo2'::jsonb->>'id' <> :'fo1' and :'fo2'::jsonb->>'status' = 'pending', 'anulowane zamówienie bonu: ponowne zamówienie jest nowe, a nie stare anulowane');
select order_pass(jsonb_build_object('offerId', :'po60', 'requestId', :'f4'))->>'id' as fp1 \gset
select cancel_my_pass_order(:'fp1') is null as x \gset
select pg_temp.check(order_pass(jsonb_build_object('offerId', :'po60', 'requestId', :'f4'))->>'id' <> :'fp1', 'zamówienie karnetu tak samo');
reset role; reset test.uid;

-- ===== 12. Kopia bazy i usunięcie konta =====
\c - postgres
\ir _helpers.sql
select pg_temp.check((select count(*) from pg_proc where proname in ('admin_use_pass', 'admin_redeem_voucher', 'voucher_redeem_core')) = 3, 'jedna wersja każdej funkcji');
select pg_temp.check((select count(*) from pg_constraint where contype = 'f' and confrelid in ('service_variants'::regclass, 'services'::regclass) and confdeltype = 'n') = 0, 'żadne powiązanie z czasem ani masażem nie zeruje się po cichu');
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, name text);
select pg_temp.check(replace(backup_export()::text, ' ', '') like '%"request_id":"' || :'n1' || '"%', 'kopia bazy zawiera numery zapisu');
select set_config('test.uid', :'A', false) \g /dev/null
select delete_my_account() \g /dev/null
select pg_temp.check(not exists (select 1 from auth.users where id = :'A') and (select created_by is null and status = 'cancelled' and request_id is null from vouchers where id = :'z2id'), 'usunięcie konta działa, zamówienie zostaje jako anulowane');
