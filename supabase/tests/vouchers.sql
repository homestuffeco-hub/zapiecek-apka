-- Testy migracji 0015: bony podarunkowe — oferta, ustawienia, sprzedaż w recepcji, zamówienia z aplikacji,
-- płatność, kod tylko po opłaceniu, dodanie bonu do konta, realizacja w częściach, cofnięcie, ważność,
-- przypomnienia, dostęp (RLS) i usunięcie konta.
\ir _helpers.sql
create function public.t_msgs() returns setof push_messages language sql security definer as 'select * from push_messages';
create function public.t_vouchers() returns setof vouchers language sql security definer as 'select * from vouchers';
create function public.t_attempts() returns setof voucher_claim_attempts language sql security definer as 'select * from voucher_claim_attempts';
grant execute on function voucher_run_reminders() to tester;
grant execute on function push_tick() to tester;

insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'bartek@example.com', now(), '{"full_name": "Bartek"}'),
  ('00000000-0000-0000-0000-00000000c003', 'celina@example.com', now(), '{"full_name": "Celina"}');
insert into push_tokens (token, user_id, platform) values ('ExponentPushToken[ala-telefon-12345]', '00000000-0000-0000-0000-00000000c001', 'ios');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
\set C '00000000-0000-0000-0000-00000000c003'
select (now() at time zone 'Europe/Warsaw')::date as today \gset

\c - tester
\ir _helpers.sql
create function pg_temp.clock(p_date date, p_time time) returns void language sql as $$
  select set_config('push.test_now', ((p_date + p_time) at time zone 'Europe/Warsaw')::text, false) $$;
create function pg_temp.offer(p_key text) returns uuid language sql as $$ select md5('zapiecek:' || p_key)::uuid $$;

-- ===== Sklep bez logowania =====
set role anon;
select pg_temp.check(jsonb_array_length(app_voucher_shop()->'offers') = 5, 'sklep: 5 bonów startowych, widoczny bez logowania');
select pg_temp.check((app_voucher_shop()->'settings'->>'validMonths')::int = 6 and not (app_voucher_shop()->'settings'->>'transfer')::boolean
  and (app_voucher_shop()->'settings'->>'customAmount')::boolean, 'domyślnie: 6 miesięcy, dowolna kwota, bez przelewu');
select pg_temp.check((app_voucher_shop()->'offers'->3->>'minutes')::int = 60 and app_voucher_shop()->'offers'->3->>'service' = 'Masaż relaksacyjny',
  'bon na masaż zna usługę i czas');
select pg_temp.expect_error($q$select order_voucher('{"amount": 100}')$q$, 'permission denied', 'niezalogowany nie zamówi bonu');
select pg_temp.expect_error($q$select admin_vouchers()$q$, 'permission denied', 'niezalogowany nie zobaczy listy bonów');
select pg_temp.expect_error($q$select claim_voucher('ZAP-AAAA-BBBB')$q$, 'permission denied', 'niezalogowany nie doda bonu');
reset role;
set role authenticated;

-- ===== Uprawnienia klienta =====
set test.uid = :'A';
select pg_temp.expect_error($q$select admin_sell_voucher('{"value": 100}')$q$, 'Tylko właściciel', 'klient nie sprzeda bonu');
select pg_temp.expect_error($q$select admin_save_voucher_settings('{"validMonths": 12}')$q$, 'Tylko właściciel', 'klient nie zmieni ustawień');
select pg_temp.expect_error($q$select admin_save_voucher_offer('{"kind": "amount", "title": "Hack", "price": 1}')$q$, 'Tylko właściciel', 'klient nie zmieni oferty');
select pg_temp.expect_error($q$select voucher_code()$q$, 'permission denied', 'funkcje wewnętrzne niedostępne z aplikacji');
select pg_temp.expect_error($q$select notify_owners('a', 'b', '/', 'x')$q$, 'permission denied', 'nikt z aplikacji nie wyśle wiadomości do właściciela');
select pg_temp.expect_error($q$select order_voucher('{"amount": 150, "payChoice": "transfer"}')$q$, 'przelewem jest chwilowo niedostępna',
  'przelew niedostępny, dopóki właściciel nie poda numeru konta');

-- ===== Ustawienia właściciela =====
set test.uid = :'OWNER';
select pg_temp.expect_error($q$select admin_save_voucher_settings('{"transferAccount": "PL61 1090 1014 0000 0712 1981 2875", "transferName": "Sauna Zapiecek"}')$q$,
  'suma kontrolna', 'literówka w numerze konta wyłapana');
select pg_temp.expect_error($q$select admin_save_voucher_settings('{"transferAccount": "12 3456"}')$q$, '26 cyfr', 'za krótki numer konta odrzucony');
select pg_temp.expect_error($q$select admin_save_voucher_settings('{"transferAccount": "PL61 1090 1014 0000 0712 1981 2874"}')$q$, 'odbiorcę przelewu',
  'numer konta bez odbiorcy odrzucony');
select pg_temp.check(admin_save_voucher_settings('{"transferAccount": "61109010140000071219812874", "transferName": "Sauna Zapiecek"}')->>'transferAccount'
  = 'PL61 1090 1014 0000 0712 1981 2874', 'numer konta zapisany i czytelnie sformatowany');
select pg_temp.expect_error($q$select admin_save_voucher_settings('{"minAmount": 500, "maxAmount": 100}')$q$, 'Kwoty', 'najmniejsza kwota większa od największej odrzucona');
select pg_temp.expect_error($q$select admin_save_voucher_settings('{"hack": 1}')$q$, 'Nieznane ustawienie', 'nieznane ustawienie odrzucone');
select pg_temp.expect_error($q$select admin_save_voucher_settings('{"validMonths": 0}')$q$, 'od 1 do 36', 'ważność 0 miesięcy odrzucona');
select pg_temp.expect_error($q$select admin_save_voucher_settings('{"onlineOrders": "tak"}')$q$, 'Nieprawidłowe', 'przełącznik musi być tak/nie');
select pg_temp.check((admin_save_voucher_settings('{"validMonths": 12}')->>'validMonths')::int = 12, 'ważność 12 miesięcy zapisana');
select pg_temp.check((app_voucher_shop()->'settings'->>'transfer')::boolean and (app_voucher_shop()->'settings'->>'validMonths')::int = 12,
  'sklep: przelew dostępny, nowa ważność');
select pg_temp.check(admin_save_voucher_settings('{"terms": "Mój regulamin."}')->>'terms' = 'Mój regulamin.', 'własny regulamin');
select pg_temp.check(admin_save_voucher_settings('{"terms": ""}')->>'terms' like 'Bon można wykorzystać%', 'pusty regulamin = domyślny');

-- ===== Oferta =====
select admin_save_voucher_offer(jsonb_build_object('kind', 'service', 'title', 'Wieczór w saunie dla dwojga', 'price', '120,00', 'people', 2,
  'serviceId', md5('zapiecek:s-sauna-wieczor')::uuid, 'validMonths', 3)) as o_sauna \gset
select pg_temp.check((select (o->>'price')::numeric = 120 and (o->>'people')::int = 2 and (o->>'validMonths')::int = 3 and (o->>'ownValidity')::boolean
  from jsonb_array_elements(admin_voucher_offers()->'offers') o where o->>'id' = :'o_sauna'), 'nowy bon na usługę: cena z przecinkiem, 2 osoby, własna ważność');
select pg_temp.check((select (o->>'validMonths')::int = 12 from jsonb_array_elements(app_voucher_shop()->'offers') o where o->>'title' = 'Bon 100 zł'),
  'bon bez własnej ważności bierze ją z ustawień');
select pg_temp.expect_error($q$select admin_save_voucher_offer('{"kind": "amount", "title": " ", "price": 100}')$q$, 'Wpisz nazwę', 'bon bez nazwy odrzucony');
select pg_temp.expect_error($q$select admin_save_voucher_offer('{"kind": "amount", "title": "X", "price": "abc"}')$q$, 'liczbą', 'cena nie-liczba odrzucona');
select pg_temp.expect_error($q$select admin_save_voucher_offer('{"kind": "amount", "title": "X", "price": 0}')$q$, 'Podaj kwotę', 'zerowa kwota odrzucona');
select pg_temp.expect_error($q$select admin_save_voucher_offer('{"kind": "gift", "title": "X", "price": 10}')$q$, 'Wybierz', 'nieznany rodzaj bonu odrzucony');
select pg_temp.expect_error($q$select admin_save_voucher_offer('{"kind": "amount", "title": "X", "price": 10, "validMonths": 40}')$q$, 'od 1 do 36', 'ważność 40 miesięcy odrzucona');
select pg_temp.expect_error(format($q$select admin_save_voucher_offer('{"kind": "service", "title": "X", "price": 10, "serviceId": "%s", "variantId": "%s"}')$q$,
  pg_temp.offer('s-relaks'), pg_temp.offer('v-aroma-60')), 'nie pasuje', 'czas innego masażu odrzucony');
select admin_move_voucher_offer(:'o_sauna', -1);
select pg_temp.check(admin_voucher_offers()->'offers'->4->>'id' = :'o_sauna', 'kolejność: przesunięty o jedno w górę');
select admin_set_voucher_offer_visible(:'o_sauna', false);
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_voucher_shop()->'offers') o where o->>'id' = :'o_sauna')
  and exists (select 1 from jsonb_array_elements(admin_voucher_offers()->'offers') o where o->>'id' = :'o_sauna'), 'ukryty bon znika ze sklepu, w panelu zostaje');

-- ===== Sprzedaż w recepcji =====
select x->>'id' as v1, x->>'code' as code1, x->>'number' as num1 from (select admin_sell_voucher(jsonb_build_object(
  'offerId', pg_temp.offer('vo-200'), 'recipientName', 'Kasia', 'fromName', 'Tomek', 'message', 'Wszystkiego najlepszego!',
  'buyerName', 'Tomek Kowalski', 'buyerPhone', '600 100 200', 'paidWith', 'cash')) x) t \gset
select pg_temp.check(:'code1' ~ '^ZAP-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$', 'kod w formacie ZAP-XXXX-XXXX, bez znaków do pomylenia');
select pg_temp.check((select x->>'state' = 'active' and (x->>'balance')::numeric = 200 and (x->>'validUntil')::date = (:'today'::date + interval '12 months')::date
  and x->>'paidWith' = 'cash' and (x->>'number')::int >= 1001 from admin_voucher(:'v1') x), 'sprzedany: aktywny, 200 zł, ważny 12 miesięcy od dziś');
select x->>'id' as v2, x->>'code' as code2 from (select admin_sell_voucher(jsonb_build_object('kind', 'service', 'title', 'Masaż dla dwojga',
  'value', 340, 'paid', false, 'buyerName', 'Pan z telefonu')) x) t \gset
select pg_temp.check((select x->>'state' = 'pending' and x->>'validUntil' is null and x->>'balance' is null from admin_voucher(:'v2') x),
  'zamówiony przez telefon: czeka na płatność, bez daty ważności');
select pg_temp.expect_error(format('select admin_mark_voucher_paid(%L, %L)', :'v2', 'bitcoin'), 'Zaznacz', 'nieznany sposób płatności odrzucony');
select pg_temp.check((select x->>'state' = 'active' and x->>'paidWith' = 'blik' and (x->>'validUntil')::date = (:'today'::date + interval '12 months')::date
  from admin_mark_voucher_paid(:'v2', 'blik') x), 'opłacony BLIK-iem: aktywny, ważność od dziś');
select pg_temp.expect_error(format('select admin_mark_voucher_paid(%L, %L)', :'v2', 'cash'), 'nie czeka na płatność', 'drugie opłacenie odrzucone');
select pg_temp.check((select x->>'title' = 'Bon 150 zł' and (x->>'balance')::numeric = 150 from admin_sell_voucher('{"value": 150, "paidWith": "card"}') x),
  'bon na dowolną kwotę: nazwa sama się ustawia');
select pg_temp.expect_error($q$select admin_sell_voucher('{"value": 150}')$q$, 'Zaznacz, jak klient zapłacił', 'sprzedaż bez sposobu płatności odrzucona');
select pg_temp.expect_error($q$select admin_sell_voucher('{"kind": "service", "value": 150, "paidWith": "cash"}')$q$, 'na co jest bon', 'bon na usługę bez nazwy odrzucony');
select pg_temp.check((select count(distinct code) = 50 from (select admin_sell_voucher('{"value": 50, "paidWith": "cash"}')->>'code' as code
  from generate_series(1, 50)) t), '50 kodów — wszystkie różne');

-- ===== Zamówienia z aplikacji =====
set test.uid = :'A';
select x->>'id' as o1, x->'transfer'->>'title' as o1title, coalesce(x->>'code', '') as o1code from (select order_voucher(jsonb_build_object(
  'offerId', pg_temp.offer('vo-relaks'), 'recipientName', 'Mama', 'fromName', 'Ala', 'message', 'Dla najlepszej mamy', 'payChoice', 'transfer')) x) t \gset
select pg_temp.check(:'o1code' = '' and :'o1title' like 'Bon nr %', 'zamówienie: kod ukryty do opłacenia, tytuł przelewu z numerem bonu');
select pg_temp.check((select jsonb_array_length(x) = 1 and x->0->>'state' = 'pending' and x->0->>'code' is null and x->0->>'mine' = 'bought'
  and x->0->'transfer'->>'account' = 'PL61 1090 1014 0000 0712 1981 2874' and (x->0->'transfer'->>'amount')::numeric = 170
  from app_my_vouchers() x), 'Moje bony: czeka na płatność, dane do przelewu, bez kodu');
select pg_temp.check((select (x->>'value')::numeric = 150 and x->>'payChoice' = 'onsite' from order_voucher('{"amount": "150"}') x), 'dowolna kwota, płatność na miejscu');
select pg_temp.expect_error($q$select order_voucher('{"amount": 30}')$q$, 'od 50 do 2000', 'za mała kwota odrzucona');
select pg_temp.expect_error($q$select order_voucher('{"amount": 150.5}')$q$, 'pełnych złotych', 'kwota z groszami odrzucona');
select pg_temp.expect_error($q$select order_voucher('{"amount": 100, "payChoice": "gotówka"}')$q$, 'sposób płatności', 'zły sposób płatności odrzucony');
select pg_temp.expect_error(format($q$select order_voucher('{"offerId": "%s"}')$q$, :'o_sauna'), 'nie ma już w ofercie', 'ukrytego bonu nie da się zamówić');
select pg_temp.expect_error(format('select order_voucher(%L)', jsonb_build_object('amount', 100, 'message', repeat('x', 201))), 'najwyżej 200', 'za długie życzenia odrzucone');
select order_voucher('{"amount": 100}') is not null as _ \gset
select order_voucher('{"amount": 100}') is not null as _ \gset
select x->>'id' as o5 from (select order_voucher('{"amount": 100}') x) t \gset
select pg_temp.expect_error($q$select order_voucher('{"amount": 100}')$q$, 'Masz już 5', 'najwyżej 5 nieopłaconych zamówień naraz');
select cancel_my_voucher_order(:'o5');
select pg_temp.expect_error(format('select cancel_my_voucher_order(%L)', :'o5'), 'nie można już anulować', 'anulowanego nie anulujesz drugi raz');
select pg_temp.expect_error(format('select admin_voucher(%L)', :'o1'), 'Tylko właściciel', 'klient nie zajrzy do panelu bonów');
set test.uid = :'B';
select pg_temp.expect_error(format('select cancel_my_voucher_order(%L)', :'o1'), 'nie można już anulować', 'cudzego zamówienia nie anulujesz');
select pg_temp.check(jsonb_array_length(app_my_vouchers()) = 0, 'Bartek nie widzi bonów Ali');
set test.uid = :'OWNER';
select pg_temp.check((select count(*) = 5 and bool_and(title = 'Nowe zamówienie bonu 🎁') from t_msgs() where user_id = :'OWNER' and dedupe_key like 'vord:%'),
  'właściciel dostaje wiadomość o każdym zamówieniu (5; odrzucone się nie liczą)');
select pg_temp.check((select body like 'Masaż relaksacyjny 60 min · Ala Nowak · przelew (nr %)' from t_msgs() where dedupe_key = 'vord:' || :'o1' || ':' || :'OWNER'),
  'wiadomość: co, kto, jak płaci, numer');
select pg_temp.check((select x->>'buyerName' = 'Ala Nowak' and x->>'buyerEmail' = 'ala@example.com' and (x->>'buyerAccount')::boolean
  from admin_voucher(:'o1') x), 'właściciel widzi kupującego z aplikacji');
select pg_temp.check((select x->>'state' = 'active' from admin_mark_voucher_paid(:'o1', 'transfer') x), 'przelew dotarł: bon opłacony');
select pg_temp.check((select status = 'queued' and title = 'Bon gotowy 🎁' and route = '/bony' from t_msgs() where dedupe_key = 'vpaid:' || :'o1'),
  'Ala dostaje powiadomienie na telefon: bon gotowy');
set test.uid = :'A';
select pg_temp.check((select x->>'code' ~ '^ZAP-' and x->'transfer' is null from jsonb_array_elements(app_my_vouchers()) x where x->>'id' = :'o1'),
  'po opłaceniu Ala widzi kod (i nie widzi już danych do przelewu)');
select x->>'code' as code_o1 from jsonb_array_elements(app_my_vouchers()) x where x->>'id' = :'o1' \gset

-- ===== Dodanie otrzymanego bonu do konta =====
set test.uid = :'B';
select pg_temp.check((select not (x->>'ok')::boolean and x->>'error' like 'Nie znaleźliśmy%' from claim_voucher('ZAP-AAAA-AAAA') x), 'zły kod: nie znaleziono');
select pg_temp.check((select (x->>'ok')::boolean and x->'voucher'->>'mine' = 'received' and (x->'voucher'->>'balance')::numeric = 200
  from claim_voucher(lower(:'code1')) x), 'kod małymi literami działa: bon 200 zł dodany do konta Bartka');
select pg_temp.check((select (x->>'ok')::boolean from claim_voucher(' ' || replace(:'code1', '-', ' ') || ' ') x), 'ponowne dodanie tego samego bonu — bez błędu');
set test.uid = :'C';
select pg_temp.check((select x->>'error' = 'Ten bon jest już przypisany do innego konta.' from claim_voucher(right(replace(:'code1', '-', ''), 8)) x),
  'Celina: 8 znaków bez przedrostka rozpoznane, ale bon jest już Bartka');
set test.uid = :'OWNER';
select x->>'code' as code_pending from (select admin_sell_voucher('{"value": 80, "paid": false}') x) t \gset
set test.uid = :'C';
select pg_temp.check((select x->>'error' like 'Nie znaleźliśmy%' from claim_voucher(:'code_pending') x), 'nieopłacony bon nie istnieje dla klienta');
select count(claim_voucher('ZAP-2222-' || g)) as _ from generate_series(1000, 1008) g \gset
select pg_temp.check((select x->>'error' = 'Za dużo prób. Spróbuj ponownie za godzinę.' from claim_voucher(:'code_o1') x),
  'po 10 nieudanych próbach w godzinę — blokada (nawet dobry kod)');
select pg_temp.check((select count(*) = 10 from t_attempts() where user_id = :'C'), 'nieudane próby zapisane mimo odmowy');

-- ===== Realizacja =====
set test.uid = :'OWNER';
select pg_temp.check((select x->>'id' = :'v1' from admin_find_voucher(' ' || lower(replace(:'code1', '-', ' '))) x), 'recepcja: bon znaleziony po kodzie wpisanym byle jak');
select pg_temp.check(admin_find_voucher('ZAP-9999-9999') is null, 'nieznany kod: brak bonu');
select pg_temp.check((select x->>'state' = 'active' and (x->>'balance')::numeric = 80 and x->'redemptions'->0->>'note' = 'masaż 60 min'
  from admin_redeem_voucher(:'v1', 120, 'masaż 60 min') x), 'wykorzystano 120 zł z 200 — zostało 80 zł');
select pg_temp.check((select title = 'Wykorzystano 120 zł z bonu' and body like 'Na bonie zostało 80 zł%' from t_msgs() where user_id = :'B' and dedupe_key like 'vred:%'),
  'Bartek dostaje informację, ile zostało');
select pg_temp.expect_error(format('select admin_redeem_voucher(%L, 100)', :'v1'), 'zostało tylko 80 zł', 'więcej niż zostało — odrzucone');
select pg_temp.expect_error(format('select admin_redeem_voucher(%L, 0)', :'v1'), 'większą od zera', 'zero złotych odrzucone');
select x->'redemptions'->1->>'id' as red2 from (select admin_redeem_voucher(:'v1') x) t \gset
select pg_temp.check((select x->>'state' = 'used' and (x->>'balance')::numeric = 0 from admin_voucher(:'v1') x), 'reszta (80 zł) wykorzystana: bon zużyty');
select pg_temp.expect_error(format('select admin_redeem_voucher(%L, 10)', :'v1'), 'już wykorzystany', 'zużytego bonu nie da się użyć');
select pg_temp.check((select x->>'state' = 'active' and (x->>'balance')::numeric = 80 from admin_undo_voucher_redemption(:'red2'::bigint) x),
  'pomyłka cofnięta: znowu 80 zł');
select pg_temp.expect_error(format('select admin_undo_voucher_redemption(%s)', :'red2'), 'Nie ma czego cofać', 'cofnięcia nie da się powtórzyć');
select pg_temp.expect_error(format('select admin_redeem_voucher(%L, 100)', :'v2'), 'w całości', 'bon na usługę — bez kwoty');
select pg_temp.check((select x->>'state' = 'used' from admin_redeem_voucher(:'v2') x), 'bon na usługę wykorzystany w całości');
select pg_temp.expect_error(format('select admin_redeem_voucher(%L)', (select id from t_vouchers() where code = :'code_pending')), 'nie jest jeszcze opłacony',
  'nieopłaconego bonu nie da się użyć');

-- ===== Przypomnienia przed końcem ważności =====
-- automaty działają w bazie (pg_cron), nie z aplikacji — tu wołamy je jako „tester” bez roli aplikacji
reset role;
select pg_temp.clock((:'today'::date + interval '12 months')::date - 30, '10:00');
select pg_temp.check(voucher_run_reminders() = 2, 'miesiąc przed końcem: 2 przypomnienia (bony z kontem)');
select pg_temp.check((select title = 'Twój bon czeka 🎁' and status = 'queued' and body like 'Masaż relaksacyjny 60 min jest ważny do %'
  from t_msgs() where dedupe_key = 'vx30:' || :'o1'), 'Ala: „Twój bon czeka” na telefon');
select pg_temp.check((select body like 'Bon 200 zł (zostało 80 zł) jest ważny do %' and status = 'inbox' from t_msgs() where dedupe_key = 'vx30:' || :'v1'),
  'Bartek (bez telefonu z aplikacją): przypomnienie z kwotą w skrzynce');
select pg_temp.check(voucher_run_reminders() = 0, 'drugi raz tego samego dnia — nic nowego');
select pg_temp.clock((:'today'::date + interval '12 months')::date - 7, '10:00');
select pg_temp.check((push_tick()->>'vouchers')::int >= 1, 'tydzień przed końcem: automat co 2 minuty wysyła przypomnienie');
select pg_temp.check((select title = 'Bon wygasa za 7 dni ⏳' from t_msgs() where dedupe_key = 'vx7:' || :'o1'), '„Bon wygasa za 7 dni”');
select admin_set_push_automation('voucher_expiry', false);
select pg_temp.check(not (admin_push_overview()->'automations'->'voucher_expiry'->>'enabled')::boolean, 'automat bonów widoczny w panelu i wyłączony');
select pg_temp.clock((:'today'::date + interval '12 months')::date, '10:00');
select pg_temp.check(voucher_run_reminders() = 0, 'wyłączony automat nic nie wysyła');
select admin_set_push_automation('voucher_expiry', true);
select pg_temp.check(voucher_run_reminders() = 0, 'po włączeniu: tydzień-przed już wysłane, nie dubluje');
set role authenticated;

-- ===== Ważność =====
select pg_temp.clock((:'today'::date + interval '12 months')::date + 1, '10:00');
select pg_temp.check((select x->>'state' = 'expired' from admin_voucher(:'v1') x), 'dzień po końcu ważności: wygasł');
select pg_temp.check(exists (select 1 from jsonb_array_elements(admin_vouchers('expired')) x where x->>'id' = :'v1'), 'filtr „wygasłe”');
select pg_temp.expect_error(format('select admin_redeem_voucher(%L, 10)', :'v1'), 'był ważny do', 'wygasłego bonu nie da się użyć');
select pg_temp.expect_error(format('select admin_extend_voucher(%L, %L)', :'v1', :'today'), 'już minęła', 'przedłużenie na datę z przeszłości odrzucone');
select pg_temp.check((select x->>'state' = 'active' from admin_extend_voucher(:'v1', (:'today'::date + interval '13 months')::date) x), 'ważność przedłużona o miesiąc');
select pg_temp.check((select (x->>'balance')::numeric = 70 from admin_redeem_voucher(:'v1', 10) x), 'po przedłużeniu bon znowu działa');
select set_config('push.test_now', '', false);

-- ===== Lista, szukanie, poprawki, anulowanie, podsumowanie =====
select pg_temp.check((select count(*) = 1 from jsonb_array_elements(admin_vouchers('all', substr(:'code1', 5, 4))) x where x->>'id' = :'v1'),
  'szukanie po fragmencie kodu');
select pg_temp.check((select count(*) >= 1 from jsonb_array_elements(admin_vouchers('all', 'kasia')) x where x->>'id' = :'v1'), 'szukanie po imieniu obdarowanej');
select pg_temp.check((select bool_and(x->>'id' = :'v1') from jsonb_array_elements(admin_vouchers('all', '100 200')) x), 'szukanie po telefonie kupującego');
select pg_temp.check((select bool_and(x->>'buyerName' = 'Ala Nowak') from jsonb_array_elements(admin_vouchers('all', 'ala@example')) x), 'szukanie po e-mailu klienta');
select pg_temp.check((select count(*) = 1 from jsonb_array_elements(admin_vouchers('all', :'num1')) x), 'szukanie po numerze bonu');
select pg_temp.check((select bool_and(x->>'state' = 'pending') and count(*) = 4 from jsonb_array_elements(admin_vouchers('pending')) x), 'filtr „do opłacenia”: 4');
select pg_temp.expect_error($q$select admin_vouchers('hack')$q$, 'Nieznany filtr', 'nieznany filtr odrzucony');
select pg_temp.check((select x->>'recipientName' = 'Katarzyna' and x->>'fromName' = 'Tomek' from admin_update_voucher(:'v1', '{"recipientName": "Katarzyna"}') x),
  'poprawka imienia, reszta bez zmian');
select pg_temp.expect_error(format('select admin_update_voucher(%L, %L)', :'v1', '{"balance": 999}'), 'nie można zmienić', 'kwoty nie da się „poprawić”');
select x->>'id' as o_pending from jsonb_array_elements(admin_vouchers('pending')) x where x->>'buyerName' = 'Ala Nowak' limit 1 \gset
select pg_temp.check((select x->>'state' = 'cancelled' and x->>'cancelReason' = 'Brak wpłaty' from admin_cancel_voucher(:'o_pending', 'Brak wpłaty') x),
  'właściciel anuluje nieopłacone zamówienie');
select pg_temp.check((select title = 'Zamówienie bonu anulowane' from t_msgs() where dedupe_key = 'vcan:' || :'o_pending'), 'Ala dostaje informację o anulowaniu');
select pg_temp.expect_error(format('select admin_cancel_voucher(%L)', :'v2'), 'nie da się anulować', 'wykorzystanego bonu nie anulujesz');
select pg_temp.expect_error(format('select admin_redeem_voucher(%L, 10)', :'o_pending'), 'anulowany', 'anulowanego bonu nie użyjesz');
select pg_temp.check((select (x->>'pending')::int = 3 and (x->>'active')::int = 53 and (x->>'expiringSoon')::int = 0
  and (x->>'soldMonth')::int = 54 and (x->>'redeemedMonthValue')::numeric = 200 + 340 + 10 - 80
  from admin_voucher_overview() x), 'podsumowanie: do opłacenia, aktywne, sprzedane w miesiącu, wykorzystane');
select pg_temp.check((select (x->>'activeValue')::numeric = 70 + 150 + 2500 + 170 from admin_voucher_overview() x), 'wartość aktywnych bonów (do wykorzystania)');

-- ===== Usuwanie z oferty =====
select pg_temp.check(admin_delete_voucher_offer(:'o_sauna') = 'deleted', 'niesprzedawany bon usunięty z oferty');
select pg_temp.check(admin_delete_voucher_offer(pg_temp.offer('vo-200')) = 'archived', 'sprzedawany bon trafia do archiwum');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_voucher_shop()->'offers') o where o->>'title' = 'Bon 200 zł'), 'zniknął ze sklepu');
select pg_temp.expect_error(format($q$select admin_sell_voucher('{"offerId": "%s", "paidWith": "cash"}')$q$, pg_temp.offer('vo-200')), 'Nie ma takiego bonu',
  'zarchiwizowanego nie da się sprzedać');
select pg_temp.check((select x->>'title' = 'Bon 200 zł' from admin_voucher(:'v1') x), 'sprzedany bon zachowuje nazwę');

-- ===== Dostęp do tabel (RLS) =====
set test.uid = :'C';
select pg_temp.check((select count(*) from vouchers) = 0 and (select count(*) from voucher_redemptions) = 0 and (select count(*) from voucher_claim_attempts) = 0,
  'Celina nie widzi cudzych bonów, realizacji ani prób');
set test.uid = :'B';
select pg_temp.check((select count(*) from vouchers) = 0, 'Bartek nie czyta tabeli bonów wprost (kod i notatki tylko przez funkcje)');
select pg_temp.check(jsonb_array_length(app_my_vouchers()->'vouchers') = 1 or app_my_vouchers()::text like '%ZAP-%', 'Bartek widzi swój bon w aplikacji');
select pg_temp.expect_error('update vouchers set balance = 9999', 'permission denied', 'klient nie dopisze sobie pieniędzy');
select pg_temp.expect_error(format($q$insert into vouchers (location_id, kind, title, value, balance, code, status) values (md5('zapiecek:location')::uuid, 'amount', 'X', 1000, 1000, 'ZAP-HACK-HACK', 'active')$q$),
  'permission denied', 'klient nie wstawi sobie bonu');
with u as (update voucher_offers set price = 1 returning 1) select pg_temp.check(count(*) = 0, 'klient nie zmieni ceny bonu') from u;

-- ===== Usunięcie konta =====
set test.uid = :'A';
select delete_my_account();
reset role;
select pg_temp.check((select count(*) = 0 from t_vouchers() where buyer_id = :'A' or holder_id = :'A' or created_by = :'A'), 'po usunięciu konta: bony bez powiązania z Alą');
select pg_temp.check((select status = 'active' from t_vouchers() where id = :'o1'), 'opłacony bon Ali nadal ważny (to prezent dla mamy)');
select pg_temp.check((select count(*) = 2 from t_vouchers() where cancel_reason = 'Konto usunięte'), 'nieopłacone zamówienia Ali anulowane');
