-- 0033_backup_export.sql
-- Nightly off-site backup (Supabase Free has no backups).
-- backup_export() returns the whole app data as one JSON document:
--   all public tables (except throw-away logs), accounts without password hashes.
-- Schema itself lives in git (supabase/migrations), so only data is exported.
-- Callable ONLY by the database owner (connector / SQL editor) — never through the API.

create or replace function public.backup_export()
returns text
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  r record;
  tables jsonb := '{}'::jsonb;
  rows jsonb;
  skip text[] := array['push_requests', 'calendar_requests', 'signup_attempts', 'voucher_claim_attempts', 'backup_runs'];
begin
  for r in
    select c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and c.relname <> all (skip)
     order by c.relname
  loop
    execute format(
      'select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), ''[]''::jsonb) from public.%I t',
      r.relname) into rows;
    tables := tables || jsonb_build_object(r.relname, rows);
  end loop;

  return jsonb_build_object(
    'format', 'zapiecek-backup-1',
    'createdAt', now(),
    'migrations', (select coalesce(jsonb_agg(version order by version), '[]'::jsonb)
                     from supabase_migrations.schema_migrations),
    'authUsers', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', u.id, 'email', u.email, 'phone', u.phone,
                     'emailConfirmedAt', u.email_confirmed_at, 'createdAt', u.created_at,
                     'lastSignInAt', u.last_sign_in_at, 'meta', u.raw_user_meta_data) order by u.created_at), '[]'::jsonb)
                    from auth.users u),
    'authIdentities', (select coalesce(jsonb_agg(jsonb_build_object(
                     'userId', i.user_id, 'provider', i.provider, 'providerId', i.provider_id,
                     'email', i.identity_data->>'email', 'createdAt', i.created_at) order by i.created_at), '[]'::jsonb)
                    from auth.identities i),
    'tables', tables
  )::text;
end $$;

revoke all on function public.backup_export() from public, anon, authenticated;

-- Fingerprint of the data (without the export time) — the nightly job uploads only when it changed.
create table if not exists public.backup_runs (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  data_md5 text not null,
  bytes int not null,
  drive_file_id text,
  file_name text
);
alter table public.backup_runs enable row level security;
revoke all on public.backup_runs from public, anon, authenticated;

create or replace function public.backup_status()
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  with b as (select (public.backup_export())::jsonb j)
  select jsonb_build_object(
    'dataMd5', md5((select (j - 'createdAt')::text from b)),
    'bytes', octet_length((select j::text from b)),
    'last', (select to_jsonb(r) from public.backup_runs r order by r.id desc limit 1),
    'changed', md5((select (j - 'createdAt')::text from b))
               is distinct from (select r.data_md5 from public.backup_runs r order by r.id desc limit 1)
  );
$$;

revoke all on function public.backup_status() from public, anon, authenticated;
