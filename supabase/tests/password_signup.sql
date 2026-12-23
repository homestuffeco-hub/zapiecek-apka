-- Testy migracji 0031: zakładanie konta e-mailem z hasłem przez bazę — od razu aktywne, bez maila.
\ir _helpers.sql
\c - tester
\ir _helpers.sql
set role anon;
select pg_temp.check(register_with_password('{"email": " Nowa@Example.com ", "password": "tajnehaslo1", "name": "Nowa  Klientka",
  "consents": {"marketing_push": true, "marketing_sms": false}, "ref": "ab-12"}') = 'ok', 'bez logowania: konto założone od razu');
select pg_temp.check(register_with_password('{"email": "nowa@example.com", "password": "innehaslo1", "name": "Ktoś"}') = 'exists',
  'ten sam adres drugi raz — odrzucone (wielkość liter bez znaczenia; od 0064 odpowiedź zamiast błędu)');
select pg_temp.expect_error($q$select register_with_password('{"email": "zly-adres", "password": "tajnehaslo1", "name": "Ola"}')$q$, 'Sprawdź adres', 'zły e-mail');
select pg_temp.expect_error($q$select register_with_password('{"email": "a@b.pl", "password": "krotkie", "name": "Ola"}')$q$, 'co najmniej 8', 'za krótkie hasło');
select pg_temp.expect_error($q$select register_with_password('{"email": "a@b.pl", "password": "tajnehaslo1", "name": "O"}')$q$, 'imię', 'brak imienia');
select pg_temp.expect_error($q$select * from signup_attempts$q$, 'permission denied', 'licznik prób niedostępny z aplikacji');
reset role;

\c - postgres
\ir _helpers.sql
select pg_temp.check((select email_confirmed_at is not null and aud = 'authenticated' and role = 'authenticated'
  and encrypted_password = extensions.crypt('tajnehaslo1', encrypted_password) and encrypted_password like '$2%'
  and confirmation_token = '' and recovery_token = '' and raw_app_meta_data->>'provider' = 'email'
  from auth.users where email = 'nowa@example.com'), 'konto aktywne, hasło w formacie bcrypt (jak w Supabase Auth), puste tokeny');
select pg_temp.check((select count(*) from auth.identities i join auth.users u on u.id = i.user_id
  where u.email = 'nowa@example.com' and i.provider = 'email' and i.provider_id = u.id::text and (i.identity_data->>'email_verified')::boolean) = 1,
  'jedna tożsamość „email”');
select pg_temp.check((select p.full_name = 'Nowa Klientka' and p.role = 'client' from profiles p join auth.users u on u.id = p.id where u.email = 'nowa@example.com'),
  'profil klienta z imieniem');
select pg_temp.check((select count(*) from consents c join auth.users u on u.id = c.user_id where u.email = 'nowa@example.com') = 2,
  'zgody z rejestracji zapisane');
select pg_temp.check((select raw_user_meta_data->>'ref' from auth.users where email = 'nowa@example.com') = 'AB12', 'kod polecający oczyszczony');
-- zaproszony adres właściciela zarejestrowany hasłem — NIE właściciel
insert into owner_invites (email) values ('szef@zapiecek.test') on conflict do nothing;
\c - tester
\ir _helpers.sql
set role anon;
select register_with_password('{"email": "szef@zapiecek.test", "password": "tajnehaslo1", "name": "Udaje Szefa"}') as ok \gset
reset role;
\c - postgres
\ir _helpers.sql
select pg_temp.check((select p.role from profiles p join auth.users u on u.id = p.id where u.email = 'szef@zapiecek.test') = 'client',
  'zaproszony adres zarejestrowany hasłem — nie dostaje panelu');
-- limit: 20 kont na godzinę z jednego adresu (0089; wcześniej 5)
set request.headers = '{"x-forwarded-for": "10.0.0.7"}';
select register_with_password(format('{"email": "s%s@example.com", "password": "tajnehaslo1", "name": "Seria"}', g)::jsonb) from generate_series(1, 20) g \gset
select pg_temp.expect_error($q$select register_with_password('{"email": "s21@example.com", "password": "tajnehaslo1", "name": "Seria"}')$q$,
  'Za dużo nowych kont', 'limit 20 nowych kont na godzinę z jednego adresu');
reset request.headers;
