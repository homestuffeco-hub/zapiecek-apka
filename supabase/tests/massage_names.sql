-- Testy migracji 0095, część 5: w powiadomieniach i w kalendarzu Google jest samo „Masaż”, bez nazwy zabiegu.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{"full_name": "Paweł Właściciel"}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania Masażystka"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set ANIA '00000000-0000-0000-0000-00000000d001'
select md5('zapiecek:t-ania')::uuid as ta, md5('zapiecek:s-relaks')::uuid as s, md5('zapiecek:v-relaks-60')::uuid as v, pg_temp.next_dow(1) + 7 as mon \gset
select admin_link_therapist_account(:'ta', 'ania@example.com') as x \gset
-- nazwa, która mówi o zdrowiu i ma znaki specjalne wyrażeń regularnych; druga jest jej początkiem
update services set name = 'Masaż na ból (kręgosłup + kark)' where id = :'s';
update services set name = 'Masaż na ból' where id = md5('zapiecek:s-plecy')::uuid;
insert into calendar_targets (location_id, kind, calendar_id) select id, 'owner', 'pawel@example.com' from locations where id = md5('zapiecek:location')::uuid;
create function public.t_msgs() returns setof push_messages language sql security definer as 'select * from push_messages';

\c - tester
\ir _helpers.sql
create function pg_temp.clock(p_date date, p_time time) returns void language sql as $$
  select set_config('push.test_now', ((p_date + p_time) at time zone 'Europe/Warsaw')::text, false) $$;
set role authenticated;
set test.uid = :'OWNER';
select admin_set_push_automation('booking_confirm', true) is null as x \gset
set test.uid = :'ALA';
select book_appointment(:'s'::uuid, md5('zapiecek:g1')::uuid, :'ta'::uuid, pg_temp.at(:'mon', '14:00'), '{}', null, :'v'::uuid) as b \gset

-- ---------- masaż: potwierdzenie, obsługa, przypomnienia, zmiana, odwołanie ----------
select pg_temp.check((select count(*) = 1 and min(body) like '%Masaż%prowadzi Ania%' from t_msgs() where dedupe_key = 'cf:' || :'b'), 'potwierdzenie: „Masaż, prowadzi Ania”');
select pg_temp.check((select count(*) = 2 and bool_and(body like 'Masaż · %klient: Ala Nowak') from t_msgs() where dedupe_key like 'staff:new:' || :'b' || '%'), 'masażystka i właściciel: „Masaż · kiedy · klient”');
\c - postgres
\ir _helpers.sql
select pg_temp.check((select bool_and(o->'event'->>'summary' = '💆 Masaż (Ania) — Ala N.') and count(*) = 1 from jsonb_array_elements(calendar_desired('booking', :'b')) o), 'kalendarz Google: „Masaż (Ania) — Ala N.”');
select set_config('push.test_now', (((:'mon'::date - 1) + time '15:00') at time zone 'Europe/Warsaw')::text, false) as x \gset
select push_run_automations() as x \gset
select set_config('push.test_now', ((:'mon'::date + time '12:10') at time zone 'Europe/Warsaw')::text, false) as x \gset
select push_run_automations() as x \gset
select pg_temp.check((select body like 'Czekamy na Ciebie jutro o 14:00 — Masaż, prowadzi Ania.%' from t_msgs() where dedupe_key = 'r24:' || :'b'), 'przypomnienie dzień przed');
select pg_temp.check((select body like 'Masaż o 14:00, prowadzi Ania.%' from t_msgs() where dedupe_key = 'r2:' || :'b'), 'przypomnienie 2 godziny przed');
select set_config('push.test_now', '', false) as x \gset

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select therapist_cancel_visit(:'b', 'Zapraszam na Masaż na ból w piątek', true) as x \gset
select pg_temp.check((select count(*) >= 1 from t_msgs() where user_id = :'ALA' and body like '%Masaż, %Wiadomość: Zapraszam na Masaż na ból w piątek%'), 'odwołanie: „Masaż, data”, a słowa obsługi zostają, jak je napisała');

-- ---------- bon z nazwą zabiegu ----------
select x->>'id' as vid from (select admin_sell_voucher(jsonb_build_object('kind', 'service', 'title', 'masaż NA ból (kręgosłup + KARK) 60 min', 'value', 170, 'serviceId', :'s', 'variantId', :'v',
  'clientId', :'ALA', 'paidWith', 'cash')) x) t \gset
reset role; set role authenticated;
\c - postgres
\ir _helpers.sql
select push_personal(:'ALA', 'info', 'Bon: Masaż na ból (kręgosłup + kark) 60 min', 'masaż NA ból (kręgosłup + KARK) 60 min · nr 7, a potem na masaż na ból i na masaż', '/bony', 'tst:1');
select pg_temp.check((select title = 'Bon: Masaż 60 min' and body = 'Masaż 60 min · nr 7, a potem na Masaż i na masaż' from push_messages where dedupe_key = 'tst:1'), 'bon: nazwa zabiegu znika, reszta zostaje, wielkość liter bez znaczenia');
update services set name = 'Relaks' where id = md5('zapiecek:s-plecy')::uuid;
select push_personal(:'ALA', 'info', 'Relaks', 'Relaksacyjny wieczór, Relaks i superrelaks', '/konto', 'tst:5');
select pg_temp.check((select title = 'Masaż' and body = 'Relaksacyjny wieczór, Masaż i superrelaks' from push_messages where dedupe_key = 'tst:5'), 'nazwa zabiegu tylko jako całe słowo');
update services set name = 'Masaż na ból' where id = md5('zapiecek:s-plecy')::uuid;
select push_personal(:'ALA', 'info', 'Forum: Masaż na ból', 'Masaż na ból — warto?', '/lawka-temat?id=1', 'tst:2');
select push_personal(:'OWNER', 'info', 'Forum: Masaż na ból', 'Masaż na ból — warto?', '/admin/lawka', 'tst:3');
select pg_temp.check((select count(*) = 2 from push_messages where dedupe_key in ('tst:2', 'tst:3') and title = 'Forum: Masaż na ból' and body = 'Masaż na ból — warto?'), 'forum: tytuły tematów bez zmian');
select push_personal(:'ALA', 'info', 'Wieczór w saunie', 'Sobota, 17:00', '/konto', 'tst:4');
select pg_temp.check((select title = 'Wieczór w saunie' from push_messages where dedupe_key = 'tst:4'), 'sauna i wydarzenia bez zmian');
select pg_temp.check((select count(*) = 0 from push_messages where dedupe_key !~ '^tst:' and (title || replace(body, 'Zapraszam na Masaż na ból w piątek', '')) ~* 'na ból'), 'nigdzie nie ma nazwy zabiegu');
-- w aplikacji nazwa zostaje
select pg_temp.check(booking_title(:'b') = 'Masaż na ból (kręgosłup + kark)', 'w aplikacji dalej pełna nazwa');
set role authenticated;
select pg_temp.expect_error($q$select massage_names_hidden('x')$q$, 'permission denied', 'funkcja pomocnicza niedostępna');
reset role;
