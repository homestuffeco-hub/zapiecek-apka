-- 0053_forum_rules_acceptance.sql — Google Play, User Generated Content policy (audit 17.12.2026):
-- users must accept the forum rules before they write their first topic or reply. The date of acceptance is kept in the profile.
--   * forum_accept_rules() — the signed-in user accepts the rules (the first date stays);
--   * app_forum() — "me.acceptedRules" tells the app whether to show the rules instead of the form.
-- The database does not reject posts without the acceptance yet: phones still running the older app have no way to accept.

alter table profiles add column if not exists forum_rules_at timestamptz;

create or replace function forum_accept_rules() returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  v_at timestamptz;
begin
  if auth.uid() is null then raise exception 'Zaloguj się, żeby pisać na forum.'; end if;
  update profiles set forum_rules_at = coalesce(forum_rules_at, now()) where id = auth.uid() returning forum_rules_at into v_at;
  if v_at is null then raise exception 'Nie ma takiego konta — zaloguj się ponownie.'; end if;
  return v_at;
end;
$$;
revoke all on function forum_accept_rules() from public, anon;
grant execute on function forum_accept_rules() to authenticated;

create or replace function app_forum() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb := forum_settings();
  v_uid uuid := auth.uid();
  b forum_bans;
begin
  if v_uid is not null then select * into b from forum_bans where user_id = v_uid and (until is null or until > now()); end if;
  return jsonb_build_object(
    'enabled', coalesce((s->>'enabled')::boolean, true), 'rules', s->>'rules', 'owner', is_owner(),
    'sections', coalesce((select jsonb_agg(sec || jsonb_build_object(
        'topics', (select count(*) from forum_topics t where t.location_id = current_location() and t.section = sec->>'key' and t.hidden_at is null),
        'lastAt', (select max(t.last_post_at) from forum_topics t where t.location_id = current_location() and t.section = sec->>'key' and t.hidden_at is null)))
      from jsonb_array_elements(s->'sections') sec), '[]'::jsonb),
    'me', jsonb_build_object('loggedIn', v_uid is not null, 'nick', case when v_uid is not null then forum_nick(v_uid, false) end,
      'acceptedRules', coalesce((select p.forum_rules_at is not null from profiles p where p.id = v_uid), false),
      'banned', b.user_id is not null, 'bannedUntil', b.until,
      'muted', coalesce((select jsonb_agg(jsonb_build_object('id', m.muted_id, 'nick', forum_nick(m.muted_id, false)))
                         from forum_mutes m where m.user_id = v_uid), '[]'::jsonb)),
    'reports', case when is_owner() then (select count(distinct coalesce(r.topic_id, r.post_id)) from forum_reports r where r.resolved_at is null) end);
end;
$$;
