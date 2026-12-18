-- Testy migracji 0059: klient dostaje wiadomość o odmowie i o odwołaniu wynajmu sauny na wyłączność.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Kos"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
select ((now() at time zone 'Europe/Warsaw')::date + 6)::text as d6 \gset
create function public.t_ask(p_day date) returns text language sql as
  $f$ select submit_private_sauna(jsonb_build_object('packages', jsonb_build_array('dry'), 'people', 4, 'date', p_day, 'time', '18:00', 'name', 'Alicja', 'phone', '600100200'))->>'id' $f$;
-- wiadomości o odmowie / odwołaniu danej prośby (bez RLS, żeby policzyć wszystkich odbiorców)
create function public.t_msgs(p_id text) returns table (user_id uuid, title text, body text, route text) language sql security definer as
  $f$ select m.user_id, m.title, m.body, m.route from push_messages m where m.dedupe_key like 'rentno:' || p_id || '%' or m.dedupe_key like 'rentoff:' || p_id || '%' $f$;
create function public.t_mine(p_id text) returns jsonb language sql as $f$ select e from jsonb_array_elements(app_my_rentals()) e where e->>'id' = p_id $f$;
grant execute on function public.t_ask(date), public.t_msgs(text), public.t_mine(text) to public;

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'A';
select t_ask(:'d6'::date) as r1 \gset
select t_ask(:'d6'::date + 1) as r2 \gset
select t_ask(:'d6'::date + 2) as r3 \gset
select t_ask(:'d6'::date + 3) as r4 \gset
reset role; set role anon; set test.uid = '';
select t_ask(:'d6'::date + 4) as r5 \gset
reset role; set role authenticated;

-- odmowa
set test.uid = :'OWNER';
select admin_update_inquiry(:'r1', '{"status": "offer_sent"}');
select admin_update_inquiry(:'r1', '{"ownerNote": "tajna notatka"}');
select pg_temp.check((select count(*) from t_msgs(:'r1')) = 0, 'oferta i notatka nie wysyłają wiadomości');
select admin_update_inquiry(:'r1', '{"status": "rejected"}');
select pg_temp.check((select count(*) from t_msgs(:'r1')) = 1, 'odmowa: jedna wiadomość');
select pg_temp.check((select user_id from t_msgs(:'r1')) = :'A'::uuid, 'odmowa: do osoby, która prosiła');
select pg_temp.check((select title = 'Termin wynajmu niedostępny' and route = '/konto' and body like '%' || to_char(:'d6'::date, 'DD.MM.YYYY') || ', 18:00–21:00%Zadzwoń do nas%' from t_msgs(:'r1')), 'odmowa: termin i prośba o telefon');
select pg_temp.check((select body not like '%tajna%' from t_msgs(:'r1')), 'notatka właściciela nie trafia do klienta');
select admin_update_inquiry(:'r1', '{"status": "rejected"}');
select pg_temp.check((select count(*) from t_msgs(:'r1')) = 1, 'ponowne „Odrzucone” nic nie wysyła');
select pg_temp.expect_error(format('select admin_update_inquiry(%L::uuid, %L)', :'r2', jsonb_build_object('status', 'rejected', 'clientNote', repeat('x', 301))), 'najwyżej 300', 'za długa wiadomość');
select pg_temp.check((select count(*) from t_msgs(:'r2')) = 0, 'po błędzie nic nie wyszło');
select admin_update_inquiry(:'r2', '{"status": "rejected", "clientNote": "  Remont sauny, zapraszamy w styczniu.  "}');
select pg_temp.check((select body like '%Wiadomość od Zapiecka: Remont sauny, zapraszamy w styczniu.' from t_msgs(:'r2')), 'odmowa z własną wiadomością');

-- odwołanie potwierdzonego wynajmu
select admin_accept_inquiry(:'r3', pg_temp.at(:'d6'::date + 2, '19:00'), pg_temp.at(:'d6'::date + 2, '22:00')) as b3 \gset
select pg_temp.check((select count(*) from t_msgs(:'r3')) = 0, 'potwierdzenie ma swoją dawną wiadomość');
select admin_cancel_rental(:'r3');
select pg_temp.check((select count(*) = 1 and min(title) = 'Wynajem sauny odwołany' and min(body) like '%19:00–22:00%odwołać%Zadzwoń%' from t_msgs(:'r3')), 'odwołanie (jak w starszej aplikacji): wiadomość z potwierdzoną godziną');
select admin_accept_inquiry(:'r4', pg_temp.at(:'d6'::date + 3, '18:00'), pg_temp.at(:'d6'::date + 3, '21:00')) as b4 \gset
select pg_temp.expect_error(format('select admin_cancel_rental(%L::uuid, %L)', :'r4', repeat('x', 301)), 'najwyżej 300', 'odwołanie: za długa wiadomość');
select pg_temp.check((select e->>'status' = 'accepted' from jsonb_array_elements(admin_inquiries()) e where e->>'id' = :'r4'), 'po błędzie wynajem zostaje');
select admin_cancel_rental(:'r4', 'Awaria pieca');
select pg_temp.check((select body like '%Wiadomość od Zapiecka: Awaria pieca' from t_msgs(:'r4')), 'odwołanie z własną wiadomością');

-- bez konta: nic nie wychodzi, właściciel o tym wie
select admin_accept_inquiry(:'r5', pg_temp.at(:'d6'::date + 4, '18:00'), pg_temp.at(:'d6'::date + 4, '21:00')) as b5 \gset
select admin_cancel_rental(:'r5');
select pg_temp.check((select count(*) from t_msgs(:'r5')) = 0, 'bez konta: bez wiadomości i bez błędu');
select pg_temp.check((select bool_and((e->>'hasAccount')::boolean = (e->>'id' <> :'r5')) from jsonb_array_elements(admin_inquiries()) e), 'właściciel widzi, kto ma konto');

-- klient: co odwołał Zapiecek, a co wycofał sam
set test.uid = :'A';
select t_ask(:'d6'::date + 5) as r6 \gset
select cancel_my_rental_request(:'r6');
select pg_temp.check((t_mine(:'r4')->>'cancelledByOwner')::boolean, 'klient: odwołane przez Zapiecek');
select pg_temp.check(not (t_mine(:'r6')->>'cancelledByOwner')::boolean and not (t_mine(:'r1')->>'cancelledByOwner')::boolean, 'klient: wycofane i odrzucone to co innego');
select pg_temp.check((select count(*) from jsonb_array_elements(app_my_inbox()->'items') m where m->>'title' = 'Wynajem sauny odwołany') = 2, 'wiadomości są w skrzynce klienta');
set test.uid = :'OWNER';
select admin_update_inquiry(:'r6', '{"status": "rejected"}');
select pg_temp.check((select count(*) from t_msgs(:'r6')) = 0, 'wycofana przez klienta: odmowa bez wiadomości');

-- uprawnienia
set test.uid = :'B';
select pg_temp.check(t_mine(:'r4') is null, 'inna osoba nie widzi cudzego wynajmu');
select pg_temp.expect_error(format('select admin_cancel_rental(%L::uuid, %L)', :'r4', 'x'), 'Tylko właściciel', 'klient nie odwoła wynajmu');
select pg_temp.check(not (select bool_or(has_function_privilege('authenticated', oid, 'execute')) from pg_proc where proname = 'rental_notify_client'), 'funkcja pomocnicza niedostępna z aplikacji');
reset role; reset test.uid; set role anon;
select pg_temp.expect_error(format('select admin_cancel_rental(%L::uuid)', :'r4'), 'permission denied', 'bez logowania brak dostępu');
reset role;
\c - postgres
\ir _helpers.sql
-- wynajem, który już minął
update venue_inquiries set status = 'new', booking_id = null, wanted = tstzrange(now() - interval '5 hours', now() - interval '2 hours', '[)') where id = :'r6';
set test.uid = :'OWNER';
select admin_update_inquiry(:'r6', '{"status": "rejected"}');
select pg_temp.check((select count(*) from t_msgs(:'r6')) = 0, 'po terminie bez wiadomości');
select pg_temp.check((select count(*) from pg_proc where proname = 'admin_cancel_rental') = 1, 'jedna wersja funkcji (bez przeciążenia)');
