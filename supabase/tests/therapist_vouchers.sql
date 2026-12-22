-- Testy migracji 0082: własne bony masażysty — oferta, zamówienie, opłacenie, realizacja, sprzedaż, nagrody, utarg, uprawnienia.
\ir _helpers.sql
create function public.t_msgs() returns setof push_messages language sql security definer as 'select * from push_messages';
create function public.t_vouchers() returns setof vouchers language sql security definer as 'select * from vouchers';
create function public.t_attempts(u uuid) returns bigint language sql security definer as 'select count(*) from voucher_claim_attempts where user_id = u';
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
       md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60, md5('zapiecek:v-relaks-90')::uuid as v90,
       md5('zapiecek:s-aroma')::uuid as aroma, md5('zapiecek:v-aroma-60')::uuid as va60,
       md5('zapiecek:s-sauna-wieczor')::uuid as sauna,
       (now() at time zone 'Europe/Warsaw')::date as today,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 13 hours') at time zone 'Europe/Warsaw' as mon13,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 15 hours') at time zone 'Europe/Warsaw' as mon15 \gset
insert into provider_shifts (provider_id, during) values (md5('zapiecek:t-siergiej')::uuid, tstzrange(:'mon13'::timestamptz - interval '1 hour', :'mon13'::timestamptz + interval '5 hours'));

\c - tester
\ir _helpers.sql
-- wywołanie funkcji masażysty z opakowaniem w tekst dla expect_error
create function pg_temp.q(fn text, p jsonb) returns text language sql as $$ select format('select %I(%L::jsonb)', fn, p) $$;
set role authenticated;
set test.uid = :'OWNER';
select admin_link_therapist_account(:'tania', 'ania@example.com') as x \gset
select admin_link_therapist_account(:'tsier', 'sergiej@example.com') as x \gset
select admin_revenue(:'today', :'today') as rev0 \gset

-- ===== 1. Oferta =====
set test.uid = :'ANIA';
select therapist_set_service(jsonb_build_object('serviceId', :'aroma', 'on', false)) as x \gset
select therapist_set_price(jsonb_build_object('variantId', :'v90', 'offered', false)) as x \gset
select therapist_voucher_offers() as x \gset
select pg_temp.check(:'x'::jsonb->'offers' = '[]'::jsonb, 'na początku Ania nie ma bonów w ofercie');
select pg_temp.check(:'x'::jsonb->'settings' = '{"validMonths": 6, "customAmount": true, "minAmount": 50, "maxAmount": 2000}'::jsonb, 'ustawienia bonów dla masażystki');
select therapist_save_voucher_offer('{"offer": {"kind": "amount", "title": "Bon 100 zł u Ani", "price": 100}}') as offa \gset
select therapist_save_voucher_offer(jsonb_build_object('offer', jsonb_build_object('kind', 'service', 'title', 'Relaks 60 u Ani', 'price', '170,00',
  'serviceId', :'relaks', 'variantId', :'v60', 'validMonths', 3))) as offs \gset
select pg_temp.check((select o->>'therapistId' = :'tania' and o->>'therapist' = 'Ania' and o->>'therapistColor' like '#%' and (o->>'price')::numeric = 100
  from jsonb_array_elements(app_voucher_shop()->'offers') o where o->>'id' = :'offa'), 'sklep: bon na kwotę „u: Ania”');
select pg_temp.check((select o->>'therapistId' = :'tania' and o->>'therapist' = 'Ania' and (o->>'minutes')::int = 60 and (o->>'validMonths')::int = 3
  from jsonb_array_elements(app_voucher_shop()->'offers') o where o->>'id' = :'offs'), 'sklep: bon na masaż „u: Ania”, 60 min');
select pg_temp.check((select count(*) = 5 from jsonb_array_elements(app_voucher_shop()->'offers') o where o->'therapistId' = 'null'::jsonb and o->'therapist' = 'null'::jsonb),
  'sklep: 5 bonów Zapiecka bez masażysty');
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', jsonb_build_object('offer', jsonb_build_object('kind', 'service', 'title', 'Aroma', 'price', 180,
  'serviceId', :'aroma'))), 'Ten masażysta nie robi tego masażu', 'bon na masaż, którego Ania nie robi, odrzucony');
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', jsonb_build_object('offer', jsonb_build_object('kind', 'service', 'title', 'Sauna', 'price', 60,
  'serviceId', :'sauna'))), 'Ten masażysta nie robi tego masażu', 'bon masażystki na wieczór w saunie odrzucony');
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', jsonb_build_object('offer', jsonb_build_object('kind', 'service', 'title', 'Relaks 90', 'price', 240,
  'serviceId', :'relaks', 'variantId', :'v90'))), 'nie oferuje tego czasu', 'czas, którego Ania nie oferuje, odrzucony');
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', jsonb_build_object('offer', jsonb_build_object('kind', 'service', 'title', 'X', 'price', 240,
  'serviceId', :'relaks', 'variantId', :'va60'))), 'nie pasuje do usługi', 'czas innego masażu odrzucony');
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', '{"offer": {"kind": "service", "title": "Bez masażu", "price": 100}}'), 'Wybierz masaż', 'bon na usługę bez masażu odrzucony');
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', '{"offer": {"kind": "amount", "title": " ", "price": 100}}'), 'Wpisz nazwę bonu', 'te same zasady co u właściciela: nazwa');
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', '{"offer": {"kind": "amount", "title": "X", "price": 20000}}'), 'za wysoka', 'te same zasady co u właściciela: kwota');
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', '{"kind": "amount", "title": "X", "price": 100}'), 'Nieprawidłowe dane', 'dane bez „offer” odrzucone');
set test.uid = :'SER';
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', jsonb_build_object('offer', jsonb_build_object('id', :'offa', 'kind', 'amount', 'title', 'Moje', 'price', 1))),
  'Nie ma takiego bonu w Twojej ofercie', 'Siergiej nie zmieni bonu Ani');
select pg_temp.expect_error(pg_temp.q('therapist_voucher_offer_action', jsonb_build_object('offerId', :'offa', 'action', 'hide')), 'Nie ma takiego bonu w Twojej ofercie', 'Siergiej nie ukryje bonu Ani');
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', jsonb_build_object('id', :'tania', 'offer', jsonb_build_object('kind', 'amount', 'title', 'X', 'price', 1))),
  'tylko swój', 'Siergiej nie doda bonu w imieniu Ani');
select pg_temp.expect_error(pg_temp.q('therapist_vouchers', jsonb_build_object('id', :'tania')), 'tylko swój', 'Siergiej nie zobaczy bonów Ani');
select therapist_save_voucher_offer('{"offer": {"kind": "amount", "title": "Bon 80 zł u Siergieja", "price": 80}}') as offser \gset
set test.uid = :'OWNER';
select therapist_save_voucher_offer(jsonb_build_object('id', :'tania', 'offer', jsonb_build_object('id', :'offa', 'kind', 'amount', 'title', 'Bon 100 zł u: Ania', 'price', 100))) as x \gset
select pg_temp.check((select o->>'title' = 'Bon 100 zł u: Ania' and o->>'therapistId' = :'tania'
  from jsonb_array_elements(therapist_voucher_offers(jsonb_build_object('id', :'tania'))->'offers') o where o->>'id' = :'offa'), 'właściciel z id zmienia bon Ani');
\c - postgres
update providers set self_manage = false where id = :'tania';
\c - tester
\ir _helpers.sql
create function pg_temp.q(fn text, p jsonb) returns text language sql as $$ select format('select %I(%L::jsonb)', fn, p) $$;
set role authenticated;
set test.uid = :'ANIA';
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', '{"offer": {"kind": "amount", "title": "X", "price": 100}}'), 'Samodzielna zmiana oferty', 'wyłączona samodzielna zmiana: Ania nie zapisze bonu');
select pg_temp.expect_error(pg_temp.q('therapist_sell_voucher', '{"sale": {"value": 100, "paidWith": "cash"}}'), 'Samodzielna zmiana oferty', 'wyłączona samodzielna zmiana: Ania nie sprzeda bonu');
select pg_temp.check(jsonb_array_length(therapist_voucher_offers()->'offers') = 2, 'wyłączona samodzielna zmiana: podgląd dalej działa');
\c - postgres
update providers set self_manage = true where id = :'tania';
\c - tester
\ir _helpers.sql
create function pg_temp.q(fn text, p jsonb) returns text language sql as $$ select format('select %I(%L::jsonb)', fn, p) $$;
set role authenticated;
set test.uid = :'ANIA';
select therapist_voucher_offer_action(jsonb_build_object('offerId', :'offs', 'action', 'hide')) as act \gset
select pg_temp.check(:'act' = 'hidden' and not exists (select 1 from jsonb_array_elements(app_voucher_shop()->'offers') o where o->>'id' = :'offs')
  and jsonb_array_length(therapist_voucher_offers()->'offers') = 2, 'ukryty bon znika ze sklepu, u Ani zostaje');
select therapist_voucher_offer_action(jsonb_build_object('offerId', :'offs', 'action', 'show')) as act \gset
select pg_temp.check(:'act' = 'shown' and exists (select 1 from jsonb_array_elements(app_voucher_shop()->'offers') o where o->>'id' = :'offs'), 'pokazany bon wraca do sklepu');
select pg_temp.expect_error(pg_temp.q('therapist_voucher_offer_action', jsonb_build_object('offerId', :'offs', 'action', 'hack')), 'Nieznana operacja', 'nieznana operacja odrzucona');

-- ===== 2. Zamówienie i opłacenie =====
set test.uid = :'A';
select pg_temp.expect_error(pg_temp.q('order_voucher', jsonb_build_object('offerId', :'offa', 'payChoice', 'transfer')), 'Bon u masażysty opłacisz na miejscu', 'bonu Ani nie opłaci się przelewem');
select order_voucher(jsonb_build_object('offerId', :'offa', 'payChoice', 'onsite')) as ord \gset
select :'ord'::jsonb->>'id' as v1 \gset
select pg_temp.check(:'ord'::jsonb->>'status' = 'pending' and :'ord'::jsonb->>'therapist' = 'Ania' and :'ord'::jsonb->>'therapistId' = :'tania' and not (:'ord'::jsonb ? 'code'),
  'zamówienie: czeka na płatność, „u: Ania”, jeszcze bez kodu');
select pg_temp.check((select provider_id = :'tania' from t_vouchers() where id = :'v1'), 'zamówiony bon przejmuje masażystkę z oferty');
select pg_temp.check((select count(*) = 1 from t_msgs() where user_id = :'ANIA' and title like 'Nowe zamówienie bonu%' and route = '/moje-bony'
  and body like 'Bon 100 zł u: Ania · Ala Nowak%' and dedupe_key = 'vord-t:' || :'v1'), 'Ania dostaje powiadomienie o zamówieniu');
select pg_temp.check((select count(*) = 1 from t_msgs() where user_id = :'OWNER' and title like 'Nowe zamówienie bonu%' and route = '/admin/bony'), 'właściciel też dostaje powiadomienie');
select pg_temp.check(not exists (select 1 from t_msgs() where user_id = :'SER' and title like 'Nowe zamówienie bonu%'), 'Siergiej nic nie dostaje');
set test.uid = :'SER';
select pg_temp.expect_error(pg_temp.q('therapist_mark_voucher_paid', jsonb_build_object('voucherId', :'v1', 'with', 'cash')), 'Nie ma takiego bonu u Ciebie', 'Siergiej nie oznaczy bonu Ani jako opłaconego');
set test.uid = :'ANIA';
select pg_temp.check((select jsonb_array_length(x->'pending') = 1 and x->'pending'->0->>'buyerName' = 'Ala Nowak' and x->'active' = '[]'::jsonb from therapist_vouchers() x),
  'Ania widzi zamówienie do opłacenia z imieniem klientki');
select pg_temp.expect_error(pg_temp.q('therapist_mark_voucher_paid', jsonb_build_object('voucherId', :'v1')), 'Zaznacz, jak klient zapłacił', 'bez sposobu płatności — błąd');
select therapist_mark_voucher_paid(jsonb_build_object('voucherId', :'v1', 'with', 'cash')) as paid \gset
select pg_temp.check(:'paid'::jsonb->>'status' = 'active' and :'paid'::jsonb->>'paidWith' = 'cash' and :'paid'::jsonb ? 'code', 'Ania oznacza opłacony gotówką → bon aktywny');
select pg_temp.check(exists (select 1 from t_msgs() where user_id = :'A' and title like 'Bon gotowy%'), 'Ala dostaje „Bon gotowy”');
select pg_temp.check(t_balp(:'A', :'tania') = 100 and t_balp(:'A', null) = 50, 'dukaty za bon Ani: 100 w portfelu u Ani, w Zapiecku bez zmian');
select pg_temp.expect_error(pg_temp.q('therapist_mark_voucher_paid', jsonb_build_object('voucherId', :'v1', 'with', 'cash')), 'nie czeka na płatność', 'drugi raz nie da się opłacić');
select pg_temp.check((select jsonb_array_length(x->'active') = 1 and x->'pending' = '[]'::jsonb from therapist_vouchers() x), 'opłacony bon jest na liście aktywnych');

-- ===== 3. Płatność przy rezerwacji: tylko u Ani =====
set test.uid = :'A';
select pg_temp.check((select x->>'therapist' = 'Ania' and x->>'therapistId' = :'tania' from jsonb_array_elements(app_my_vouchers()) x where x->>'id' = :'v1'), 'Moje bony: widać, że u Ani');
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, :'tania'::uuid, :'mon13'::timestamptz, '{}', null, :'v60'::uuid) as ba \gset
select book_appointment(:'relaks'::uuid, md5('zapiecek:g2')::uuid, :'tsier'::uuid, :'mon15'::timestamptz, '{}', null, :'v60'::uuid) as bs \gset
select pg_temp.expect_error(format('select pay_booking_with_voucher(%L, %L)', :'bs', :'v1'), 'tylko u: Ania', 'bon Ani nie działa przy wizycie u Siergieja');
select pay_booking_with_voucher(:'ba', :'v1') as pay \gset
select pg_temp.check((:'pay'::jsonb->>'paid')::numeric = 100 and (:'pay'::jsonb->>'toPay')::numeric = 70, 'bon Ani płaci 100 zł za wizytę u Ani, zostaje 70 zł');
select unpay_booking_voucher(:'ba') as x \gset
select pg_temp.check((select status = 'active' and balance = 100 from t_vouchers() where id = :'v1'), 'rezygnacja z płatności bonem oddaje 100 zł');

-- ===== 4. Recepcja: szukanie, realizacja, cofnięcie =====
select code as c1 from t_vouchers() where id = :'v1' \gset
set test.uid = :'ANIA';
select pg_temp.check(therapist_find_voucher(jsonb_build_object('code', lower(:'c1')))->'voucher'->>'id' = :'v1', 'Ania znajduje swój bon po kodzie (małe litery też)');
select pg_temp.check(therapist_find_voucher('{"code": "ZAP-AAAA-BBBB"}') = '{"ok": false, "error": "Nie ma takiego bonu u Ciebie."}'::jsonb, 'nieistniejący kod');
set test.uid = :'SER';
select pg_temp.check(therapist_find_voucher(jsonb_build_object('code', :'c1')) = '{"ok": false, "error": "Nie ma takiego bonu u Ciebie."}'::jsonb, 'cudzy kod: ta sama odpowiedź, bez szczegółów');
set test.uid = :'ANIA';
select pg_temp.expect_error(pg_temp.q('therapist_redeem_voucher', jsonb_build_object('voucherId', :'v1', 'amount', 500)), 'zostało tylko 100 zł', 'nie więcej, niż zostało na bonie');
select therapist_redeem_voucher(jsonb_build_object('voucherId', :'v1', 'amount', '40', 'note', 'w gabinecie')) as red \gset
select pg_temp.check((:'red'::jsonb->>'balance')::numeric = 60 and :'red'::jsonb->>'status' = 'active' and :'red'::jsonb->'redemptions'->-1->>'note' = 'w gabinecie',
  'Ania zdejmuje 40 zł, zostaje 60 zł');
select :'red'::jsonb->'redemptions'->-1->>'id' as r1 \gset
select pg_temp.check(exists (select 1 from t_msgs() where user_id = :'A' and title = 'Wykorzystano 40 zł z bonu' and body like 'Na bonie zostało 60 zł%'), 'Ala dostaje powiadomienie, ile zostało');
set test.uid = :'SER';
select pg_temp.expect_error(pg_temp.q('therapist_redeem_voucher', jsonb_build_object('voucherId', :'v1', 'amount', 10)), 'do wykorzystania u: Ania', 'Siergiej nie zrealizuje bonu Ani');
select pg_temp.expect_error(pg_temp.q('therapist_undo_voucher_redemption', jsonb_build_object('redemptionId', :'r1')), 'do wykorzystania u: Ania', 'Siergiej nie cofnie realizacji bonu Ani');
set test.uid = :'OWNER';
select admin_sell_voucher('{"kind": "amount", "value": 200, "paidWith": "cash"}') as z \gset
select :'z'::jsonb->>'id' as vz, :'z'::jsonb->>'code' as cz \gset
select pg_temp.check(not (:'z'::jsonb ? 'therapistId') and (select provider_id is null from t_vouchers() where id = :'vz'), 'sprzedaż właściciela bez masażysty: bon Zapiecka');
set test.uid = :'ANIA';
select pg_temp.expect_error(pg_temp.q('therapist_redeem_voucher', jsonb_build_object('voucherId', :'vz', 'amount', 10)), 'To bon Zapiecka', 'bon Zapiecka realizuje recepcja');
select pg_temp.check(therapist_find_voucher(jsonb_build_object('code', :'cz')) = '{"ok": false, "error": "Nie ma takiego bonu u Ciebie."}'::jsonb, 'bonu Zapiecka Ania nie znajdzie po kodzie');
select pg_temp.expect_error(pg_temp.q('therapist_redeem_voucher', '{"voucherId": "00000000-0000-0000-0000-000000000000"}'), 'Nie ma takiego bonu', 'nieistniejący bon');
select therapist_undo_voucher_redemption(jsonb_build_object('redemptionId', :'r1')) as und \gset
select pg_temp.check((:'und'::jsonb->>'balance')::numeric = 100 and (:'und'::jsonb->'redemptions'->-1->>'undone')::boolean, 'Ania cofa pomyłkę: na bonie znów 100 zł');
select pg_temp.expect_error(pg_temp.q('therapist_undo_voucher_redemption', jsonb_build_object('redemptionId', :'r1')), 'Nie ma czego cofać', 'drugi raz nie ma czego cofać');
select pg_temp.expect_error(pg_temp.q('therapist_undo_voucher_redemption', '{"redemptionId": "abc"}'), 'Nie ma czego cofać', 'nieprawidłowy numer realizacji');
-- limit 20 na godzinę liczy tylko nietrafione kody (jedno pudło Siergieja jest już wyżej: kod Ani)
set test.uid = :'SER';
select therapist_sell_voucher(jsonb_build_object('sale', jsonb_build_object('offerId', :'offser', 'paidWith', 'blik'))) as sv \gset
select pg_temp.check(:'sv'::jsonb->>'therapist' = 'Siergiej' and (:'sv'::jsonb->>'value')::numeric = 80, 'Siergiej sprzedaje bon ze swojej oferty');
select count(therapist_find_voucher(jsonb_build_object('code', :'sv'::jsonb->>'code'))->'voucher') as x from generate_series(1, 30) \gset
select pg_temp.check(:x = 30 and t_attempts(:'SER') = 1, 'trafione kody nie zużywają limitu (30 z rzędu)');
select count(*) filter (where e = 'Nie ma takiego bonu u Ciebie.') as x, count(*) filter (where e = 'Za dużo prób. Spróbuj za godzinę.') as y
  from (select therapist_find_voucher(jsonb_build_object('code', 'ZAP-AAAA-' || (2000 + g)))->>'error' as e from generate_series(1, 22) g) q \gset
select pg_temp.check(:x = 19 and :y = 3 and t_attempts(:'SER') = 20, 'po 20 nietrafionych kodach w godzinę dalsze próby są zatrzymane');
select pg_temp.check(therapist_find_voucher(jsonb_build_object('code', :'sv'::jsonb->>'code')) = '{"ok": false, "error": "Za dużo prób. Spróbuj za godzinę."}'::jsonb,
  'po przekroczeniu limitu nawet dobry kod nic nie zdradza');
set test.uid = :'ANIA';
select pg_temp.check(therapist_find_voucher(jsonb_build_object('code', :'c1'))->'voucher'->>'id' = :'v1', 'limit Siergieja nie blokuje Ani');

-- ===== 5. Sprzedaż w gabinecie =====
select therapist_sell_voucher('{"sale": {"kind": "amount", "value": 150, "paidWith": "card", "buyerName": "Jan", "buyerPhone": "600 100 200"}}') as s1 \gset
select :'s1'::jsonb->>'id' as vs1 \gset
select pg_temp.check(:'s1'::jsonb->>'status' = 'active' and :'s1'::jsonb->>'title' = 'Bon 150 zł' and :'s1'::jsonb->>'therapist' = 'Ania' and :'s1'::jsonb->>'buyerName' = 'Jan'
  and (select provider_id = :'tania' and source = 'admin' and created_by = :'ANIA' from t_vouchers() where id = :'vs1'), 'Ania sprzedaje „inny bon” 150 zł kartą');
select therapist_sell_voucher(jsonb_build_object('sale', jsonb_build_object('kind', 'service', 'title', 'Relaks na prezent', 'value', 170, 'serviceId', :'relaks', 'variantId', :'v60', 'paid', false))) as s2 \gset
select pg_temp.check(:'s2'::jsonb->>'status' = 'pending' and :'s2'::jsonb->>'serviceId' = :'relaks' and :'s2'::jsonb->>'variantId' = :'v60', 'bon na własny masaż, płatność później');
select pg_temp.expect_error(pg_temp.q('therapist_sell_voucher', jsonb_build_object('sale', jsonb_build_object('kind', 'service', 'title', 'Aroma', 'value', 180, 'serviceId', :'aroma', 'paidWith', 'cash'))),
  'Ten masażysta nie robi tego masażu', 'nie sprzeda bonu na masaż, którego nie robi');
select pg_temp.expect_error(pg_temp.q('therapist_sell_voucher', jsonb_build_object('sale', jsonb_build_object('kind', 'service', 'title', 'Relaks 90', 'value', 240, 'serviceId', :'relaks', 'variantId', :'v90', 'paidWith', 'cash'))),
  'nie oferuje tego czasu', 'nie sprzeda bonu na czas, którego nie oferuje');
select pg_temp.expect_error(pg_temp.q('therapist_sell_voucher', '{"sale": {"kind": "amount", "value": 150}}'), 'Zaznacz, jak klient zapłacił', 'sprzedaż bez sposobu płatności odrzucona');
select pg_temp.expect_error(pg_temp.q('therapist_sell_voucher', jsonb_build_object('sale', jsonb_build_object('offerId', :'offser', 'paidWith', 'cash'))), 'w Twojej ofercie', 'Ania nie sprzeda bonu Siergieja');
select pg_temp.expect_error(pg_temp.q('therapist_sell_voucher', jsonb_build_object('sale', jsonb_build_object('offerId', md5('zapiecek:t-ania')::uuid, 'paidWith', 'cash'))), 'w Twojej ofercie', 'nie ma takiej oferty');
set test.uid = :'OWNER';
select admin_sell_voucher(jsonb_build_object('offerId', :'offs', 'paidWith', 'cash')) as so \gset
select pg_temp.check(:'so'::jsonb->>'therapistId' = :'tania', 'recepcja sprzedaje bon z oferty Ani: bon należy do Ani');
select admin_sell_voucher(jsonb_build_object('providerId', :'tsier', 'kind', 'amount', 'value', 60, 'paidWith', 'cash')) as sp \gset
select pg_temp.check(:'sp'::jsonb->>'therapist' = 'Siergiej', 'właściciel sprzedaje „inny bon” u wybranego masażysty');
select pg_temp.expect_error(pg_temp.q('admin_sell_voucher', '{"providerId": "00000000-0000-0000-0000-000000000000", "value": 60, "paidWith": "cash"}'), 'Nie ma takiego masażysty', 'nieistniejący masażysta odrzucony');
select therapist_sell_voucher(jsonb_build_object('id', :'tania', 'sale', '{"value": 55, "paid": false}'::jsonb)) as sw \gset
select pg_temp.check(:'sw'::jsonb->>'therapist' = 'Ania', 'właściciel z id sprzedaje w imieniu Ani');

-- ===== 6. Anulowanie =====
set test.uid = :'A';
select order_voucher(jsonb_build_object('offerId', :'offs'))->>'id' as v2 \gset
select order_voucher(jsonb_build_object('offerId', :'offs'))->>'id' as v3 \gset
set test.uid = :'SER';
select pg_temp.expect_error(pg_temp.q('therapist_cancel_voucher', jsonb_build_object('voucherId', :'v2')), 'Nie ma takiego bonu u Ciebie', 'Siergiej nie anuluje zamówienia u Ani');
set test.uid = :'ANIA';
select therapist_cancel_voucher(jsonb_build_object('voucherId', :'v2', 'reason', 'Klientka zrezygnowała')) as can \gset
select pg_temp.check(:'can'::jsonb->>'status' = 'cancelled' and :'can'::jsonb->>'cancelReason' = 'Klientka zrezygnowała', 'Ania anuluje nieopłacone zamówienie');
select pg_temp.check(exists (select 1 from t_msgs() where user_id = :'A' and title = 'Zamówienie bonu anulowane' and dedupe_key = 'vcan:' || :'v2'), 'Ala dostaje powiadomienie o anulowaniu');
select pg_temp.expect_error(pg_temp.q('therapist_cancel_voucher', jsonb_build_object('voucherId', :'v1', 'reason', 'x')), 'opłacony bon anuluje właściciel', 'opłaconego bonu Ania nie anuluje');
select therapist_mark_voucher_paid(jsonb_build_object('voucherId', :'v3', 'with', 'blik')) as x \gset
select pg_temp.check(t_balp(:'A', :'tania') = 270, 'drugi bon Ani: +170 dukatów u Ani');
set test.uid = :'OWNER';
select admin_cancel_voucher(:'v3', 'zwrot') as x \gset
select pg_temp.check(:'x'::jsonb->>'status' = 'cancelled' and t_balp(:'A', :'tania') = 100, 'właściciel anuluje opłacony bon Ani: dukaty u Ani cofnięte');

-- ===== 7. Nagroda z karty wizyt =====
set test.uid = :'ANIA';
select therapist_save_loyalty('{"stampsVisits": 2, "rewardValue": 120, "rewardTitle": "Masaż gratis"}') as x \gset
select admin_settle_booking(:'ba', 170, 'cash') as x \gset
set test.uid = :'A';
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, :'tania'::uuid, :'mon15'::timestamptz, '{}', null, :'v60'::uuid) as ba2 \gset
set test.uid = :'ANIA';
select admin_settle_booking(:'ba2', 100, 'cash') as x \gset
select id as vr, code as cr from t_vouchers() where source = 'reward' and provider_id = :'tania' \gset
select pg_temp.check((select jsonb_array_length(x->'rewards') = 1 and x->'rewards'->0->>'id' = :'vr' and x->'rewards'->0->>'source' = 'reward'
  and not exists (select 1 from jsonb_array_elements(x->'active') a where a->>'id' = :'vr') from therapist_vouchers() x), 'nagroda jest na osobnej liście nagród');
select pg_temp.check(therapist_find_voucher(jsonb_build_object('code', :'cr'))->'voucher'->>'id' = :'vr', 'Ania znajduje nagrodę po kodzie');
set test.uid = :'SER';
select pg_temp.expect_error(pg_temp.q('therapist_redeem_voucher', jsonb_build_object('voucherId', :'vr')), 'do wykorzystania u: Ania', 'Siergiej nie zrealizuje nagrody Ani');
set test.uid = :'ANIA';
select therapist_redeem_voucher(jsonb_build_object('voucherId', :'vr')) as x \gset
select pg_temp.check(:'x'::jsonb->>'status' = 'used' and (:'x'::jsonb->>'balance')::numeric = 0, 'Ania realizuje nagrodę w całości');
select pg_temp.check((select x->'rewards' = '[]'::jsonb and x->'used'->0->>'id' = :'vr' from therapist_vouchers() x), 'wykorzystana nagroda przechodzi do wykorzystanych');

-- ===== 8. Utarg =====
-- opłacone u Ani: v1 100 + vs1 150 + recepcja (offs) 170 = 420; u Siergieja 80 + 60 = 140; Zapiecek 200
select therapist_revenue(:'today', :'today') as ra \gset
select pg_temp.check((:'ra'::jsonb->>'vouchersSold')::numeric = 420 and (:'ra'::jsonb->>'passesSold')::numeric = 0, 'utarg Ani: jej bony 420 zł (bez nagród, anulowanych i nieopłaconych)');
select pg_temp.check(not (:'ra'::jsonb ? 'vouchersSoldTherapists') and (:'ra'::jsonb->>'total')::numeric = 270, 'utarg Ani: wizyty bez zmian, bez sum innych osób');
set test.uid = :'SER';
select pg_temp.check((therapist_revenue(:'today', :'today')->>'vouchersSold')::numeric = 140, 'utarg Siergieja: tylko jego bony');
set test.uid = :'OWNER';
select admin_revenue(:'today', :'today') as ro \gset
select pg_temp.check((:'ro'::jsonb->>'vouchersSold')::numeric = 760 and (:'ro'::jsonb->>'vouchersSoldTherapists')::numeric = 560, 'utarg właściciela: wszystkie bony 760 zł, w tym u masażystów 560 zł');
select admin_save_pass_offer(jsonb_build_object('title', 'Ania: 5 × relaks', 'serviceId', :'relaks', 'entries', 5, 'price', 700, 'providerId', :'tania')) as poff \gset
select admin_sell_pass(jsonb_build_object('offerId', :'poff', 'holderName', 'Jan', 'paidWith', 'card')) as x \gset
select pg_temp.check((select (x->>'passesSold')::numeric = 700 and (x->>'passesSoldTherapists')::numeric = 700 from admin_revenue(:'today', :'today') x), 'karnet Ani w utargu właściciela');
select pg_temp.check((:'rev0'::jsonb->>'vouchersSoldTherapists')::numeric = 0 and (:'rev0'::jsonb->>'passesSoldTherapists')::numeric = 0, 'przed sprzedażą: zera');
set test.uid = :'ANIA';
select pg_temp.check((therapist_revenue(:'today', :'today')->>'passesSold')::numeric = 700, 'karnet Ani w jej utargu');

-- ===== 9. Zapis oferty przez właściciela =====
set test.uid = :'OWNER';
select admin_save_voucher_offer(jsonb_build_object('id', :'offa', 'kind', 'amount', 'title', 'Bon 100 zł u Ani', 'price', 100)) as x \gset
select pg_temp.check((select o->>'therapistId' = :'tania' from jsonb_array_elements(admin_voucher_offers()->'offers') o where o->>'id' = :'offa'), 'zapis bez providerId (stara aplikacja) zostawia Anię');
select admin_save_voucher_offer(jsonb_build_object('id', :'offa', 'kind', 'amount', 'title', 'Bon 100 zł', 'price', 100, 'providerId', null)) as x \gset
select pg_temp.check((select o->'therapistId' = 'null'::jsonb from jsonb_array_elements(admin_voucher_offers()->'offers') o where o->>'id' = :'offa'), 'providerId: null → bon Zapiecka');
select pg_temp.check((select provider_id = :'tania' from t_vouchers() where id = :'v1'), 'sprzedany wcześniej bon zostaje u Ani');
select admin_save_voucher_offer(jsonb_build_object('id', :'offa', 'kind', 'amount', 'title', 'Bon 100 zł u Ani', 'price', 100, 'providerId', :'tania')) as x \gset
select pg_temp.check((select o->>'therapistId' = :'tania' from jsonb_array_elements(admin_voucher_offers()->'offers') o where o->>'id' = :'offa'), 'właściciel przypisuje bon Ani');
select pg_temp.expect_error(pg_temp.q('admin_save_voucher_offer', jsonb_build_object('kind', 'service', 'title', 'X', 'price', 180, 'serviceId', :'aroma', 'providerId', :'tania')),
  'Ten masażysta nie robi tego masażu', 'właściciela obowiązują te same zasady dla bonu Ani');
select pg_temp.expect_error(pg_temp.q('admin_save_voucher_offer', '{"kind": "amount", "title": "X", "price": 100, "providerId": "abc"}'), 'Nie ma takiego masażysty', 'zły masażysta nie zamienia się po cichu w Zapiecek');
set test.uid = :'ANIA';
select therapist_save_voucher_offer('{"offer": {"kind": "amount", "title": "Na chwilę", "price": 90}}') as offt \gset
select therapist_voucher_offer_action(jsonb_build_object('offerId', :'offt', 'action', 'delete')) as d1 \gset
select therapist_voucher_offer_action(jsonb_build_object('offerId', :'offs', 'action', 'delete')) as d2 \gset
select pg_temp.check(:'d1' = 'deleted' and :'d2' = 'archived', 'bez sprzedaży bon znika, ze sprzedażą idzie do archiwum');
select pg_temp.check((select jsonb_array_length(o) = 1 and o->0->>'id' = :'offa' from (select therapist_voucher_offers()->'offers' as o) q), 'archiwum nie jest pokazywane w ofercie');

-- ===== 11. Uprawnienia =====
select pg_temp.expect_error(pg_temp.q('admin_sell_voucher', '{"value": 100, "paidWith": "cash"}'), 'Tylko właściciel', 'Ania nie użyje sprzedaży właściciela');
select pg_temp.expect_error(format('select admin_cancel_voucher(%L)', :'v1'), 'Tylko właściciel', 'Ania nie użyje anulowania właściciela');
select pg_temp.expect_error(format('select admin_redeem_voucher(%L)', :'vz'), 'Tylko właściciel', 'Ania nie użyje realizacji właściciela');
select pg_temp.expect_error(format('select admin_mark_voucher_paid(%L, %L)', :'v1', 'cash'), 'Tylko właściciel', 'Ania nie użyje opłacenia właściciela');
select pg_temp.expect_error('select admin_undo_voucher_redemption(1)', 'Tylko właściciel', 'Ania nie użyje cofania właściciela');
set test.uid = :'A';
select pg_temp.expect_error(pg_temp.q(f, '{}'), 'nie jest kontem masażysty', 'klient: ' || f)
  from unnest(array['therapist_voucher_offers', 'therapist_save_voucher_offer', 'therapist_voucher_offer_action', 'therapist_vouchers', 'therapist_sell_voucher',
    'therapist_mark_voucher_paid', 'therapist_find_voucher', 'therapist_redeem_voucher', 'therapist_undo_voucher_redemption', 'therapist_cancel_voucher']) f;
select pg_temp.expect_error(q, 'permission denied', 'funkcja wewnętrzna niedostępna: ' || q)
  from unnest(array['select voucher_offer_save(''{}'', null)', 'select voucher_sell_core(''{}'', null, null)', 'select voucher_paid_core(null, ''cash'', null)',
    'select voucher_redeem_core(null, 1, null, null)', 'select voucher_undo_core(1, null)', 'select voucher_assert_provider(null, null)',
    'select voucher_check_massage(null, null, null)', 'select revenue_json(current_date, current_date, null, true)']) q;
reset role; reset test.uid;
set role anon;
select pg_temp.expect_error(pg_temp.q(f, '{}'), 'permission denied', 'niezalogowany: ' || f)
  from unnest(array['therapist_voucher_offers', 'therapist_save_voucher_offer', 'therapist_voucher_offer_action', 'therapist_vouchers', 'therapist_sell_voucher',
    'therapist_mark_voucher_paid', 'therapist_find_voucher', 'therapist_redeem_voucher', 'therapist_undo_voucher_redemption', 'therapist_cancel_voucher',
    'admin_sell_voucher', 'admin_save_voucher_offer']) f;
select pg_temp.check(exists (select 1 from jsonb_array_elements(app_voucher_shop()->'offers') o where o->>'therapist' = 'Ania'), 'niezalogowany widzi w sklepie bon „u: Ania”');
reset role;

-- ===== 12. Bony Zapiecka po staremu =====
set role authenticated;
set test.uid = :'OWNER';
select admin_save_voucher_settings('{"transferAccount": "61109010140000071219812874", "transferName": "Sauna Zapiecek"}') as x \gset
select (select o->>'id' from jsonb_array_elements(app_voucher_shop()->'offers') o where o->'therapistId' = 'null'::jsonb limit 1) as offz \gset
set test.uid = :'A';
select order_voucher(jsonb_build_object('offerId', :'offz', 'payChoice', 'transfer')) as oz \gset
select pg_temp.check(:'oz'::jsonb->>'payChoice' = 'transfer' and :'oz'::jsonb->'transfer'->>'name' = 'Sauna Zapiecek' and not (:'oz'::jsonb ? 'therapistId'), 'bon Zapiecka przelewem jak dotąd');
select pg_temp.expect_error(pg_temp.q('order_voucher', jsonb_build_object('offerId', :'offa', 'payChoice', 'transfer')), 'opłacisz na miejscu', 'bon Ani: przelew odrzucony także, gdy konto jest podane');
select order_voucher('{"amount": 130, "payChoice": "transfer"}') as oc \gset
select pg_temp.check((select provider_id is null from t_vouchers() where id = (:'oc'::jsonb->>'id')::uuid), 'dowolna kwota zostaje bonem Zapiecka');
select pg_temp.check((select count(*) = 0 from t_msgs() where dedupe_key in ('vord-t:' || (:'oz'::jsonb->>'id'), 'vord-t:' || (:'oc'::jsonb->>'id'))), 'zamówienie bonu Zapiecka nie idzie do masażystów');
set test.uid = :'OWNER';
select admin_redeem_voucher(:'vz', 50) as x \gset
select pg_temp.check((:'x'::jsonb->>'balance')::numeric = 150, 'właściciel realizuje bon Zapiecka');
select admin_undo_voucher_redemption((:'x'::jsonb->'redemptions'->0->>'id')::bigint) as x \gset
select pg_temp.check((:'x'::jsonb->>'balance')::numeric = 200, 'właściciel cofa realizację');
select admin_mark_voucher_paid((:'oz'::jsonb->>'id')::uuid, 'transfer') as x \gset
select pg_temp.check(:'x'::jsonb->>'status' = 'active' and t_balp(:'A', null) = 50 + (:'x'::jsonb->>'value')::numeric, 'bon Zapiecka: dukaty w portfelu Zapiecka');
select admin_redeem_voucher(:'v1', 25) as x \gset
select pg_temp.check((:'x'::jsonb->>'balance')::numeric = 75, 'właściciel może zrealizować też bon Ani');

-- ===== 13. Przypadki brzegowe masażysty =====
select admin_redeem_voucher(:'vz', 10)->'redemptions'->-1->>'id' as rz \gset
set test.uid = :'ANIA';
select pg_temp.expect_error(pg_temp.q('therapist_mark_voucher_paid', jsonb_build_object('voucherId', :'oc'::jsonb->>'id', 'with', 'cash')), 'Nie ma takiego bonu u Ciebie', 'Ania nie opłaci bonu Zapiecka');
select pg_temp.expect_error(pg_temp.q('therapist_cancel_voucher', jsonb_build_object('voucherId', :'oc'::jsonb->>'id')), 'Nie ma takiego bonu u Ciebie', 'Ania nie anuluje zamówienia bonu Zapiecka');
select pg_temp.expect_error(pg_temp.q('therapist_undo_voucher_redemption', jsonb_build_object('redemptionId', :'rz')), 'To bon Zapiecka', 'Ania nie cofnie realizacji bonu Zapiecka');
select pg_temp.check((select status = 'pending' from t_vouchers() where id = (:'oc'::jsonb->>'id')::uuid) and (select balance = 190 from t_vouchers() where id = :'vz'), 'bony Zapiecka bez zmian');
-- bon na masaż
select :'s2'::jsonb->>'id' as vs2, :'sw'::jsonb->>'id' as vsw \gset
select pg_temp.expect_error(pg_temp.q('therapist_redeem_voucher', jsonb_build_object('voucherId', :'vs2')), 'nie jest jeszcze opłacony', 'nieopłaconego bonu Ania nie zrealizuje');
select therapist_mark_voucher_paid(jsonb_build_object('voucherId', :'vs2', 'with', 'cash')) as x \gset
select pg_temp.expect_error(pg_temp.q('therapist_redeem_voucher', jsonb_build_object('voucherId', :'vs2', 'amount', 50)), 'w całości', 'bon na masaż bez kwoty');
select therapist_redeem_voucher(jsonb_build_object('voucherId', :'vs2')) as x \gset
select pg_temp.check(:'x'::jsonb->>'status' = 'used', 'Ania realizuje bon na masaż');
select pg_temp.expect_error(pg_temp.q('therapist_redeem_voucher', jsonb_build_object('voucherId', :'vs2')), 'już wykorzystany', 'drugi raz bon na masaż nie przejdzie');
select therapist_undo_voucher_redemption(jsonb_build_object('redemptionId', :'x'::jsonb->'redemptions'->-1->>'id')) as x \gset
select pg_temp.check(:'x'::jsonb->>'status' = 'active', 'cofnięcie: bon na masaż znów aktywny');
-- masaż albo czas wyłączony już po zapisaniu oferty
select therapist_save_voucher_offer(jsonb_build_object('offer', jsonb_build_object('kind', 'service', 'title', 'Relaks 60 znowu', 'price', 170, 'serviceId', :'relaks', 'variantId', :'v60'))) as offn \gset
create function pg_temp.in_shop(p text) returns boolean language sql as $$ select exists (select 1 from jsonb_array_elements(app_voucher_shop()->'offers') o where o->>'id' = p) $$;
select pg_temp.check(pg_temp.in_shop(:'offn'), 'nowy bon na masaż jest w sklepie');
select therapist_set_price(jsonb_build_object('variantId', :'v60', 'offered', false)) as x \gset
select pg_temp.check(not pg_temp.in_shop(:'offn') and pg_temp.in_shop(:'offa'), 'czas wyłączony: bon na ten czas znika ze sklepu, bon na kwotę zostaje');
select pg_temp.expect_error(pg_temp.q('therapist_sell_voucher', jsonb_build_object('sale', jsonb_build_object('offerId', :'offn', 'paidWith', 'cash'))), 'nie oferuje tego czasu', 'czas wyłączony: Ania nie sprzeda bonu z oferty');
set test.uid = :'A';
select pg_temp.expect_error(pg_temp.q('order_voucher', jsonb_build_object('offerId', :'offn')), 'nie ma już w ofercie', 'czas wyłączony: klientka nie zamówi bonu');
set test.uid = :'ANIA';
select therapist_set_price(jsonb_build_object('variantId', :'v60', 'offered', true)) as x \gset
select pg_temp.check(pg_temp.in_shop(:'offn'), 'czas włączony z powrotem: bon wraca do sklepu');
select therapist_set_service(jsonb_build_object('serviceId', :'relaks', 'on', false)) as x \gset
select pg_temp.check(not pg_temp.in_shop(:'offn'), 'masaż wyłączony: bon znika ze sklepu');
set test.uid = :'A';
select pg_temp.expect_error(pg_temp.q('order_voucher', jsonb_build_object('offerId', :'offn')), 'nie ma już w ofercie', 'masaż wyłączony: klientka nie zamówi bonu');
set test.uid = :'OWNER';
select pg_temp.expect_error(pg_temp.q('admin_sell_voucher', jsonb_build_object('offerId', :'offn', 'paidWith', 'cash')), 'nie robi tego masażu', 'masaż wyłączony: recepcja też nie sprzeda bonu');
set test.uid = :'ANIA';
select therapist_set_service(jsonb_build_object('serviceId', :'relaks', 'on', true)) as x \gset
-- 52 stare bony + jeden po terminie
select count(therapist_sell_voucher('{"sale": {"value": 10, "title": "Stary", "paidWith": "cash"}}')) as x from generate_series(1, 52) \gset
\c - postgres
update vouchers set valid_until = :'today'::date - 1 where id = :'vs1' or (title = 'Stary' and provider_id = :'tania');
update providers set active = false where id = :'tania';
\c - tester
\ir _helpers.sql
create function pg_temp.q(fn text, p jsonb) returns text language sql as $$ select format('select %I(%L::jsonb)', fn, p) $$;
set role authenticated;
set test.uid = :'ANIA';
select pg_temp.check((select jsonb_array_length(x->'used') = 50 and x->'used' @> '[{"state": "expired"}]' and not x->'active' @> '[{"title": "Stary"}]' from therapist_vouchers() x), 'wykorzystane: najwyżej 50, razem z bonami po terminie');
select pg_temp.expect_error(pg_temp.q('therapist_redeem_voucher', jsonb_build_object('voucherId', :'vs1', 'amount', 10)), 'ważność może przedłużyć właściciel', 'bon po terminie: masażystka wie, do kogo się zwrócić');
-- wyłączony profil: bez oferty i sprzedaży, sprzedane bony dalej można zrealizować
select pg_temp.expect_error(pg_temp.q('therapist_sell_voucher', '{"sale": {"value": 100, "paidWith": "cash"}}'), 'profil jest teraz wyłączony', 'wyłączony profil: bez sprzedaży');
select pg_temp.expect_error(pg_temp.q('therapist_mark_voucher_paid', jsonb_build_object('voucherId', :'vsw', 'with', 'cash')), 'profil jest teraz wyłączony', 'wyłączony profil: bez oznaczania płatności');
select pg_temp.expect_error(pg_temp.q('therapist_save_voucher_offer', '{"offer": {"kind": "amount", "title": "X", "price": 100}}'), 'profil jest teraz wyłączony', 'wyłączony profil: bez zmiany oferty');
select therapist_redeem_voucher(jsonb_build_object('voucherId', :'vs2')) as x \gset
select pg_temp.check(:'x'::jsonb->>'status' = 'used', 'wyłączony profil: sprzedany bon dalej można zrealizować');
set test.uid = :'OWNER';
select pg_temp.expect_error(pg_temp.q('therapist_redeem_voucher', jsonb_build_object('id', :'tania', 'voucherId', :'vs1', 'amount', 10)), 'najpierw przedłuż ważność', 'bon po terminie: właściciel dostaje swoją podpowiedź');
select pg_temp.expect_error(pg_temp.q('admin_save_voucher_offer', jsonb_build_object('id', :'offn', 'kind', 'service', 'title', 'Relaks', 'price', 175, 'serviceId', :'relaks', 'variantId', :'v60')),
  'wyłączony profil', 'właściciel dostaje prawdziwy powód: profil wyłączony');
select therapist_mark_voucher_paid(jsonb_build_object('id', :'tania', 'voucherId', :'vsw', 'with', 'cash')) as x \gset
select pg_temp.check(:'x'::jsonb->>'status' = 'active', 'właściciel może oznaczyć płatność za wyłączoną osobę');
\c - postgres
update providers set active = true where id = :'tania';

-- ===== 10. Masażysta odchodzi =====\c - postgres
\ir _helpers.sql
update providers set active = false where id = :'tsier';
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_voucher_shop()->'offers') o where o->>'id' = :'offser')
  and exists (select 1 from voucher_offers where id = :'offser' and visible and archived_at is null), 'wyłączony masażysta: jego bony znikają ze sklepu');
set test.uid = :'A';
select pg_temp.expect_error(format('select order_voucher(%L::jsonb)', jsonb_build_object('offerId', :'offser')), 'nie ma już w ofercie', 'bonu wyłączonego masażysty nie da się zamówić');
reset test.uid;
delete from resource_reservations where provider_id = :'tania';
delete from providers where id = :'tania';
select pg_temp.check((select archived_at is not null and not visible and provider_id is null from voucher_offers where id = :'offa'), 'usunięta masażystka: jej oferta bonów w archiwum');
select pg_temp.check((select archived_at is not null and not visible from pass_offers where id = :'poff'), 'usunięta masażystka: jej oferta karnetów w archiwum');
select pg_temp.check((select status = 'active' and provider_id is null and balance = 75 from vouchers where id = :'v1'), 'sprzedany bon zostaje ważny — honoruje go Zapiecek');
select pg_temp.check((select count(*) = 5 from voucher_offers where provider_id is null and visible and archived_at is null), 'oferta Zapiecka bez zmian: 5 bonów');
