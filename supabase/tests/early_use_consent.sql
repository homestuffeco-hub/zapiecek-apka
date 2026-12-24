-- Testy migracji 0092: potwierdzenie wizyty przed końcem 14 dni na odstąpienie (bon i karnet zamówione w aplikacji).
\ir _helpers.sql
create function public.t_pass(p uuid) returns passes language sql security definer as 'select * from passes where id = p';
create function public.t_voucher(p uuid) returns vouchers language sql security definer as 'select * from vouchers where id = p';
create function public.t_msg_count() returns bigint language sql security definer as 'select count(*) from push_messages';

insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'bartek@example.com', now(), '{"full_name": "Bartek"}'),
  ('00000000-0000-0000-0000-00000000c003', 'celina@example.com', now(), '{"full_name": "Celina"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
\set C '00000000-0000-0000-0000-00000000c003'
select (now() at time zone 'Europe/Warsaw')::date as today, (now() at time zone 'Europe/Warsaw')::date + 2 as d2, (now() at time zone 'Europe/Warsaw')::date + 3 as d3,
       md5('zapiecek:s-sauna-wieczor')::uuid as sauna, early_until('app', now(), null) as last \gset

-- ===== Ostatni dzień =====
select set_config('push.test_now', '2026-12-10 12:00+01', false) as x \gset
select pg_temp.check(early_until('app', '2026-12-09 09:00+01', null) = '2026-12-23', 'zapłata w środę 9.12: do środy 23.12 (dnia zapłaty nie liczymy)');
select pg_temp.check(early_until('app', '2027-01-02 09:00+01', null) = '2027-01-18', 'koniec w sobotę: do poniedziałku');
select pg_temp.check(early_until('app', '2027-01-03 09:00+01', null) = '2027-01-18', 'koniec w niedzielę: do poniedziałku');
select pg_temp.check(early_until('app', '2026-12-10 09:00+01', null) = '2026-12-28', 'koniec w Wigilię: przez święta i weekend do poniedziałku 28.12');
select pg_temp.check(early_until('app', '2026-12-18 09:00+01', null) = '2027-01-04', 'koniec w piątek 1.01: do poniedziałku 4.01');
select pg_temp.check(early_until('app', '2026-12-23 09:00+01', null) = '2027-01-07', 'koniec w Trzech Króli: do 7.01');
select pg_temp.check(early_until('app', '2027-03-15 09:00+01', null) = '2027-03-30', 'koniec w Poniedziałek Wielkanocny: do wtorku');
select pg_temp.check(early_until('app', '2027-05-13 09:00+02', null) = '2027-05-28', 'koniec w Boże Ciało: do piątku');
select pg_temp.check((select array_agg(to_char(d, 'YYYY-MM-DD') order by d) from generate_series('2026-01-01'::date, '2035-12-31', '1 day') d
    where extract(isodow from d) = 1 and extract(month from d) in (3, 4) and is_day_off(d::date))
  = array['2026-04-06', '2027-03-29', '2028-04-17', '2029-04-02', '2030-04-22', '2031-04-14', '2032-03-29', '2033-04-18', '2034-04-10', '2035-03-26'], 'Poniedziałek Wielkanocny w latach 2026–2035');
select pg_temp.check(early_until('app', '2026-12-08 23:30+00', null) = '2026-12-23', 'zapłata po północy w Polsce, a jeszcze przed północą UTC: liczy się dzień w Polsce');
select pg_temp.check(early_until('admin', '2026-12-10 09:00+01', null) is null and early_until('reward', '2026-12-10 09:00+01', null) is null, 'sprzedane na miejscu i nagroda: bez pytania');
select pg_temp.check(early_until('app', null, null) is null, 'nieopłacone: bez pytania');
select pg_temp.check(early_until('app', '2026-12-10 09:00+01', '2026-12-11 09:00+01') is null, 'już potwierdzone: bez pytania');
select set_config('push.test_now', '2026-12-23 23:00+01', false) as x \gset
select pg_temp.check(early_until('app', '2026-12-09 09:00+01', null) = '2026-12-23', 'ostatniego dnia jeszcze pytamy');
select set_config('push.test_now', '2026-12-24 00:30+01', false) as x \gset
select pg_temp.check(early_until('app', '2026-12-09 09:00+01', null) is null, 'dzień później już nie ma o co pytać');
select set_config('push.test_now', '', false) as x \gset

\c - tester
\ir _helpers.sql
create function pg_temp.my_pass(p uuid) returns jsonb language sql as $$ select x from jsonb_array_elements(app_my_passes()) x where x->>'id' = p::text $$;
create function pg_temp.my_voucher(p uuid) returns jsonb language sql as $$ select x from jsonb_array_elements(app_my_vouchers()) x where x->>'id' = p::text $$;

set role anon;
select pg_temp.expect_error('select confirm_early_use(gen_random_uuid())', 'permission denied', 'niezalogowany niczego nie potwierdzi');
reset role;
set role authenticated;
select pg_temp.expect_error('select confirm_early_use(gen_random_uuid())', 'Zaloguj się', 'bez konta: „Zaloguj się”');
select pg_temp.expect_error($q$select early_until('app', now(), null)$q$, 'permission denied', 'funkcja pomocnicza niedostępna z zewnątrz');

-- ===== Karnet =====
set test.uid = :'OWNER';
select admin_save_pass_offer(jsonb_build_object('title', 'Sauna 5', 'serviceId', :'sauna', 'entries', 5, 'price', 300, 'validMonths', 3)) as offer \gset
set test.uid = :'A';
select order_pass(jsonb_build_object('offerId', :'offer'))->>'id' as ps \gset
select pg_temp.check(pg_temp.my_pass(:'ps') is not null and not pg_temp.my_pass(:'ps') ? 'earlyUntil', 'karnet czeka na zapłatę: bez pytania');
select pg_temp.expect_error(format('select confirm_early_use(%L)', :'ps'), 'Nie ma takiego opłaconego', 'przed zapłatą nie ma czego potwierdzać');
set test.uid = :'OWNER';
select admin_mark_pass_paid(:'ps', 'cash') is not null as x \gset
select pg_temp.check((select not x ? 'earlyUntil' and not x ? 'earlyAt' from admin_pass(:'ps') x), 'właściciel: jeszcze bez potwierdzenia');
set test.uid = :'A';
select pg_temp.check((pg_temp.my_pass(:'ps')->>'earlyUntil')::date = :'last'::date, 'opłacony karnet z aplikacji: klient dostaje ostatni dzień');
-- stara aplikacja nie pyta i nadal działa
select book_sauna_evening(:'d2', 1, null, :'ps') as b1 \gset
select pg_temp.check((pg_temp.my_pass(:'ps')->>'left')::int = 4 and (select early_consent_at from t_pass(:'ps')) is null, 'stara aplikacja: rezerwacja przechodzi, bez zapisu potwierdzenia');
set test.uid = :'B';
select pg_temp.expect_error(format('select confirm_early_use(%L)', :'ps'), 'Nie ma takiego opłaconego', 'cudzego karnetu nie potwierdzisz');
set test.uid = :'A';
select t_msg_count() as msgs \gset
select confirm_early_use(:'ps');
select early_consent_at as first_at from t_pass(:'ps') \gset
select pg_temp.check(:'first_at'::timestamptz between now() - interval '1 minute' and now(), 'potwierdzenie zapisane z godziną');
select pg_temp.check(t_msg_count() = :msgs, 'potwierdzenie nie wysyła żadnego powiadomienia');
select pg_temp.check(not pg_temp.my_pass(:'ps') ? 'earlyUntil', 'drugi raz nie pytamy');
select confirm_early_use(:'ps');
select pg_temp.check((select early_consent_at from t_pass(:'ps')) = :'first_at'::timestamptz, 'powtórzone potwierdzenie zostawia pierwszą godzinę');
select book_sauna_evening(:'d3', 1, null, :'ps') is not null as x \gset
select pg_temp.check((pg_temp.my_pass(:'ps')->>'left')::int = 3, 'po potwierdzeniu płacenie karnetem działa jak dotąd');
select pg_temp.check(not pg_temp.my_pass(:'ps') ? 'earlyAt', 'godzina potwierdzenia jest tylko dla właściciela');
set test.uid = :'OWNER';
select pg_temp.check((admin_pass(:'ps')->>'earlyAt')::timestamptz = :'first_at'::timestamptz, 'właściciel widzi, kiedy klient potwierdził');
select admin_sell_pass(jsonb_build_object('offerId', :'offer', 'clientId', :'A', 'paidWith', 'cash'))->>'id' as desk \gset
set test.uid = :'A';
select pg_temp.check(pg_temp.my_pass(:'desk') is not null and not pg_temp.my_pass(:'desk') ? 'earlyUntil', 'karnet sprzedany na miejscu: bez pytania');

-- ===== Bon =====
select order_voucher('{"amount": 100}')->>'id' as own \gset
set test.uid = :'OWNER';
select admin_mark_voucher_paid(:'own', 'cash') is not null as x \gset
set test.uid = :'A';
select confirm_early_use(:'own');
select pg_temp.check(not pg_temp.my_voucher(:'own') ? 'earlyUntil' and (select early_consent_at is not null and holder_id is null from t_voucher(:'own')), 'kupujący sam potwierdza bon, którego nikomu nie dał');
select order_voucher('{"amount": 200}')->>'id' as vo \gset
select pg_temp.expect_error(format('select confirm_early_use(%L)', :'vo'), 'Nie ma takiego opłaconego', 'nieopłaconego bonu nie potwierdzisz');
set test.uid = :'OWNER';
select x->>'code' as code from admin_mark_voucher_paid(:'vo', 'cash') x \gset
set test.uid = :'C';
select pg_temp.expect_error(format('select confirm_early_use(%L)', :'vo'), 'Nie ma takiego opłaconego', 'cudzego bonu nie potwierdzisz');
select claim_voucher(:'code')->>'ok' as x \gset
select pg_temp.check((pg_temp.my_voucher(:'vo')->>'earlyUntil')::date = :'last'::date, 'obdarowany z bonem na koncie też dostaje pytanie');
set test.uid = :'A';
select pg_temp.check((pg_temp.my_voucher(:'vo')->>'earlyUntil')::date = :'last'::date, 'kupujący bon dostaje pytanie');
set test.uid = :'C';
select confirm_early_use(:'vo');
select pg_temp.check(not pg_temp.my_voucher(:'vo') ? 'earlyUntil' and not pg_temp.my_voucher(:'vo') ? 'earlyAt', 'po potwierdzeniu bonu nie pytamy');
set test.uid = :'OWNER';
select pg_temp.check((admin_voucher(:'vo')->>'earlyAt')::timestamptz = (select early_consent_at from t_voucher(:'vo')), 'właściciel widzi potwierdzenie przy bonie');
select pg_temp.check((select status = 'active' and balance = 200 from t_voucher(:'vo')), 'potwierdzenie nie rusza stanu ani salda bonu');
select x->>'code' as code2, x->>'id' as desk_v from (select admin_sell_voucher('{"value": 200, "paidWith": "cash"}') x) t \gset
set test.uid = :'C';
select claim_voucher(:'code2')->>'ok' as x \gset
select pg_temp.check(pg_temp.my_voucher(:'desk_v') is not null and not pg_temp.my_voucher(:'desk_v') ? 'earlyUntil', 'bon sprzedany na miejscu: bez pytania');
