-- 0034_backup_nightly.sql
-- Nightly backup without copying through people or AI:
--   pg_cron 'zapiecek-backup' → backup_tick() → POST to Edge Function `backup` with { file, data }
--   → gzip → PRIVATE Storage bucket `backups` (newest 35 files kept).
-- backup_check() (called by the next tick and on demand) reads the answer and compares SHA-256.
-- Uses the same Vault secret as calendar sync (calendar_secret / calendar_check_secret).

insert into storage.buckets (id, name, public, file_size_limit)
values ('backups', 'backups', false, 52428800)
on conflict (id) do update set public = false;

alter table public.backup_runs add column if not exists request_id bigint;
alter table public.backup_runs add column if not exists sha256 text;
alter table public.backup_runs add column if not exists status text not null default 'sent';
alter table public.backup_runs add column if not exists result jsonb;

create or replace function public.backup_check()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare r record; v_body jsonb; n int := 0;
begin
  for r in select b.id, b.request_id, b.sha256 from backup_runs b
            where b.status = 'sent' and b.request_id is not null loop
    select jsonb_build_object('status', h.status_code, 'content', h.content, 'error', h.error_msg) into v_body
      from net._http_response h where h.id = r.request_id;
    if v_body is null then
      if (select created_at from backup_runs where id = r.id) < now() - interval '1 hour' then
        update backup_runs set status = 'error', result = '{"error":"no-response"}' where id = r.id;
      end if;
      continue;
    end if;
    begin
      v_body := v_body || jsonb_build_object('json', (v_body->>'content')::jsonb);
    exception when others then null;
    end;
    update backup_runs set
      status = case when (v_body->>'status') = '200' and v_body->'json'->>'sha256' = r.sha256 then 'ok' else 'error' end,
      result = coalesce(v_body->'json', v_body - 'content')
     where id = r.id;
    delete from net._http_response where id = r.request_id;
    n := n + 1;
  end loop;
  return (select jsonb_build_object('checked', n, 'last', to_jsonb(b)) from backup_runs b order by b.id desc limit 1);
end $$;

create or replace function public.backup_tick(p_force boolean default false)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_secret text := calendar_secret();
  v_data text;
  v_md5 text;
  v_file text;
  v_req bigint;
begin
  perform backup_check();
  if v_secret is null then return 'no-secret'; end if;
  v_data := backup_export();
  v_md5 := md5(((v_data::jsonb) - 'createdAt')::text);
  if not p_force and exists (
       select 1 from backup_runs where status = 'ok' and data_md5 = v_md5
          and created_at > now() - interval '7 days') then
    return 'unchanged';
  end if;
  v_file := 'zapiecek-baza-' || to_char(now() at time zone 'Europe/Warsaw', 'YYYY-MM-DD') ||
            case when p_force then to_char(now() at time zone 'Europe/Warsaw', '-HH24MI') else '' end || '.json';
  v_req := net.http_post(
    url := 'https://giqiqimtvrnkifsvnvrv.supabase.co/functions/v1/backup',
    body := jsonb_build_object('file', v_file, 'data', v_data),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-secret', v_secret),
    timeout_milliseconds := 120000);
  insert into backup_runs (data_md5, bytes, file_name, request_id, sha256)
  values (v_md5, octet_length(v_data), v_file || '.gz', v_req,
          encode(sha256(convert_to(v_data, 'UTF8')), 'hex'));
  return 'sent ' || v_file;
end $$;

revoke all on function public.backup_check() from public, anon, authenticated;
revoke all on function public.backup_tick(boolean) from public, anon, authenticated;

-- 03:23 Polish winter time (02:23 UTC); the next tick a minute later reads the answer.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('zapiecek-backup') where exists (select 1 from cron.job where jobname = 'zapiecek-backup');
    perform cron.unschedule('zapiecek-backup-check') where exists (select 1 from cron.job where jobname = 'zapiecek-backup-check');
    perform cron.schedule('zapiecek-backup', '23 2 * * *', 'select public.backup_tick()');
    perform cron.schedule('zapiecek-backup-check', '33 2 * * *', 'select public.backup_check()');
  end if;
end $$;
