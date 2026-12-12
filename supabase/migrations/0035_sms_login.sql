-- 0035_sms_login.sql
-- Login with a phone number: Supabase Auth "Send SMS" hook as a Postgres function (no webhook secret needed).
--   Auth → public.auth_send_sms(event) → checks (Polish number only, limits) → pg_net POST to Edge Function `send-sms`
--   (header x-sync-secret = Vault calendar_sync_secret) → SMSGate (the Zapiecek Android phone, own SIM)
--   → fallback SMSAPI.pl if configured.
-- The code itself is never stored in our tables (only in the pg_net queue until it is sent).
-- Settings: locations.settings->'sms' (sms_settings()): perNumberHour, perNumberDay, perHour, enabled.

create table if not exists public.sms_log (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  phone text not null,               -- +48XXXXXXXXX (kept 30 days, only for limits and troubleshooting)
  request_id bigint,
  status text not null default 'sent', -- sent / ok / error / blocked
  reason text,
  result jsonb
);
create index if not exists sms_log_phone_time on public.sms_log (phone, created_at desc);
create index if not exists sms_log_time on public.sms_log (created_at desc);
alter table public.sms_log enable row level security;
revoke all on public.sms_log from public, anon, authenticated;

create or replace function public.sms_settings()
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  select jsonb_build_object('enabled', true, 'perNumberHour', 5, 'perNumberDay', 10, 'perHour', 60)
         || coalesce((select settings->'sms' from locations order by created_at limit 1), '{}'::jsonb);
$$;
revoke all on function public.sms_settings() from public, anon, authenticated;

create or replace function public.auth_send_sms(event jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cfg jsonb := sms_settings();
  v_digits text := regexp_replace(coalesce(event->'user'->>'phone', ''), '\D', '', 'g');
  v_phone text;
  v_otp text := coalesce(event->'sms'->>'otp', '');
  v_secret text := calendar_secret();
  v_req bigint;
  v_err text;
begin
  if v_digits !~ '^48\d{9}$' then
    v_err := 'Kody SMS wysyłamy tylko na polskie numery (+48). Wejdź przez Google, Facebook albo e-mail.';
  elsif v_otp !~ '^\d{4,10}$' then
    v_err := 'Brak kodu do wysłania.';
  end if;
  v_phone := '+' || v_digits;
  if v_err is null and coalesce((v_cfg->>'enabled')::boolean, true) = false then
    v_err := 'Logowanie numerem telefonu jest chwilowo wyłączone. Wejdź przez Google, Facebook albo e-mail.';
  end if;
  if v_err is null and (select count(*) from sms_log where phone = v_phone and status <> 'blocked'
                         and created_at > now() - interval '1 hour') >= (v_cfg->>'perNumberHour')::int then
    v_err := 'Za dużo kodów na ten numer. Spróbuj za godzinę.';
  end if;
  if v_err is null and (select count(*) from sms_log where phone = v_phone and status <> 'blocked'
                         and created_at > now() - interval '1 day') >= (v_cfg->>'perNumberDay')::int then
    v_err := 'Za dużo kodów na ten numer dzisiaj. Spróbuj jutro albo wejdź przez Google lub e-mail.';
  end if;
  if v_err is null and (select count(*) from sms_log where status <> 'blocked'
                         and created_at > now() - interval '1 hour') >= (v_cfg->>'perHour')::int then
    v_err := 'Chwilowo wysyłamy za dużo SMS-ów. Spróbuj za kilka minut.';
  end if;
  if v_err is null and v_secret is null then
    v_err := 'Wysyłka SMS nie jest jeszcze ustawiona.';
  end if;

  if v_err is not null then
    if v_digits <> '' then
      insert into sms_log (phone, status, reason) values (left(v_phone, 20), 'blocked', v_err);
    end if;
    return jsonb_build_object('error', jsonb_build_object('http_code', 429, 'message', v_err));
  end if;

  v_req := net.http_post(
    url := 'https://giqiqimtvrnkifsvnvrv.supabase.co/functions/v1/send-sms',
    body := jsonb_build_object('phone', v_phone,
              'text', 'Sauna Zapiecek - kod logowania: ' || v_otp || '. Nie podawaj go nikomu.'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-secret', v_secret),
    timeout_milliseconds := 30000);
  insert into sms_log (phone, request_id) values (v_phone, v_req);
  return '{}'::jsonb;
exception when others then
  -- never break the login screen with an internal error; tell the user what to do instead
  return jsonb_build_object('error', jsonb_build_object('http_code', 500,
    'message', 'Nie udało się wysłać SMS-a. Spróbuj za chwilę albo wejdź przez Google lub e-mail.'));
end $$;

revoke all on function public.auth_send_sms(jsonb) from public, anon, authenticated;
grant execute on function public.auth_send_sms(jsonb) to supabase_auth_admin;

-- Reads the answers of send-sms (pg_net), stores the result, cleans old rows. Run by cron and on demand.
create or replace function public.sms_check()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare r record; v jsonb; n int := 0;
begin
  for r in select id, request_id from sms_log where status = 'sent' and request_id is not null loop
    select jsonb_build_object('status', h.status_code, 'content', h.content, 'error', h.error_msg) into v
      from net._http_response h where h.id = r.request_id;
    if v is null then
      update sms_log set status = 'error', reason = 'no-response'
       where id = r.id and created_at < now() - interval '10 minutes';
      continue;
    end if;
    begin v := v || jsonb_build_object('json', (v->>'content')::jsonb); exception when others then null; end;
    update sms_log set status = case when (v->>'status') = '200' then 'ok' else 'error' end,
                       result = coalesce(v->'json', v - 'content')
     where id = r.id;
    delete from net._http_response where id = r.request_id;
    n := n + 1;
  end loop;
  delete from sms_log where created_at < now() - interval '30 days';
  return jsonb_build_object('checked', n,
    'last24h', (select jsonb_object_agg(status, c) from (select status, count(*) c from sms_log
                 where created_at > now() - interval '1 day' group by status) s));
end $$;
revoke all on function public.sms_check() from public, anon, authenticated;

-- Configuration check without sending anything: which channels does send-sms see?
create or replace function public.sms_config_probe()
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  return net.http_post(
    url := 'https://giqiqimtvrnkifsvnvrv.supabase.co/functions/v1/send-sms',
    body := '{"test": true}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-secret', calendar_secret()));
end $$;
revoke all on function public.sms_config_probe() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('zapiecek-sms') where exists (select 1 from cron.job where jobname = 'zapiecek-sms');
    perform cron.schedule('zapiecek-sms', '*/10 * * * *', 'select public.sms_check()');
  end if;
end $$;
