-- Testy migracji 0021: program lojalnościowy — rozliczenie wizyty, dukaty, karta wizyt, kampanie, polecenia, urodziny, powitanie.
\ir _helpers.sql
create function public.t_msgs() returns setof push_messages language sql security definer as 'select * from push_messages';
create function public.t_entries() returns setof dukat_entries language sql security definer as 'select * from dukat_entries';
create function public.t_booking(p uuid) returns bookings language sql security definer as 'select * from bookings where id = p';
create function public.t_vouchers() returns setof vouchers language sql security definer as 'select * from vouchers';
create function public.t_bal(p uuid) returns int language sql security definer as 'select dukat_balance(p)';
-- 0026: osobne portfele — saldo u masażysty
create function public.t_balp(p uuid, pr uuid) returns int language sql security definer as 'select dukat_balance(p, pr)';
create function public.t_mult(p timestamptz) returns numeric language sql security definer as 'select loyalty_multiplier(p)';
grant execute on function push_tick() to tester;

insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}');
select upper(referral_code) as acode from profiles where id = '00000000-0000-0000-0000-00000000c001' \gset
-- Bartek zakłada konto z linku polecającego Ali (kod w metadanych rejestracji)
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c002', 'bartek@example.com', now(), jsonb_build_object('full_name', 'Bartek', 'ref', lower(:'acode'))),
  ('00000000-0000-0000-0000-00000000c003', 'celina@example.com', now(), '{"full_name": "Celina"}'),
  ('00000000-0000-0000-0000-00000000c004', 'darek@example.com', now(), '{"full_name": "Darek", "ref": "NIEMATAKIEGO"}');
select upper(referral_code) as ccode from profiles where id = '00000000-0000-0000-0000-00000000c003' \gset
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
\set C '00000000-0000-0000-0000-00000000c003'
\set D '00000000-0000-0000-0000-00000000c004'
select (now() at time zone 'Europe/Warsaw')::date as today, (now() at time zone 'Europe/Warsaw')::date + 2 as d2,
       (now() at time zone 'Europe/Warsaw')::date + 3 as d3,
       md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60,
       md5('zapiecek:po-relaks-5')::uuid as po_relaks, md5('zapiecek:t-ania')::uuid as tania,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 10 hours') at time zone 'Europe/Warsaw' as mon10,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 13 hours') at time zone 'Europe/Warsaw' as mon13,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 15 hours') at time zone 'Europe/Warsaw' as mon15,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '8 days 13 hours') at time zone 'Europe/Warsaw' as tue13 \gset

-- ===== Powitanie i polecenie z rejestracji =====
select pg_temp.check(t_bal(:'A') = 50 and exists (select 1 from t_entries() where client_id = :'A' and kind = 'welcome'),
  'nowe konto: 50 dukatów na powitanie');
select pg_temp.check((select referred_by from profiles where id = :'B') = :'A', 'kod polecający z linku przy rejestracji zapisany');
select pg_temp.check((select referred_by from profiles where id = :'D') is null, 'nieistniejący kod przy rejestracji ignorowany (konto zakłada się normalnie)');

\c - tester
\ir _helpers.sql
set role authenticated;
-- ===== Portfel klienta =====
set test.uid = :'A';
select app_my_wallet() as w \gset
select pg_temp.check((:'w'::jsonb->>'balance')::int = 50 and (:'w'::jsonb->>'value')::numeric = 5
  and (:'w'::jsonb->'card'->>'size')::int = 7 and (:'w'::jsonb->'rules'->>'valuePer100')::numeric = 10
  and :'w'::jsonb->'referral'->>'code' = :'acode', 'portfel: 50 dukatów = 5 zł, karta 0/7, mój kod polecający');
select pg_temp.expect_error($q$select admin_adjust_dukaty('00000000-0000-0000-0000-00000000c001', 1000, 'Sam sobie')$q$, 'Tylko właściciel', 'klient nie dopisze sobie dukatów');
select pg_temp.expect_error($q$select dukat_earn('00000000-0000-0000-0000-00000000c001', 'manual', 1000)$q$, 'permission denied', 'funkcje wewnętrzne niedostępne');
select pg_temp.expect_error($q$insert into dukat_entries (location_id, client_id, kind, points) select current_location(), auth.uid(), 'manual', 1000$q$,
  'permission denied', 'bez bezpośredniego zapisu do portfela');
select pg_temp.check((select count(*) from dukat_entries) = 0, 'bez bezpośredniego odczytu tabeli portfela');
reset role; reset test.uid;
set role anon;
select pg_temp.check((select x->>'loggedIn' = 'false' and (x->'rules'->>'cardSize')::int = 7 from app_my_wallet() x), 'niezalogowany widzi zasady programu');
select pg_temp.expect_error($q$select claim_referral('ABC')$q$, 'permission denied', 'niezalogowany nie wpisze kodu');
reset role;
set role authenticated;

-- ===== Płacenie dukatami =====
set test.uid = :'OWNER';
select admin_save_sauna_settings('{"price": 60}') is not null as x \gset
set test.uid = :'A';
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid, :'mon13'::timestamptz, '{}', null, :'v60'::uuid) as bm \gset
select pg_temp.check((select (b->>'due')::numeric = 170 and b->>'settled' = 'false' from jsonb_array_elements(app_my_bookings()) b where b->>'id' = :'bm'),
  'Moje wizyty: do zapłaty 170 zł');
select pg_temp.expect_error(format('select pay_booking_with_dukaty(%L)', :'bm'), 'co najmniej 100 dukatów u: Ania', 'masaż u Ani: dukaty powitalne Zapiecka się nie liczą (osobne portfele, 0026)');
set test.uid = :'OWNER';
select pg_temp.expect_error(format('select admin_adjust_dukaty(%L, 100, %L)', :'A', ''), 'Wpisz powód', 'korekta bez powodu odrzucona');
select (admin_adjust_dukaty(:'A', 950, 'Przeprosiny za spóźnienie')->>'balance')::int as bal \gset
select pg_temp.check(:bal = 1000 and exists (select 1 from t_msgs() where user_id = :'A' and title like 'Prezent od Zapiecka%' and body like '%Przeprosiny%'),
  'właściciel dodaje 950 dukatów z powodem → 1000, klient dostaje powiadomienie');
-- portfel u Ani (0026): właściciel dopisuje 50 + 950
select admin_adjust_dukaty(:'A', 50, 'Pierwszy prezent', :'tania') is not null as x \gset
select admin_adjust_dukaty(:'A', 950, 'Przeprosiny za spóźnienie', :'tania') is not null as x \gset
select pg_temp.check(t_balp(:'A', :'tania') = 1000 and t_bal(:'A') = 1000
  and exists (select 1 from t_msgs() where user_id = :'A' and title like 'Prezent 🎁 — dukaty u: Ania%'), 'portfel u Ani: 1000 dukatów, portfel Zapiecka osobno');
set test.uid = :'A';
select pg_temp.expect_error(format('select pay_booking_with_dukaty(%L, 99)', :'bm'), 'Najmniej 100', 'mniej niż 100 dukatów naraz odrzucone');
select pg_temp.expect_error(format('select pay_booking_with_dukaty(%L, 900)', :'bm'), 'najwyżej 850 dukatów', 'najwyżej połowa ceny (85 zł = 850 dukatów)');
select pay_booking_with_dukaty(:'bm', 300) as r \gset
select pg_temp.check((:'r'::jsonb->>'value')::numeric = 30 and (:'r'::jsonb->>'toPay')::numeric = 140 and (:'r'::jsonb->>'balance')::int = 700,
  '300 dukatów = 30 zł rabatu, do zapłaty 140 zł, zostaje 700');
select pg_temp.check((select (t_entries).remaining from (select t_entries()) x where (t_entries).note = 'Pierwszy prezent' and (t_entries).client_id = :'A') = 0
  and (select (t_entries).remaining from (select t_entries()) x where (t_entries).kind = 'welcome' and (t_entries).client_id = :'A') = 50,
  'najpierw wydawane najstarsze dukaty w portfelu Ani; powitalne Zapiecka nietknięte');
select pg_temp.expect_error(format('select pay_booking_with_dukaty(%L, 100)', :'bm'), 'już częściowo opłacona dukatami', 'drugi raz dukatami nie');
set test.uid = :'B';
select pg_temp.expect_error(format('select pay_booking_with_dukaty(%L, 100)', :'bm'), 'Nie ma takiej rezerwacji', 'cudzej wizyty nie opłacisz');
set test.uid = :'A';
-- bon na kwotę po dukatach: liczy cenę po rabacie
set test.uid = :'OWNER';
select x->>'id' as va, x->>'code' as ca from (select admin_sell_voucher('{"value": 100, "paidWith": "cash"}') x) t \gset
set test.uid = :'A';
select claim_voucher(:'ca')->>'ok' as x \gset
select pay_booking_with_voucher(:'bm', :'va') as rv \gset
select pg_temp.check((:'rv'::jsonb->>'paid')::numeric = 100 and (:'rv'::jsonb->>'toPay')::numeric = 40
  and (select (b->>'due')::numeric from jsonb_array_elements(app_my_bookings()) b where b->>'id' = :'bm') = 40,
  'bon 100 zł po rabacie 30 zł: do zapłaty na miejscu 40 zł');
-- rezygnacja z dukatów: wracają
select unpay_booking_dukaty(:'bm') is null as x \gset
select pg_temp.check(t_balp(:'A', :'tania') = 1000 and (select (b->>'due')::numeric from jsonb_array_elements(app_my_bookings()) b where b->>'id' = :'bm') = 70,
  'rezygnacja z dukatów: wracają wszystkie 300, do zapłaty 70 zł');
select pay_booking_with_dukaty(:'bm') as r2 \gset
select pg_temp.check((:'r2'::jsonb->>'points')::int = 700 and (:'r2'::jsonb->>'toPay')::numeric = 0,
  'bez podanej liczby: tyle, ile się da (70 zł = 700 dukatów)');
select unpay_booking_dukaty(:'bm') is null as x \gset
select pay_booking_with_dukaty(:'bm', 300) is not null as x \gset
-- odwołanie oddaje dukaty
select book_sauna_evening(:'d2', 2) as bsa \gset
select pay_booking_with_dukaty(:'bsa', 200) is not null as x \gset
select pg_temp.check(t_bal(:'A') = 800 and t_balp(:'A', :'tania') = 700, 'sauna 2 × 60 zł: 200 dukatów z portfela Zapiecka = 20 zł');
select cancel_booking(:'bsa') is null as x \gset
select pg_temp.check(t_bal(:'A') = 1000, 'odwołana rezerwacja: dukaty wracają');

-- ===== Rozliczenie wizyty =====
set test.uid = :'A';
select pg_temp.expect_error(format('select admin_settle_booking(%L, 40, %L)', :'bm', 'cash'), 'Nie ma takiej rezerwacji', 'klient nie rozlicza');
set test.uid = :'OWNER';
select pg_temp.expect_error(format('select admin_settle_booking(%L, 40)', :'bm'), 'jak klient zapłacił', 'kwota bez sposobu płatności odrzucona');
select pg_temp.expect_error(format('select admin_settle_booking(%L, -5, %L)', :'bm', 'cash'), 'Wpisz kwotę', 'ujemna kwota odrzucona');
select pg_temp.check((select (m->>'due')::numeric = 40 and m->'dukaty'->>'points' = '300' and m->'voucher' is not null and m->'settled' = 'null'::jsonb
  from jsonb_array_elements(app_day_agenda(:'mon13'::date)->'massages') m where m->>'bookingId' = :'bm'),
  'plan dnia: do zapłaty 40 zł, widać bon i dukaty, nierozliczone');
select admin_settle_booking(:'bm', 40, 'cash') as s \gset
select pg_temp.check((:'s'::jsonb->>'points')::int = 40 and (:'s'::jsonb->>'stamp')::boolean and :'s'::jsonb->'card'->>'count' = '1'
  and (select payment = 'paid_onsite' and paid_amount = 40 and paid_with = 'cash' from t_booking(:'bm')),
  'rozliczenie 40 zł gotówką: +40 dukatów, pieczątka 1/7');
select pg_temp.check(exists (select 1 from t_msgs() where user_id = :'A' and title like 'Dukaty dodane%' and body like '%+40 dukatów%' and body like '%1/7%'),
  'klient dostaje powiadomienie „+40 dukatów, karta 1/7”');
select pg_temp.expect_error(format('select admin_settle_booking(%L, 40, %L)', :'bm', 'cash'), 'już rozliczona', 'drugi raz nie rozliczysz');
set test.uid = :'A';
select pg_temp.expect_error(format('select unpay_booking_dukaty(%L)', :'bm'), 'Nie ma takiej rezerwacji', 'po rozliczeniu klient nie zmieni płatności');
select pg_temp.check((select b->>'settled' = 'true' from jsonb_array_elements(app_my_bookings()) b where b->>'id' = :'bm'), 'Moje wizyty: rozliczona');
set test.uid = :'OWNER';
select admin_unsettle_booking(:'bm') as u \gset
select pg_temp.check(t_balp(:'A', :'tania') = 700 and (select payment = 'unpaid' and settled_at is null from t_booking(:'bm'))
  and (select (t->'card'->>'count')::int from jsonb_array_elements(admin_client_wallet(:'A')->'therapists') t where t->>'id' = :'tania') = 0,
  'cofnięcie rozliczenia: dukaty i pieczątka u Ani cofnięte');
select admin_settle_booking(:'bm', 40, 'card') is not null as x \gset
select pg_temp.check(t_balp(:'A', :'tania') = 740 and t_bal(:'A') = 1000, 'ponowne rozliczenie (kartą): +40 w portfelu u Ani');

-- ===== Kampanie =====
select pg_temp.expect_error($q$select admin_save_campaign('{"title": "Nic", "startsOn": "2026-01-01", "endsOn": "2026-01-31"}')$q$,
  'musi coś zmieniać', 'kampania bez mnożnika i bez karty odrzucona');
select pg_temp.expect_error($q$select admin_save_campaign('{"title": "Zła", "startsOn": "2026-02-01", "endsOn": "2026-01-31", "multiplier": 2}')$q$,
  'przed początkiem', 'koniec przed początkiem odrzucony');
select pg_temp.expect_error($q$select admin_save_campaign('{"title": "Za dużo", "startsOn": "2026-01-01", "endsOn": "2026-01-31", "multiplier": 7}')$q$,
  'od ×1 do ×5', 'mnożnik 7 odrzucony');
select admin_save_campaign(jsonb_build_object('title', 'Lato w Zapiecku', 'startsOn', :'today'::date - 1, 'endsOn', :'today'::date + 60, 'multiplier', 2)) as camp \gset
-- Bartek (z polecenia Ali): sauna 2 osoby × 60 zł, pierwsza opłacona wizyta
set test.uid = :'B';
select book_sauna_evening(:'d2', 2) as bsb \gset
set test.uid = :'OWNER';
select pg_temp.check((select (g->>'due')::numeric = 120 and g->>'clientId' = :'B' from jsonb_array_elements(admin_session_guests(null, :'d2'::date)->'guests') g
  where g->>'bookingId' = :'bsb'), 'lista gości: do zapłaty 120 zł');
select admin_settle_booking(:'bsb', 120, 'blik') as sb \gset
select pg_temp.check((:'sb'::jsonb->>'points')::int = 240 and (:'sb'::jsonb->>'multiplier')::numeric = 2,
  'kampania ×2: 120 zł = 240 dukatów');
select pg_temp.check(t_bal(:'B') = 50 + 240 + 100, 'Bartek: powitanie 50 + wizyta 240 + prezent za polecenie 100');
select pg_temp.check(t_bal(:'A') = 1000 + 100 and exists (select 1 from t_msgs() where user_id = :'A' and title like 'Twoje polecenie zadziałało%'),
  'Ala: +100 za polecenie i powiadomienie');
set test.uid = :'B';
select book_sauna_evening(:'d3', 1) as bsb2 \gset
set test.uid = :'OWNER';
select admin_settle_booking(:'bsb2', 60, 'cash') is not null as x \gset
select pg_temp.check(t_bal(:'B') = 390 + 120 and t_bal(:'A') = 1100, 'polecenie nagradzane tylko raz (pierwsza wizyta)');
-- kampania tylko w wybrane dni i godziny
select admin_save_campaign(jsonb_build_object('id', :'camp', 'title', 'Lato w Zapiecku', 'startsOn', :'today'::date - 1, 'endsOn', :'today'::date + 60,
  'multiplier', 2, 'weekdays', jsonb_build_array(1), 'hourFrom', 10, 'hourTo', 12)) is not null as x \gset
select pg_temp.check(t_mult(:'mon10') = 2 and t_mult(:'mon13') = 1 and t_mult(:'tue13') = 1, 'mnożnik tylko w poniedziałek 10–12');
select admin_delete_campaign(:'camp') is null as x \gset
select pg_temp.check(jsonb_array_length(admin_loyalty()->'campaigns') = 0, 'kampania usunięta');

-- ===== Karta wizyt i nagroda =====
-- Ala: pieczątka za masaż jest na karcie u Ani (0026); na karcie Zapiecka właściciel dopisuje 3 (np. wizyty sprzed aplikacji)
select admin_adjust_stamps(:'A', 1, 'Wizyta sprzed aplikacji') is not null as x \gset
select admin_adjust_stamps(:'A', 1) is not null as x \gset
select (admin_adjust_stamps(:'A', 1)->'card'->>'count')::int as cnt \gset
select pg_temp.check(:cnt = 3, 'ręczne pieczątki: 3/7 (karta Zapiecka; masaż liczy się na karcie u Ani)');
select pg_temp.check((select (x->'card'->>'count')::int from admin_adjust_stamps(:'A', -1) x) = 2, 'zdjęcie pieczątki: 2/7');
select admin_adjust_stamps(:'A', 1) is not null as x \gset
-- martwy sezon: karta 3 wizyt → Ala ma komplet od razu
select admin_save_campaign(jsonb_build_object('title', 'Martwy sezon', 'startsOn', :'today'::date, 'endsOn', :'today'::date + 30, 'stampsVisits', 3)) as dead \gset
select pg_temp.check((select count(*) from t_vouchers() where holder_id = :'A' and source = 'reward' and status = 'active' and value = 100 and kind = 'amount') = 1
  and (admin_client_wallet(:'A')->'card'->>'count')::int = 0 and (admin_client_wallet(:'A')->'card'->>'size')::int = 3,
  'krótsza karta w kampanii: komplet → bon „Wizyta gratis” 100 zł, karta od zera');
select pg_temp.check(exists (select 1 from t_msgs() where user_id = :'A' and title like '🎉 Wizyta gratis%' and route = '/bony'), 'powiadomienie o nagrodzie');
select pg_temp.check((admin_voucher_overview()->>'soldMonthValue')::numeric = 100, 'nagroda nie liczy się do sprzedaży bonów (sprzedany tylko 100 zł)');
select id as vr from t_vouchers() where holder_id = :'A' and source = 'reward' \gset
-- Ala płaci nagrodą: wizyta bez pieczątki, dukaty za dopłatę
set test.uid = :'A';
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid, :'mon15'::timestamptz, '{}', null, :'v60'::uuid) as bm2 \gset
select pay_booking_with_voucher(:'bm2', :'vr') as rr \gset
select pg_temp.check((:'rr'::jsonb->>'toPay')::numeric = 70, 'nagroda 100 zł na masaż 170 zł: dopłata 70 zł');
set test.uid = :'OWNER';
select admin_settle_booking(:'bm2', 70, 'cash') as s2 \gset
select pg_temp.check((:'s2'::jsonb->>'points')::int = 70 and not (:'s2'::jsonb->>'stamp')::boolean, 'wizyta z nagrody: dukaty za dopłatę, bez pieczątki');
-- bon podarunkowy na całą wizytę: pieczątka jest (wizyta opłacona, choć na miejscu 0 zł)
select x->>'id' as vg, x->>'code' as cg from (select admin_sell_voucher('{"value": 200, "paidWith": "cash"}') x) t \gset
set test.uid = :'C';
select claim_voucher(:'cg')->>'ok' as x \gset
select book_appointment(:'relaks'::uuid, md5('zapiecek:g2')::uuid, md5('zapiecek:t-ania')::uuid, :'tue13'::timestamptz, '{}', null, :'v60'::uuid) as bc \gset
select pay_booking_with_voucher(:'bc', :'vg') is not null as x \gset
set test.uid = :'OWNER';
select admin_settle_booking(:'bc', 0) as s3 \gset
select pg_temp.check((:'s3'::jsonb->>'points')::int = 0 and (:'s3'::jsonb->>'stamp')::boolean, 'wizyta z bonu podarunkowego: pieczątka, 0 dukatów');
-- odwołanie rozliczonej wizyty cofa nagrody
select cancel_booking(:'bc') is null as x \gset
select pg_temp.check(coalesce((select (t->'card'->>'count')::int from jsonb_array_elements(admin_client_wallet(:'C')->'therapists') t where t->>'id' = :'tania'), 0) = 0,
  'odwołana rozliczona wizyta: pieczątka u Ani cofnięta');
select admin_delete_campaign(:'dead') is null as x \gset

-- ===== Zakupy w aplikacji =====
select x->>'id' as pc from (select admin_sell_pass(jsonb_build_object('offerId', :'po_relaks', 'clientId', :'C', 'paidWith', 'card')) x) t \gset
select pg_temp.check(t_bal(:'C') = 50 + 765, 'kupiony karnet 765 zł: +765 dukatów');
select admin_cancel_pass(:'pc', 'Zwrot') is not null as x \gset
select pg_temp.check(t_bal(:'C') = 50, 'anulowany karnet: dukaty cofnięte');
set test.uid = :'D';
select order_voucher('{"amount": 150}')->>'id' as vo \gset
select pg_temp.check(t_bal(:'D') = 50, 'nieopłacone zamówienie bonu: bez dukatów');
set test.uid = :'OWNER';
select admin_mark_voucher_paid(:'vo', 'transfer') is not null as x \gset
select pg_temp.check(t_bal(:'D') = 200, 'opłacony bon 150 zł: +150 dukatów dla kupującego');

-- ===== Cofnięcie partii, z której już wydano =====
-- Darek: 200 dukatów (50 powitanie + 150 bon). Wydaje 200 na saunę, potem bon zostaje anulowany → 150 „długu” przepada przy zwrocie.
set test.uid = :'D';
select book_sauna_evening(:'d3', 4) as bsd \gset
select pay_booking_with_dukaty(:'bsd', 200) is not null as x \gset
set test.uid = :'OWNER';
select admin_cancel_voucher(:'vo', 'Zwrot pieniędzy') is not null as x \gset
select pg_temp.check(t_bal(:'D') = 0, 'anulowany bon po wydaniu dukatów: saldo 0 (nie ujemne)');
select cancel_booking(:'bsd') is null as x \gset
select pg_temp.check(t_bal(:'D') = 50, 'odwołana wizyta: wracają tylko dukaty powitalne (150 z anulowanego bonu przepada)');

-- ===== Kod polecający wpisany ręcznie =====
set test.uid = :'C';
select pg_temp.check((claim_referral('XXXX1234')->>'error') like 'Nie znaleźliśmy%', 'zły kod');
select pg_temp.check((claim_referral(:'ccode')->>'error') like 'To Twój własny kod%', 'własny kod nie działa');
select pg_temp.check((claim_referral(lower(:'acode'))->>'ok')::boolean, 'Celina wpisuje kod Ali (wielkość liter bez znaczenia)');
select pg_temp.check((claim_referral(:'acode')->>'error') like 'Masz już wpisany%', 'drugi kod nie');
set test.uid = :'A';
select pg_temp.check((claim_referral(:'ccode')->>'error') like '%przed pierwszą wizytą%', 'po pierwszej opłaconej wizycie kodu już nie wpiszesz');
set test.uid = :'D';
select pg_temp.check((claim_referral(:'ccode')->>'ok')::boolean, 'Darek wpisuje kod Celiny');
set test.uid = :'C';
select pg_temp.check((select x->'referral'->>'friends' = '1' from app_my_wallet() x), 'portfel Celiny: 1 polecona osoba');

-- ===== Urodziny =====
set test.uid = :'D';
select pg_temp.expect_error(format('select set_my_birth_date(%L)', :'today'::date - 365), 'Sprawdź datę', 'roczne dziecko — data odrzucona');
select set_my_birth_date((:'today'::date - interval '30 years')::date) is null as x \gset
select pg_temp.expect_error(format('select set_my_birth_date(%L)', (:'today'::date - interval '31 years')::date), 'tylko raz', 'datę urodzin wpisuje się raz');
reset role; reset test.uid;
select set_config('push.test_now', pg_temp.at(:'today', '08:00')::text, false) as x \gset
select pg_temp.check((push_tick()->'loyalty'->>'birthdays')::int = 0, 'urodziny: nie przed 9:00');
select set_config('push.test_now', pg_temp.at(:'today', '10:00')::text, false) as x \gset
select pg_temp.check((push_tick()->'loyalty'->>'birthdays')::int = 1 and t_bal(:'D') = 150
  and exists (select 1 from t_msgs() where user_id = :'D' and title like 'Wszystkiego najlepszego%'), 'urodziny: +100 dukatów i życzenia');
select pg_temp.check((push_tick()->'loyalty'->>'birthdays')::int = 0 and t_bal(:'D') = 150, 'urodziny: raz w roku');

-- ===== Ustawienia =====
set role authenticated; set test.uid = :'A';
select pg_temp.expect_error($q$select admin_save_loyalty_settings('{"valuePer100": 50}')$q$, 'Tylko właściciel', 'klient nie zmieni zasad');
set test.uid = :'OWNER';
select pg_temp.expect_error($q$select admin_save_loyalty_settings('{"cokolwiek": 1}')$q$, 'Nieznane ustawienie', 'nieznane ustawienie odrzucone');
select pg_temp.expect_error($q$select admin_save_loyalty_settings('{"valuePer100": "abc"}')$q$, 'sprawdź liczby', 'tekst zamiast liczby odrzucony');
select pg_temp.expect_error($q$select admin_save_loyalty_settings('{"stampsVisits": 1}')$q$, 'co najmniej 2', 'karta 1 wizyty odrzucona');
-- od 0048 bez sztucznych limitów: 1 dukat = 1 zł (100 dukatów = 100 zł), dowolne duże wartości; odrzucane tylko liczby, które nie mogą działać
select pg_temp.check((admin_save_loyalty_settings('{"earnPerZloty": 1, "valuePer100": 100}')->>'valuePer100')::numeric = 100, 'od 0048: 1 dukat = 1 zł (100 dukatów = 100 zł)');
select pg_temp.check((admin_save_loyalty_settings('{"earnPerZloty": 0.05, "valuePer100": 500, "stampsVisits": 100, "validMonths": 240, "welcomePoints": 50000}')->>'validMonths')::int = 240,
  'od 0048: bardzo małe i bardzo duże wartości dozwolone');
select pg_temp.expect_error($q$select admin_save_loyalty_settings('{"earnPerZloty": 0}')$q$, 'większa od zera', 'zero dukatów za złotówkę odrzucone');
select pg_temp.expect_error($q$select admin_save_loyalty_settings('{"valuePer100": -5}')$q$, 'większa od zera', 'ujemna wartość dukatów odrzucona');
select pg_temp.expect_error($q$select admin_save_loyalty_settings('{"maxRedeemPercent": 150}')$q$, 'nie więcej niż cała cena', 'więcej niż 100% ceny nadal odrzucone');
select admin_save_loyalty_settings('{"earnPerZloty": 1, "valuePer100": 10, "stampsVisits": 7, "validMonths": 12, "welcomePoints": 50}') is not null as restored \gset
select pg_temp.expect_error($q$select admin_save_loyalty_settings('{"stampKinds": []}')$q$, 'zaznacz, co się liczy', 'karta bez rodzajów wizyt odrzucona');
select admin_save_loyalty_settings('{"stampsVisits": 5, "rewardValue": 150, "welcomePoints": 0, "stampKinds": ["masaz", "sauna", "wydarzenie"]}') as st \gset
select pg_temp.check((:'st'::jsonb->>'stampsVisits')::int = 5 and (:'st'::jsonb->>'rewardValue')::numeric = 150 and (:'st'::jsonb->>'valuePer100')::numeric = 10,
  'ustawienia zapisane, reszta bez zmian');
select pg_temp.check((select (x->'stats'->>'outstanding')::int > 0 and (x->'stats'->>'outstandingValue')::numeric > 0 and (x->'stats'->>'rewardsMonth')::int = 1
  from admin_loyalty() x), 'panel: niewykorzystane dukaty (dług w zł) i nagrody w miesiącu');
select pg_temp.check((select (x->>'total')::numeric = 40 + 120 + 60 + 70 and (x->'byMethod'->>'cash')::numeric = 130 and (x->'byMethod'->>'blik')::numeric = 120
  and (x->'byKind'->>'sauna')::numeric = 180 from admin_revenue(:'today'::date, :'today'::date) x), 'utarg dnia: suma, gotówka, BLIK, sauna');
select pg_temp.check((select (x->'revenue'->>'total')::numeric = 290 from app_day_agenda(:'today'::date) x), 'plan dnia: utarg dnia');
select pg_temp.check((admin_send_push('{"topic": "promotions", "title": "Lato w Zapiecku", "body": "Podwójne dukaty.", "route": "/portfel"}')) is not null,
  'powiadomienie o kampanii może prowadzić do portfela');
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
-- zarejestrowany po wyłączeniu powitania: 0 dukatów
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000c005', 'ewa@example.com', now());
select pg_temp.check(exists (select 1 from profiles where id = '00000000-0000-0000-0000-00000000c005')
  and t_bal('00000000-0000-0000-0000-00000000c005') = 0, 'powitanie 0 → nowe konto bez dukatów');

-- ===== Ważność =====
-- 11,5 miesiąca później: przypomnienie raz; 13 miesięcy później: dukaty przepadają
select set_config('push.test_now', pg_temp.at((:'today'::date + interval '11 months 20 days')::date, '10:00')::text, false) as x \gset
select push_tick()->'loyalty' as l1 \gset
select pg_temp.check((:'l1'::jsonb->>'reminders')::int >= 3 and exists (select 1 from t_msgs() where user_id = :'A' and dedupe_key like 'dx:%'),
  'przypomnienie: dukaty przepadną w ciągu 30 dni');
select pg_temp.check((push_tick()->'loyalty'->>'reminders')::int = 0, 'przypomnienie nie powtarza się');
select set_config('push.test_now', pg_temp.at((:'today'::date + interval '13 months')::date, '10:00')::text, false) as x \gset
select push_tick()->'loyalty' as l2 \gset
select pg_temp.check((:'l2'::jsonb->>'expired')::int >= 3 and t_bal(:'A') = 0 and t_bal(:'B') = 0
  and exists (select 1 from t_entries() where client_id = :'A' and kind = 'expire'), 'po 12 miesiącach dukaty przepadają');
select pg_temp.check((push_tick()->'loyalty'->>'expired')::int = 0, 'przepadają tylko raz');
reset push.test_now;
