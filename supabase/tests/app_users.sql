-- Testy migracji 0040: licznik użytkowników aplikacji w Panelu właściciela (admin_app_users).
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, last_sign_in_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), now());
insert into auth.users (id, email, email_confirmed_at, last_sign_in_at) values ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), now() - interval '2 days');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"provider": "google"}');
insert into auth.users (id, email, email_confirmed_at, last_sign_in_at) values ('00000000-0000-0000-0000-00000000c003', 'jan@example.com', now(), now() - interval '20 days');
update profiles set created_at = now() - interval '40 days' where id = '00000000-0000-0000-0000-00000000c003';
insert into push_tokens (token, user_id, platform, last_seen_at) values
  ('ExponentPushToken[aaaaaaaaaaaa]', '00000000-0000-0000-0000-00000000c002', 'android', now() - interval '1 day'),
  ('ExponentPushToken[bbbbbbbbbbbb]', '00000000-0000-0000-0000-00000000c002', 'android', now() - interval '1 day');
insert into push_tokens (token, user_id, platform, last_seen_at, disabled_at) values
  ('ExponentPushToken[cccccccccccc]', '00000000-0000-0000-0000-00000000c003', 'android', now() - interval '60 days', now());
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'

\c - tester
\ir _helpers.sql
set role anon;
select pg_temp.expect_error($q$select admin_app_users()$q$, 'permission denied', 'niezalogowany nie widzi liczników');
reset role;
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error($q$select admin_app_users()$q$, 'Tylko właściciel', 'klient nie widzi liczników');
set test.uid = :'OWNER';
create temp table r as select admin_app_users() as j;
select pg_temp.check((select (j->>'accounts')::int = 4 from r), 'wszystkie konta: 4');
select pg_temp.check((select (j->>'clients')::int = 3 from r), 'konta klientów: 3 (bez właściciela)');
select pg_temp.check((select (j->>'clientsNew7')::int = 2 from r), 'nowi klienci w 7 dni: 2');
select pg_temp.check((select (j->>'phones')::int = 2 from r), 'telefony z aplikacją: 2 (bez wyłączonego)');
select pg_temp.check((select (j->>'peopleWithApp')::int = 1 from r), 'osoby z aplikacją: 1');
select pg_temp.check((select (j->>'active7')::int = 3 from r), 'aktywni 7 dni: właściciel, Ala (logowanie), Ola (telefon)');
select pg_temp.check((select (j->>'active30')::int = 4 from r), 'aktywni 30 dni: 4');
select pg_temp.check((select (j->'methods'->>'google')::int = 2 and (j->'methods'->>'email')::int = 2 from r), 'Google 2, e-mail 2');
reset role; reset test.uid;
