-- 0036_login_options.sql
-- Temporarily hide login methods without a new app version: locations.settings->'login'->'hidden'
-- (e.g. ["facebook","phone"]). The app (authProviders in mobile/src/backend.ts) asks app_login_options()
-- and hides those buttons even when the method is enabled in Supabase Auth. E-mail cannot be hidden.
-- Show again:  update locations set settings = jsonb_set(settings, '{login,hidden}', '[]'::jsonb);

create or replace function public.app_login_options()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object('hidden',
    coalesce((select settings->'login'->'hidden' from locations order by created_at limit 1), '[]'::jsonb));
$$;
revoke all on function public.app_login_options() from public;
grant execute on function public.app_login_options() to anon, authenticated;

-- 11.12.2026 (decision of the builder): Facebook not yet published by Meta, SMS gateway not yet installed —
-- testers on 12.12 see only Google and e-mail.
update locations
   set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{login}',
                            coalesce(settings->'login', '{}'::jsonb) || '{"hidden": ["facebook", "phone"]}'::jsonb);
