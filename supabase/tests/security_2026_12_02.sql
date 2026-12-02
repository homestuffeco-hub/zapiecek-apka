-- Testy migracji 0019 (audyt bezpieczeństwa 02.12.2026). Opis: docs/08-audyt-bezpieczenstwa-2026-12-02.md.
-- Katalog startowy wgrany (run_local.sh). Każdy wiersz wyniku: „ok …” albo „FAIL …”.
\ir _helpers.sql

\set ALA '00000000-0000-0000-0000-00000000c001'
\set BOB '00000000-0000-0000-0000-00000000c002'
insert into auth.users (id, email, email_confirmed_at) values
  (:'ALA', 'ala@example.com', now()), (:'BOB', 'bob@example.com', now());

-- ===== S1: aplikacja zapisuje dane wyłącznie przez funkcje bazy — bezpośredni zapis do tabel zablokowany =====
select pg_temp.check(not exists (
  select 1 from information_schema.role_table_grants
  where table_schema = 'public' and grantee in ('anon', 'authenticated')
    and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER')),
  'S1 żadna tabela nie przyjmuje bezpośrednich zapisów od aplikacji (anon/authenticated)');
-- nowe tabele w przyszłych migracjach też nie dostaną praw zapisu same z siebie
create table public.zz_probe (id int);
select pg_temp.check(not exists (
  select 1 from information_schema.role_table_grants
  where table_name = 'zz_probe' and grantee in ('anon', 'authenticated') and privilege_type <> 'SELECT'),
  'S1 nowa tabela nie dostaje praw zapisu domyślnie');
drop table public.zz_probe;

-- konkretne obejścia, które wcześniej działały:
set role authenticated; set test.uid = :'ALA';
select pg_temp.expect_error($q$insert into waitlist (session_id, client_id, seats) select id, auth.uid(), 1 from sessions limit 1$q$,
  'permission denied', 'S1 lista oczekujących tylko przez join_waitlist (nie wprost do tabeli)');
select pg_temp.expect_error($q$insert into consents (user_id, kind, granted, document_version, created_at) values (auth.uid(), 'terms', true, 'v1', now() - interval '1 year')$q$,
  'permission denied', 'S1 zgody tylko przez set_my_consent (bez antydatowania)');
select pg_temp.expect_error($q$insert into push_tokens (token, user_id) values ('ExponentPushToken[cudzytoken123]', auth.uid())$q$,
  'permission denied', 'S1 tokeny push tylko przez register_push_token');
select pg_temp.expect_error($q$update notification_preferences set weekly_cap = 999 where user_id = auth.uid()$q$,
  'permission denied', 'S1 ustawienia powiadomień tylko przez funkcje');
reset role; reset test.uid;
-- funkcja wewnętrzna wynajmu obiektu niedostępna z aplikacji
select pg_temp.check(not has_function_privilege('authenticated', 'block_resource_tree(uuid, tstzrange, uuid)', 'execute')
  and not has_function_privilege('anon', 'block_resource_tree(uuid, tstzrange, uuid)', 'execute'),
  'S1 block_resource_tree tylko wewnątrz bazy');

-- ===== S2: kod nieopłaconego bonu i notatki właściciela niewidoczne przez bezpośredni odczyt tabel =====
set role authenticated; set test.uid = :'ALA';
select order_voucher('{"amount": 150}') is not null as x \gset
select pg_temp.check(not exists (select 1 from vouchers), 'S2 klient nie czyta tabeli bonów wprost (kod nieopłaconego bonu)');
select pg_temp.check(not exists (select 1 from passes), 'S2 klient nie czyta tabeli karnetów wprost (notatki właściciela)');
select pg_temp.check(app_my_vouchers()::text like '%150%', 'S2 aplikacja dalej pokazuje „Moje bony” (przez funkcję)');
reset role; reset test.uid;

-- ===== S3: limit zapytań o wynajem liczony od nadawcy, nie wspólny dla wszystkich =====
-- napastnik (jeden adres IP) wysyła zapytania — po 5 w godzinę jest blokowany…
set role anon;
set request.headers = '{"x-forwarded-for": "203.0.113.7, 10.0.0.1"}';
select submit_venue_inquiry(jsonb_build_object('name', 'Spam ' || i, 'email', 'spam@x.pl')) is not null from generate_series(1, 5) i \gset
select pg_temp.expect_error($q$select submit_venue_inquiry('{"name": "Spam 6", "email": "spam@x.pl"}')$q$,
  'Za dużo zapytań', 'S3 jeden nadawca: najwyżej 5 zapytań na godzinę');
-- …a prawdziwy klient z innego adresu dalej może wysłać zapytanie
set request.headers = '{"x-forwarded-for": "198.51.100.20"}';
select pg_temp.check(submit_venue_inquiry('{"name": "Jan Kowalski", "phone": "500 600 700"}') is not null,
  'S3 inny klient nie jest blokowany przez spam napastnika');
reset request.headers;
reset role;
-- zalogowany klient: limit liczony od konta, także bez nagłówków
set role authenticated; set test.uid = :'BOB';
select submit_venue_inquiry(jsonb_build_object('name', 'Bob ' || i, 'email', 'bob@x.pl')) is not null from generate_series(1, 5) i \gset
select pg_temp.expect_error($q$select submit_venue_inquiry('{"name": "Bob 6", "email": "bob@x.pl"}')$q$,
  'Za dużo zapytań', 'S3 jedno konto: najwyżej 5 zapytań na godzinę');
reset role; reset test.uid;
-- zabezpieczenie globalne zostaje (np. wielu nadawców naraz) — wyższy próg
insert into venue_inquiries (location_id, contact_name, email, source_key) select current_location(), 'spam ' || i, 'x@x.pl', 'ip:10.9.' || i from generate_series(1, 120) i;
set role anon; set request.headers = '{"x-forwarded-for": "192.0.2.55"}';
select pg_temp.expect_error($q$select submit_venue_inquiry('{"name": "Ktoś", "email": "k@x.pl"}')$q$,
  'Za dużo zapytań', 'S3 globalny próg 120 na godzinę zostaje');
reset request.headers; reset role;
