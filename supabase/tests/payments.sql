-- Testy migracji 0087 i 0091 (Przelewy24): płatności online za bony i karnety Zapiecka (rozpoczęcie, księgowanie, podwójne i spóźnione wpłaty,
-- zwroty, zagubione potwierdzenia, ustawienia właściciela, uprawnienia). pg_net i Vault zastąpione atrapami.
\ir _helpers.sql
create schema if not exists net;
create table net.calls (id bigserial primary key, url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                              headers jsonb default '{"Content-Type": "application/json"}', timeout_milliseconds int default 5000)
returns bigint language sql as 'insert into net.calls (url, body, headers) values ($1, $2, $4) returning id';
create schema if not exists vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Lis"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
-- oferta masażystki: bon i karnet
insert into voucher_offers (location_id, kind, title, price, provider_id)
  select current_location(), 'amount', 'Bon u Ani', 150, (select id from providers where display_name = 'Ania') returning id as vo_ania \gset
insert into pass_offers (location_id, title, service_id, entries, price, valid_months, provider_id)
  select current_location(), 'Karnet u Ani', (select service_id from pass_offers limit 1), 5, 700, 3, (select id from providers where display_name = 'Ania') returning id as po_ania \gset
select id as po from pass_offers where provider_id is null limit 1 \gset
-- skróty: zamówienie, rozpoczęcie płatności jako klient, odpowiedź operatora (jak funkcja serwerowa)
create function public.t_order(p_user uuid, p_amount int, p_choice text default 'online') returns uuid language plpgsql as $$
begin
  perform set_config('test.uid', p_user::text, true);
  return (order_voucher(jsonb_build_object('amount', p_amount, 'payChoice', p_choice))->>'id')::uuid;
end $$;
create function public.t_start(p_user uuid, p_kind text, p_item uuid, p_method text default 'blik') returns jsonb language plpgsql as $$
begin
  perform set_config('test.uid', p_user::text, true);
  return start_online_payment(jsonb_build_object('kind', p_kind, 'id', p_item, 'provider', 'payu', 'method', p_method, 'terms', '2026-12-23'));
end $$;
create function public.t_pay(p_user uuid, p_kind text, p_item uuid, p_ext text) returns uuid language plpgsql as $$
declare v uuid := (t_start(p_user, p_kind, p_item)->>'id')::uuid;
begin
  perform payment_started(v, p_ext, 'https://operator.example/' || p_ext, false);
  return v;
end $$;

-- ===== uprawnienia =====
\c - tester
\ir _helpers.sql
set role anon;
select pg_temp.expect_error($q$select start_online_payment('{}')$q$, 'permission denied', 'niezalogowany nie rozpocznie płatności');
select pg_temp.check(app_voucher_shop()->'settings'->'payOnline' = '[]'::jsonb and app_pass_shop()->'settings'->'payOnline' = '[]'::jsonb, 'na starcie płatności online są wyłączone');
reset role;
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error('select * from online_payments', 'permission denied', 'klient nie czyta tabeli wpłat');
select pg_temp.expect_error($q$select payment_settle(gen_random_uuid(), '{"state": "paid"}')$q$, 'permission denied', 'klient nie zaksięguje wpłaty');
select pg_temp.expect_error($q$select payment_started(gen_random_uuid(), 'x', 'y', false)$q$, 'permission denied', 'klient nie otworzy płatności za operatora');
select pg_temp.expect_error($q$select payment_refund_result(gen_random_uuid(), '{}')$q$, 'permission denied', 'klient nie zapisze zwrotu');
select pg_temp.expect_error('select payments_due()', 'permission denied', 'klient nie pobierze listy wpłat');
select pg_temp.expect_error($q$select payment_find('{}')$q$, 'permission denied', 'klient nie znajdzie cudzej wpłaty');
select pg_temp.expect_error('select payment_receipts_due()', 'permission denied', 'klient nie pobierze potwierdzeń do wysłania');
select pg_temp.expect_error('select payment_receipt_result(gen_random_uuid(), true)', 'permission denied', 'klient nie oznaczy potwierdzenia jako wysłane');
select pg_temp.expect_error('select admin_resend_receipt(gen_random_uuid())', 'Tylko właściciel', 'klient nie wyśle potwierdzenia ponownie');
select pg_temp.expect_error('select payments_tick()', 'permission denied', 'klient nie uruchomi sprawdzania');
select pg_temp.expect_error($q$select pass_paid_core(gen_random_uuid(), 'blik', null)$q$, 'permission denied', 'klient nie opłaci sam karnetu');
select pg_temp.expect_error('select admin_payments()', 'Tylko właściciel', 'klient nie widzi listy wpłat');
select pg_temp.expect_error('select admin_payments_waiting()', 'Tylko właściciel', 'klient nie widzi licznika');
select pg_temp.expect_error($q$select admin_save_payment_settings('{"payu": "on"}')$q$, 'Tylko właściciel', 'klient nie włączy płatności');
select pg_temp.expect_error('select admin_refund_begin(gen_random_uuid())', 'Tylko właściciel', 'klient nie zleci zwrotu');
select pg_temp.expect_error('select admin_resolve_payment(gen_random_uuid())', 'Tylko właściciel', 'klient nie zamknie wyjaśniania');
select pg_temp.expect_error($q$select order_voucher('{"amount": 100, "payChoice": "online"}')$q$, 'chwilowo niedostępna', 'zamówienie „online” przy wyłączonych płatnościach odrzucone');
select pg_temp.expect_error($q$select order_voucher('{"amount": 100, "payChoice": "crypto"}')$q$, 'Wybierz sposób płatności', 'nieznany sposób płatności');
select order_voucher('{"amount": 100}')->>'id' as v0 \gset
select pg_temp.expect_error(format('select start_online_payment(%L)', jsonb_build_object('kind', 'voucher', 'id', :'v0', 'provider', 'payu')), 'chwilowo niedostępna', 'płatność przy wyłączonym operatorze odrzucona');

-- ===== ustawienia właściciela =====
set test.uid = :'OWNER';
select pg_temp.check(admin_payments()->'settings' = '{"payu": "off", "p24": "off", "expireHours": 48}'::jsonb, 'ustawienia na start: wyłączone, 48 godzin');
select pg_temp.expect_error($q$select admin_save_payment_settings('{"payu": "yes"}')$q$, 'wyłączone, próba albo włączone', 'zły tryb');
select pg_temp.expect_error($q$select admin_save_payment_settings('{"payu": null}')$q$, 'wyłączone, próba albo włączone', 'pusty tryb');
select pg_temp.expect_error($q$select admin_save_payment_settings('{"expireHours": 0}')$q$, 'od 1 do 720', 'zero godzin');
select pg_temp.expect_error($q$select admin_save_payment_settings('{"expireHours": "dwa"}')$q$, 'liczbą całkowitą', 'godziny słowem');
select pg_temp.expect_error($q$select admin_save_payment_settings('{"functionUrl": "https://zly.example"}')$q$, 'Nieznane ustawienie', 'adresu funkcji nie zmieni się z aplikacji');
select admin_save_payment_settings('{"payu": "test"}');
select pg_temp.check(app_voucher_shop()->'settings'->'payOnline' = '["payu"]'::jsonb, 'tryb próby: właściciel widzi płatności online');
set test.uid = :'A';
select pg_temp.check(app_voucher_shop()->'settings'->'payOnline' = '[]'::jsonb, 'tryb próby: klient ich nie widzi');
select pg_temp.expect_error(format('select start_online_payment(%L)', jsonb_build_object('kind', 'voucher', 'id', :'v0', 'provider', 'payu')), 'chwilowo niedostępna', 'tryb próby: klient nie zapłaci');
set test.uid = :'OWNER';
select pg_temp.check(admin_save_payment_settings('{"payu": "on", "expireHours": 24}') = '{"payu": "on", "p24": "off", "expireHours": 24}'::jsonb, 'właściciel włącza płatności i ustawia godziny');
select pg_temp.check(admin_voucher_overview()->>'pending' = '1', 'zwykłe zamówienie liczy się do „do opłacenia”');
set test.uid = :'A';
select pg_temp.check(app_voucher_shop()->'settings'->'payOnline' = '["payu"]'::jsonb and app_pass_shop()->'settings'->'payOnline' = '["payu"]'::jsonb, 'klient widzi płatność online');
select pg_temp.check((app_voucher_shop()->'settings'->>'payHours')::int = 24 and (app_pass_shop()->'settings'->>'payHours')::int = 24, 'klient wie, ile godzin czeka zamówienie');
reset role;

-- ===== zamówienie i rozpoczęcie =====
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error(format('select order_voucher(%L)', jsonb_build_object('offerId', :'vo_ania', 'payChoice', 'online')), 'u masażysty opłacisz na miejscu', 'bon masażystki tylko na miejscu');
select pg_temp.expect_error(format('select order_pass(%L)', jsonb_build_object('offerId', :'po_ania', 'payChoice', 'online')), 'u masażysty opłacisz na miejscu', 'karnet masażystki tylko na miejscu');
select pg_temp.expect_error(format('select order_pass(%L)', jsonb_build_object('offerId', :'po_ania', 'payChoice', 'transfer')), 'u masażysty opłacisz na miejscu', 'karnetu masażystki nie opłaci też przelewem na konto Zapiecka');
select order_voucher(jsonb_build_object('offerId', :'vo_ania', 'payChoice', 'onsite'))->>'id' as v_ania \gset
select pg_temp.expect_error(format('select start_online_payment(%L)', jsonb_build_object('kind', 'voucher', 'id', :'v_ania', 'provider', 'payu')), 'na miejscu u masażysty', 'zamówionego bonu masażystki też nie opłaci online');
select order_voucher('{"amount": 200, "payChoice": "online"}') as o1 \gset
select :'o1'::jsonb->>'id' as v1 \gset
select pg_temp.check(:'o1'::jsonb->>'payChoice' = 'online' and :'o1'::jsonb->>'status' = 'pending' and not :'o1'::jsonb ? 'code', 'zamówienie „Zapłać teraz” czeka na płatność, bez kodu');
select pg_temp.expect_error(format('select start_online_payment(%L)', jsonb_build_object('kind', 'voucher', 'id', :'v1', 'provider', 'payu')), 'Zaznacz zgodę na regulamin', 'bez zgody na regulamin nie ma płatności');
select pg_temp.expect_error(format('select start_online_payment(%L)', jsonb_build_object('kind', 'voucher', 'id', :'v1', 'provider', 'payu', 'terms', 'tak')), 'Zaznacz zgodę na regulamin', 'zgoda bez numeru wersji też odpada');
select start_online_payment(jsonb_build_object('kind', 'voucher', 'id', :'v1', 'provider', 'payu', 'method', 'blik', 'terms', '2026-12-23')) as s1 \gset
select :'s1'::jsonb->>'id' as p1 \gset
select pg_temp.check(:'s1'::jsonb->>'grosze' = '20000' and :'s1'::jsonb->>'currency' = 'PLN' and :'s1'::jsonb->>'method' = 'blik'
  and :'s1'::jsonb->>'description' ~ '^Bon podarunkowy nr \d+ · Sauna Zapiecek$' and :'s1'::jsonb->'close' = '[]'::jsonb and :'s1'::jsonb->>'email' = 'ala@example.com',
  'kwota w groszach i opis z bazy');
select pg_temp.check((start_online_payment(jsonb_build_object('kind', 'voucher', 'id', :'v0', 'provider', 'payu', 'amount', 1, 'grosze', 1, 'terms', '2026-12-23'))->>'grosze') = '10000', 'kwota podana przez telefon jest ignorowana');
select pg_temp.expect_error(format('select start_online_payment(%L)', jsonb_build_object('kind', 'voucher', 'id', :'v1', 'provider', 'p24')), 'chwilowo niedostępna', 'operator, którego nie ma');
select pg_temp.expect_error(format('select start_online_payment(%L)', jsonb_build_object('kind', 'voucher', 'id', :'v1', 'provider', 'payu', 'method', 'gold')), 'Wybierz sposób', 'nieznana metoda');
select pg_temp.expect_error(format('select start_online_payment(%L)', jsonb_build_object('kind', 'pass', 'id', :'v1', 'provider', 'payu')), 'Nie ma takiego zamówienia', 'bon podany jako karnet');
select pg_temp.expect_error(format('select start_online_payment(%L)', jsonb_build_object('kind', 'booking', 'id', :'v1', 'provider', 'payu')), 'Nie ma takiego zamówienia', 'nieznany rodzaj');
select pg_temp.expect_error($q$select start_online_payment('{"provider": "payu"}')$q$, 'Nie ma takiego zamówienia', 'puste dane');
set test.uid = :'B';
select pg_temp.expect_error(format('select start_online_payment(%L)', jsonb_build_object('kind', 'voucher', 'id', :'v1', 'provider', 'payu')), 'Nie ma takiego zamówienia', 'cudzego bonu nie opłaci');
select pg_temp.expect_error(format('select app_payment(%L)', :'p1'), 'Nie ma takiej płatności', 'cudzej płatności nie podejrzy');
set test.uid = :'OWNER';
select pg_temp.check(admin_voucher_overview()->>'pending' = '2', 'zamówienie „Zapłać teraz” nie świeci właścicielowi jako „do opłacenia”');
reset role; reset test.uid;

-- ===== funkcja serwerowa =====
\c - postgres
\ir _helpers.sql
select pg_temp.check(not exists (select 1 from push_messages where dedupe_key like 'vord:' || :'v1' || '%'), 'właściciel nie dostaje powiadomienia o nieopłaconym „Zapłać teraz”');
select pg_temp.check(not has_table_privilege('service_role', 'online_payments', 'select'), 'funkcja serwerowa też nie czyta tabeli wprost');
select pg_temp.check((select terms_version = '2026-12-23' and terms_accepted_at > now() - interval '1 hour' from online_payments where id = :'p1'), 'zgoda na regulamin zapisana: wersja i czas');
set role service_role;
select pg_temp.check(payment_started(:'p1', 'EXT1', 'https://operator.example/1', false) = '{"ok": true}'::jsonb, 'operator otworzył płatność');
select pg_temp.check(payment_find('{"provider": "payu", "externalId": "EXT1"}')->>'id' = :'p1' and payment_find(jsonb_build_object('id', :'p1'))->>'externalId' = 'EXT1'
  and payment_find('{"provider": "payu", "externalId": "BRAK"}') is null and payment_find('{}') is null, 'wyszukanie wpłaty po numerze operatora i naszym');
select pg_temp.check(payment_settle(:'p1', '{"state": "open", "opStatus": "PENDING", "opMethod": "blik"}')->>'waiting' = 'true', 'operator: płatność w trakcie');
reset role;
select pg_temp.check((select status from vouchers where id = :'v1') = 'pending', 'bon w trakcie płatności dalej nieopłacony');
select set_config('test.uid', :'A', false);
select pg_temp.check((select x->'payment'->>'status' = 'started' from jsonb_array_elements(app_my_vouchers()) x where x->>'id' = :'v1'), 'klient widzi „płatność w trakcie”');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_my_vouchers()) x where x->>'id' = :'v0' and x ? 'payment'), 'przy innym bonie nic nie czeka');
set role service_role;
select pg_temp.expect_error(format('select payment_settle(%L, %L)', :'p1', '{"state": "maybe"}'), 'payment_bad_state', 'nieznany stan odrzucony');
select pg_temp.expect_error($q$select payment_settle(gen_random_uuid(), '{"state": "paid"}')$q$, 'payment_not_found', 'nieznana wpłata odrzucona');
select payment_settle(:'p1', '{"state": "paid", "grosze": 20000, "currency": "PLN", "with": "blik", "opStatus": "COMPLETED", "opMethod": "blik"}') as r1 \gset
reset role;
select pg_temp.check(:'r1'::jsonb->>'status' = 'paid' and :'r1'::jsonb->>'problem' = 'false', 'wpłata zaksięgowana');
select pg_temp.check((select status = 'active' and paid_with = 'blik' and paid_at is not null and valid_until > current_date from vouchers where id = :'v1'), 'bon opłacony BLIK-iem i ważny');
select pg_temp.check((select redirect_url is null and external_id = 'EXT1' and paid_at is not null from online_payments where id = :'p1'), 'link do płatności skasowany, numer operatora zostaje');
select pg_temp.check((select count(*) from push_messages where dedupe_key = 'vpaid:' || :'v1' and user_id = :'A') = 1, 'klient: „Bon gotowy”');
select pg_temp.check((select count(*) from push_messages where dedupe_key like 'pay:' || :'p1' || ':%' and title like 'Bon opłacony online%' and body like '%200 zł · BLIK · Alicja Nowak') = 1, 'właściciel: „Bon opłacony online”');
select pg_temp.check((select count(*) from dukat_entries where ref = 'voucher:' || :'v1') = 1, 'dukaty za zakup naliczone raz');
select payment_settle(:'p1', '{"state": "paid", "grosze": 20000, "currency": "PLN", "with": "card", "opStatus": "COMPLETED"}');
select payment_settle(:'p1', '{"state": "cancelled", "opStatus": "CANCELED"}');
select pg_temp.check((select status = 'active' and paid_with = 'blik' from vouchers where id = :'v1') and (select status = 'paid' and problem is null from online_payments where id = :'p1')
  and (select count(*) from dukat_entries where ref = 'voucher:' || :'v1') = 1, 'powtórzone i sprzeczne potwierdzenia nic nie zmieniają');
select pg_temp.expect_error(format('select t_start(%L, %L, %L)', :'A', 'voucher', :'v1'), 'już opłacone', 'opłaconego bonu nie da się opłacić drugi raz');

-- ===== inna kwota, inna waluta =====
select t_order(:'A', 300) as v2 \gset
select t_pay(:'A', 'voucher', :'v2', 'EXT2') as p2 \gset
select payment_settle(:'p2', '{"state": "paid", "grosze": 100, "currency": "PLN", "with": "blik"}');
select pg_temp.check((select status from vouchers where id = :'v2') = 'pending' and (select problem from online_payments where id = :'p2') = 'amount', 'za mała kwota: bon nieopłacony, wpłata do wyjaśnienia');
select pg_temp.expect_error(format('select t_start(%L, %L, %L)', :'A', 'voucher', :'v2'), 'Nie płać drugi raz', 'gdy wyjaśniamy wpłatę, klient nie zapłaci drugi raz');
update online_payments set resolved_at = now() where id = :'p2';
select t_pay(:'A', 'voucher', :'v2', 'EXT2b') as p2b \gset
update online_payments set resolved_at = null where id = :'p2';
select payment_settle(:'p2b', '{"state": "paid", "grosze": 30000, "currency": "EUR", "with": "blik"}');
select pg_temp.check((select status from vouchers where id = :'v2') = 'pending' and (select problem from online_payments where id = :'p2b') = 'amount', 'inna waluta: do wyjaśnienia');

-- ===== druga próba zamyka pierwszą; podwójna wpłata =====
select t_pay(:'B', 'voucher', t_order(:'B', 100), 'EXT3') as p3 \gset
select voucher_id as v3 from online_payments where id = :'p3' \gset
select t_start(:'B', 'voucher', :'v3', 'card') as s3b \gset
select pg_temp.check(jsonb_array_length(:'s3b'::jsonb->'close') = 1 and :'s3b'::jsonb->'close'->0->>'externalId' = 'EXT3', 'nowa próba: poprzednia do zamknięcia u operatora');
select payment_started((:'s3b'::jsonb->>'id')::uuid, 'EXT3b', 'https://operator.example/3b', false);
select payment_settle((:'s3b'::jsonb->>'id')::uuid, '{"state": "paid", "grosze": 10000, "currency": "PLN", "with": "card", "opMethod": "c"}');
select payment_settle(:'p3', '{"state": "paid", "grosze": 10000, "currency": "PLN", "with": "blik"}');
select pg_temp.check((select status = 'active' and paid_with = 'card' from vouchers where id = :'v3') and (select problem from online_payments where id = :'p3') = 'double', 'druga wpłata za ten sam bon: do wyjaśnienia');
select pg_temp.check((select count(*) from push_messages where dedupe_key = 'payq:' || :'p3' and user_id = :'B' and body like '%Oddamy nadpłatę%') = 1, 'klient wie, że sprawdzamy nadpłatę');
select pg_temp.check((select count(*) from push_messages where dedupe_key like 'pay:' || :'p3' || ':%' and title like 'Wpłata do wyjaśnienia%' and route = '/admin/platnosci') = 1, 'właściciel dostaje „Wpłata do wyjaśnienia”');

-- dwie próby naraz: starsza nie może się otworzyć
select t_order(:'B', 100) as v4 \gset
select t_start(:'B', 'voucher', :'v4')->>'id' as p4a \gset
select t_start(:'B', 'voucher', :'v4')->>'id' as p4b \gset
select payment_started(:'p4a', 'EXT4a', 'u', false) as st4 \gset
select pg_temp.check(:'st4'::jsonb = '{"ok": false, "reason": "newer"}'::jsonb and (select status = 'cancelled' and external_id = 'EXT4a' and redirect_url is null from online_payments where id = :'p4a'), 'z dwóch prób naraz zostaje nowsza');
select pg_temp.check(payment_started(:'p4b', 'EXT4b', 'u', false)->>'ok' = 'true', 'nowsza próba się otwiera');

-- ===== wpłata po anulowaniu =====
select set_config('test.uid', :'B', false);
select cancel_my_voucher_order(:'v4');
update online_payments set started_at = now() - interval '10 minutes' where id = :'p4b';
select payments_due() as due1 \gset
select pg_temp.check(exists (select 1 from jsonb_array_elements(:'due1'::jsonb) x where x->>'id' = :'p4b' and x->>'close' = 'true'), 'otwarta płatność za anulowane zamówienie: do zamknięcia u operatora');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(payments_due()) x where x->>'id' = :'p4b'), 'ta sama płatność nie wraca od razu');
select payment_settle(:'p4b', '{"state": "paid", "grosze": 10000, "currency": "PLN", "with": "blik"}');
select pg_temp.check((select status from vouchers where id = :'v4') = 'cancelled' and (select problem from online_payments where id = :'p4b') = 'cancelled', 'wpłata po anulowaniu: do wyjaśnienia, bon zostaje anulowany');
select pg_temp.expect_error(format('select t_start(%L, %L, %L)', :'B', 'voucher', :'v4'), 'anulowane', 'anulowanego zamówienia nie da się opłacać');
select t_order(:'B', 100) as v5 \gset
select t_start(:'B', 'voucher', :'v5')->>'id' as p5 \gset
select cancel_my_voucher_order(:'v5');
select pg_temp.check(payment_started(:'p5', 'EXT5', 'u', false)->>'reason' = 'item', 'zamówienie anulowane w trakcie otwierania: klient nie idzie do operatora');

-- ===== odwołana, a potem jednak opłacona próba =====
select t_pay(:'B', 'voucher', t_order(:'B', 150), 'EXT6') as p6 \gset
select payment_settle(:'p6', '{"state": "cancelled", "opStatus": "CANCELED"}');
select pg_temp.check((select status = 'cancelled' and redirect_url is null from online_payments where id = :'p6'), 'klient zrezygnował u operatora');
select payment_settle(:'p6', '{"state": "paid", "grosze": 15000, "currency": "PLN", "with": "transfer"}');
select pg_temp.check((select v.status = 'active' and v.paid_with = 'transfer' from vouchers v join online_payments o on o.voucher_id = v.id where o.id = :'p6'), 'pieniądze przyszły mimo zamknięcia: bon opłacony');

-- ===== środowisko testowe operatora =====
select t_order(:'A', 100) as v7 \gset
select t_start(:'A', 'voucher', :'v7')->>'id' as p7 \gset
select pg_temp.check(payment_started(:'p7', 'EXT7', 'u', true)->>'reason' = 'sandbox', 'środowisko testowe: zwykły klient nie zapłaci udawanymi pieniędzmi');
select t_start(:'A', 'voucher', :'v7')->>'id' as p7b \gset
select pg_temp.check(payment_started(:'p7b', 'EXT7b', 'u', null)->>'reason' = 'sandbox', 'brak informacji o środowisku traktujemy jak testowe');
select t_order(:'OWNER', 100) as v8 \gset
select t_start(:'OWNER', 'voucher', :'v8')->>'id' as p8 \gset
select payment_started(:'p8', 'EXT8', 'u', true)->>'ok' as st8 \gset
select pg_temp.check(:'st8' = 'true' and (select sandbox from online_payments where id = :'p8'), 'środowisko testowe: właściciel może spróbować');

-- ===== karnet =====
select set_config('test.uid', :'A', false);
select order_pass(jsonb_build_object('offerId', :'po', 'payChoice', 'online'))->>'id' as k1 \gset
select pg_temp.check(admin_pass_overview()->>'pending' = '0', 'karnet „Zapłać teraz” nie świeci jako „do opłacenia”');
select t_pay(:'A', 'pass', :'k1', 'EXTK1') as pk1 \gset
select payment_settle(:'pk1', '{"state": "open", "opStatus": "PENDING"}');
select pg_temp.check((select x->'payment'->>'waiting' = 'true' from jsonb_array_elements(app_my_passes()) x where x->>'id' = :'k1'), 'karnet: klient widzi „płatność w trakcie”');
select payment_settle(:'pk1', jsonb_build_object('state', 'paid', 'grosze', (select round(price * 100)::int from passes where id = :'k1'), 'currency', 'PLN', 'with', 'card'));
select pg_temp.check((select status = 'active' and paid_with = 'card' and valid_until > current_date from passes where id = :'k1'), 'karnet opłacony kartą i ważny');
select pg_temp.check((select count(*) from push_messages where dedupe_key = 'ppaid:' || :'k1') = 1 and (select count(*) from dukat_entries where ref = 'pass:' || :'k1') = 1, 'karnet: powiadomienie i dukaty raz');
select order_pass(jsonb_build_object('offerId', :'po'))->>'id' as k2 \gset
select pg_temp.check(admin_mark_pass_paid(:'k2', 'cash')->>'status' = 'active', 'zwykłe opłacenie karnetu przez właściciela działa jak dotąd');
select pg_temp.expect_error(format('select admin_mark_pass_paid(%L, %L)', :'k2', 'cash'), 'nie czeka na płatność', 'drugi raz tego karnetu nie opłaci');

-- ===== opłacone na miejscu w trakcie płatności online =====
select t_order(:'A', 100) as v9 \gset
select t_pay(:'A', 'voucher', :'v9', 'EXT9') as p9 \gset
select admin_mark_voucher_paid(:'v9', 'cash');
select payment_settle(:'p9', '{"state": "paid", "grosze": 10000, "currency": "PLN", "with": "blik"}');
select pg_temp.check((select paid_with from vouchers where id = :'v9') = 'cash' and (select problem from online_payments where id = :'p9') = 'double', 'zapłacone w recepcji i online: do wyjaśnienia');

-- ===== pieniądze są, a uruchomienie bonu się nie udało =====
select t_pay(:'A', 'voucher', t_order(:'A', 100), 'EXT10') as p10 \gset
create function public.t_boom() returns trigger language plpgsql as $$ begin raise exception 'bum'; end $$;
create trigger t_boom before update of status on vouchers for each row when (new.status = 'active') execute function t_boom();
select payment_settle(:'p10', '{"state": "paid", "grosze": 10000, "currency": "PLN", "with": "blik"}');
drop trigger t_boom on vouchers;
select pg_temp.check((select status = 'paid' and problem = 'activation' and error = 'bum' from online_payments where id = :'p10'), 'awaria przy uruchamianiu bonu nie gubi wpłaty');

-- ===== konto usunięte w trakcie płatności =====
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('00000000-0000-0000-0000-00000000c003', 'iza@example.com', now(), '{"full_name": "Iza Kot"}');
select t_pay('00000000-0000-0000-0000-00000000c003', 'voucher', t_order('00000000-0000-0000-0000-00000000c003', 100), 'EXT11') as p11 \gset
select set_config('test.uid', '00000000-0000-0000-0000-00000000c003', false);
select delete_my_account();
select payment_settle(:'p11', '{"state": "paid", "grosze": 10000, "currency": "PLN", "with": "blik"}');
select pg_temp.check((select user_id is null and problem = 'cancelled' from online_payments where id = :'p11'), 'konto usunięte w trakcie płatności: wpłata do wyjaśnienia, bez danych osoby');

-- ===== Panel: lista, zwroty, wyjaśnianie =====
select set_config('test.uid', :'OWNER', false);
select admin_payments() as ap \gset
select pg_temp.check(jsonb_array_length(:'ap'::jsonb->'review') = 7 and admin_payments_waiting() = 7, 'lista „do wyjaśnienia” ma wszystkie sporne wpłaty');
select pg_temp.check(exists (select 1 from jsonb_array_elements(:'ap'::jsonb->'recent') x where x->>'id' = :'p1' and x->>'client' = 'Alicja Nowak' and x->>'externalId' = 'EXT1')
  and not exists (select 1 from jsonb_array_elements(:'ap'::jsonb->'recent') x where x->>'id' = :'p3'), 'ostatnie wpłaty z klientem i numerem operatora, bez spornych');
select pg_temp.check(jsonb_array_length(admin_payments(jsonb_build_object('itemId', :'v3'))->'items') = 2, 'wpłaty jednego bonu');
select pg_temp.expect_error(format('select admin_refund_begin(%L)', :'p1'), 'Najpierw anuluj', 'wpłaty za ważny bon nie da się zwrócić');
select pg_temp.expect_error(format('select admin_refund_begin(%L, 100.01)', :'p3'), 'od 0,01 zł do 100 zł', 'zwrot większy niż wpłata');
select pg_temp.expect_error(format('select admin_refund_begin(%L, 0)', :'p3'), 'od 0,01 zł', 'zwrot zera');
select pg_temp.expect_error(format('select admin_refund_begin(%L, -5)', :'p3'), 'od 0,01 zł', 'zwrot ujemny');
select admin_refund_begin(:'p3') as rf1 \gset
select pg_temp.expect_error(format('select admin_refund_begin(%L, 50)', :'p3'), 'Zwrot 100 zł jest już zlecony', 'ponowienie z inną kwotą nie wyśle po cichu starej');
select admin_refund_begin(:'p3', 100) as rf2 \gset
select pg_temp.check(:'rf1'::jsonb->'refund'->>'grosze' = '10000' and :'rf1'::jsonb->'refund'->>'ref' = :'rf2'::jsonb->'refund'->>'ref' and :'rf2'::jsonb->'refund'->>'grosze' = '10000', 'ponowione zlecenie zwrotu ma ten sam numer i kwotę');
select pg_temp.expect_error(format('select admin_resolve_payment(%L)', :'p3'), 'w trakcie', 'zwrotu w trakcie nie da się „załatwić”');
select payment_refund_result(:'p3', '{"state": "failed", "error": "Za mało środków na koncie PayU."}');
select pg_temp.check((select refund_status = 'failed' and resolved_at is null from online_payments where id = :'p3') and (select count(*) from push_messages where dedupe_key like 'payrf:' || :'p3' || ':1:%') = 1, 'nieudany zwrot wraca do właściciela');
select admin_refund_begin(:'p3') as rf3 \gset
select pg_temp.check(:'rf3'::jsonb->'refund'->>'ref' <> :'rf1'::jsonb->'refund'->>'ref', 'nowa próba po odrzuceniu ma nowy numer');
select payment_refund_result(:'p3', '{"state": "pending"}');
select pg_temp.expect_error(format('select admin_refund_begin(%L)', :'p3'), 'już zlecony', 'drugi zwrot w trakcie odrzucony');
select payment_refund_result(:'p3', '{"state": "done", "grosze": 10000}');
select payment_refund_result(:'p3', '{"state": "failed"}');
select pg_temp.check((select refund_status = 'done' and refund_amount = 100 and resolved_at is not null and resolved_note = 'Zwrot pieniędzy' from online_payments where id = :'p3'), 'zwrot zakończony i nic go nie cofa');
select pg_temp.check((select count(*) from push_messages where dedupe_key = 'payr:' || :'p3' and user_id = :'B') = 1 and (select status from vouchers where id = :'v3') = 'active', 'klient wie o zwrocie, opłacony bon zostaje');
select pg_temp.expect_error(format('select admin_refund_begin(%L)', :'p3'), 'już zlecony', 'po zwrocie drugi raz nie zwróci');
select admin_resolve_payment(:'p9', 'Oddane gotówką');
select pg_temp.check((select resolved_note from online_payments where id = :'p9') = 'Oddane gotówką' and admin_payments_waiting() = 5, 'sprawa oznaczona jako załatwiona');
select pg_temp.expect_error(format('select admin_resolve_payment(%L)', :'p9'), 'już wyjaśniona', 'drugi raz nie ma czego wyjaśniać');
select pg_temp.expect_error(format('select admin_refund_begin(%L)', :'p9'), 'Do wyjaśnienia', 'załatwionej wpłaty nie da się zwrócić');
-- anulowany opłacony bon i karnet → do zwrotu
select admin_cancel_voucher(:'v1', 'Zwrot');
select admin_cancel_pass(:'k1', 'Zwrot');
select pg_temp.check((select problem from online_payments where id = :'p1') = 'item_cancelled' and (select problem from online_payments where id = :'pk1') = 'item_cancelled', 'anulowanie opłaconego bonu i karnetu: wpłata czeka na zwrot');
select pg_temp.check((admin_refund_begin(:'p1', 120.50)->'refund'->>'grosze') = '12050', 'zwrot części kwoty');
-- zwrot zrobiony w panelu operatora
select payment_refund_result(:'p6', '{"state": "done", "grosze": 15000}');
select pg_temp.check((select refund_status = 'done' and refund_amount = 150 from online_payments where id = :'p6') and (select count(*) from push_messages where dedupe_key like 'payro:' || :'p6' || ':%') = 1, 'zwrot poza aplikacją: właściciel dostaje przypomnienie');
-- operator odrzucił nasz zwrot 100 zł, a właściciel oddał w panelu operatora 40 zł: liczy się prawdziwa kwota
select admin_cancel_voucher(:'v9', 'Zwrot');
select pg_temp.check((select problem = 'item_cancelled' and resolved_at is null and resolved_note = 'Oddane gotówką' from online_payments where id = :'p9'), 'załatwiona wpłata wraca po anulowaniu bonu, razem z dawną notatką');
select admin_refund_begin(:'p9');
select payment_refund_result(:'p9', '{"state": "failed", "error": "Za mało środków na koncie PayU."}');
select payment_refund_result(:'p9', '{"state": "done", "grosze": 4000}');
select pg_temp.check((select refund_status = 'done' and refund_amount = 40 and resolved_note = 'Zwrot pieniędzy' from online_payments where id = :'p9')
  and (select body from push_messages where dedupe_key = 'payr:' || :'p9') like 'Oddaliśmy 40 zł%', 'po nieudanym zwrocie: kwota i wiadomość według operatora');
-- dwie wpłaty za jeden bon, nadpłata oddana gotówką: po anulowaniu wraca tylko ta właściwa
select t_pay(:'OWNER', 'voucher', t_order(:'OWNER', 100), 'EXT16a') as p16a \gset
select voucher_id as v16 from online_payments where id = :'p16a' \gset
select t_pay(:'OWNER', 'voucher', :'v16', 'EXT16b') as p16b \gset
select payment_settle(:'p16b', '{"state": "paid", "grosze": 10000, "currency": "PLN", "with": "card"}');
select payment_settle(:'p16a', '{"state": "paid", "grosze": 10000, "currency": "PLN", "with": "blik"}');
select admin_resolve_payment(:'p16a');
select admin_cancel_voucher(:'v16', 'Zwrot');
select pg_temp.check((select problem = 'item_cancelled' and resolved_at is null from online_payments where id = :'p16b')
  and (select problem = 'double' and resolved_at is not null from online_payments where id = :'p16a'), 'oddana już nadpłata nie wraca na listę');
-- dwie wpłaty za jeden bon, właściwa oddana w całości w panelu operatora, nadpłata zatrzymana jako zapłata: po anulowaniu wraca ta zatrzymana
select t_pay(:'OWNER', 'voucher', t_order(:'OWNER', 100), 'EXT18a') as p18a \gset
select voucher_id as v18 from online_payments where id = :'p18a' \gset
select t_pay(:'OWNER', 'voucher', :'v18', 'EXT18b') as p18b \gset
select payment_settle(:'p18b', '{"state": "paid", "grosze": 10000, "currency": "PLN", "with": "card"}');
select payment_settle(:'p18a', '{"state": "paid", "grosze": 10000, "currency": "PLN", "with": "blik"}');
select payment_refund_result(:'p18b', '{"state": "done", "grosze": 10000}');
select admin_resolve_payment(:'p18a', 'Zostaje jako zapłata za bon');
select admin_cancel_voucher(:'v18', 'Zwrot');
select pg_temp.check((select problem = 'item_cancelled' and resolved_at is null from online_payments where id = :'p18a')
  and (select problem is null from online_payments where id = :'p18b'), 'zatrzymana wpłata czeka na zwrot, gdy tamta wróciła do klienta w całości');
select admin_resolve_payment(:'p18a', 'Test');
-- część oddana w panelu operatora, potem anulowany bon: o reszcie właściciel się dowie
select t_pay(:'OWNER', 'voucher', t_order(:'OWNER', 200), 'EXT17') as p17 \gset
select voucher_id as v17 from online_payments where id = :'p17' \gset
select payment_settle(:'p17', '{"state": "paid", "grosze": 20000, "currency": "PLN", "with": "blik"}');
select payment_refund_result(:'p17', '{"state": "done", "grosze": 5000}');
select admin_cancel_voucher(:'v17', 'Zwrot');
select pg_temp.check((select problem = 'item_cancelled' and resolved_at is null and refund_amount = 50 from online_payments where id = :'p17'), 'po częściowym zwrocie reszta czeka na decyzję');
select pg_temp.expect_error(format('select admin_refund_begin(%L)', :'p17'), 'oddano już 50 zł', 'resztę oddaje się tam, gdzie pierwszą część');
select payment_refund_result(:'p17', '{"state": "done", "grosze": 5000}');
select pg_temp.check((select resolved_at is null from online_payments where id = :'p17'), 'powtórzone powiadomienie o tym samym zwrocie nic nie zamyka');
select payment_refund_result(:'p17', '{"state": "done", "grosze": 20000}');
select pg_temp.check((select refund_amount = 200 and resolved_at is not null from online_payments where id = :'p17')
  and (select count(*) from push_messages where user_id = :'OWNER' and dedupe_key like 'payr:' || :'p17' || '%' and body like 'Oddaliśmy już razem 200 zł%') = 1, 'drugi zwrot w panelu operatora: suma 200 zł, sprawa zamknięta');
-- bon oznaczony jako opłacony, choć wpłata dalej czeka
select admin_mark_voucher_paid((select voucher_id from online_payments where id = :'p10'), 'blik');
select pg_temp.check((select x->>'problem' = 'activation' and x->>'itemStatus' = 'active' from jsonb_array_elements(admin_payments()->'review') x where x->>'id' = :'p10'), 'Panel wie, że bon jest już ważny');
-- karnet częściowo wykorzystany: podpowiedź zwrotu liczy tylko niewykorzystane wejścia
select set_config('test.uid', :'A', false);
select order_pass(jsonb_build_object('offerId', :'po', 'payChoice', 'online'))->>'id' as k5 \gset
select t_pay(:'A', 'pass', :'k5', 'EXTK5') as pk5 \gset
select payment_settle(:'pk5', jsonb_build_object('state', 'paid', 'grosze', (select round(price * 100)::int from passes where id = :'k5'), 'currency', 'PLN', 'with', 'blik'));
select set_config('test.uid', :'OWNER', false);
select admin_use_pass(:'k5', 2);
select admin_cancel_pass(:'k5', 'Zwrot');
select pg_temp.check((select (x->>'entries')::int = p.entries_total and (x->>'left')::int = p.entries_total - 2 and (x->>'balance')::numeric = round(p.price * (p.entries_total - 2) / p.entries_total, 2)
  from jsonb_array_elements(admin_payments()->'review') x, passes p where x->>'id' = :'pk5' and p.id = :'k5'), 'zwrot za karnet: wartość niewykorzystanych wejść');

-- ===== zagubione potwierdzenia i porzucone zamówienia =====
truncate net.calls;
update online_payments set status = 'cancelled' where status in ('new', 'started');
update online_payments set checked_at = now(), receipt_sent_at = now();
select pg_temp.check(payments_tick() = 'idle' and (select count(*) from net.calls) = 0, 'nic do sprawdzenia: cisza');
select t_order(:'OWNER', 100) as v12 \gset
select t_pay(:'OWNER', 'voucher', :'v12', 'EXT12') as p12 \gset
select pg_temp.check(payments_tick() = 'idle', 'świeżej płatności jeszcze nie sprawdzamy');
update online_payments set started_at = now() - interval '5 minutes', created_at = now() - interval '5 minutes' where id = :'p12';
select pg_temp.check(payments_tick() = 'no-secret', 'bez sekretu nic nie wychodzi');
insert into vault.decrypted_secrets values ('calendar_sync_secret', 's3kret-0123456789abcdef0123456789abcdef');
select pg_temp.check(payments_tick() = 'sent', 'po 5 minutach baza prosi funkcję o sprawdzenie');
select pg_temp.check((select url like '%/functions/v1/payments/tick' and headers->>'x-sync-secret' like 's3kret-%' and body = '{}'::jsonb from net.calls), 'prośba idzie do funkcji payments z sekretem');
select pg_temp.check((select x->>'close' = 'false' and x->>'externalId' = 'EXT12' from jsonb_array_elements(payments_due()) x where x->>'id' = :'p12'), 'funkcja dostaje płatność do sprawdzenia');
select pg_temp.check(payments_tick() = 'idle', 'po pobraniu nie prosimy drugi raz');
-- porzucone „Zapłać teraz”
update vouchers set created_at = now() - interval '25 hours' where id = :'v12';
select payments_tick();
select pg_temp.check((select status from vouchers where id = :'v12') = 'pending', 'zamówienie z otwartą płatnością nie przepada');
select payment_settle(:'p12', '{"state": "cancelled", "opStatus": "CANCELED"}');
select payments_tick();
select pg_temp.check((select status = 'cancelled' and cancel_reason = 'Nieopłacone w terminie' from vouchers where id = :'v12'), 'nieopłacone „Zapłać teraz” znika po ustawionych godzinach');
update vouchers set created_at = now() - interval '30 days' where id = :'v0';
select payments_tick();
select pg_temp.check((select status from vouchers where id = :'v0') = 'pending', 'zamówienie z płatnością na miejscu nie znika');
select set_config('test.uid', :'A', false);
select order_pass(jsonb_build_object('offerId', :'po', 'payChoice', 'online'))->>'id' as k3 \gset
update passes set created_at = now() - interval '25 hours' where id = :'k3';
select payments_tick();
select pg_temp.check((select status from passes where id = :'k3') = 'cancelled', 'porzucony karnet też znika');
-- wpis bez odpowiedzi operatora i bardzo stara płatność
select t_order(:'B', 100) as v13 \gset
select t_start(:'B', 'voucher', :'v13')->>'id' as p13 \gset
update online_payments set created_at = now() - interval '20 minutes' where id = :'p13';
select payments_tick();
select pg_temp.check((select status = 'failed' and error = 'no-answer' from online_payments where id = :'p13'), 'nierozpoczęta próba zamyka się sama');
select t_pay(:'B', 'voucher', :'v13', 'EXT13') as p13b \gset
update online_payments set created_at = now() - interval '16 days' where id = :'p13b';
select payments_tick();
select pg_temp.check((select status = 'cancelled' and op_status = 'TIMEOUT' from online_payments where id = :'p13b'), 'po 15 dniach przestajemy pytać');
-- bank potwierdza po kilku dniach: zamówienie doczekało, bon rusza
select t_order(:'B', 110) as v19 \gset
select t_pay(:'B', 'voucher', :'v19', 'EXT19') as p19 \gset
select payment_settle(:'p19', '{"state": "open", "opStatus": "PENDING"}');
update vouchers set created_at = now() - interval '4 days' where id = :'v19';
update online_payments set created_at = now() - interval '4 days', started_at = now() - interval '4 days' where id = :'p19';
select payments_tick();
select payment_settle(:'p19', '{"state": "paid", "grosze": 11000, "currency": "PLN", "with": "transfer"}');
select pg_temp.check((select status from vouchers where id = :'v19') = 'active' and (select problem is null from online_payments where id = :'p19'), 'przelew potwierdzony po kilku dniach: bon działa');
-- ktoś w ostatniej chwili wybrał „na miejscu”: automat sprawdza to jeszcze raz przy samym anulowaniu
select t_order(:'OWNER', 61) as v20 \gset
select t_order(:'OWNER', 62) as v21 \gset
select set_config('test.uid', :'OWNER', false);
select order_pass(jsonb_build_object('offerId', :'po', 'payChoice', 'online'))->>'id' as k20 \gset
create function public.t_late() returns trigger language plpgsql as $$ begin
  update vouchers set pay_choice = 'onsite' where buyer_id = new.buyer_id and status = 'pending' and value in (61, 62);
  update passes set pay_choice = 'onsite' where client_id = new.buyer_id and status = 'pending';
  return null; end $$;
create trigger t_late after update of status on vouchers for each row when (new.status = 'cancelled' and new.value in (61, 62)) execute function t_late();
update vouchers set created_at = now() - interval '25 hours' where id in (:'v20', :'v21');
update passes set created_at = now() - interval '25 hours' where id = :'k20';
select payments_tick();
drop trigger t_late on vouchers;
select pg_temp.check((select count(*) filter (where status = 'pending') = 1 and count(*) = 2 from vouchers where id in (:'v20', :'v21')), 'bon przełączony na płatność na miejscu nie zostaje anulowany');
select pg_temp.check((select status from passes where id = :'k20') = 'pending', 'karnet przełączony na płatność na miejscu też zostaje');
-- nieudane próby starsze niż rok znikają, opłacone zostają
update online_payments set created_at = now() - interval '13 months' where id in (:'p13', :'p13b', :'p1');
select payments_tick();
select pg_temp.check(not exists (select 1 from online_payments where id in (:'p13', :'p13b')) and exists (select 1 from online_payments where id = :'p1'), 'po roku kasujemy nieudane próby, a wpłaty zostają');

-- ===== potwierdzenie zakupu e-mailem =====
update online_payments set receipt_sent_at = now() where status = 'paid' and receipt_sent_at is null;
update online_payments set checked_at = now() where status = 'started';
truncate net.calls;
update vouchers set status = 'cancelled', cancelled_at = now() where buyer_id = :'B' and status = 'pending' and id <> :'v13';
select t_order(:'B', 130) as vm \gset
select t_pay(:'B', 'voucher', :'vm', 'EXTM1') as pm \gset
select pg_temp.check(payment_receipts_due() = '[]'::jsonb and payments_tick() = 'idle', 'nieopłacone zamówienie: nie ma czego potwierdzać');
select payment_settle(:'pm', '{"state": "paid", "grosze": 13000, "currency": "PLN", "with": "blik"}');
select pg_temp.check(payments_tick() = 'sent', 'po zapłacie baza prosi funkcję o wysłanie potwierdzenia');
select pg_temp.check((select count(*) = 1 and min(url) like '%/payments/tick' from net.calls), 'jedna prośba, na ten sam adres');
set role service_role;
select payment_receipts_due() as rd \gset
select pg_temp.check(payment_receipts_due() = '[]'::jsonb, 'drugie wywołanie nie dostaje tego samego potwierdzenia');
reset role;
select pg_temp.check(jsonb_array_length(:'rd'::jsonb) = 1 and :'rd'::jsonb->0->>'id' = :'pm' and :'rd'::jsonb->0->>'email' = 'ola@example.com' and :'rd'::jsonb->0->>'kind' = 'voucher'
  and (:'rd'::jsonb->0->>'amount')::numeric = 130 and (:'rd'::jsonb->0->>'number')::int = (select number from vouchers where id = :'vm')
  and :'rd'::jsonb->0->>'validUntil' = (select valid_until::text from vouchers where id = :'vm') and :'rd'::jsonb->0->>'terms' = '2026-12-23'
  and not :'rd'::jsonb->0 ? 'code' and (:'rd'::jsonb->0->>'sandbox')::boolean is false, 'dane do potwierdzenia: adres, numer, cena, ważność, wersja regulaminu, bez kodu bonu');
select payment_receipt_result(:'pm', false, 'Serwer poczty nie odpowiada.');
select pg_temp.check((select receipt_tries = 1 and receipt_error = 'Serwer poczty nie odpowiada.' and receipt_next_at between now() + interval '4 minutes' and now() + interval '6 minutes'
  from online_payments where id = :'pm') and payment_receipts_due() = '[]'::jsonb, 'nieudana wysyłka: ponowienie za 5 minut');
update online_payments set receipt_next_at = now() - interval '1 second' where id = :'pm';
select pg_temp.check(jsonb_array_length(payment_receipts_due()) = 1, 'po 5 minutach próbujemy znowu');
select payment_receipt_result(:'pm', true);
select pg_temp.check((select receipt_sent_at is not null and receipt_error is null from online_payments where id = :'pm') and payment_receipts_due() = '[]'::jsonb and payments_tick() = 'idle', 'wysłane potwierdzenie nie idzie drugi raz');
select payment_receipt_result(:'pm', false, 'spóźniona odpowiedź');
select pg_temp.check((select receipt_error is null from online_payments where id = :'pm'), 'spóźniony błąd nie cofa wysłanego');
select set_config('test.uid', :'OWNER', false);
select pg_temp.check((select x ? 'receiptAt' and x->>'termsVersion' = '2026-12-23' and x ? 'termsAt' from jsonb_array_elements(admin_payments()->'recent') x where x->>'id' = :'pm'), 'Panel pokazuje, kiedy poszło potwierdzenie i na co klient się zgodził');
select admin_resend_receipt(:'pm');
select pg_temp.check(jsonb_array_length(payment_receipts_due()) = 1, 'właściciel wysyła jeszcze raz');
-- pięć nieudanych prób: koniec i wiadomość do właściciela
update online_payments set receipt_tries = 5 where id = :'pm';
select payment_receipt_result(:'pm', false, 'Zły adres.');
select pg_temp.check((select receipt_next_at is null and receipt_sent_at is null from online_payments where id = :'pm') and payment_receipts_due() = '[]'::jsonb
  and (select count(*) from push_messages where user_id = :'OWNER' and dedupe_key like 'payrc:' || :'pm' || '%') = 1, 'po piątej próbie właściciel dowiaduje się, że ma wysłać sam');
-- funkcja padła w trakcie piątej próby i nie odpowiedziała
select admin_resend_receipt(:'pm');
update online_payments set receipt_tries = 5, receipt_next_at = now() - interval '1 minute' where id = :'pm';
select payments_tick();
select pg_temp.check((select receipt_next_at is null from online_payments where id = :'pm') and (select count(*) from push_messages where user_id = :'OWNER' and dedupe_key like 'payrc:' || :'pm' || '%') = 2, 'brak odpowiedzi przy ostatniej próbie też kończy się wiadomością');
-- klient bez adresu: od razu właściciel
select admin_resend_receipt(:'pm');
update profiles set email = null where id = :'B';
select payment_receipts_due() as rd2 \gset
select pg_temp.check(:'rd2'::jsonb->0->'email' = 'null'::jsonb, 'brak adresu widać w danych');
select payment_receipt_result(:'pm', false, 'Klient nie ma adresu e-mail.', true);
select pg_temp.check((select receipt_next_at is null and receipt_tries = 1 from online_payments where id = :'pm') and (select count(*) from push_messages where user_id = :'OWNER' and dedupe_key like 'payrc:' || :'pm' || '%') = 3, 'bez adresu nie próbujemy dalej');
update profiles set email = 'ola@example.com' where id = :'B';
-- zwrot albo anulowany bon: potwierdzenie zakupu już nie ma sensu
select admin_resend_receipt(:'pm');
select admin_cancel_voucher(:'vm', 'Zwrot');
select pg_temp.check(payment_receipts_due() = '[]'::jsonb, 'za anulowany bon nie wysyłamy potwierdzenia zakupu');
select pg_temp.expect_error(format('select admin_resend_receipt(%L)', :'pm'), 'nie jest już ważn', 'i właściciel go nie wyśle');
select pg_temp.expect_error('select admin_resend_receipt(gen_random_uuid())', 'Nie ma takiej', 'nieznana wpłata');
-- karnet
update passes set status = 'cancelled', cancelled_at = now() where client_id = :'A' and status = 'pending';
select set_config('test.uid', :'A', false);
select order_pass(jsonb_build_object('offerId', :'po', 'payChoice', 'online'))->>'id' as km \gset
select t_pay(:'A', 'pass', :'km', 'EXTM2') as pkm \gset
select payment_settle(:'pkm', jsonb_build_object('state', 'paid', 'grosze', (select round(price * 100)::int from passes where id = :'km'), 'currency', 'PLN', 'with', 'card'));
select payment_receipts_due() as rd3 \gset
select pg_temp.check((:'rd3'::jsonb->0->>'entries')::int = (select entries_total from passes where id = :'km') and :'rd3'::jsonb->0->>'kind' = 'pass' and :'rd3'::jsonb->0->>'title' = (select title from passes where id = :'km'), 'potwierdzenie karnetu ma liczbę wejść');
select payment_receipt_result(:'pkm', true);
-- bon „masaż + sauna”: potwierdzenie mówi o obu częściach i o czasie masażu
insert into voucher_offers (location_id, kind, title, price, service_id, variant_id, people, evening)
  select current_location(), 'service', 'Relaks dla dwojga', 420, sv.service_id, sv.id, 2, true from service_variants sv where sv.active and sv.duration_minutes is not null order by sv.id limit 1
  returning id as vo_eve, variant_id as sv_eve \gset
select order_voucher(jsonb_build_object('offerId', :'vo_eve', 'payChoice', 'online'))->>'id' as ve \gset
select t_pay(:'A', 'voucher', :'ve', 'EXTM3') as pve \gset
select payment_settle(:'pve', '{"state": "paid", "grosze": 42000, "currency": "PLN", "with": "blik"}');
select payment_receipts_due() as rd4 \gset
select pg_temp.check(:'rd4'::jsonb->0->>'id' = :'pve' and (:'rd4'::jsonb->0->>'evening')::boolean and (:'rd4'::jsonb->0->>'people')::int = 2
  and (:'rd4'::jsonb->0->>'minutes')::int = (select duration_minutes from service_variants where id = :'sv_eve'), 'potwierdzenie bonu z sauną: sauna, liczba osób i minuty');
select payment_receipt_result(:'pve', true);
-- „zapłacę jednak na miejscu”
update vouchers set status = 'cancelled', cancelled_at = now(), created_at = now() - interval '2 days' where buyer_id = :'A' and status = 'pending'; -- miejsce na nowe zamówienia
select t_order(:'A', 90) as v14 \gset
select t_order(:'A', 95) as v15 \gset
select t_pay(:'A', 'voucher', :'v15', 'EXT15') as p15 \gset
select payment_settle(:'p15', '{"state": "open", "opStatus": "PENDING"}');
select order_pass(jsonb_build_object('offerId', :'po', 'payChoice', 'online'))->>'id' as k4 \gset
select admin_voucher_overview()->>'pending' as before_v, admin_pass_overview()->>'pending' as before_k \gset
\c - tester
\ir _helpers.sql
set role anon;
select pg_temp.expect_error($q$select order_pay_onsite('{}')$q$, 'permission denied', 'niezalogowany nie zmieni sposobu zapłaty');
reset role;
set role authenticated;
set test.uid = :'B';
select pg_temp.expect_error(format('select order_pay_onsite(%L)', jsonb_build_object('kind', 'voucher', 'id', :'v14')), 'Nie ma takiego zamówienia', 'cudzego zamówienia się nie zmieni');
set test.uid = :'A';
select pg_temp.expect_error(format('select order_pay_onsite(%L)', jsonb_build_object('kind', 'voucher', 'id', :'v15')), 'w toku', 'gdy bank już pracuje, sposobu się nie zmienia');
select order_pay_onsite(jsonb_build_object('kind', 'voucher', 'id', :'v14'));
select order_pay_onsite(jsonb_build_object('kind', 'voucher', 'id', :'v14')); -- drugie dotknięcie nic nie psuje
select order_pay_onsite(jsonb_build_object('kind', 'pass', 'id', :'k4'));
select pg_temp.expect_error(format('select order_pay_onsite(%L)', jsonb_build_object('kind', 'pass', 'id', :'k3')), 'nie czeka już', 'anulowanego zamówienia się nie zmieni');
\c - postgres
\ir _helpers.sql
select pg_temp.check((select pay_choice from vouchers where id = :'v14') = 'onsite' and (select pay_choice from passes where id = :'k4') = 'onsite', 'zamówienie czeka na zapłatę na miejscu');
select pg_temp.check((select count(*) from push_messages where user_id = :'OWNER' and title = 'Nowe zamówienie bonu 🎁' and body like '%90 zł%płatność na miejscu%') = 1, 'właściciel dowiaduje się raz');
select set_config('test.uid', :'OWNER', false);
select pg_temp.check((admin_voucher_overview()->>'pending')::int = :before_v + 1 and (admin_pass_overview()->>'pending')::int = :before_k + 1, 'i widzi je w „do opłacenia”');
update vouchers set created_at = now() - interval '30 days' where id = :'v14';
select payments_tick();
select pg_temp.check((select status from vouchers where id = :'v14') = 'pending', 'takie zamówienie już samo nie znika');
-- limit prób
do $$ begin for i in 1..30 loop
  begin perform t_start('00000000-0000-0000-0000-00000000c002', 'voucher', (select id from vouchers where status = 'pending' and buyer_id = '00000000-0000-0000-0000-00000000c002' limit 1));
  exception when others then exit; end; end loop; end $$;
select pg_temp.expect_error(format('select t_start(%L, %L, %L)', :'B', 'voucher', :'v13'), 'Za dużo prób', 'najwyżej 20 prób na godzinę');
select payment_failed(id, 'x') from online_payments where status = 'new';
select pg_temp.check(not exists (select 1 from online_payments where status = 'new') and (select status from online_payments where id = :'p1') = 'paid', 'nieudane otwarcie zapisane, opłacone nietknięte');

-- ===== Przelewy24 (0091) =====
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('00000000-0000-0000-0000-00000000c003', 'iza@example.com', now(), '{"full_name": "Iza Maj"}');
\set C '00000000-0000-0000-0000-00000000c003'
create function public.t_p24(p_item uuid) returns jsonb language sql as $$
  select start_online_payment(jsonb_build_object('kind', 'voucher', 'id', p_item, 'provider', 'p24', 'method', 'blik', 'terms', '2026-12-24')) $$;
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.expect_error($q$select admin_save_payment_settings('{"p24": "tak"}')$q$, 'wyłączone, próba albo włączone', 'Przelewy24: zły tryb');
select admin_save_payment_settings('{"payu": "on"}');
select pg_temp.check(admin_save_payment_settings('{"p24": "test"}') @> '{"payu": "on", "p24": "test"}', 'Przelewy24 włącza się osobno, PayU zostaje jak było');
select pg_temp.check(app_voucher_shop()->'settings'->'payOnline' = '["payu", "p24"]'::jsonb, 'próba Przelewy24: właściciel widzi obu operatorów');
set test.uid = :'C';
select pg_temp.check(app_voucher_shop()->'settings'->'payOnline' = '["payu"]'::jsonb, 'próba Przelewy24: klient widzi samo PayU');
select order_voucher('{"amount": 110, "payChoice": "online"}')->>'id' as z1 \gset
select order_voucher('{"amount": 120, "payChoice": "online"}')->>'id' as z2 \gset
select pg_temp.expect_error(format('select t_p24(%L)', :'z1'), 'chwilowo niedostępna', 'próba Przelewy24: klient nim nie zapłaci');
set test.uid = :'OWNER';
select admin_save_payment_settings('{"payu": "off", "p24": "on"}');
set test.uid = :'C';
select pg_temp.check(app_voucher_shop()->'settings'->'payOnline' = '["p24"]'::jsonb and app_pass_shop()->'settings'->'payOnline' = '["p24"]'::jsonb, 'same Przelewy24: klient widzi tylko je');
select pg_temp.expect_error(format('select start_online_payment(%L)', jsonb_build_object('kind', 'voucher', 'id', :'z1', 'provider', 'payu', 'terms', '2026-12-24')), 'chwilowo niedostępna', 'wyłączone PayU nie przyjmie płatności');
select t_p24(:'z1') as a1 \gset
select :'a1'::jsonb->>'id' as q1 \gset
reset role; reset test.uid;
select pg_temp.check(:'a1'::jsonb->>'provider' = 'p24' and (:'a1'::jsonb->>'startedAt')::timestamptz > now() - interval '1 minute' and not payment_public_json(o) ? 'startedAt', 'funkcja serwerowa zna czas rozpoczęcia, telefon nie')
  from online_payments o where o.id = :'q1';
select payment_started(:'q1', :'q1', 'https://operator.example/q1', false);
update online_payments set started_at = now() - interval '10 minutes', created_at = now() - interval '11 minutes' where id = :'q1';
-- druga próba, gdy pierwszej nie da się zamknąć: klient mógłby zapłacić obie
set role authenticated; set test.uid = :'C';
select t_p24(:'z1') as a2 \gset
select :'a2'::jsonb->>'id' as q2 \gset
reset role; reset test.uid;
select pg_temp.check(:'a2'::jsonb->'close'->0->>'id' = :'q1' and (:'a2'::jsonb->'close'->0->>'startedAt')::timestamptz between now() - interval '610 seconds' and now() - interval '590 seconds', 'poprzednia próba idzie do sprawdzenia z czasem rozpoczęcia');
select payment_started(:'q2', :'q2', 'https://operator.example/q2', false);
select pg_temp.check(payment_find(jsonb_build_object('provider', 'p24', 'externalId', :'q2'))->>'id' = :'q2', 'wpłata znaleziona po numerze Przelewy24');
select payment_settle(:'q1', '{"state": "paid", "grosze": 11000, "currency": "PLN", "with": "blik", "opStatus": "PAID", "opMethod": "154"}');
select payment_settle(:'q2', '{"state": "paid", "grosze": 11000, "currency": "PLN", "with": "card", "opStatus": "PAID", "opMethod": "218"}');
select pg_temp.check((select status = 'active' and paid_with = 'blik' from vouchers where id = :'z1') and (select problem is null from online_payments where id = :'q1')
  and (select problem = 'double' from online_payments where id = :'q2'), 'obie próby opłacone: bon działa, druga wpłata czeka na zwrot');
-- pieniądze po czasie: próba już zakończona, zamówienie dalej czeka
set role authenticated; set test.uid = :'C';
select t_p24(:'z2')->>'id' as q3 \gset
reset role; reset test.uid;
select payment_started(:'q3', :'q3', 'https://operator.example/q3', false);
select payment_settle(:'q3', '{"state": "cancelled", "opStatus": "EXPIRED"}');
select pg_temp.check((select status from online_payments where id = :'q3') = 'cancelled' and (select status from vouchers where id = :'z2') = 'pending', 'próba bez wpłaty zakończona, zamówienie czeka');
-- operator milknie po naszym potwierdzeniu, więc o zakończoną próbę pytamy jeszcze trzy dni, ale rzadko
create function public.t_due(p uuid) returns boolean language sql as $$ select payment_is_due(o) from online_payments o where o.id = p $$;
select pg_temp.check(not t_due(:'q3'), 'zakończona próba: nie pytamy od razu');
update online_payments set checked_at = now() - interval '121 minutes' where id = :'q3';
select pg_temp.check(t_due(:'q3'), 'zakończona próba: po dwóch godzinach pytamy jeszcze raz');
select pg_temp.check((select x->>'status' = 'cancelled' and x->>'close' = 'false' from jsonb_array_elements(payments_due(50)) x where x->>'id' = :'q3'), 'funkcja serwerowa dostaje ją do sprawdzenia');
update online_payments set checked_at = now() - interval '1 day', created_at = now() - interval '73 hours' where id = :'q3';
select pg_temp.check(not t_due(:'q3'), 'po trzech dniach już nie pytamy');
update online_payments set created_at = now() - interval '3 hours', op_status = 'RETURNED' where id = :'q3';
select pg_temp.check(not t_due(:'q3'), 'próba zamknięta przez operatora: nie ma o co pytać');
select payment_settle(:'q3', '{"state": "paid", "grosze": 12000, "currency": "PLN", "with": "transfer", "opStatus": "PAID"}');
select pg_temp.check((select status = 'paid' and problem is null from online_payments where id = :'q3') and (select status from vouchers where id = :'z2') = 'active', 'spóźniona wpłata opłaca bon');
-- zwrot przyjęty, a wynik nie przyszedł (podgląd zwrotów bywa wyłączony): po trzech dniach właściciel może zamknąć sprawę sam
create function public.t_stuck(p uuid) returns text language sql as $$
  select x->>'refundStuck' from jsonb_array_elements(admin_payments()->'review') x where x->>'id' = p::text $$;
set role authenticated; set test.uid = :'OWNER';
select pg_temp.check(t_stuck(:'q2') = 'false', 'wpłata bez zwrotu: nic nie utknęło');
select admin_refund_begin(:'q2', 110);
reset role; reset test.uid;
select payment_refund_result(:'q2', '{"state": "pending"}');
set role authenticated; set test.uid = :'OWNER';
select pg_temp.check(t_stuck(:'q2') = 'false', 'świeży zwrot: czekamy');
select pg_temp.expect_error(format('select admin_resolve_payment(%L)', :'q2'), 'w trakcie', 'świeżego zwrotu nie da się zamknąć ręcznie');
reset role; reset test.uid;
update online_payments set updated_at = now() - interval '73 hours', checked_at = now() - interval '31 minutes' where id = :'q2';
select pg_temp.check(t_due(:'q2'), 'o zwrot w trakcie dalej pytamy');
set role authenticated; set test.uid = :'OWNER';
select pg_temp.check(t_stuck(:'q2') = 'true', 'zwrot bez wieści od trzech dni: właściciel to widzi');
select admin_resolve_payment(:'q2', 'Sprawdzone w panelu Przelewy24');
select pg_temp.check(t_stuck(:'q2') is null, 'i może go zamknąć');
select pg_temp.expect_error(format('select payment_refund_stuck(o) from online_payments o where o.id = %L', :'q2'), 'permission denied', 'funkcja pomocnicza niedostępna z aplikacji');
reset role; reset test.uid;
update online_payments set checked_at = now() - interval '1 day' where id = :'q2';
select pg_temp.check(not t_due(:'q2'), 'zamkniętego zwrotu już nie sprawdzamy');
select payment_refund_result(:'q2', '{"state": "done", "grosze": 11000}');
select pg_temp.check((select refund_status = 'done' and refund_amount = 110 and resolved_note = 'Sprawdzone w panelu Przelewy24' from online_payments where id = :'q2'), 'spóźniona wiadomość o zwrocie i tak się zapisze');
