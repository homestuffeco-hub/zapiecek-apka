-- Testy migracji 0095, część 4: ostrzeżenie przed blokadą rezerwacji i powód blokady wysyłany do klienta.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{"full_name": "Paweł Właściciel"}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Kot"}'),
  ('00000000-0000-0000-0000-00000000c003', 'ewa@example.com', now(), '{"full_name": "Ewa Lis"}'),
  ('00000000-0000-0000-0000-00000000c004', 'iza@example.com', now(), '{"full_name": "Iza Wilk"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania Masażystka"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set OLA '00000000-0000-0000-0000-00000000c002'
\set EWA '00000000-0000-0000-0000-00000000c003'
\set IZA '00000000-0000-0000-0000-00000000c004'
\set ANIA '00000000-0000-0000-0000-00000000d001'
select md5('zapiecek:t-ania')::uuid as ta \gset
select admin_link_therapist_account(:'ta', 'ania@example.com') as x \gset
create function public.t_visit(p_client uuid, p_start timestamptz) returns uuid language plpgsql security definer set search_path = public as $$
declare b uuid; r uuid; p uuid;
begin
  insert into resources (location_id, kind, name) values (current_location(), 'massage_room', 'Gabinet ' || gen_random_uuid()) returning id into r;
  insert into providers (location_id, display_name) values (current_location(), 'Basia') returning id into p;
  insert into bookings (location_id, client_id, status) values (current_location(), p_client, 'confirmed') returning id into b;
  insert into booking_items (booking_id, service_id, variant_id, unit_price) values (b, md5('zapiecek:s-relaks')::uuid, md5('zapiecek:v-relaks-60')::uuid, 170);
  insert into resource_reservations (booking_id, resource_id, provider_id, during) values (b, r, p, tstzrange(p_start, p_start + interval '1 hour', '[)'));
  return b;
end $$;
create function public.t_msgs(p_user uuid, p_like text) returns int language sql security definer set search_path = public as $$
  select count(*)::int from push_messages where user_id = p_user and (title || ' ' || body) like p_like $$;
-- ostrzeżenie sprzed tylu dni
create function public.t_warned_ago(p_user uuid, p_days int) returns void language sql security definer set search_path = public as $$
  update client_flags set warned_at = now() - make_interval(days => p_days) where client_id = p_user $$;

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
\set WARN 'Uwaga: możliwa blokada rezerwacji%'
\set BLOCK 'Rezerwacje online zablokowane%'

-- ---------- ostrzeżenie wysyłane przez właściciela (także po późnych odwołaniach) ----------
select pg_temp.check(admin_client_notice(:'ALA') = '{"warnedAt": null, "reason": ""}', 'na początku bez ostrzeżeń');
select pg_temp.expect_error(format('select admin_warn_client(%L, %L)', :'ALA', ' x '), 'Powód dla klienta: od 3 do 200 znaków.', 'ostrzeżenie musi mieć powód');
select admin_warn_client(:'ALA', '  Dwa odwołania w ostatniej chwili ') as x \gset
select pg_temp.check(t_msgs(:'ALA', :'WARN' || 'Powód: Dwa odwołania w ostatniej chwili.%zablokować%Zadzwoń lub napisz%') = 1, 'klientka dostaje ostrzeżenie z powodem i kontaktem');
select pg_temp.check(admin_client_notice(:'ALA')->>'warnedAt' is not null and admin_client_notice(:'ALA')->>'reason' = 'Dwa odwołania w ostatniej chwili', 'karta pamięta, kiedy i za co');
select pg_temp.check(not (admin_client_flags(:'ALA')->>'blocked')::boolean, 'ostrzeżenie niczego nie blokuje');

-- ---------- blokada z powodem ----------
select pg_temp.expect_error(format('select admin_block_client(%L, %L)', :'ALA', ''), 'Powód dla klienta: od 3 do 200 znaków.', 'blokada w nowej aplikacji wymaga powodu');
select admin_save_client_flags(jsonb_build_object('clientId', :'ALA', 'blockReason', 'Prywatna uwaga')) as x \gset
select admin_block_client(:'ALA', 'Trzy odwołania w ostatniej chwili') as bl \gset
select pg_temp.check((:'bl'::jsonb->>'blocked')::boolean and :'bl'::jsonb->>'blockReason' = 'Prywatna uwaga', 'zablokowana, prywatna uwaga zostaje osobno');
select pg_temp.check(t_msgs(:'ALA', :'BLOCK' || 'Powód: Trzy odwołania w ostatniej chwili.%telefonicznie%bony i karnety%14 dni%') = 1, 'klientka dostaje powód, drogę odwołania i wie, że bony i karnety są ważne');
select pg_temp.check(t_msgs(:'ALA', '%Prywatna uwaga%') = 0, 'prywatna uwaga właściciela nie wychodzi do klientki');
select admin_block_client(:'ALA', 'Trzy odwołania w ostatniej chwili') as x \gset
select pg_temp.check(t_msgs(:'ALA', :'BLOCK') = 1, 'drugie kliknięcie nie wysyła drugiej wiadomości');
-- starsza aplikacja: przełącznik bez powodu dla klienta
select admin_save_client_flags(jsonb_build_object('clientId', :'ALA', 'blocked', false)) as x \gset
select admin_save_client_flags(jsonb_build_object('clientId', :'ALA', 'blocked', true, 'blockReason', 'Tylko dla mnie')) as x \gset
select pg_temp.check(t_msgs(:'ALA', :'BLOCK' || 'O powód zapytaj nas%') = 1 and t_msgs(:'ALA', '%Tylko dla mnie%') = 0, 'starsza aplikacja: wiadomość jest, prywatny powód nie wychodzi');
select pg_temp.check(admin_client_notice(:'ALA')->>'reason' = '', 'stary powód nie zostaje przy nowej blokadzie');

-- ---------- automat: ostrzeżenie na jedną nieobecność przed progiem ----------
select admin_save_client_settings('{"noShowLimit": 3}') as x \gset
select t_visit(:'OLA', now() - interval '50 days') as o1 \gset
select t_visit(:'OLA', now() - interval '30 days') as o2 \gset
select t_visit(:'OLA', now() - interval '2 hours') as o3 \gset
select admin_mark_no_show(:'o1') as x \gset
select pg_temp.check(t_msgs(:'OLA', '%') = 0, 'pierwsza z trzech: bez ostrzeżenia');
select admin_mark_no_show(:'o2') as x \gset
select pg_temp.check(t_msgs(:'OLA', :'WARN' || '2 nieobecności%') = 1 and admin_client_notice(:'OLA')->>'warnedAt' is not null, 'druga z trzech: ostrzeżenie samo');
select t_warned_ago(:'OLA', 20);
select admin_mark_no_show(:'o3') as m3 \gset
select pg_temp.check((:'m3'::jsonb->>'blocked')::boolean and (admin_client_flags(:'OLA')->>'blockedAuto')::boolean, 'trzecia, już po ostrzeżeniu: blokada');
select pg_temp.check(t_msgs(:'OLA', :'BLOCK' || 'Powód: 3 nieobecności%') = 1 and t_msgs(:'OLA', :'WARN') = 1, 'blokada z powodem, bez drugiego ostrzeżenia');

-- ---------- bez ostrzeżenia automat nie blokuje ----------
select admin_save_client_settings('{"noShowLimit": 1}') as x \gset
select t_visit(:'EWA', now() - interval '3 days') as e1 \gset
select t_visit(:'EWA', now() - interval '2 days') as e2 \gset
select t_visit(:'EWA', now() - interval '1 hour') as e3 \gset
select admin_mark_no_show(:'e1') as m1 \gset
select pg_temp.check(not (:'m1'::jsonb->>'blocked')::boolean and t_msgs(:'EWA', :'WARN') = 1 and t_msgs(:'EWA', :'BLOCK') = 0, 'próg 1: najpierw ostrzeżenie, nie blokada');
select admin_mark_no_show(:'e2') as m2 \gset
select pg_temp.check(not (:'m2'::jsonb->>'blocked')::boolean and t_msgs(:'EWA', '%') = 1, 'zaległa nieobecność sprzed ostrzeżenia: ani blokady, ani drugiej wiadomości');
select pg_temp.check(admin_client_flags(:'EWA')->>'blockedAt' is null and not (admin_client_flags(:'EWA')->>'blockedAuto')::boolean, 'na karcie nie ma śladu blokady');
select t_warned_ago(:'EWA', 1);
select admin_mark_no_show(:'e3') as m4 \gset
select pg_temp.check((:'m4'::jsonb->>'blocked')::boolean, 'nieobecność po ostrzeżeniu blokuje');
select admin_save_client_flags(jsonb_build_object('clientId', :'EWA', 'blocked', false)) as x \gset
select t_visit(:'EWA', now() + interval '1 second') as e4 \gset
select pg_sleep(1.2) \g /dev/null
select admin_mark_no_show(:'e4') as m5 \gset
select pg_temp.check(not (:'m5'::jsonb->>'blocked')::boolean and t_msgs(:'EWA', :'WARN') = 2, 'po odblokowaniu wszystko od nowa: znów najpierw ostrzeżenie');

-- ---------- nieobecność zaznaczona przez pomyłkę ----------
select admin_save_client_settings('{"noShowLimit": 2}') as x \gset
select t_visit(:'IZA', now() - interval '3 days') as i1 \gset
select admin_mark_no_show(:'i1') as x \gset
select pg_temp.check(t_msgs(:'IZA', :'WARN') = 1, 'próg 2: pierwsza nieobecność ostrzega');
select admin_mark_no_show(:'i1', false) as x \gset
select pg_temp.check(admin_client_notice(:'IZA') = '{"warnedAt": null, "reason": ""}', 'cofnięta nieobecność cofa ostrzeżenie, które wysłał automat');
select admin_mark_no_show(:'i1') as x \gset
select pg_temp.check(t_msgs(:'IZA', :'WARN') = 2 and admin_client_notice(:'IZA')->>'warnedAt' is not null, 'następna prawdziwa nieobecność znów najpierw ostrzega');
select admin_warn_client(:'IZA', 'Spóźnienia') as x \gset
select admin_mark_no_show(:'i1', false) as x \gset
select pg_temp.check(admin_client_notice(:'IZA')->>'warnedAt' is not null and admin_client_notice(:'IZA')->>'reason' = 'Spóźnienia', 'ostrzeżenie wysłane przez właściciela zostaje');

-- ---------- granice ----------
select pg_temp.expect_error(format('select admin_warn_client(%L, %L)', :'OWNER', 'powód testowy'), 'Nie ma takiego klienta.', 'właściciela nie da się ostrzec');
select pg_temp.expect_error(format('select admin_warn_client(%L, %L)', :'EWA', repeat('a', 201)), 'od 3 do 200', 'za długi powód');
set test.uid = :'ALA';
select pg_temp.expect_error(format('select admin_warn_client(%L, %L)', :'OLA', 'powód'), 'Tylko właściciel', 'klientka nie ostrzega');
select pg_temp.expect_error(format('select admin_block_client(%L, %L)', :'OLA', 'powód'), 'Tylko właściciel', 'klientka nie blokuje');
select pg_temp.expect_error(format('select admin_client_notice(%L)', :'ALA'), 'Tylko właściciel', 'klientka nie czyta karty');
select pg_temp.expect_error('select warned_at from client_flags', 'permission denied', 'tabela dalej zamknięta');
select pg_temp.expect_error(format('select client_send_warning(%L, %L)', :'ALA', 'powód'), 'permission denied', 'funkcja pomocnicza niedostępna');
reset role; set role anon;
select pg_temp.expect_error(format('select admin_block_client(%L, %L)', :'OLA', 'powód'), 'permission denied', 'niezalogowany nie blokuje');
reset role;
