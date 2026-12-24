-- Testy migracji 0097: program Dukaty zawieszony. Nikt go nie włączy przypadkiem, a dane i zapisane zasady zostają.
\ir _helpers.sql
create function public.t_bal(p uuid, pr uuid) returns int language sql security definer as 'select dukat_balance(p, pr)';
create function public.t_on(pr uuid) returns boolean language sql security definer as $$ select (loyalty_settings_for(pr)->>'enabled')::boolean $$;
create function public.t_pause(on_ boolean) returns void language sql security definer as
  $$ update locations set settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('loyaltyPaused', on_) $$;
create function public.t_msgs() returns bigint language sql security definer as $$ select count(*) from push_messages where route = '/portfel' $$;
create function public.t_entries() returns bigint language sql security definer as 'select count(*) from dukat_entries';
create function public.t_expiring() returns void language sql security definer as
  $$ update dukat_entries set expires_on = voucher_today() + 10 where points > 0 $$;
create function public.t_run() returns jsonb language sql security definer as 'select loyalty_run()';
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set ANIA '00000000-0000-0000-0000-00000000d001'
select md5('zapiecek:t-ania')::uuid as tania, md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 13 hours') at time zone 'Europe/Warsaw' as mon13 \gset

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_link_therapist_account(:'tania', 'ania@example.com') as x \gset

-- ===== Bez zawieszenia: tak było, nowa osoba ma program włączony =====
select pg_temp.check(t_on(null) and t_on(:'tania'), 'bez zawieszenia program masażystki jest domyślnie włączony (stąd ta migracja)');
select pg_temp.check(t_bal(:'A', null) = 50, 'bez zawieszenia nowe konto dostało 50 dukatów na powitanie');

-- ===== Zawieszony =====
select t_pause(true) as x \gset
select pg_temp.check(not t_on(null) and not t_on(:'tania'), 'zawieszony: wyłączony Zapiecek i każdy masażysta, także z domyślnymi zasadami');
select pg_temp.expect_error($$select admin_save_loyalty_settings('{"enabled": true}')$$, 'już nie ma', 'stara aplikacja nie włączy programu Zapiecka');
select pg_temp.expect_error(format('select therapist_save_loyalty(%L)', jsonb_build_object('id', :'tania', 'enabled', true)), 'już nie ma', 'ani programu masażystki');
select pg_temp.expect_error(format('select admin_adjust_dukaty(%L, 50, %L)', :'A', 'prezent'), 'już nie ma', 'nie da się dodać dukatów ręcznie');
select pg_temp.expect_error(format('select admin_adjust_stamps(%L, 1)', :'A'), 'już nie ma', 'ani dodać pieczątki');
select pg_temp.expect_error(format('select admin_adjust_stamps(%L, -1)', :'A'), 'nie ma pieczątek', 'zdjęcie pieczątki działa jak dotąd');
select admin_save_loyalty_settings('{"minRedeem": 200}') as x \gset
select pg_temp.check((select (:'x'::jsonb->>'minRedeem')::int = 200 and not (:'x'::jsonb->>'enabled')::boolean), 'inne zasady da się zapisać, program zostaje wyłączony');

select t_entries() as e0, t_msgs() as m0 \gset
set test.uid = :'A';
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, :'tania'::uuid, :'mon13'::timestamptz, '{}', null, :'v60'::uuid) as ba \gset
set test.uid = :'OWNER';
select admin_settle_booking(:'ba', 170, 'cash') as s \gset
select pg_temp.check(t_entries() = :e0 and t_msgs() = :m0 and t_bal(:'A', :'tania') = 0, 'rozliczona wizyta: bez dukatów i bez wiadomości o nich');
select pg_temp.check(coalesce((:'s'::jsonb->>'points')::int, 0) = 0, 'odpowiedź rozliczenia: 0 dukatów');
select pg_temp.check(t_bal(:'A', null) = 50, 'dukaty zebrane wcześniej zostają');

-- ===== Przypomnienie o ważności =====
select t_expiring() as x \gset
select t_run() as r1 \gset
select pg_temp.check((:'r1'::jsonb->>'reminders')::int = 0, 'zawieszony: bez wiadomości „Dukaty wkrótce przepadną”');

-- ===== Koniec zawieszenia =====
select t_pause(false) as x \gset
select pg_temp.check(t_on(:'tania'), 'po zdjęciu zawieszenia wraca to, co było zapisane u masażystki');
select admin_save_loyalty_settings('{"enabled": true}') as x \gset
select pg_temp.check((:'x'::jsonb->>'enabled')::boolean and (:'x'::jsonb->>'minRedeem')::int = 200, 'właściciel znowu może włączyć program, zasady zostały');

-- ===== Dostęp =====
select pg_temp.expect_error('select loyalty_paused()', 'permission denied', 'funkcja pomocnicza niedostępna z aplikacji');