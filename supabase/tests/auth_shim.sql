-- Atrapa Supabase do testów na zwykłym PostgreSQL (NIE wgrywać do Supabase).
-- auth.uid() czyta identyfikator z ustawienia test.uid (w Supabase pochodzi z tokenu logowania).
create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key,
  email text,
  email_confirmed_at timestamptz,
  raw_user_meta_data jsonb
);
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create or replace function auth.role() returns text language sql stable as $$ select 'authenticated' $$;
create or replace function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  -- „tester” udaje połączenie z aplikacji (w Supabase: authenticator) — NIE jest właścicielem bazy
  if not exists (select 1 from pg_roles where rolname = 'tester') then create role tester login; end if;
end $$;
grant anon, authenticated to tester;
grant usage on schema auth to anon, authenticated, service_role;
