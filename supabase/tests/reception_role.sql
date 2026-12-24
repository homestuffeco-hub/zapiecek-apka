-- Testy migracji 0094: rola „Recepcja / Menedżer” (partia 13). Konto z tą rolą przechodzi po KAŻDEJ funkcji dostępnej z aplikacji:
-- otwarte są tylko te z listy, reszta odmawia jak zwykłemu klientowi. Nowa funkcja otwarta przez pomyłkę daje tu FAIL.
-- Potem: przełączniki, ukryte telefony, ceny, własne wizyty, odebranie roli, próba nadania jej sobie, historia zmian. Bez 0094 prawie wszystko pada.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{"full_name": "Paweł Właściciel"}', '{"provider": "google"}'),
  ('00000000-0000-0000-0000-00000000b001', 'Recepcja@Example.com', now(), '{"full_name": "Renata Recepcja"}', '{"provider": "google"}'),
  ('00000000-0000-0000-0000-00000000b002', 'haslo@example.com', now(), '{"full_name": "Hasłowy"}', '{"provider": "email"}'),
  ('00000000-0000-0000-0000-00000000b003', 'zwykla@example.com', now(), '{"full_name": "Zwykła Klientka"}', '{"provider": "google"}'),
  ('00000000-0000-0000-0000-00000000b004', 'fb@example.com', now(), '{"full_name": "Facebookowy"}', '{"provider": "facebook"}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala.tajna@example.com', now(), '{"full_name": "Ala Nowak"}', '{"provider": "email"}'),
  ('00000000-0000-0000-0000-00000000c002', 'bez.imienia@example.com', now(), '{}', '{"provider": "email"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}', '{"provider": "google"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set REC '00000000-0000-0000-0000-00000000b001'
\set HASLO '00000000-0000-0000-0000-00000000b002'
\set ZWYKLA '00000000-0000-0000-0000-00000000b003'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set BEZ '00000000-0000-0000-0000-00000000c002'
\set ANIA '00000000-0000-0000-0000-00000000d001'
update profiles set phone = '+48 600 700 811' where id = :'ALA';
update profiles set phone = '600700822' where id = :'BEZ';
update profiles set phone = '500500500' where id = :'OWNER';
select (now() at time zone 'Europe/Warsaw')::date as today \gset
select (:'today'::date + 3)::text as d3, (:'today'::date + 4)::text as d4, (:'today'::date + 5)::text as d5, (:'today'::date + 9)::text as d9, (:'today'::date + 10)::text as d10,
       md5('zapiecek:t-ania')::uuid as tania, md5('zapiecek:g1')::uuid as g1, md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60,
       md5('zapiecek:e-ceremonia')::uuid as cer, md5('zapiecek:s-sauna-wieczor')::uuid as sauna \gset
select admin_link_therapist_account(:'tania', 'ania@example.com') as x \gset
delete from availability_rules where provider_id = :'tania';
insert into provider_shifts (provider_id, during) select p, tstzrange(pg_temp.at(d, '08:00'), pg_temp.at(d, '21:00'), '[)') from unnest(array[:'d3'::date, :'d4'::date, :'d5'::date]) d, unnest(array[:'tania', md5('zapiecek:t-darek')]::uuid[]) p;
-- odczyt tabel w testach (bez uprawnień aplikacji)
create function public.t_b(p uuid) returns bookings language sql security definer set search_path = public as 'select * from bookings where id = p';
create function public.t_log(p uuid) returns setof change_log language sql security definer set search_path = public as 'select * from change_log where item_id = p order by id';
create function public.t_desk(p uuid) returns desk_staff language sql security definer set search_path = public as 'select * from desk_staff where user_id = p';
create function public.t_code(p uuid) returns text language sql security definer set search_path = public as 'select code from vouchers where id = p';
create function public.t_late(p uuid, p_ago interval) returns void language sql security definer set search_path = public as
  $$ update resource_reservations set during = tstzrange(now() - p_ago, now() - p_ago + interval '1 hour', '[)') where booking_id = p and provider_id is not null $$;
create function public.t_first(p uuid) returns uuid language sql security definer set search_path = public as 'select id from booking_items where booking_id = p limit 1';
create function public.t_price(p uuid) returns numeric language sql security definer set search_path = public as 'select unit_price from booking_items where booking_id = p limit 1';
create function public.t_inq(p uuid) returns venue_inquiries language sql security definer set search_path = public as 'select * from venue_inquiries where id = p';
create function public.t_role(p uuid) returns text language sql security definer set search_path = public as 'select role::text from profiles where id = p';
create function public.t_hide(p text) returns text language sql security definer set search_path = public as 'select desk_hide_text(p)';
create function public.t_ref(p uuid, p_by uuid) returns void language sql security definer set search_path = public as 'update profiles set referred_by = p_by where id = p';
create function public.t_tries(p uuid) returns void language sql security definer set search_path = public as 'delete from voucher_claim_attempts where user_id = p';
create function public.t_over(p_session uuid) returns void language sql security definer set search_path = public as
  $$ update sessions set starts_at = now() - interval '5 hours', ends_at = now() - interval '1 hour' where id = p_session $$;
-- wizyta opłacona w całości bonem na usługę (bez kwoty), jak po pay_booking_with_voucher
create function public.t_paid(p_booking uuid, p_voucher uuid) returns bigint language sql security definer set search_path = public as 'insert into voucher_redemptions (voucher_id, booking_id, amount) values (p_voucher, p_booking, null) returning id';
create function public.t_unpaid(p_id bigint) returns void language sql security definer set search_path = public as 'delete from voucher_redemptions where id = p_id';
create function public.t_signin(p uuid) returns void language sql security definer set search_path = public as 'update auth.users set last_sign_in_at = clock_timestamp() where id = p';

\c - tester
\ir _helpers.sql
-- co odpowiada funkcja, gdy woła ją ta osoba; wszystko, co przy tym zapisze, jest zaraz cofane
create function pg_temp.answer(p_uid text, q text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('test.uid', p_uid, false);
  begin
    execute q into v;
    raise exception using errcode = 'ZZ999', message = coalesce(v, '(pusto)');
  exception when others then
    return sqlstate || ' ' || sqlerrm;
  end;
end $$;
-- wszystkie funkcje, które aplikacja może zawołać: puste argumenty, a w drugim przebiegu dane z identyfikatorem masażystki
create function pg_temp.calls(p_json text) returns table (fn text, q text) language sql as $$
  select p.proname::text, format('select %I(%s)::text', p.proname, coalesce((select string_agg(case when t = 'jsonb'::regtype and p_json is not null then quote_literal(p_json) || '::jsonb' else 'null::' || t::regtype end, ', ' order by n)
    from unnest(p.proargtypes::oid[]) with ordinality a(t, n) where n <= p.pronargs), ''))
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and has_function_privilege('authenticated', p.oid, 'execute')
    and p.prorettype <> 'trigger'::regtype and p.proname !~ '^t_' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') $$;
-- funkcje, które tej osobie odpowiadają inaczej niż zwykłej klientce (odmowa innymi słowami to dalej odmowa)
create function pg_temp.opened(p_uid text, p_client text) returns text language sql as $$
  select string_agg(distinct c.fn, ' ' order by c.fn) from (select * from pg_temp.calls(null) union all select * from pg_temp.calls(format('{"id": "%s"}', md5('zapiecek:t-ania')::uuid))) c
  where pg_temp.answer(p_uid, c.q) is distinct from pg_temp.answer(p_client, c.q) and pg_temp.answer(p_uid, c.q) not like '42501 %' $$;
-- to samo bez trzech funkcji, w których każdy widzi własne imię, e-mail albo portfel
create function pg_temp.opened_desk(p_uid text, p_client text) returns text language sql as $$
  select string_agg(x, ' ' order by x) from unnest(string_to_array(pg_temp.opened(p_uid, p_client), ' ')) x where x not in ('app_forum', 'app_me', 'app_my_wallet') $$;
\set OPEN 'admin_accept_inquiry admin_add_guest admin_add_rental admin_cancel_package_part admin_cancel_rental admin_edit_booking admin_edit_massage admin_edit_rental admin_find_clients admin_find_voucher admin_inquiries admin_mark_pass_paid admin_mark_voucher_paid admin_move_evening_booking admin_pass admin_pass_offers admin_pass_overview admin_passes admin_redeem_voucher admin_rental_messages admin_rental_settings admin_sell_pass admin_sell_voucher admin_session_guests admin_update_inquiry admin_use_pass admin_voucher admin_voucher_offers admin_voucher_overview admin_vouchers app_day_agenda desk_client desk_events therapist_add_visit'
set role authenticated;

-- ===== 1. Zanim ktoś dostanie rolę: nie da się jej wziąć samemu =====
select pg_temp.check(pg_temp.opened(:'REC', :'ZWYKLA') = 'app_forum app_me app_my_wallet', 'kontrola testu: dwie zwykłe klientki różnią się tylko własnymi danymi');
set test.uid = :'REC';
select pg_temp.check(app_me()->'desk' = 'null'::jsonb and app_me()->>'role' = 'client', 'bez roli: app_me mówi „desk: brak”');
select pg_temp.expect_error($q$select admin_invite_desk('recepcja@example.com', '{"reports": true}')$q$, 'Tylko właściciel', 'klientka nie zaprosi sama siebie');
select pg_temp.expect_error(format('select admin_save_desk(jsonb_build_object(''id'', %L, ''phones'', true))', :'REC'), 'Tylko właściciel', 'ani nie włączy sobie przełącznika');
select pg_temp.expect_error(format('insert into desk_staff (user_id) values (%L)', :'REC'), 'permission denied', 'ani nie wpisze się do tabeli');
select pg_temp.expect_error($q$insert into desk_invites (email) values ('recepcja@example.com')$q$, 'permission denied', 'ani do zaproszeń');
select pg_temp.expect_error($q$select * from change_log$q$, 'permission denied', 'historia zmian niedostępna z aplikacji');
select pg_temp.expect_error($q$select desk_promote(auth.uid())$q$, 'permission denied', 'funkcja nadająca rolę jest wewnętrzna');
select pg_temp.expect_error($q$select admin_desk()$q$, 'Tylko właściciel', 'lista osób tylko dla właściciela');
select pg_temp.expect_error($q$select desk_client(auth.uid())$q$, 'Tylko właściciel', 'karta klienta niedostępna bez roli');

-- ===== 2. Właściciel nadaje rolę =====
set test.uid = :'OWNER';
select pg_temp.expect_error($q$select admin_invite_desk('bez-malpy')$q$, 'Sprawdź adres e-mail', 'zły adres');
select pg_temp.expect_error($q$select admin_invite_desk('wlasciciel@example.com')$q$, 'jest właścicielem', 'właściciel nie dostaje tej roli');
select pg_temp.expect_error($q$select admin_invite_desk('nowa@example.com', '{"phones": "tak"}')$q$, 'Nieprawidłowe dane', 'przełącznik musi być tak/nie');
select pg_temp.check(admin_invite_desk(' RECEPCJA@example.com ') = 'added', 'konto Google: rola od razu');
select pg_temp.check((t_desk(:'REC')).phones = false and (t_desk(:'REC')).undo = false and (t_desk(:'REC')).reports = false, 'przełączniki na początku wyłączone');
select pg_temp.check(t_role(:'REC') = 'client', 'w profilu zostaje „client”: stara aplikacja widzi zwykłą klientkę');
select pg_temp.expect_error($q$select admin_invite_desk('recepcja@example.com')$q$, 'ma już tę rolę', 'drugi raz tej samej osoby się nie zaprasza');
select pg_temp.check(admin_invite_desk('haslo@example.com') = 'invited' and admin_invite_desk('fb@example.com') = 'invited' and admin_invite_desk('nowa@example.com', '{"undo": true}') = 'invited', 'inne konta: zaproszenie czeka');
select pg_temp.check((select string_agg(x->>'email' || ':' || (x->>'state'), ' ' order by x->>'email') = 'fb@example.com:blocked haslo@example.com:blocked nowa@example.com:waiting'
  from jsonb_array_elements(admin_desk()->'invites') x), 'hasło i Facebook: zablokowane, nowy adres: czeka');
select pg_temp.check((select count(*) = 1 and bool_and(x->>'name' = 'Renata Recepcja' and x->'phones' = 'false'::jsonb) from jsonb_array_elements(admin_desk()->'people') x), 'na liście jedna osoba z przełącznikami');
select t_signin(:'HASLO');
select pg_temp.check((t_desk(:'HASLO')).user_id is null, 'konto z hasłem nie dostaje roli także po zalogowaniu');
select pg_temp.expect_error($q$select admin_save_desk('{"id": "00000000-0000-0000-0000-00000000b001", "role": "admin"}')$q$, 'Nieznane pole', 'nieznane pole odrzucone');
select pg_temp.check((select (x->>'undo')::boolean and not (x->>'phones')::boolean from jsonb_array_elements(admin_save_desk('{"email": "nowa@example.com", "phones": false}')->'invites') x where x->>'email' = 'nowa@example.com'),
  'brak klucza = bez zmian (zaproszenie)');
select pg_temp.check(jsonb_array_length(admin_cancel_desk_invite('fb@example.com')->'invites') = 2, 'zaproszenie można cofnąć');

-- ===== 3. KAŻDA funkcja z aplikacji: otwarte tylko te z listy =====
select pg_temp.check((select count(*) > 250 from pg_temp.calls(null)), 'przegląd obejmuje wszystkie funkcje aplikacji');
select pg_temp.check(pg_temp.opened_desk(:'REC', :'ZWYKLA') = :'OPEN', 'przełączniki wyłączone: otwarte dokładnie funkcje z listy');
select coalesce('     różnica: ' || nullif(concat_ws(' ', (select string_agg('+' || x, ' ') from (select unnest(string_to_array(pg_temp.opened_desk(:'REC', :'ZWYKLA'), ' ')) except select unnest(string_to_array(:'OPEN', ' '))) a(x)),
  (select string_agg('-' || x, ' ') from (select unnest(string_to_array(:'OPEN', ' ')) except select unnest(string_to_array(pg_temp.opened_desk(:'REC', :'ZWYKLA'), ' '))) a(x))), ''), '     różnica: brak');
select pg_temp.check((select bool_and(pg_temp.answer(:'REC', c.q) like '42501 Tylko właściciel może to zmienić%') from pg_temp.calls(null) c
  where c.fn ~ '^admin_' and c.fn <> all (string_to_array(:'OPEN', ' ')) and c.fn not in ('admin_settle_booking', 'admin_unsettle_booking', 'admin_save_home_layout', 'admin_undo_voucher_redemption', 'admin_undo_pass_use', 'admin_report')),
  'każda zamknięta funkcja Panelu odmawia tymi samymi słowami co dziś');
select pg_temp.check((select bool_and(pg_temp.answer(:'REC', format('select %s', q)) = '42501 Właściciel nie włączył Ci tego uprawnienia.') from unnest(array[
  'admin_undo_voucher_redemption(1)', 'admin_undo_pass_use(1)', 'admin_report(current_date, current_date)']) q), 'bez przełączników: cofanie i raporty zamknięte');
set test.uid = :'REC';
select pg_temp.check((app_forum()->>'owner')::boolean is not true, 'na forum recepcja nie jest właścicielem');
set test.uid = :'OWNER';
select admin_save_desk(jsonb_build_object('id', :'REC', 'phones', true, 'undo', true, 'reports', true)) as x \gset
select pg_temp.check((select string_agg(x, ' ' order by x) = 'admin_report admin_undo_pass_use admin_undo_voucher_redemption' from (select unnest(string_to_array(pg_temp.opened_desk(:'REC', :'ZWYKLA'), ' ')) except select unnest(string_to_array(:'OPEN', ' '))) a(x)),
  'wszystkie przełączniki włączone: dochodzą tylko trzy funkcje');
set test.uid = :'OWNER';
select admin_save_desk(jsonb_build_object('id', :'REC', 'phones', false, 'undo', false, 'reports', false)) as x \gset
-- każda funkcja z „desk” w treści jest na liście (druga kontrola: po kodzie, nie po odpowiedzi)
select pg_temp.check((select string_agg(p.proname, ' ' order by p.proname) = 'admin_accept_inquiry admin_add_guest admin_add_rental admin_cancel_package_part admin_cancel_rental admin_edit_booking admin_edit_massage admin_edit_rental admin_find_clients admin_find_voucher admin_inquiries admin_mark_pass_paid admin_mark_voucher_paid admin_move_evening_booking admin_pass admin_pass_offers admin_pass_overview admin_passes admin_redeem_voucher admin_rental_messages admin_rental_settings admin_report admin_sell_pass admin_sell_voucher admin_session_guests admin_settle_booking admin_undo_pass_use admin_undo_voucher_redemption admin_unsettle_booking admin_update_inquiry admin_use_pass admin_voucher admin_voucher_offers admin_voucher_overview admin_vouchers app_day_agenda booking_package_info booking_remarks cancel_booking claim_voucher desk_client desk_events set_staff_note visit_cancel_until'
  from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute') and p.prosrc ~ '(assert_desk|desk_can|desk_over_booking)\('), 'dostęp dla recepcji ma w kodzie tylko lista funkcji');
select pg_temp.check((select bool_and(not has_function_privilege('anon', p.oid, 'execute')) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
  ('admin_desk', 'admin_invite_desk', 'admin_save_desk', 'admin_revoke_desk', 'admin_cancel_desk_invite', 'admin_change_log', 'desk_client', 'desk_events')), 'nowe funkcje niedostępne bez logowania');
select pg_temp.check((select count(*) = 0 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '^(desk_|assert_desk|change_)' and p.proname not in ('desk_client', 'desk_events')
  and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 'funkcje pomocnicze niedostępne z aplikacji');

-- ===== 4. Tabele: recepcja widzi w nich tyle co zwykła klientka =====
create function pg_temp.rows_of(p_uid text) returns text language plpgsql as $$
declare r record; n text; v text := '';
begin
  perform set_config('test.uid', p_uid, false);
  for r in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm') order by 1 loop
    begin execute format('select count(*) from public.%I', r.relname) into n; exception when others then n := 'x'; end;
    v := v || r.relname || '=' || n || ' ';
  end loop;
  return v;
end $$;

-- ===== 5. Dane: dwie wizyty, wydarzenie, bon, karnet, wynajem; w każdym telefon i e-mail =====
set test.uid = :'ALA';
select book_appointment(:'relaks', :'g1', :'tania', pg_temp.at(:'d3'::date, '10:00'), '{}', null, :'v60') as b1 \gset
select set_my_booking_note(:'b1', 'Proszę dzwonić: 600-700-811 albo ala.tajna@example.com, będę 24.12.2026') as x \gset
select submit_private_sauna(jsonb_build_object('packages', jsonb_build_array('wet'), 'people', 4, 'date', :'d9', 'time', '16:00', 'name', 'Ala Nowak', 'phone', '600700811', 'message', 'Mój drugi numer (600) 700.811')) as x \gset
select order_voucher('{"amount": 200}')->>'id' as vala \gset
set test.uid = :'OWNER';
select therapist_add_visit(jsonb_build_object('id', :'tania', 'start', pg_temp.at(:'d3'::date, '13:00'), 'serviceId', :'relaks', 'variantId', :'v60', 'name', 'Gość z telefonu', 'phone', '600 700 833', 'note', 'mama: 600 700 844')) as b2 \gset
select admin_save_event(jsonb_build_object('typeId', :'cer', 'title', 'Noc saunowa', 'description', 'Opis', 'start', pg_temp.at(:'d4'::date, '18:00'), 'end', pg_temp.at(:'d4'::date, '23:00'), 'capacity', 10, 'price', 80)) as x \gset
select id as ev from (select (x->>'id')::uuid as id from jsonb_array_elements(app_events(true)->'events') x where x->>'title' = 'Noc saunowa') q \gset
select admin_add_guest(:'ev', null, 2, 'Gość Eventu', '600700855') as g1b \gset
set test.uid = :'BEZ';
select book_session(:'ev', 1) as g2b \gset
set test.uid = :'OWNER';
select admin_save_pass_offer(jsonb_build_object('title', 'Relaks 5', 'serviceId', :'relaks', 'variantId', :'v60', 'entries', 5, 'price', 700, 'validMonths', 6)) as po \gset
select admin_sell_pass(jsonb_build_object('offerId', :'po', 'clientId', :'BEZ', 'paidWith', 'cash', 'note', 'Sekret właściciela 1'))->>'id' as pbez \gset
select admin_sell_pass(jsonb_build_object('offerId', :'po', 'holderName', 'Celina', 'holderPhone', '600700866', 'paidWith', 'cash'))->>'id' as pcel \gset
select admin_sell_voucher(jsonb_build_object('kind', 'amount', 'value', 300, 'paidWith', 'cash', 'buyerName', 'Dorota', 'buyerPhone', '+48600700877', 'recipientName', 'Dla 600700888', 'note', 'Sekret właściciela 2'))->>'id' as vown \gset
select t_code(:'vown') as cown \gset
select admin_inquiries()->0->>'id' as inq \gset
select admin_update_inquiry(:'inq', '{"ownerNote": "Sekret właściciela 3"}') as x \gset

set test.uid = :'REC';
select pg_temp.check(pg_temp.rows_of(:'REC') = pg_temp.rows_of(:'ZWYKLA'), 'RLS: w każdej tabeli tyle samo wierszy co zwykła klientka');
set test.uid = :'REC';
select pg_temp.check(app_me()->>'role' = 'client' and app_me()->'desk' = '{"phones": false, "undo": false, "reports": false}'::jsonb, 'app_me: rola „client” i nowy klucz desk');

-- ===== 6. Telefony i e-maile ukrywa baza =====
create function pg_temp.reads() returns table (fn text, body text) language sql as $$
  select 'app_day_agenda', app_day_agenda(current_setting('t.d3')::date)::text
  union all select 'app_day_agenda (wydarzenie)', app_day_agenda(current_setting('t.d4')::date)::text
  union all select 'app_day_agenda (wynajem)', app_day_agenda(current_setting('t.d10')::date)::text
  union all select 'admin_session_guests', admin_session_guests(current_setting('t.ev')::uuid)::text
  union all select 'admin_find_clients', admin_find_clients('Ala')::text
  union all select 'admin_find_clients (bez imienia)', admin_find_clients('nowak')::text
  union all select 'desk_client', desk_client(current_setting('t.ala')::uuid)::text
  union all select 'desk_client (bez imienia)', desk_client(current_setting('t.bez')::uuid)::text
  union all select 'desk_events', desk_events()::text
  union all select 'admin_vouchers', admin_vouchers()::text
  union all select 'admin_voucher', admin_voucher(current_setting('t.vown')::uuid)::text
  union all select 'admin_find_voucher', admin_find_voucher(current_setting('t.cown'))::text
  union all select 'admin_passes', admin_passes('all')::text
  union all select 'admin_pass', admin_pass(current_setting('t.pcel')::uuid)::text
  union all select 'admin_pass (bez imienia)', admin_pass(current_setting('t.pbez')::uuid)::text
  union all select 'admin_voucher_offers', admin_voucher_offers()::text
  union all select 'admin_voucher_overview', admin_voucher_overview()::text
  union all select 'admin_pass_overview', admin_pass_overview()::text
  union all select 'admin_pass_offers', admin_pass_offers()::text
  union all select 'admin_inquiries', admin_inquiries()::text
  union all select 'admin_rental_settings', admin_rental_settings()::text
  union all select 'admin_rental_messages', admin_rental_messages()::text $$;
-- telefony testowe zaczynają się od 600 700 8xx, w dowolnym zapisie
create function pg_temp.leaks(p text) returns boolean language sql as
  $$ select regexp_replace(p, '[\s().,/+_-]', '', 'g') ~ '6007008\d\d' or p ~* '(ala\.tajna|bez\.imienia)' $$;
select concat(set_config('t.d3', :'d3', false), set_config('t.d4', :'d4', false), set_config('t.d10', :'d10', false), set_config('t.ev', :'ev', false), set_config('t.ala', :'ALA', false), set_config('t.bez', :'BEZ', false),
       set_config('t.vown', :'vown', false), set_config('t.cown', :'cown', false), set_config('t.pcel', :'pcel', false), set_config('t.pbez', :'pbez', false)) as x \gset
set test.uid = :'OWNER';
select admin_add_rental(jsonb_build_object('start', pg_temp.at(:'d10'::date, '16:00'), 'end', pg_temp.at(:'d10'::date, '19:00'), 'name', 'Ola Wynajem', 'phone', '600 700 899', 'people', 4, 'packages', jsonb_build_array('wet'))) as rown \gset
select pg_temp.check((select count(*) >= 12 from pg_temp.reads() where pg_temp.leaks(body)), 'kontrola testu: właściciel te telefony i e-maile widzi');
set test.uid = :'REC';
select pg_temp.check((select bool_and(body is not null and body <> '[]') from pg_temp.reads() where fn not like '%offers'), 'recepcja dostaje dane z każdej funkcji do czytania');
select pg_temp.check(not exists (select 1 from pg_temp.reads() where pg_temp.leaks(body)), 'bez przełącznika: żadna funkcja nie oddaje telefonu ani e-maila');
select '     wyciek: ' || string_agg(fn, ', ') from pg_temp.reads() where pg_temp.leaks(body) having count(*) > 0;
select pg_temp.check(not exists (select 1 from pg_temp.reads() where body like '%Sekret właściciela%'), 'notatki właściciela (bon, karnet, wynajem) ukryte');
select pg_temp.check((select x->>'note' like '%(telefon ukryty)%' and x->>'note' like '%(e-mail ukryty)%' and x->>'note' like '%24.12.2026%' and x->>'client' = 'Ala Nowak' and x->'phone' = 'null'::jsonb
  from jsonb_array_elements(app_day_agenda(:'d3')->'massages') x where x->>'bookingId' = :'b1'), 'uwagi klientki: numer zasłonięty, data i imię zostają');
select pg_temp.check(admin_find_clients('600700811') = '[]'::jsonb and admin_find_clients('ala.tajna') = '[]'::jsonb and admin_vouchers('all', '600700877') = '[]'::jsonb and admin_vouchers('all', 'ala.tajna') = '[]'::jsonb
  and admin_passes('all', '600700866') = '[]'::jsonb and admin_passes('all', 'bez.imienia') = '[]'::jsonb, 'szukanie po numerze i e-mailu też nic nie zdradza');
select pg_temp.check(jsonb_array_length(admin_find_clients('nowak')) = 1 and jsonb_array_length(admin_vouchers('all', 'Dorota')) = 1 and jsonb_array_length(admin_passes('all', 'Celina')) = 1, 'szukanie po imieniu działa');
select pg_temp.check(admin_find_clients('Paweł') = '[]'::jsonb, 'właściciela nie ma w wyszukiwarce klientów');
select pg_temp.expect_error(format('select desk_client(%L)', :'OWNER'), 'Nie ma takiego klienta', 'karta właściciela zamknięta');
select pg_temp.check(not (desk_client(:'ALA') ?| array['note', 'labels', 'birthDate', 'spent', 'blocked', 'noShows']) and jsonb_array_length(desk_client(:'ALA')->'visits') = 1
  and jsonb_array_length(desk_client(:'ALA')->'vouchers') = 1 and jsonb_array_length(desk_client(:'BEZ')->'passes') = 1, 'karta klienta: wizyty, bony i karnety, bez notatek i wydatków');
-- zapis z zasłoniętym tekstem nie psuje prawdziwego
select x->>'note' as hidden from jsonb_array_elements(app_day_agenda(:'d3')->'massages') x where x->>'bookingId' = :'b2' \gset
select admin_edit_booking(:'b2', jsonb_build_object('forName', 'Gość Poprawiony', 'note', :'hidden')) as x \gset
select pg_temp.check((t_b(:'b2')).notes = 'mama: 600 700 844' and (t_b(:'b2')).booked_for_name = 'Gość Poprawiony', 'odesłana zasłonięta notatka zostawia prawdziwą');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b2', jsonb_build_object('note', :'hidden' || ' oraz tata')), 'ukryty telefon', 'dopisek do zasłoniętej notatki: jasny komunikat, nic nie ginie');
select pg_temp.expect_error(format('select admin_edit_booking(%L, ''{"note": "nowa notatka"}'')', :'b2'), 'ukryty telefon', 'inny tekst nie skasuje zasłoniętego numeru (0096)');
select pg_temp.check((t_b(:'b2')).notes = 'mama: 600 700 844', 'numer dalej jest w notatce');
set test.uid = :'OWNER';
select admin_save_desk(jsonb_build_object('id', :'REC', 'phones', true)) as x \gset
set test.uid = :'REC';
select pg_temp.check((select x->>'phone' = '+48 600 700 811' and x->>'note' like '%600-700-811%' from jsonb_array_elements(app_day_agenda(:'d3')->'massages') x where x->>'bookingId' = :'b1')
  and jsonb_array_length(admin_find_clients('600700811')) = 1, 'z przełącznikiem: telefon widać i można po nim szukać');
select pg_temp.check(not exists (select 1 from pg_temp.reads() where body like '%Sekret właściciela%'), 'notatki właściciela dalej ukryte');
set test.uid = :'OWNER';
select admin_save_desk(jsonb_build_object('id', :'REC', 'phones', false)) as x \gset
set test.uid = :'REC';
select pg_temp.check((select x->'phone' = 'null'::jsonb from jsonb_array_elements(app_day_agenda(:'d3')->'massages') x where x->>'bookingId' = :'b1'), 'wyłączenie przełącznika działa od następnego odczytu');

-- ===== 7. Plan dnia: bez zadań właściciela i bez utargu =====
set test.uid = :'OWNER';
select admin_save_task(jsonb_build_object('title', 'Zadanie właściciela', 'dueDate', :'today')) as x \gset
set test.uid = :'REC';
select pg_temp.check(app_day_agenda(:'today')->'tasks' = 'null'::jsonb and app_day_agenda(:'today')->'revenue' = 'null'::jsonb and app_day_agenda(:'today')->>'owner' = 'true', 'plan dnia: cały dzień, bez zadań i utargu');
select pg_temp.check(not (admin_voucher_overview() ?| array['activeValue', 'soldMonthValue', 'redeemedMonthValue', 'soldMonth']) and not (admin_pass_overview() ?| array['soldMonthValue', 'soldMonth']) and admin_voucher_overview() ? 'active',
  'liczniki bonów i karnetów bez kwot sprzedaży');

-- ===== 8. Rezerwacje =====
select therapist_add_visit(jsonb_build_object('id', :'tania', 'start', pg_temp.at(:'d3'::date, '16:00'), 'serviceId', :'relaks', 'variantId', :'v60', 'name', 'Nowa z telefonu', 'phone', '600 700 834')) as b3 \gset
select pg_temp.check((t_b(:'b3')).status = 'confirmed' and t_price(:'b3') > 0, 'recepcja wpisuje klienta z telefonu, cena z cennika');
select pg_temp.expect_error(format('select therapist_add_visit(%L)', jsonb_build_object('id', :'tania', 'start', pg_temp.at(:'d3'::date, '18:00'), 'serviceId', :'relaks', 'variantId', :'v60', 'name', 'Tania', 'phone', '600700835', 'price', 1)), 'Cenę wizyty zmienia właściciel', 'własnej ceny nie wpisze');
select pg_temp.expect_error(format('select therapist_add_visit(%L)', jsonb_build_object('id', :'tania', 'start', pg_temp.at(:'d9'::date, '10:00'), 'serviceId', :'relaks', 'variantId', :'v60', 'name', 'Poza', 'phone', '600700835', 'allowOutside', true)), 'Poza grafikiem', 'poza grafikiem nie wpisze');
select pg_temp.expect_error(format('select therapist_add_visit(%L)', jsonb_build_object('start', pg_temp.at(:'d3'::date, '18:00'), 'serviceId', :'relaks', 'variantId', :'v60', 'name', 'Bez osoby', 'phone', '600700835')), 'Wybierz masażystę', 'bez masażysty: komunikat');
select admin_edit_booking(:'b3', jsonb_build_object('start', pg_temp.at(:'d4'::date, '09:00'))) as x \gset
select pg_temp.check((select count(*) = 1 from jsonb_array_elements(app_day_agenda(:'d4')->'massages') x where x->>'bookingId' = :'b3'), 'przenosi wizytę');
select pg_temp.expect_error(format('select admin_edit_massage(%L, ''{"price": 5}'')', :'b3'), 'Cenę wizyty zmienia właściciel', 'ceny wizyty nie zmieni');
select pg_temp.expect_error(format('select therapist_edit_visit(%L, ''{"price": 5}'')', :'b3'), 'To nie jest Twoja wizyta', 'ani okrężnie, funkcją masażysty');
select pg_temp.expect_error(format('select therapist_cancel_visit(%L)', :'b3'), 'To nie jest Twoja wizyta', 'funkcja masażysty dalej zamknięta');
select admin_add_guest(:'ev', null, 1, 'Dopisany', '600700856') as g3b \gset
select pg_temp.check((select sum((x->>'seats')::int) = 4 from jsonb_array_elements(admin_session_guests(:'ev')->'guests') x), 'dopisuje gościa do wydarzenia');
select pg_temp.expect_error(format('select admin_save_event(%L)', jsonb_build_object('id', :'ev', 'title', 'Zmienione')), 'Tylko właściciel', 'samego wydarzenia nie zmieni');
select cancel_booking(:'g3b') as x \gset
select pg_temp.check((t_b(:'g3b')).status = 'cancelled', 'odwołuje rezerwację');
select pg_temp.check(visit_cancel_until(:'b1') is not distinct from visit_cancel_until(:'b1') and booking_package_info(:'b1') is null, 'pomocnicze odczyty przy odwołaniu działają');

-- ===== 9. Rozliczenia =====
select admin_settle_booking(:'b1', 170, 'cash') as x \gset
select pg_temp.check((t_b(:'b1')).settled_by = :'REC' and (t_b(:'b1')).paid_amount = 170, 'rozlicza wizytę, zapisuje się kto');
select pg_temp.expect_error(format('select admin_unsettle_booking(%L)', :'b1'), 'nie włączył', 'bez przełącznika nie cofnie rozliczenia');
select pg_temp.expect_error(format('select cancel_booking(%L)', :'b1'), 'rozliczona', 'ani nie obejdzie tego odwołaniem wizyty');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b1', jsonb_build_object('start', pg_temp.at(:'d4'::date, '12:00'))), 'rozliczona', 'ani przeniesieniem');
select t_late(:'b3', interval '3 hours') as x \gset
select pg_temp.expect_error(format('select cancel_booking(%L)', :'b3'), 'już się odbyła', 'wizyty, która się skończyła, nie odwoła');
set test.uid = :'OWNER';
select admin_save_desk(jsonb_build_object('id', :'REC', 'undo', true)) as x \gset
set test.uid = :'REC';
select admin_unsettle_booking(:'b1') as x \gset
select pg_temp.check((t_b(:'b1')).settled_at is null, 'z przełącznikiem cofa rozliczenie');

-- ===== 10. Siebie samej recepcja nie obsługuje =====
select book_appointment(:'relaks', :'g1', :'tania', pg_temp.at(:'d5'::date, '10:00'), '{}', null, :'v60') as bme \gset
select pg_temp.expect_error(format('select admin_settle_booking(%L, 100000, ''cash'')', :'bme'), 'własne konto', 'nie rozliczy własnej wizyty (dukaty)');
select pg_temp.expect_error(format('select admin_edit_booking(%L, ''{"note": "x"}'')', :'bme'), 'własne konto', 'nie zmieni własnej wizyty');
select pg_temp.expect_error(format('select admin_sell_pass(%L)', jsonb_build_object('offerId', :'po', 'clientId', :'REC', 'paidWith', 'cash')), 'własne konto', 'nie sprzeda karnetu sobie');
select order_voucher('{"amount": 100}')->>'id' as vme \gset
select pg_temp.expect_error(format('select admin_mark_voucher_paid(%L, ''cash'')', :'vme'), 'własne konto', 'nie oznaczy własnego bonu jako opłaconego');
select order_pass(jsonb_build_object('offerId', :'po'))->>'id' as pme \gset
select pg_temp.expect_error(format('select admin_mark_pass_paid(%L, ''cash'')', :'pme'), 'własne konto', 'ani własnego karnetu');
select cancel_booking(:'bme') as x \gset
select pg_temp.check((t_b(:'bme')).status = 'cancelled', 'własną wizytę odwołuje jak klientka');

-- ===== 11. Bony =====
select admin_sell_voucher('{"kind": "amount", "value": 150, "paidWith": "cash", "buyerName": "Marek", "note": "moja notatka"}') as v \gset
select :'v'::jsonb->>'id' as vrec \gset
select pg_temp.check(:'v'::jsonb->>'code' = t_code(:'vrec') and not :'v'::jsonb ? 'note', 'sprzedaje bon i widzi jego kod; notatka jest dla właściciela');
select pg_temp.check(admin_voucher(:'vown')->>'code' = '••••-' || right(:'cown', 4) and (admin_voucher(:'vown')->>'codeHidden')::boolean and position(:'cown' in admin_vouchers()::text) = 0, 'kod cudzego bonu zasłonięty');
select pg_temp.check(admin_find_voucher(:'cown')->>'id' = :'vown' and admin_find_voucher(:'cown')->>'code' = :'cown', 'po całym kodzie od klienta bon się znajduje');
select pg_temp.check(admin_vouchers('all', substr(regexp_replace(:'cown', '[^A-Z0-9]', '', 'g'), 4, 5)) = '[]'::jsonb and jsonb_array_length(admin_vouchers('all', right(:'cown', 4))) = 1, 'zgadywanie kodu po kawałku nie działa, końcówka działa');
select pg_temp.expect_error($q$select admin_sell_voucher('{"kind": "service", "title": "Masaż za 1 zł", "value": 1, "paidWith": "cash"}')$q$, 'wybierz z oferty', 'bonu z własną ceną nie sprzeda');
select pg_temp.expect_error($q$select admin_sell_voucher('{"kind": "amount", "value": 9999, "paidWith": "cash"}')$q$, 'Bon na kwotę: od', 'kwota tylko w granicach z ustawień');
select pg_temp.expect_error($q$select admin_sell_voucher('{"kind": "amount", "value": 100, "paidWith": "cash", "validMonths": 36}')$q$, 'Ważność bonu zmienia', 'ważności nie zmieni');
select admin_mark_voucher_paid(:'vala', 'transfer') as x \gset
select pg_temp.check(admin_voucher(:'vala')->>'status' = 'active', 'oznacza zamówiony bon jako opłacony');
select (admin_redeem_voucher(:'vown', 100)->'redemptions'->0->>'id') as rid \gset
select pg_temp.check((admin_voucher(:'vown')->>'balance')::numeric = 200, 'przyjmuje bon');
select admin_undo_voucher_redemption(:'rid') as x \gset
select pg_temp.check((admin_voucher(:'vown')->>'balance')::numeric = 300, 'cofa przyjęcie bonu (przełącznik włączony)');
select pg_temp.expect_error(format('select admin_cancel_voucher(%L, ''x'')', :'vown'), 'Tylko właściciel', 'bonu nie anuluje (zwrot)');

-- ===== 12. Karnety =====
select admin_sell_pass(jsonb_build_object('offerId', :'po', 'holderName', 'Filip', 'holderPhone', '600700867', 'paidWith', 'card'))->>'id' as prec \gset
select admin_use_pass(:'prec')->'uses'->0->>'id' as uid \gset
select pg_temp.check((admin_pass(:'prec')->>'left')::int = 4, 'sprzedaje i przyjmuje karnet');
select admin_undo_pass_use(:'uid') as x \gset
select pg_temp.check((admin_pass(:'prec')->>'left')::int = 5, 'cofa użycie karnetu (przełącznik włączony)');
set test.uid = :'OWNER';
select admin_save_desk(jsonb_build_object('id', :'REC', 'undo', false)) as x \gset
set test.uid = :'REC';
select admin_use_pass(:'prec')->'uses'->1->>'id' as uid \gset
select pg_temp.expect_error(format('select admin_undo_pass_use(%s)', :'uid'), 'nie włączył', 'bez przełącznika użycia nie cofnie');

-- ===== 13. Wynajem =====
select pg_temp.expect_error(format('select admin_update_inquiry(%L, ''{"price": 1}'')', :'inq'), 'tylko właściciel', 'ceny wynajmu nie zmieni');
select pg_temp.expect_error(format('select admin_update_inquiry(%L, ''{"ownerNote": "x"}'')', :'inq'), 'tylko właściciel', 'notatki właściciela nie nadpisze');
select pg_temp.expect_error(format('select admin_accept_inquiry(%L, %L, %L, 1)', :'inq', pg_temp.at(:'d9'::date, '16:00'), pg_temp.at(:'d9'::date, '19:00')), 'tylko właściciel', 'nie przyjmie z własną ceną');
select admin_update_inquiry(:'inq', '{"status": "offer_sent"}') as x \gset
select admin_accept_inquiry(:'inq', pg_temp.at(:'d9'::date, '16:00'), pg_temp.at(:'d9'::date, '19:00')) as rb \gset
select pg_temp.check((t_inq(:'inq')).status = 'accepted' and (t_inq(:'inq')).price = (t_inq(:'inq')).quote and (t_inq(:'inq')).owner_note = 'Sekret właściciela 3', 'przyjmuje prośbę w cenie z cennika, notatka zostaje');
select pg_temp.expect_error(format('select cancel_booking(%L)', :'rb'), 'To wynajem', 'wynajmu nie odwoła bokiem');
select pg_temp.expect_error(format('select admin_add_rental(%L)', jsonb_build_object('start', pg_temp.at(:'d5'::date, '16:00'), 'end', pg_temp.at(:'d5'::date, '19:00'), 'name', 'Tanio', 'phone', '600700800', 'people', 4, 'packages', jsonb_build_array('wet'), 'price', 1)), 'tylko właściciel', 'nie wpisze wynajmu z własną ceną');
select admin_edit_rental(:'inq', jsonb_build_object('start', pg_temp.at(:'d9'::date, '17:00'), 'end', pg_temp.at(:'d9'::date, '20:00'))) as x \gset
select pg_temp.check(lower((t_inq(:'inq')).wanted) = pg_temp.at(:'d9'::date, '17:00'), 'przenosi wynajem');
select (app_me()->'desk'->>'phones')::boolean as saw \gset
set test.uid = :'OWNER';
select admin_save_desk(jsonb_build_object('id', :'REC', 'phones', false)) as x \gset
set test.uid = :'REC';
select pg_temp.expect_error(format('select admin_edit_rental(%L, ''{"phone": ""}'')', :'inq'), 'jest ukryty', 'ukrytego telefonu nie wymaże');
select pg_temp.expect_error(format('select admin_edit_rental(%L, ''{"phone": "600700811"}'')', :'inq'), 'jest ukryty', 'ukrytego telefonu nie podmieni');
set test.uid = :'OWNER';
select admin_save_desk(jsonb_build_object('id', :'REC', 'phones', true)) as x \gset
set test.uid = :'REC';
select admin_edit_rental(:'inq', '{"phone": "600700811"}') as x \gset
select pg_temp.check((t_inq(:'inq')).phone = '600700811', 'widoczny telefon może poprawić');
set test.uid = :'OWNER';
select admin_save_desk(jsonb_build_object('id', :'REC', 'phones', :'saw'::boolean)) as x \gset
set test.uid = :'REC';
select admin_cancel_rental(:'inq') as x \gset
select pg_temp.check((t_inq(:'inq')).status = 'cancelled', 'odwołuje wynajem');

-- ===== 14. Historia: kto i co zrobił =====
select pg_temp.expect_error('select admin_change_log()', 'Tylko właściciel', 'historii recepcja nie czyta');
select pg_temp.check((select string_agg(role || ':' || action, ' ' order by id) = 'client:created desk:settled desk:unsettled' from t_log(:'b1')), 'wizyta: klientka zarezerwowała, recepcja rozliczyła i cofnęła');
select pg_temp.check((select bool_and(actor = :'REC') from t_log(:'b1') where role = 'desk') and (select actor is null from t_log(:'b1') where role = 'client'), 'przy recepcji zapisana osoba, przy kliencie tylko „klient”');
select pg_temp.check((select string_agg(role || ':' || action, ' ' order by id) = 'desk:created desk:moved' from t_log(:'b3') where role <> 'system' and action <> 'edited' limit 1) or
  (select string_agg(distinct action, ' ' order by action) = 'created moved' from t_log(:'b3')), 'wpisana i przeniesiona wizyta');
select pg_temp.check((select detail ? 'from' and detail ? 'to' from t_log(:'b3') where action = 'moved' order by id limit 1), 'przeniesienie: skąd i dokąd');
select pg_temp.check((select string_agg(role || ':' || action, ' ' order by id) = 'owner:created desk:used desk:undone' from t_log(:'vown')), 'bon: sprzedał właściciel, przyjęła i cofnęła recepcja');
select pg_temp.check((select string_agg(role || ':' || action, ' ' order by id) = 'client:created desk:paid' from t_log(:'vala')), 'bon zamówiony: opłacony przez recepcję');
select pg_temp.check((select string_agg(action, ' ' order by id) = 'created used undone used' from t_log(:'prec')), 'karnet: sprzedaż, użycie, cofnięcie, użycie');
select pg_temp.check((select (detail->>'toEnd')::timestamptz = pg_temp.at(:'d9'::date, '20:00') and detail ? 'fromEnd' from t_log(:'inq') where action = 'moved'), 'przeniesiony wynajem: w historii jest też koniec, więc widać dłuższy');
select pg_temp.check((select string_agg(role || ':' || action, ' ' order by id) = 'owner:created' from t_log(:'rown')), 'nowy wynajem to jeden wpis, bez „poprawek” z tej samej chwili');
select pg_temp.check((select string_agg(role || ':' || action, ' ' order by id) = 'client:created owner:edited desk:offer_sent desk:accepted desk:moved desk:cancelled' from t_log(:'inq') where action <> 'price'), 'wynajem: cała droga prośby');
select pg_temp.check((select bool_and(not pg_temp.leaks(l::text) and l::text not like '%Nowak%') from (select t_log(x) l from unnest(array[:'b1', :'b2', :'b3', :'vown', :'prec', :'inq']::uuid[]) x) q), 'w historii nie ma nazwisk ani telefonów klientów');
set test.uid = :'OWNER';
select pg_temp.check((select x->>'who' = 'Renata Recepcja' and x->>'title' like 'Ala Nowak%' and x->'detail'->>'amount' = '170.00' from jsonb_array_elements(admin_change_log(jsonb_build_object('kind', 'booking', 'id', :'b1'))) x where x->>'action' = 'settled'),
  'właściciel czyta historię wizyty: osoba, klient, kwota');
select pg_temp.check((select count(*) > 10 and bool_and(x->>'role' = 'desk') from jsonb_array_elements(admin_change_log(jsonb_build_object('actor', :'REC'))) x), 'historia jednej osoby');
select pg_temp.check(jsonb_array_length(admin_change_log('{"limit": 3}')) = 3 and (admin_change_log(jsonb_build_object('limit', 1, 'before', admin_change_log('{"limit": 1}')->0->>'id'))->0->>'id')::bigint < (admin_change_log('{"limit": 1}')->0->>'id')::bigint, 'ostatnie zmiany po kawałku');
select pg_temp.expect_error('select admin_change_log(''{"kind": "booking"}'')', 'Nieprawidłowe dane', 'rodzaj bez numeru odrzucony');

-- ===== 15. Raporty =====
select admin_save_desk(jsonb_build_object('id', :'REC', 'reports', true)) as x \gset
set test.uid = :'REC';
select pg_temp.check(admin_report(:'today', :'today') ? 'revenue' and app_day_agenda(:'today')->'revenue' ? 'total' and admin_voucher_overview() ? 'soldMonthValue', 'z przełącznikiem: raport, utarg dnia i kwoty');
select pg_temp.expect_error(format('select admin_revenue(%L, %L)', :'today', :'today'), 'Tylko właściciel', 'pozostałe zestawienia dalej zamknięte');

-- ===== 16. Masażystka z tą rolą zachowuje swoje prawa =====
set test.uid = :'OWNER';
select pg_temp.check(admin_invite_desk('ania@example.com') = 'added', 'masażystka też może być w recepcji');
set test.uid = :'ANIA';
select pg_temp.check((select x->>'phone' = '+48 600 700 811' from jsonb_array_elements(app_day_agenda(:'d3')->'massages') x where x->>'bookingId' = :'b1'), 'telefony własnych klientów widzi jak dotąd');
select pg_temp.check((select bool_and(not pg_temp.leaks(x::text)) from jsonb_array_elements(app_day_agenda(:'d10')->'rentals') x) and app_day_agenda(:'d3')->'revenue' ? 'total', 'cudze ukryte, swój utarg widzi');
select admin_settle_booking(:'b1', 170, 'cash') as x \gset
select admin_unsettle_booking(:'b1') as x \gset
select pg_temp.check((t_b(:'b1')).settled_at is null, 'własne rozliczenie cofa jak dotąd, bez przełącznika');

-- ===== 16a. Obejścia znalezione w niezależnym przeglądzie =====
-- przejęcie cudzej klientki przez masażystkę z tą rolą: u siebie widziałaby telefon i notatki
select md5('zapiecek:t-darek')::uuid as tdarek \gset
set test.uid = :'ALA';
select book_appointment(:'relaks', :'g1', :'tdarek', pg_temp.at(:'d5'::date, '12:00'), '{}', null, :'v60') as bd \gset
set test.uid = :'ANIA';
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'bd', jsonb_build_object('providerId', :'tania')), 'przepisze na Ciebie', 'masażystka z rolą nie przepisze cudzej wizyty na siebie');
select admin_edit_booking(:'bd', jsonb_build_object('start', pg_temp.at(:'d5'::date, '13:00'), 'providerId', :'tdarek')) as x \gset
select pg_temp.check((select x->'phone' = 'null'::jsonb from jsonb_array_elements(app_day_agenda(:'d5')->'massages') x where x->>'bookingId' = :'bd'), 'przenosi ją jako recepcja, telefonu dalej nie widzi');
select admin_edit_booking(:'b1', jsonb_build_object('start', pg_temp.at(:'d3'::date, '10:30'), 'providerId', :'tania')) as x \gset
select pg_temp.check((select count(*) = 1 from jsonb_array_elements(app_day_agenda(:'d3')->'massages') x where x->>'bookingId' = :'b1' and (x->>'start')::timestamptz = pg_temp.at(:'d3'::date, '10:30')), 'własną wizytę przenosi jak dotąd');
set test.uid = :'REC';
select pg_temp.expect_error(format('select admin_edit_booking(%L, ''{"providerId": ""}'')', :'bd'), 'Wybierz masażystę', 'wizyty nie zostawi bez masażysty');
select pg_temp.expect_error(format('select admin_edit_booking(%L, ''{"providerId": "x"}'')', :'bd'), 'Wybierz masażystę', 'zły numer osoby: ten sam komunikat');
-- kwota rozliczenia = do zapłaty, bo od niej liczą się dukaty
select pg_temp.expect_error(format('select admin_settle_booking(%L, 100000, ''cash'')', :'bd'), 'Do zapłaty na miejscu jest', 'zawyżonej kwoty nie wpisze');
select pg_temp.expect_error(format('select admin_settle_booking(%L, 0)', :'bd'), 'Do zapłaty na miejscu jest', 'ani zera');
select pg_temp.expect_error(format('select admin_settle_booking(%L, null, ''cash'')', :'bd'), 'Wpisz kwotę', 'ani pustej kwoty');
-- nagroda za polecenie
select t_ref(:'ALA', :'REC') as x \gset
select t_price(:'bd') as pbd \gset
select pg_temp.expect_error(format('select admin_settle_booking(%L, %s, ''cash'')', :'bd', :'pbd'), 'z Twojego polecenia', 'nagrody za własne polecenie sobie nie przyzna');
set test.uid = :'OWNER';
select admin_settle_booking(:'bd', :'pbd', 'cash') as x \gset
select pg_temp.check((t_b(:'bd')).settled_at is not null, 'właściciel tę wizytę rozlicza jak dotąd');
select admin_unsettle_booking(:'bd') as x \gset
select t_ref(:'ALA', null) as x \gset
-- wizyta z bonem na usługę: droższy masaż wyszedłby za darmo
select t_paid(:'bd', :'vown') as free \gset
set test.uid = :'REC';
select pg_temp.expect_error(format('select admin_edit_massage(%L, %L)', :'bd', jsonb_build_object('serviceId', :'relaks', 'variantId', :'v60')), 'jest opłacona z góry', 'masażu opłaconego bonem na usługę nie zamieni');
select t_unpaid(:'free') as x \gset
select admin_edit_massage(:'bd', jsonb_build_object('serviceId', :'relaks', 'variantId', :'v60')) as x \gset
select t_paid(:'g2b', :'vown') as free \gset
select pg_temp.expect_error(format('select admin_edit_booking(%L, ''{"seats": 5}'')', :'g2b'), 'bonem na usługę', 'ani nie dołoży do niego osób');
select t_unpaid(:'free') as x \gset
select admin_edit_booking(:'g2b', '{"seats": 2}') as x \gset
select admin_edit_booking(:'g2b', '{"seats": 1}') as x \gset
select pg_temp.check((select string_agg(action, ' ' order by id) = 'created seats seats' from t_log(:'g2b') where action <> 'used'), 'zwykłej rezerwacji zmienia liczbę osób, zostaje ślad');
-- wizyta, która się skończyła: przeniesiona w przyszłość dałaby się odwołać i bon by wrócił
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', :'b3', jsonb_build_object('start', pg_temp.at(:'d5'::date, '16:00'))), 'już się odbyła', 'zakończonej wizyty nie przeniesie');
select pg_temp.expect_error(format('select admin_edit_booking(%L, ''{"note": "zapomniany szalik"}'')', :'b3'), 'już się odbyła', 'notatki do niej też nie dopisze (0096)');
select t_over(:'ev') as x \gset
select pg_temp.expect_error(format('select admin_edit_booking(%L, ''{"seats": 1}'')', :'g1b'), 'już się odbyła', 'po wydarzeniu nie zmieni liczby osób');
select admin_settle_booking(:'g1b', 160, 'card') as x \gset
select pg_temp.check((t_b(:'g1b')).paid_amount = 160, 'ale je rozliczy: 2 osoby po 80 zł');
-- numer w nietypowym zapisie i adres bez małpy
select pg_temp.check(bool_and(t_hide(x) not like '%600%'), 'numer z dowolnymi znakami w środku jest zasłonięty') from unnest(array['600700811', '+48 600-700-811', '600 700 811', E'600\u00a0700\u00a0811', E'600\u2009700\u2009811',
  E'600\u200b700\u200b811', E'600\u2011700\u2011811', E'600\u2212700\u2212811', '600•700•811', '600*700*811', '600;700;811', '600|700|811', '600=700=811', '600''700''811', '600:700:811', '6 0 0 7 0 0 8 1 1', '600 - 700 - 811', '(600) 700.811',
  E'600\n700\n811', 'tel600700811', '0048 600 700 811', '60 07 00 81 1']) x;
select pg_temp.check(bool_and(t_hide(x) not like '%wp.pl%'), 'e-mail zapisany słowem też') from unnest(array['jan@wp.pl', 'JAN@WP.PL jan@wp.pl', 'jan @ wp.pl', 'jan[at]wp.pl', 'jan [at] wp.pl', 'jan (AT) wp.pl', 'jan małpa wp.pl', 'jan malpa wp.pl', 'jan(małpa)wp.pl']) x;
select pg_temp.check(bool_and(t_hide(x) = x), 'daty, godziny, ceny i zwykły tekst zostają') from unnest(array['24.12.2026', '24.12.2026, 10:00-11:30', '10:00–11:00 i 12:00–13:00', '2026-12-24 18:00', '60 min za 170 zł, 90 min za 230 zł', '1 200,00 zł', 'Sala 12, stolik 4',
  'od 24.12.2026 do 31.12.2026', 'mam 2 osoby (3 lata i 5 lat)', '16-010 Studzianki']) x;
-- numer wpisany w imię: szukanie po nim też nie odpowiada
select pg_temp.check(admin_vouchers('all', '600700888') = '[]'::jsonb and admin_vouchers('all', '6007') = '[]'::jsonb and jsonb_array_length(admin_vouchers('all', 'Dla')) = 1, 'numeru wpisanego w imię nie da się odgadnąć szukaniem');
-- kody bonów
select pg_temp.check(admin_vouchers('all', 'ZAP-AAAA-' || right(:'cown', 4)) = admin_vouchers('all', right(:'cown', 4)), 'lista bonów nie mówi, czy początek kodu się zgadza');
select t_tries(:'REC') as x \gset
select count(admin_find_voucher('ZAP-AAAA-' || lpad(n::text, 4, '0'))) as x from generate_series(1, 20) n \gset
select pg_temp.expect_error(format('select admin_find_voucher(%L)', :'cown'), 'Za dużo błędnych kodów', 'po 20 błędnych kodach przerwa');
select t_tries(:'REC') as x \gset
select pg_temp.check(admin_find_voucher(:'cown')->>'id' = :'vown', 'po przerwie znowu działa');
-- bon z recepcji nie trafi na konto osoby z recepcji
select pg_temp.check(claim_voucher(t_code(:'vrec'))->>'error' like 'Pomagasz w recepcji%' and claim_voucher(:'cown')->>'error' like 'Pomagasz w recepcji%', 'sprzedanego ani okazanego bonu nie przypisze sobie');
set test.uid = :'OWNER';
select admin_mark_voucher_paid(:'vme', 'cash') as x \gset
select pg_temp.expect_error(format('select admin_redeem_voucher(%L, 0)', :'vrec'), 'wot', 'kontrola testu: bon czeka na użycie');
select admin_update_voucher(:'vrec', '{"note": "Sekret właściciela 4"}') as x \gset
select admin_redeem_voucher(:'vrec', 50, 'Sekret właściciela 5') as x \gset
select admin_use_pass(:'prec', 1, 'Sekret właściciela 6') as x \gset
set test.uid = :'REC';
select pg_temp.check(admin_voucher(:'vrec')::text not like '%Sekret%' and admin_pass(:'prec')::text not like '%Sekret%' and admin_vouchers()::text not like '%Sekret%' and admin_passes('all')::text not like '%Sekret%', 'notatek właściciela przy sprzedanym przez siebie bonie i karnecie nie widzi');
select admin_redeem_voucher(:'vrec', 10, 'moja uwaga') as x \gset
select pg_temp.check((select count(*) = 1 from jsonb_array_elements(admin_voucher(:'vrec')->'redemptions') x where x->>'note' = 'moja uwaga'), 'własną uwagę przy przyjęciu bonu widzi');
-- oferta wyłączona albo masażysty
set test.uid = :'OWNER';
select admin_save_pass_offer(jsonb_build_object('title', 'Ukryty karnet', 'serviceId', :'relaks', 'variantId', :'v60', 'entries', 5, 'price', 1, 'validMonths', 6, 'visible', false)) as phid \gset
select admin_save_voucher_offer('{"kind": "amount", "title": "Ukryty bon", "price": 500, "visible": false}') as x \gset
select (select x->>'id' from jsonb_array_elements(admin_voucher_offers()->'offers') x where x->>'title' = 'Ukryty bon') as vhid \gset
select pg_temp.check(admin_pass_offers()::text like '%Ukryty karnet%' and :'vhid' <> '', 'kontrola testu: właściciel widzi oferty wyłączone');
set test.uid = :'REC';
select pg_temp.expect_error(format('select admin_sell_pass(%L)', jsonb_build_object('offerId', :'phid', 'holderName', 'Ktoś', 'paidWith', 'cash')), 'nie ma teraz w sprzedaży', 'wyłączonego karnetu nie sprzeda');
select pg_temp.expect_error(format('select admin_sell_voucher(%L)', jsonb_build_object('offerId', :'vhid', 'paidWith', 'cash')), 'nie ma teraz w sprzedaży', 'ani wyłączonego bonu');
select pg_temp.check(admin_pass_offers()::text not like '%Ukryty karnet%' and admin_voucher_offers()::text not like '%Ukryty bon%' and admin_pass_offers()::text like '%Relaks 5%', 'na liście ma tylko to, co jest w sprzedaży');
-- wynajem: cena zawsze z cennika, także po zmianie; dłużej niż w cenniku tylko właściciel
select jsonb_build_object('name', 'Wynajem Testowy', 'phone', '600700801', 'people', 4, 'packages', jsonb_build_array('dry')) as rent \gset
select pg_temp.expect_error(format('select admin_add_rental(%L)', :'rent'::jsonb || jsonb_build_object('start', pg_temp.at(:'d9'::date, '10:00'), 'end', pg_temp.at(:'d9'::date, '23:00'))), 'najwyżej 3 godz', '13 godzin za cenę 3 godzin nie wpisze');
select admin_add_rental(:'rent'::jsonb || jsonb_build_object('start', pg_temp.at(:'d9'::date, '10:00'), 'end', pg_temp.at(:'d9'::date, '13:00'))) as r1 \gset
select admin_edit_rental(:'r1', '{"people": 6}') as x \gset
select pg_temp.check((t_inq(:'r1')).price = 360 and (t_inq(:'r1')).quote = 360 and t_price((t_inq(:'r1')).booking_id) = 360, 'dwie osoby więcej: cena przeliczona z cennika (240 + 2 × 60)');
select pg_temp.expect_error(format('select admin_edit_rental(%L, %L)', :'r1', jsonb_build_object('end', pg_temp.at(:'d9'::date, '20:00'))), 'najwyżej 3 godz', 'nie wydłuży wynajmu bez dopłaty');
select pg_temp.expect_error(format('select admin_edit_booking(%L, %L)', (t_inq(:'r1')).booking_id, jsonb_build_object('resourceId', :'g1')), 'To wynajem', 'rezerwacji wynajmu nie ruszy bokiem');
select pg_temp.expect_error(format('select admin_edit_booking(%L, ''{"forName": "Inna"}'')', (t_inq(:'r1')).booking_id), 'To wynajem', 'ani jej nazwy');
set test.uid = :'OWNER';
select admin_edit_rental(:'r1', '{"price": "500"}') as x \gset
set test.uid = :'REC';
select pg_temp.expect_error(format('select admin_edit_rental(%L, ''{"people": 4}'')', :'r1'), 'ustalił właściciel', 'ceny ustalonej przez właściciela nie przeliczy');
select admin_edit_rental(:'r1', jsonb_build_object('start', pg_temp.at(:'d9'::date, '11:00'), 'end', pg_temp.at(:'d9'::date, '14:00'))) as x \gset
select pg_temp.check((t_inq(:'r1')).price = 500 and lower((t_inq(:'r1')).wanted) = pg_temp.at(:'d9'::date, '11:00'), 'sam termin zmieni, cena właściciela zostaje');
-- cały obiekt: cenę wpisuje właściciel
set test.uid = :'ZWYKLA';
select submit_venue_inquiry('{"name": "Firma Testowa", "phone": "600700802", "people": 30, "when": "w styczniu"}') as r2 \gset
set test.uid = :'REC';
select pg_temp.expect_error(format('select admin_accept_inquiry(%L, %L, %L)', :'r2', pg_temp.at(:'d9'::date + 5, '12:00'), pg_temp.at(:'d9'::date + 5, '20:00')), 'nie ma jeszcze ceny', 'całego obiektu bez ceny nie potwierdzi');
set test.uid = :'OWNER';
select admin_update_inquiry(:'r2', '{"price": "3000"}') as x \gset
set test.uid = :'REC';
select pg_temp.expect_error(format('select admin_accept_inquiry(%L, %L, %L)', :'r2', pg_temp.at(:'d9'::date + 5, '12:00'), pg_temp.at(:'d9'::date + 7, '20:00')), 'najwyżej 24 godz', 'ani na kilka dni za cenę jednego');
select admin_accept_inquiry(:'r2', pg_temp.at(:'d9'::date + 5, '12:00'), pg_temp.at(:'d9'::date + 5, '20:00')) as x \gset
select pg_temp.check((t_inq(:'r2')).status = 'accepted' and (t_inq(:'r2')).price = 3000, 'z ceną od właściciela potwierdzi');
select pg_temp.expect_error(format('select admin_edit_rental(%L, ''{"people": 90}'')', :'r2'), 'ustalił właściciel', 'liczby osób całego obiektu nie zmieni');
-- własny wynajem osoby z recepcji
select submit_private_sauna(jsonb_build_object('packages', jsonb_build_array('jacuzzi'), 'people', 2, 'date', :'d10', 'time', '10:00', 'name', 'Renata Recepcja', 'phone', '600700803')) as rme \gset
select :'rme'::jsonb->>'id' as rme \gset
select pg_temp.expect_error(format('select admin_accept_inquiry(%L, %L, %L)', :'rme', pg_temp.at(:'d10'::date, '10:00'), pg_temp.at(:'d10'::date, '13:00')), 'własne konto', 'własnej prośby o wynajem nie przyjmie');
set test.uid = :'OWNER';
select admin_accept_inquiry(:'rme', pg_temp.at(:'d10'::date, '10:00'), pg_temp.at(:'d10'::date, '13:00')) as rmeb \gset
set test.uid = :'REC';
select pg_temp.expect_error(format('select admin_settle_booking(%L, 300, ''cash'')', :'rmeb'), 'własne konto', 'własnego wynajmu nie rozliczy');
select pg_temp.expect_error(format('select admin_edit_booking(%L, ''{"note": "x"}'')', :'rmeb'), 'To wynajem', 'ani nie zmieni jego rezerwacji');

-- ===== 17. Odebranie roli działa od razu i na dobre =====
set test.uid = :'OWNER';
select pg_temp.check(jsonb_array_length(admin_revoke_desk(:'REC')->'people') = 1, 'właściciel odbiera rolę');
select pg_temp.expect_error(format('select admin_revoke_desk(%L)', :'REC'), 'nie ma już na liście', 'drugi raz: komunikat');
set test.uid = :'REC';
select pg_temp.expect_error('select admin_vouchers()', 'Tylko właściciel', 'po odebraniu następne wywołanie odmawia');
select pg_temp.expect_error('select app_day_agenda(current_date)', 'Plan dnia widzą', 'plan dnia też');
select pg_temp.check(app_me()->'desk' = 'null'::jsonb, 'app_me: roli już nie ma');
select pg_temp.check((claim_voucher(t_code(:'vrec'))->>'ok')::boolean = false and (claim_voucher(t_code(:'vme'))->>'ok')::boolean, 'bonu sprzedanego w recepcji nie zabierze też po odebraniu roli; własny kupiony tak');
select pg_temp.check(coalesce(pg_temp.opened_desk(:'REC', :'ZWYKLA'), '') !~ '(admin_|desk_|therapist_|agenda)', 'każda funkcja Panelu znowu zamknięta');
select t_signin(:'REC');
select pg_temp.check((t_desk(:'REC')).user_id is null, 'ponowne zalogowanie nie przywraca roli');
set test.uid = :'OWNER';
select pg_temp.check((select x->>'who' = 'Renata Recepcja' from jsonb_array_elements(admin_change_log(jsonb_build_object('kind', 'voucher', 'id', :'vrec'))) x limit 1), 'historia tej osoby zostaje');
-- awans na właściciela kasuje rolę: po odebraniu współwłasności nie zostaje żaden dostęp
select pg_temp.check(admin_invite_desk('recepcja@example.com') = 'added' and admin_invite_owner('recepcja@example.com') = 'promoted', 'z recepcji na współwłaściciela');
select admin_revoke_owner(:'REC') as x \gset
set test.uid = :'REC';
select pg_temp.expect_error('select admin_vouchers()', 'Tylko właściciel', 'po odebraniu współwłasności nie wraca rola recepcji');
-- usunięcie konta
set test.uid = :'OWNER';
select pg_temp.check(admin_invite_desk('recepcja@example.com') = 'added', 'rola jeszcze raz');
set test.uid = :'REC';
select delete_my_account() as x \gset
set test.uid = :'OWNER';
select pg_temp.check((t_desk(:'REC')).user_id is null and (select count(*) = 2 and bool_and(not x ? 'who') from jsonb_array_elements(admin_change_log(jsonb_build_object('kind', 'voucher', 'id', :'vrec'))) x where x->>'role' = 'desk'), 'usunięte konto: roli brak, w historii zostaje „recepcja” bez nazwiska');
