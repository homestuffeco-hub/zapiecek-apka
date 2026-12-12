-- 0040_app_users.sql — owner's request 12.12.2026: "how many people have the app" on the owner panel.
-- APK downloads cannot be counted (installed from the website), so the panel shows what the database knows:
-- client accounts (all / new in 7 days), phones with the app (push address), active people
-- (opened the app or signed in within 7 / 30 days) and how accounts were created (Google / e-mail / ...).
-- Owner only (assert_owner). Read-only.

create or replace function public.admin_app_users() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_now timestamptz := now();
begin
  perform assert_owner();
  return (
    with clients as (
      select p.id, p.created_at from profiles p where p.role = 'client'
    ), seen as (
      select t.user_id, max(t.last_seen_at) as at from push_tokens t group by t.user_id
      union all
      select u.id, u.last_sign_in_at from auth.users u where u.last_sign_in_at is not null
    ), last_seen as (
      select user_id, max(at) as at from seen group by user_id
    ), first_method as (
      select distinct on (i.user_id) i.user_id, i.provider
      from auth.identities i join profiles p on p.id = i.user_id
      order by i.user_id, i.created_at nulls last, i.id
    )
    select jsonb_build_object(
      'accounts', (select count(*) from profiles),
      'clients', (select count(*) from clients),
      'clientsNew7', (select count(*) from clients where created_at > v_now - interval '7 days'),
      'accountsNew7', (select count(*) from profiles where created_at > v_now - interval '7 days'),
      'phones', (select count(*) from push_tokens where disabled_at is null),
      'peopleWithApp', (select count(distinct user_id) from push_tokens where disabled_at is null),
      'active7', (select count(*) from last_seen l join profiles p on p.id = l.user_id where l.at > v_now - interval '7 days'),
      'active30', (select count(*) from last_seen l join profiles p on p.id = l.user_id where l.at > v_now - interval '30 days'),
      'methods', jsonb_build_object(
        'google', (select count(*) from first_method where provider = 'google'),
        'email', (select count(*) from first_method where provider = 'email'),
        'facebook', (select count(*) from first_method where provider = 'facebook'),
        'phone', (select count(*) from first_method where provider = 'phone'),
        'other', (select count(*) from first_method where provider not in ('google', 'email', 'facebook', 'phone'))
      ),
      'asOf', v_now));
end;
$$;
revoke all on function public.admin_app_users() from public, anon;
grant execute on function public.admin_app_users() to authenticated;
