-- Testy migracji 0053: akceptacja zasad forum przed pierwszym wpisem (wymóg Google Play).
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola"}');
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
\set NOBODY '00000000-0000-0000-0000-000000000999'

\c - tester
\ir _helpers.sql
set role anon;
select pg_temp.check(app_forum()->'me'->>'acceptedRules' = 'false' and length(app_forum()->>'rules') > 20, 'bez logowania: zasady widać, akceptacji brak');
select pg_temp.expect_error($q$select forum_accept_rules()$q$, 'permission denied', 'niezalogowany nie akceptuje');
reset role;

set role authenticated;
set test.uid = :'A';
select pg_temp.check(app_forum()->'me'->>'acceptedRules' = 'false', 'nowe konto: zasady jeszcze niezaakceptowane');
select forum_accept_rules() as t1 \gset
select pg_temp.check(app_forum()->'me'->>'acceptedRules' = 'true', 'po akceptacji forum o niej pamięta');
select pg_sleep(0.05) \gset
select pg_temp.check(forum_accept_rules() = :'t1'::timestamptz, 'druga akceptacja nie zmienia daty pierwszej');
select pg_temp.check(forum_new_topic('{"section": "luzne", "title": "Dzień dobry", "body": "Pierwszy wpis"}') is not null, 'po akceptacji można pisać');
set test.uid = :'B';
select pg_temp.check(app_forum()->'me'->>'acceptedRules' = 'false', 'akceptacja jednej osoby nie liczy się za inną');
select pg_temp.check(forum_new_topic('{"section": "luzne", "title": "Starsza aplikacja", "body": "Bez ekranu zasad"}') is not null, 'starsza aplikacja nadal działa');
set test.uid = :'NOBODY';
select pg_temp.expect_error($q$select forum_accept_rules()$q$, 'Nie ma takiego konta', 'konto bez profilu: zrozumiały błąd');
reset role; reset test.uid;
