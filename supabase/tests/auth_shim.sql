-- Atrapa Supabase do testów na zwykłym PostgreSQL (NIE wgrywać do Supabase).
-- auth.uid() czyta identyfikator z ustawienia test.uid (w Supabase pochodzi z tokenu logowania).
create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key,
  email text,
  email_confirmed_at timestamptz,
  raw_user_meta_data jsonb
);
-- 0030: pola i tabela jak w Supabase Auth (telefon, data założenia, logowanie, sposoby logowania)
alter table auth.users add column if not exists phone text;
alter table auth.users add column if not exists created_at timestamptz default now();
alter table auth.users add column if not exists last_sign_in_at timestamptz;
alter table auth.users add column if not exists raw_app_meta_data jsonb;
-- 0031: kolumny, które wypełnia zakładanie konta przez bazę (register_with_password)
alter table auth.users add column if not exists instance_id uuid;
alter table auth.users add column if not exists aud text;
alter table auth.users add column if not exists role text;
alter table auth.users add column if not exists encrypted_password text;
alter table auth.users add column if not exists updated_at timestamptz;
alter table auth.users add column if not exists confirmation_token text;
alter table auth.users add column if not exists recovery_token text;
alter table auth.users add column if not exists email_change_token_new text;
alter table auth.users add column if not exists email_change text;
create table if not exists auth.identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  provider_id text,
  identity_data jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz,
  last_sign_in_at timestamptz
);
-- 0063: otwarte logowania i klucze dostępu (kasowane, gdy Google potwierdzi adres)
create table if not exists auth.sessions (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade
);
create table if not exists auth.webauthn_credentials (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade
);
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create or replace function auth.role() returns text language sql stable as $$ select 'authenticated' $$;
create or replace function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then create role supabase_auth_admin nologin; end if;
  -- „tester” udaje połączenie z aplikacji (w Supabase: authenticator) — NIE jest właścicielem bazy
  if not exists (select 1 from pg_roles where rolname = 'tester') then create role tester login; end if;
end $$;
grant anon, authenticated to tester;
grant usage on schema auth to anon, authenticated, service_role;

-- Atrapa Supabase Storage (tylko to, czego używają migracje): kosze, obiekty z RLS, storage.foldername.
create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
  name text, owner uuid, created_at timestamptz default now(), metadata jsonb
);
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to anon, authenticated;
grant select on storage.buckets to anon, authenticated;

-- 0030: każde konto w testach dostaje sposób logowania (jak w Supabase). Domyślnie: właściciel testowy i masażyści przez Google,
-- konto bez e-maila przez telefon (WhatsApp), reszta e-mailem; test może podać raw_app_meta_data->>'provider'.
create or replace function auth.shim_identity() returns trigger language plpgsql as $$
begin
  if new.encrypted_password is not null then return null; end if; -- konto z register_with_password ma własną tożsamość
  insert into auth.identities (user_id, provider, provider_id, identity_data)
  values (new.id,
          coalesce(new.raw_app_meta_data->>'provider',
                   case when lower(new.email) ~ '^(wlasciciel@example\.com$|(ania|darek|sergiej|siergiej)@)' then 'google' when new.email is null then 'phone' else 'email' end),
          new.id::text, jsonb_build_object('sub', new.id::text, 'email', new.email));
  return null;
end $$;
drop trigger if exists shim_identity on auth.users;
create trigger shim_identity after insert on auth.users for each row execute function auth.shim_identity();
