-- Testy migracji 0063: konto założone na cudzy e-mail nie daje dostępu, gdy prawdziwa osoba wejdzie przez Google.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into owner_invites (email) values ('szef@zapiecek.test') on conflict do nothing;

-- ---------- obca osoba zakłada konta hasłem na cudze adresy ----------
\c - tester
\ir _helpers.sql
set role anon;
select pg_temp.check(register_with_password('{"email": "ofiara@example.com", "password": "hasloobcego1", "name": "Obcy Ktoś"}') = 'ok', 'zakładanie konta hasłem działa jak dotąd');
select register_with_password('{"email": "masazysta@example.com", "password": "hasloobcego1", "name": "Obcy Ktoś"}') as x \gset
select register_with_password('{"email": "szef@zapiecek.test", "password": "hasloobcego1", "name": "Obcy Ktoś"}') as x \gset
select register_with_password('{"email": "zwykla@example.com", "password": "mojehaslo123", "name": "Zwykła Klientka"}') as x \gset
reset role;

\c - postgres
\ir _helpers.sql
select id as ofiara from auth.users where email = 'ofiara@example.com' \gset
select id as masaz from auth.users where email = 'masazysta@example.com' \gset
select id as szef from auth.users where email = 'szef@zapiecek.test' \gset
select id as zwykla from auth.users where email = 'zwykla@example.com' \gset
update auth.users set phone = '48500500500' where id = :'ofiara';
insert into auth.identities (user_id, provider, provider_id, identity_data) values (:'ofiara', 'phone', 'p-1', '{"phone": "48500500500"}');
insert into auth.sessions (user_id) values (:'ofiara'), (:'ofiara'), (:'zwykla');
insert into auth.webauthn_credentials (user_id) values (:'ofiara');
insert into push_tokens (token, user_id) values ('ExponentPushToken[telefonobcego1]', :'ofiara'), ('ExponentPushToken[telefonzwykla1]', :'zwykla');

-- ---------- masażysta: samo hasło nie dowodzi adresu ----------
select pg_temp.expect_error($q$select admin_link_therapist_account(md5('zapiecek:t-darek')::uuid, 'masazysta@example.com')$q$, 'Kontynuuj z Google',
  'konto założone hasłem — właściciel nie połączy go z masażystą');
select pg_temp.check((select role from profiles where id = :'masaz') = 'client' and (select profile_id from providers where id = md5('zapiecek:t-darek')::uuid) is null,
  'obca osoba nie dostała roli masażysty');

-- ---------- tożsamość z INNYM adresem niczego nie dowodzi ----------
insert into auth.identities (user_id, provider, provider_id, identity_data) values (:'masaz', 'google', 'g-obcy', '{"email": "obcy@gmail.com"}');
select pg_temp.check((select encrypted_password is not null from auth.users where id = :'masaz'), 'Google z innym adresem nie czyści konta');
select pg_temp.expect_error($q$select admin_link_therapist_account(md5('zapiecek:t-darek')::uuid, 'masazysta@example.com')$q$, 'Kontynuuj z Google',
  'Google z innym adresem nie wystarcza do połączenia masażysty');

-- ---------- prawdziwe osoby wchodzą przez Google (Supabase dołącza tożsamość do istniejącego konta) ----------
insert into auth.identities (user_id, provider, provider_id, identity_data) values
  (:'ofiara', 'google', 'g-1', '{"email": "Ofiara@Example.com"}'),
  (:'masaz', 'google', 'g-2', '{"email": "masazysta@example.com"}'),
  (:'szef', 'google', 'g-3', '{"email": "szef@zapiecek.test"}');
select pg_temp.check((select encrypted_password is null from auth.users where id = :'ofiara'), 'hasło obcej osoby przestaje działać');
select pg_temp.check((select count(*) from auth.sessions where user_id = :'ofiara') = 0, 'otwarte sesje obcej osoby zamknięte');
select pg_temp.check((select phone is null from auth.users where id = :'ofiara')
  and not exists (select 1 from auth.identities where user_id = :'ofiara' and provider = 'phone'), 'numer telefonu obcej osoby odpięty');
select pg_temp.check(not exists (select 1 from auth.webauthn_credentials where user_id = :'ofiara'), 'klucz dostępu obcej osoby usunięty');
select pg_temp.check(not exists (select 1 from push_tokens where user_id = :'ofiara'), 'telefon obcej osoby nie dostaje powiadomień');
select pg_temp.check((select count(*) from auth.identities where user_id = :'ofiara' and provider = 'google') = 1, 'logowanie przez Google zostaje');
select pg_temp.check(admin_link_therapist_account(md5('zapiecek:t-darek')::uuid, 'Masazysta@example.com') = 'linked', 'po wejściu przez Google masażystę można połączyć');
-- 0089: Google obcej osoby, dopięte wcześniej do tego samego konta, otwierałoby je dalej
select pg_temp.check((select array_agg(provider_id order by provider_id) from auth.identities where user_id = :'masaz' and provider <> 'email') = array['g-2']
  and (select count(*) from auth.identities where user_id = :'masaz' and provider = 'email') = 1, 'Google obcej osoby (inny adres) odpięte, prawdziwe zostaje');
update auth.users set last_sign_in_at = now() where id = :'szef';
select pg_temp.check((select role from profiles where id = :'szef') = 'client', 'konto zajęte wcześniej hasłem dalej nie zostaje właścicielem');

-- ---------- nikomu innemu nic nie znika ----------
select pg_temp.check((select encrypted_password is not null from auth.users where id = :'zwykla')
  and (select count(*) from auth.sessions where user_id = :'zwykla') = 1 and exists (select 1 from push_tokens where user_id = :'zwykla'),
  'zwykłe konto z hasłem bez zmian');
-- po potwierdzeniu przez Google właściciel konta ustawia własne hasło, potem dołącza Facebooka: hasło zostaje
insert into push_tokens (token, user_id) values ('ExponentPushToken[telefonofiary]', :'ofiara');
update auth.users set encrypted_password = 'nowe-haslo-wlasciciela' where id = :'ofiara';
select pg_temp.check(exists (select 1 from push_tokens where user_id = :'ofiara'), 'pierwsze hasło na koncie z Google nie wyłącza powiadomień');
insert into auth.sessions (user_id) values (:'ofiara');
insert into auth.identities (user_id, provider, provider_id, identity_data) values (:'ofiara', 'facebook', 'f-1', '{"email": "ofiara@example.com"}');
select pg_temp.check((select encrypted_password from auth.users where id = :'ofiara') = 'nowe-haslo-wlasciciela'
  and (select count(*) from auth.sessions where user_id = :'ofiara') = 1, 'hasło ustawione po potwierdzeniu adresu zostaje');
-- 0089: „Nie pamiętam hasła” oddaje konto prawdziwej osobie bez udziału Google: telefony zapisane wcześniej milkną
update auth.users set updated_at = now() where id = :'zwykla';
select pg_temp.check(exists (select 1 from push_tokens where user_id = :'zwykla'), 'inna zmiana konta nie wyłącza powiadomień');
update auth.users set encrypted_password = 'haslo-z-linku-w-mailu' where id = :'zwykla';
select pg_temp.check(not exists (select 1 from push_tokens where user_id = :'zwykla'), 'po zmianie hasła dawne telefony nie dostają powiadomień');
-- konto bez hasła: numer telefonu mógł dopiąć sam klient i może to być jego jedyna droga logowania
insert into auth.users (id, email, email_confirmed_at, phone, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000f002', 'telefon@example.com', now(), '48600600600', '{"provider": "phone"}');
insert into push_tokens (token, user_id) values ('ExponentPushToken[telefonklienta]', '00000000-0000-0000-0000-00000000f002');
insert into auth.identities (user_id, provider, provider_id, identity_data) values ('00000000-0000-0000-0000-00000000f002', 'google', 'g-4', '{"email": "telefon@example.com"}');
select pg_temp.check((select phone = '48600600600' from auth.users where id = '00000000-0000-0000-0000-00000000f002')
  and (select count(*) from auth.identities where user_id = '00000000-0000-0000-0000-00000000f002') = 2
  and exists (select 1 from push_tokens where user_id = '00000000-0000-0000-0000-00000000f002'), 'konto bez hasła: telefon klienta zostaje');
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values ('00000000-0000-0000-0000-00000000f001', 'nowy@gmail.com', now(), '{"provider": "google"}');
select pg_temp.check((select role from profiles where id = '00000000-0000-0000-0000-00000000f001') = 'client', 'nowe konto przez Google zakłada się jak dotąd');

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000f001';
select pg_temp.expect_error($q$select admin_link_therapist_account(md5('zapiecek:t-ania')::uuid, 'nowy@gmail.com')$q$, 'Tylko właściciel', 'klient nie łączy kont masażystów');
select pg_temp.check(not has_function_privilege('authenticated', 'drop_unproven_access()', 'execute')
  and not has_function_privilege('anon', 'admin_link_therapist_account(uuid, text)', 'execute'), 'funkcje bez zbędnego dostępu z aplikacji');
