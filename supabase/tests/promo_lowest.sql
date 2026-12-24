-- Testy migracji 0095, część 6: najniższa cena z 30 dni przed obniżką, wpisana przy promocji i widoczna dla klienta.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{"full_name": "Paweł Właściciel"}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania Masażystka"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set ANIA '00000000-0000-0000-0000-00000000d001'
select admin_link_therapist_account(md5('zapiecek:t-ania')::uuid, 'ania@example.com') as x \gset
select md5('zapiecek:s-relaks')::uuid as s, md5('zapiecek:v-relaks-60')::uuid as v \gset

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select jsonb_build_object('title', 'Relaks taniej', 'serviceId', :'s', 'variantId', :'v', 'eveningMode', 'none', 'price', 129) as base \gset
select admin_save_promotion(:'base'::jsonb) as p1 \gset
select admin_save_promotion(:'base'::jsonb || '{"title": "Dla dwojga", "eveningMode": "any", "options": [{"label": "1 osoba", "people": 1, "price": 200}, {"label": "Para", "people": 2, "price": 350}]}') as p2 \gset
create function pg_temp.low(p uuid) returns jsonb language sql as $$ select e->'lowest' from jsonb_array_elements(app_promotions()) e where e->>'id' = p::text $$;

select pg_temp.check(pg_temp.low(:'p1') = '{}', 'na początku bez najniższej ceny');
select pg_temp.check(set_promotion_lowest(:'p1', '{"": 165.499}') = '{"": 165.5}', 'zapis, zaokrąglony do groszy');
set test.uid = :'ALA';
select pg_temp.check(pg_temp.low(:'p1') = '{"": 165.5}', 'klientka dostaje ją razem z promocją');
set test.uid = :'OWNER';
select set_promotion_lowest(:'p2', '{"1 osoba": 230, "Para": null}') as x \gset
select pg_temp.check(pg_temp.low(:'p2') = '{"1 osoba": 230}', 'kilka cen: każda osobno, puste znika');
select pg_temp.expect_error(format('select set_promotion_lowest(%L, %L)', :'p2', '{"": 230}'), 'Nie ma takiego wariantu ceny', 'przy kilku cenach nie ma jednej wspólnej');
select pg_temp.expect_error(format('select set_promotion_lowest(%L, %L)', :'p1', '{"Para": 230}'), 'Nie ma takiego wariantu ceny', 'przy jednej cenie nie ma wariantów');
select pg_temp.expect_error(format('select set_promotion_lowest(%L, %L)', :'p1', x), 'Najniższa cena z 30 dni: od 0,01 do 10 000 zł.', 'zła cena: ' || x) from unnest(array['{"": 0}', '{"": -5}', '{"": 10001}', '{"": "sto"}', '{"": 0.001}']) x;
select pg_temp.expect_error(format('select set_promotion_lowest(%L, %L)', :'p1', '[1]'), 'Nie ma takiego wariantu ceny', 'zły zapis');
-- zapis promocji ze starszej aplikacji (bez tego pola) niczego nie kasuje
select admin_save_promotion(:'base'::jsonb || jsonb_build_object('id', :'p1', 'price', 119)) as x \gset
select pg_temp.check(pg_temp.low(:'p1') = '{"": 165.5}', 'starsza aplikacja nie kasuje najniższej ceny');
select admin_duplicate_promotion(:'p1') as p3 \gset
select pg_temp.check((select e->'lowest' = '{}' from jsonb_array_elements(admin_promotions()) e where e->>'id' = :'p3'), 'kopia zaczyna bez niej: to nowa obniżka');
select pg_temp.check(set_promotion_lowest(:'p1', null) = '{}', 'można ją usunąć');

-- masażysta: tylko swoje promocje
set test.uid = :'ANIA';
select therapist_save_promotion(jsonb_build_object('promotion', :'base'::jsonb || '{"title": "U Ani"}')) as p4 \gset
select pg_temp.check(set_promotion_lowest(:'p4', '{"": 160}') = '{"": 160}', 'masażystka przy swojej promocji');
select pg_temp.expect_error(format('select set_promotion_lowest(%L, %L)', :'p1', '{"": 1}'), 'Nie ma takiej promocji', 'cudzej nie zmieni');
set test.uid = :'ALA';
select pg_temp.expect_error(format('select set_promotion_lowest(%L, %L)', :'p1', '{"": 1}'), 'Nie ma takiej promocji', 'klientka nie zmieni');
reset role; set role anon;
select pg_temp.expect_error(format('select set_promotion_lowest(%L, %L)', :'p1', '{"": 1}'), 'permission denied', 'bez logowania nic');
reset role;
