-- 0040_forum_owner_edit.sql — client feedback 17.12.2026: "brakuje funkcji — edytuj" (Ławka).
-- The owner can edit any topic (title, text, section) and any reply (text) from the app.
-- Ordinary users cannot edit (decision of the builder 17.12.2026). An edited entry shows "edytowano".

alter table forum_topics add column if not exists edited_at timestamptz;
alter table forum_posts add column if not exists edited_at timestamptz;

-- topic json + editedAt
create or replace function forum_topic_json(t forum_topics) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', t.id, 'section', t.section, 'title', t.title,
    'excerpt', left(regexp_replace(t.body, '\s+', ' ', 'g'), 140),
    'author', forum_nick(t.author_id, t.as_staff), 'authorId', case when t.as_staff then null else t.author_id end,
    'badge', forum_badge(t.author_id, t.as_staff), 'mine', t.author_id is not null and t.author_id = auth.uid() and not t.as_staff,
    'posts', (select count(*) from forum_posts p where p.topic_id = t.id and p.hidden_at is null),
    'lastAt', t.last_post_at, 'createdAt', t.created_at, 'pinned', t.pinned, 'locked', t.locked,
    'hidden', t.hidden_at is not null, 'hiddenReason', case when is_owner() then t.hidden_reason end,
    'editedAt', t.edited_at);
$$;

-- thread json: replies get editedAt
create or replace function app_forum_topic(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  t forum_topics;
  v_owner boolean := is_owner();
begin
  select * into t from forum_topics where id = p_id and location_id = current_location();
  if not found or (t.hidden_at is not null and not v_owner and (auth.uid() is null or t.author_id <> auth.uid())) then
    raise exception 'Tego tematu już nie ma.';
  end if;
  return forum_topic_json(t) || jsonb_build_object('body', t.body,
    'canReply', not t.locked and t.hidden_at is null,
    'posts', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'body', p.body,
        'author', forum_nick(p.author_id, p.as_staff), 'authorId', case when p.as_staff then null else p.author_id end,
        'badge', forum_badge(p.author_id, p.as_staff), 'mine', p.author_id is not null and p.author_id = auth.uid() and not p.as_staff,
        'createdAt', p.created_at, 'hidden', p.hidden_at is not null, 'hiddenReason', case when v_owner then p.hidden_reason end,
        'editedAt', p.edited_at)
        order by p.created_at)
      from (select * from forum_posts p where p.topic_id = t.id
              and (p.hidden_at is null or v_owner or (p.author_id = auth.uid() and auth.uid() is not null))
              and not exists (select 1 from forum_mutes m where m.user_id = auth.uid() and m.muted_id = p.author_id and not p.as_staff)
            order by p.created_at limit 300) p), '[]'::jsonb));
end;
$$;

-- Owner edits a topic ({title, body, section}) or a reply ({body}); only the given fields change.
create or replace function admin_forum_edit(p_kind text, p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_title text;
  v_body text;
  v_section text;
begin
  perform assert_owner();
  if p_kind not in ('topic', 'post') then raise exception 'Nieznany rodzaj wpisu.'; end if;
  if p ? 'body' then
    v_body := btrim(coalesce(p->>'body', ''));
    if length(v_body) < 2 then raise exception 'Napisz coś w treści.'; end if;
    if length(v_body) > 4000 then raise exception 'Wpis może mieć najwyżej 4000 znaków.'; end if;
  end if;
  if p_kind = 'topic' then
    if not exists (select 1 from forum_topics where id = p_id and location_id = current_location()) then
      raise exception 'Nie ma takiego wpisu.';
    end if;
    if p ? 'title' then
      v_title := btrim(regexp_replace(coalesce(p->>'title', ''), '\s+', ' ', 'g'));
      if length(v_title) < 3 then raise exception 'Tytuł: co najmniej 3 znaki.'; end if;
      if length(v_title) > 120 then raise exception 'Tytuł może mieć najwyżej 120 znaków.'; end if;
    end if;
    if p ? 'section' then
      v_section := btrim(coalesce(p->>'section', ''));
      if not exists (select 1 from jsonb_array_elements(forum_settings()->'sections') s where s->>'key' = v_section) then
        raise exception 'Wybierz dział.';
      end if;
    end if;
    perform forum_check_text(coalesce(v_title, '') || ' ' || coalesce(v_body, ''), true);
    update forum_topics set title = coalesce(v_title, title), body = coalesce(v_body, body),
      section = coalesce(v_section, section), edited_at = now() where id = p_id;
  else
    if v_body is null then raise exception 'Napisz coś w treści.'; end if;
    if not exists (select 1 from forum_posts f join forum_topics t on t.id = f.topic_id
                   where f.id = p_id and t.location_id = current_location()) then
      raise exception 'Nie ma takiego wpisu.';
    end if;
    perform forum_check_text(v_body, true);
    update forum_posts set body = v_body, edited_at = now() where id = p_id;
  end if;
end;
$$;
revoke all on function admin_forum_edit(text, uuid, jsonb) from public, anon;
grant execute on function admin_forum_edit(text, uuid, jsonb) to authenticated;
