-- Testy migracji 0030: jedno logowanie dla wszystkich (Facebook, Google, WhatsApp, e-mail z hasłem bez potwierdzania).
\ir _helpers.sql
-- e-mail z hasłem (bez potwierdzenia), Google z imieniem w „name”, WhatsApp (sam telefon), Facebook
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000e001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}', '{"provider": "email"}'),
  ('00000000-0000-0000-0000-00000000e002', 'bartek@gmail.com', now(), '{"name": "Bartek Zieliński"}', '{"provider": "google"}');
insert into auth.users (id, email, phone, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000e003', null, '48600100200', '{}', '{"provider": "phone"}');
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000e004', 'cyryl@example.com', now(), '{"full_name": "Cyryl Facebookowy"}', '{"provider": "facebook"}');
select pg_temp.check((select full_name from profiles where id = '00000000-0000-0000-0000-00000000e002') = 'Bartek Zieliński', 'Google: imię z pola „name”');
select pg_temp.check((select phone from profiles where id = '00000000-0000-0000-0000-00000000e003') = '+48600100200'
  and (select email from profiles where id = '00000000-0000-0000-0000-00000000e003') is null, 'WhatsApp: profil z telefonem, bez e-maila');

-- ---------- właściciel tylko przez Google/Facebook jako PIERWSZY sposób logowania ----------
insert into owner_invites (email) values ('szef@gmail.com'), ('szef2@gmail.com') on conflict do nothing;
-- obcy zakłada konto e-mailem z hasłem na adres właściciela — nie zostaje właścicielem
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000e010', 'szef@gmail.com', now(), '{}', '{"provider": "email"}');
select pg_temp.check((select role from profiles where id = '00000000-0000-0000-0000-00000000e010') = 'client', 'konto e-mail z hasłem na zaproszony adres — NIE właściciel');
-- ten sam adres dołączony potem przez Google (Supabase łączy konta) — dalej nie właściciel (pierwszy był e-mail)
insert into auth.identities (user_id, provider, provider_id, identity_data)
  values ('00000000-0000-0000-0000-00000000e010', 'google', 'g-1', '{"email": "szef@gmail.com"}');
update auth.users set last_sign_in_at = now() where id = '00000000-0000-0000-0000-00000000e010';
select pg_temp.check((select role from profiles where id = '00000000-0000-0000-0000-00000000e010') = 'client', 'konto „zajęte” wcześniej hasłem — Google go nie awansuje');
-- prawdziwy właściciel: pierwsze logowanie przez Google
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000e011', 'szef2@gmail.com', now(), '{"full_name": "Paweł"}', '{"provider": "google"}');
select pg_temp.check((select role from profiles where id = '00000000-0000-0000-0000-00000000e011') = 'admin', 'zaproszony adres przez Google — właściciel od razu');
-- zaproszenie po fakcie (konto Facebook już istnieje)
select pg_temp.check(admin_invite_owner('cyryl@example.com') = 'promoted', 'zaproszenie istniejącego konta z Facebooka — awans');
select pg_temp.check(admin_invite_owner('ala@example.com') = 'invited', 'zaproszenie konta e-mail z hasłem — tylko zaproszenie, bez awansu');

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000e003';
select pg_temp.check(app_me()->>'phone' = '+48600100200' and app_me()->'methods' = '["phone"]'::jsonb and app_me() ? 'createdAt',
  'app_me: telefon, sposób logowania, data założenia');
select pg_temp.check(app_me()->>'fullName' is null, 'konto z WhatsAppa bez imienia');
select pg_temp.expect_error($q$select set_my_name('A')$q$, 'co najmniej 2', 'imię za krótkie');
select pg_temp.check(set_my_name('  Ewa   Kowalska ') = 'Ewa Kowalska', 'klient sam wpisuje imię');
select pg_temp.check(app_me()->>'fullName' = 'Ewa Kowalska', 'imię zapisane');
select pg_temp.expect_error($q$select owner_promote('00000000-0000-0000-0000-00000000e003')$q$, 'permission denied', 'awans niedostępny z aplikacji');
select pg_temp.expect_error($q$select admin_link_therapist_account(md5('zapiecek:t-darek')::uuid, '600100200')$q$, 'Tylko właściciel', 'klient nie łączy kont masażystów');
reset role; reset test.uid;
set role anon;
select pg_temp.expect_error($q$select set_my_name('Ewa')$q$, 'permission denied', 'bez logowania — bez imienia');
reset role;

-- ---------- masażysta po e-mailu albo telefonie (WhatsApp) ----------
set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000e011';
select pg_temp.check(admin_link_therapist_account(md5('zapiecek:t-darek')::uuid, '600 100 200') = 'linked', 'masażysta po numerze telefonu (WhatsApp)');
select pg_temp.check((select x->>'accountEmail' from jsonb_array_elements(app_catalog(true)->'therapists') x where x->>'id' = md5('zapiecek:t-darek')::uuid::text) = '+48600100200',
  'panel pokazuje numer konta masażysty');
select pg_temp.expect_error($q$select admin_link_therapist_account(md5('zapiecek:t-siergiej')::uuid, 'ALA@example.com')$q$, 'Kontynuuj z Google', 'konto z samym hasłem — najpierw wejście przez Google (0063)');
select pg_temp.check(admin_link_therapist_account(md5('zapiecek:t-siergiej')::uuid, 'BARTEK@gmail.com') = 'linked', 'masażysta po e-mailu (konto Google)');
select pg_temp.expect_error($q$select admin_link_therapist_account(md5('zapiecek:t-ania')::uuid, '600100200')$q$, 'już powiązane', 'jedno konto = jeden masażysta');
select pg_temp.expect_error($q$select admin_link_therapist_account(md5('zapiecek:t-ania')::uuid, '511222333')$q$, 'wpisz e-mail tego konta', 'nieznany numer — podpowiedź');
select pg_temp.expect_error($q$select admin_link_therapist_account(md5('zapiecek:t-ania')::uuid, 'nikt@example.com')$q$, 'zalogował się', 'nieznany e-mail — podpowiedź');
set test.uid = '00000000-0000-0000-0000-00000000e003';
select pg_temp.check(app_me()->>'therapistId' = md5('zapiecek:t-darek')::uuid::text, 'masażysta z WhatsAppa widzi swój panel');
reset role; reset test.uid;
