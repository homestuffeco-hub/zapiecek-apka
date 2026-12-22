-- Testy migracji 0055: w godzinach wydarzenia nie ma wynajmu sauny ani jacuzzi; poza nimi prośba przechodzi bez zamykania wieczoru;
-- właściciel nie przyjmie wynajmu na wydarzenie; wydarzenie na wynajęty termin tylko za zgodą (0056, event_rental.sql).
\ir _helpers.sql
-- sauna czynna całą dobę: godziny pracy ograniczają wynajem klienta (0075), sprawdza je sauna_hours.sql
update availability_rules set start_time = '00:00', end_time = '24:00' where resource_id = (select zone_id from sauna_config());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
select ((now() at time zone 'Europe/Warsaw')::date + 5)::text as d5 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 6)::text as d6 \gset
select ((now() at time zone 'Europe/Warsaw')::date + 12)::text as d12 \gset
create function public.t_req(p_key text, p_date text, p_time text) returns jsonb language sql as
  $f$ select submit_private_sauna(jsonb_build_object('packages', jsonb_build_array(p_key), 'people', 4, 'date', p_date, 'time', p_time, 'name', 'Jan', 'phone', '600100200')) $f$;
create function public.t_busy(p_from timestamptz, p_to timestamptz) returns boolean language sql as
  $f$ select exists (select 1 from jsonb_array_elements(app_rental()->'busy') b where (b->>'start')::timestamptz = p_from and (b->>'end')::timestamptz = p_to) $f$;
grant execute on function public.t_req(text, text, text), public.t_busy(timestamptz, timestamptz) to public;

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select app_events()->'types'->0->>'id' as t \gset
select jsonb_build_object('typeId', :'t', 'title', 'Niedzielny Chill', 'description', '', 'start', pg_temp.at(:'d5'::date, '16:00'), 'end', pg_temp.at(:'d5'::date, '22:00'), 'capacity', 20, 'price', 50) as base \gset
select admin_save_event(:'base'::jsonb) as ev \gset
reset role; reset test.uid;

-- ---------- klient ----------
set role anon;
select pg_temp.check(t_busy(pg_temp.at(:'d5'::date, '16:00'), pg_temp.at(:'d5'::date, '22:00')), 'wydarzenie jest wśród zajętych godzin wynajmu');
select pg_temp.check(not (app_rental()->'busy'->0 ? 'title'), 'zajęty termin bez nazwy wydarzenia');
select pg_temp.expect_error(format('select t_req(%L, %L, %L)', 'dry', :'d5', '18:00'), 'jest wydarzenie', 'sauna sucha w czasie wydarzenia — odrzucona');
select pg_temp.expect_error(format('select t_req(%L, %L, %L)', 'wet', :'d5', '14:00'), 'jest wydarzenie', 'sauna mokra zachodząca na początek — odrzucona');
select pg_temp.expect_error(format('select t_req(%L, %L, %L)', 'jacuzzi', :'d5', '19:00'), 'jest wydarzenie', 'jacuzzi w czasie wydarzenia — odrzucone');
select pg_temp.check((t_req('dry', :'d5', '13:00')->>'id') is not null, 'wynajem kończący się równo z początkiem wydarzenia — przyjęty');
select t_req('dry', :'d6', '18:00')->>'id' as r6 \gset
select pg_temp.check(:'r6' is not null, 'dzień bez wydarzenia: prośba wieczorem bez zamykania wieczoru');
reset role;

-- ---------- właściciel ----------
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.expect_error(format('select admin_accept_inquiry(%L::uuid, %L, %L)', :'r6', pg_temp.at(:'d5'::date, '17:00'), pg_temp.at(:'d5'::date, '20:00')),
  'Niedzielny Chill', 'przyjęcie wynajmu w czasie wydarzenia bez gości — odrzucone, z nazwą');
select submit_venue_inquiry('{"name": "Jan Firma", "phone": "600100200"}') as rv \gset
select pg_temp.expect_error(format('select admin_accept_inquiry(%L::uuid, %L, %L)', :'rv', pg_temp.at(:'d5'::date, '10:00'), pg_temp.at(:'d5'::date, '23:00')),
  'Niedzielny Chill', 'cały obiekt w czasie wydarzenia — odrzucone');
select pg_temp.check((select status from jsonb_to_recordset(admin_inquiries()) as x(id uuid, status text) where id = :'r6') = 'new', 'po odmowie prośba dalej czeka');
select pg_temp.check(admin_accept_inquiry(:'r6', pg_temp.at(:'d6'::date, '18:00'), pg_temp.at(:'d6'::date, '21:00')) is not null, 'wolny termin: wynajem przyjęty');
select pg_temp.check(t_busy(pg_temp.at(:'d6'::date, '18:00'), pg_temp.at(:'d6'::date, '21:00')), 'potwierdzony wynajem dalej wśród zajętych');
select pg_temp.expect_error(format('select admin_save_event(%L)', :'base'::jsonb || jsonb_build_object('start', pg_temp.at(:'d6'::date, '19:00'), 'end', pg_temp.at(:'d6'::date, '23:00'))),
  'sauna jest wynajęta', 'nowe wydarzenie na wynajęty termin — odrzucone');
select pg_temp.expect_error(format('select admin_save_event(%L)', :'base'::jsonb || jsonb_build_object('id', :'ev', 'start', pg_temp.at(:'d6'::date, '19:00'), 'end', pg_temp.at(:'d6'::date, '23:00'))),
  'sauna jest wynajęta', 'przeniesienie wydarzenia na wynajęty termin — odrzucone');
select pg_temp.expect_error(format('select admin_duplicate_event(%L::uuid, 1)', :'ev'), 'sauna jest wynajęta', 'powielenie na wynajęty termin — odrzucone');
select pg_temp.check(admin_save_event(:'base'::jsonb || jsonb_build_object('id', :'ev', 'title', 'Chill')) = :'ev'::uuid, 'zmiana nazwy bez zmiany terminu przechodzi');
select pg_temp.check(admin_duplicate_event(:'ev', 7) is not null, 'powielenie na wolny termin przechodzi');
select pg_temp.check(t_busy(pg_temp.at(:'d12'::date, '16:00'), pg_temp.at(:'d12'::date, '22:00')), 'kopia też zajmuje saunę');
-- odwołane (usunięte) wydarzenie zwalnia godziny
select admin_remove_event(:'ev');
select pg_temp.check(not t_busy(pg_temp.at(:'d5'::date, '16:00'), pg_temp.at(:'d5'::date, '22:00')), 'usunięte wydarzenie zwalnia godziny');
reset role; reset test.uid;

-- ---------- dzień zamknięty ręcznie w Panelu (0067) ----------
select ((now() at time zone 'Europe/Warsaw')::date + 8)::text as d8 \gset
set role authenticated;
set test.uid = :'OWNER';
select t_req('dry', :'d8', '11:00')->>'id' as r8 \gset
select admin_set_sauna_evening(:'d8'::date, false) as closed \gset
reset role; reset test.uid;
set role anon;
select pg_temp.check(t_busy(pg_temp.at(:'d8'::date, '00:00'), pg_temp.at(:'d8'::date + 1, '00:00')), 'zamknięty dzień jest zajęty w całości');
select pg_temp.expect_error(format('select t_req(%L, %L, %L)', 'dry', :'d8', '18:00'), 'sauna jest zamknięta', 'prośba w godzinach zamkniętego wieczoru - odrzucona');
select pg_temp.expect_error(format('select t_req(%L, %L, %L)', 'jacuzzi', :'d8', '11:00'), 'sauna jest zamknięta', 'prośba rano w zamkniętym dniu - odrzucona');
reset role;
set role authenticated;
set test.uid = :'OWNER';
select pg_temp.check(admin_accept_inquiry(:'r8', pg_temp.at(:'d8'::date, '11:00'), pg_temp.at(:'d8'::date, '14:00')) is not null, 'właściciel może przyjąć wcześniejszą prośbę mimo zamknięcia');
select admin_set_sauna_evening(:'d8'::date, true) as opened \gset
reset role; reset test.uid;
set role anon;
select pg_temp.check((t_req('dry', :'d8', '18:00')->>'id') is not null, 'po otwarciu dnia prośba przechodzi');
reset role;
