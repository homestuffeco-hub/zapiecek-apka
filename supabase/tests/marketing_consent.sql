-- Testy migracji 0093: wyłączone „Wiadomości od Zapiecka” naprawdę zatrzymują promocje (polityka prywatności, punkty 8 i 12: „także do
-- skrzynki w aplikacji”), a załatwione zgłoszenia z forum kasują się po 12 miesiącach (punkt 9).
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{"full_name": "Paweł Właściciel"}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Kot"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set OLA '00000000-0000-0000-0000-00000000c002'
select (now() at time zone 'Europe/Warsaw')::date as today \gset
create function public.t_got(p_user uuid, p_like text) returns bigint language sql security definer as
  $$ select count(*) from push_messages where user_id = p_user and (title like p_like or dedupe_key like p_like) $$;
create function pg_temp.clock(p_day date, p_time time) returns void language sql as
  $$ select set_config('push.test_now', pg_temp.at(p_day, p_time)::text, false) $$;
-- masaż, który skończył się 4 godziny przed południem dnia próby
create function public.t_visit(p_client uuid, p_provider text, p_start timestamptz) returns uuid language plpgsql security definer set search_path = public as $$
declare b uuid; r uuid;
begin
  insert into resources (location_id, kind, name) values (current_location(), 'massage_room', 'Gabinet ' || gen_random_uuid()) returning id into r;
  insert into bookings (location_id, client_id, status, created_at) values (current_location(), p_client, 'confirmed', p_start - interval '3 days') returning id into b;
  insert into booking_items (booking_id, service_id, variant_id, unit_price) values (b, md5('zapiecek:s-relaks')::uuid, md5('zapiecek:v-relaks-60')::uuid, 170);
  insert into resource_reservations (booking_id, resource_id, provider_id, during) values (b, r, md5('zapiecek:t-' || p_provider)::uuid, tstzrange(p_start, p_start + interval '1 hour', '[)'));
  return b;
end $$;

-- ===== 1. kampanie =====
set role authenticated; set test.uid = :'OLA';
select set_my_consent('marketing_push', false);
set test.uid = :'OWNER';
select admin_set_push_automation('last_minute', false);
select admin_set_push_automation('nudge', false);
select pg_temp.clock(:'today', '12:00');
select pg_temp.check(admin_push_audience('promotions', 'all') @> '{"total": 3, "inbox": 2, "optedOut": 1}', 'zasięg promocji: Ola z wyłączoną zgodą się nie liczy');
select pg_temp.check(admin_push_audience('info', 'all') @> '{"total": 3, "inbox": 3, "optedOut": 0}', 'ważna informacja nadal dla wszystkich');
select admin_send_push('{"topic": "promotions", "title": "Promka masaż", "body": "Taniej w tym tygodniu."}')->>'recipients' as n \gset
select admin_send_push('{"topic": "events", "title": "Promka wieczór", "body": "Sobota, 19:00."}') is null as x \gset
select admin_send_push('{"topic": "info", "title": "Info: jutro zamknięte", "body": "Awaria pieca."}') is null as x \gset
select pg_temp.check(:'n' = '2' and t_got(:'ALA', 'Promka%') = 2 and t_got(:'OLA', 'Promka%') = 0, 'promocja i wydarzenie nie trafiają nawet do skrzynki w aplikacji');
select pg_temp.check(t_got(:'OLA', 'Info:%') = 1, 'ważna informacja trafia także do Oli');

-- ===== 2. prośba o opinię =====
select admin_save_review_settings('{"googleUrl": "https://g.page/r/CzapiecekABC/review", "delayHours": 3}') is null as x \gset
reset role; reset test.uid;
select t_visit(:'ALA', 'ania', pg_temp.at(:'today', '07:00')) as ba \gset
select t_visit(:'OLA', 'siergiej', pg_temp.at(:'today', '07:00')) as bo \gset
select push_tick()->>'reviews' as rv \gset
select pg_temp.check(:'rv' = '1' and t_got(:'ALA', 'review:%') = 1 and t_got(:'OLA', 'review:%') = 0, 'prośba o opinię tylko dla osoby ze zgodą');

-- ===== 3. urodziny: prezent dla obu, życzenia tylko ze zgodą =====
update profiles set birth_date = (:'today'::date - interval '30 years')::date where id in (:'ALA', :'OLA');
select push_tick()->'loyalty'->>'birthdays' as bd \gset
select pg_temp.check((select count(*) from dukat_entries where kind = 'birthday' and client_id in (:'ALA', :'OLA')) = 2, 'prezent urodzinowy dostają obie osoby');
select pg_temp.check(t_got(:'ALA', 'bday:%') = 1 and t_got(:'OLA', 'bday:%') = 0, 'życzenia tylko dla osoby ze zgodą');

-- ===== 4. przypomnienie o wizycie idzie zawsze; zgoda włączona z powrotem działa od razu =====
select t_visit(:'OLA', 'siergiej', pg_temp.at(:'today'::date + 1, '11:00')) as bj \gset
select push_tick() is null as x \gset
select pg_temp.check(t_got(:'OLA', 'r24:%') = 1, 'przypomnienie o wizycie przychodzi mimo wyłączonych promocji');
set role authenticated; set test.uid = :'OLA';
select set_my_consent('marketing_push', true);
set test.uid = :'OWNER';
select pg_temp.check(admin_push_audience('promotions', 'all') @> '{"inbox": 3, "optedOut": 0}', 'po włączeniu zgody Ola znowu dostaje promocje');
select pg_temp.expect_error(format('select marketing_ok(%L)', :'OLA'), 'permission denied', 'cudzej zgody nie da się podejrzeć z aplikacji');

-- ===== 5. zgłoszenia z forum =====
reset role; reset test.uid; reset push.test_now;
insert into forum_topics (id, location_id, section, author_id, title, body) values
  ('90000000-0000-0000-0000-000000000001', md5('zapiecek:location')::uuid, 'luzne', :'ALA', 'Stary', 'Treść'),
  ('90000000-0000-0000-0000-000000000002', md5('zapiecek:location')::uuid, 'luzne', :'ALA', 'Nowszy', 'Treść'),
  ('90000000-0000-0000-0000-000000000003', md5('zapiecek:location')::uuid, 'luzne', :'ALA', 'Otwarty', 'Treść');
insert into forum_reports (topic_id, reporter_id, reason, created_at, resolved_at) values
  ('90000000-0000-0000-0000-000000000001', :'OLA', 'spam', now() - interval '14 months', now() - interval '12 months 1 day'),
  ('90000000-0000-0000-0000-000000000002', :'OLA', 'spam', now() - interval '14 months', now() - interval '11 months'),
  ('90000000-0000-0000-0000-000000000003', :'OLA', 'spam', now() - interval '14 months', null);
select erase_due_inquiries() is null as x \gset
select pg_temp.check((select array_agg(t.title order by t.title) from forum_reports r join forum_topics t on t.id = r.topic_id) = array['Nowszy', 'Otwarty'],
  'nocą znika tylko zgłoszenie załatwione ponad 12 miesięcy temu');
select pg_temp.check((select count(*) from forum_topics where title in ('Stary', 'Nowszy', 'Otwarty')) = 3, 'same wpisy na forum zostają');
