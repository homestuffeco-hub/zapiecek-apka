-- Testy migracji 0011: ustawienia klienta (promocje push/SMS/e-mail z historią, powiadomienia o wydarzeniach).
\ir _helpers.sql
-- rejestracja z formularza: push i e-mail włączone, SMS wyłączony; śmieci w metadanych są pomijane
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('00000000-0000-0000-0000-00000000c001', 'klientka@example.com', now(),
  '{"full_name": "Klientka", "consents": {"marketing_push": true, "marketing_sms": false, "marketing_email": true, "terms": true, "marketing_xxx": true, "marketing_push2": "tak"}}');
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000c002', 'klient.b@example.com', now());
select pg_temp.check((select count(*) from consents where user_id = '00000000-0000-0000-0000-00000000c001') = 3
  and (select bool_and(document_version = 'v1-rejestracja') from consents where user_id = '00000000-0000-0000-0000-00000000c001'),
  'rejestracja zapisuje 3 ustawienia z datą (bez śmieci z formularza)');
select pg_temp.check((select count(*) from consents where user_id = '00000000-0000-0000-0000-00000000c002') = 0, 'bez ustawień w formularzu — brak wpisów');
update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-00000000c002';
select pg_temp.check((select count(*) from consents) = 3, 'potwierdzenie e-maila nie dubluje wpisów');
\set CL '00000000-0000-0000-0000-00000000c001'
\set CLB '00000000-0000-0000-0000-00000000c002'

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'CL';
select pg_temp.check(app_my_settings()->'consents' = '{"marketing_push": true, "marketing_sms": false, "marketing_email": true}'::jsonb
  and (app_my_settings()->'notify'->>'events')::boolean, 'klientka widzi swoje ustawienia; wydarzenia domyślnie włączone');
select set_my_consent('marketing_sms', true);
select set_my_consent('marketing_push', false);
select pg_temp.check(app_my_settings()->'consents' = '{"marketing_push": false, "marketing_sms": true, "marketing_email": true}'::jsonb, 'zmiany zapisane');
select pg_temp.check((select count(*) from consents where kind = 'marketing_sms') = 2, 'historia zmian zostaje (2 wpisy SMS)');
select pg_temp.expect_error($q$select set_my_consent('terms', true)$q$, 'Nieznane ustawienie', 'tylko 3 przełączniki promocji');
select pg_temp.expect_error($q$select set_my_consent('marketing_sms', null)$q$, 'Brak wartości', 'pusta wartość odrzucona');
select set_my_notification('events', false);
select pg_temp.check(not (app_my_settings()->'notify'->>'events')::boolean, 'powiadomienia o wydarzeniach wyłączone');
select set_my_notification('events', true);
select pg_temp.check((app_my_settings()->'notify'->>'events')::boolean, 'i z powrotem włączone');
select pg_temp.expect_error($q$select set_my_notification('promotions', true)$q$, 'Nieznane ustawienie', 'nieznane powiadomienie odrzucone');
set test.uid = :'CLB';
select pg_temp.check(app_my_settings()->'consents' = '{}'::jsonb, 'inny klient nie widzi cudzych ustawień');
reset role;
reset test.uid;
set role anon;
select pg_temp.expect_error($q$select app_my_settings()$q$, 'permission denied', 'niezalogowany: brak ustawień');
select pg_temp.expect_error($q$select set_my_consent('marketing_sms', true)$q$, 'permission denied', 'niezalogowany nic nie zmieni');
reset role;
