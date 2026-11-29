-- 0010: treści, które właściciel zmienia sam — aktualności i promocje (ekran Start) oraz artykuły w zakładce Wiedza.

alter table posts
  add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now(),
  add constraint posts_kind check (kind in ('news', 'promo', 'event')),
  add constraint posts_title_len check (length(btrim(title)) between 1 and 80);
create index posts_live on posts (location_id, published_at desc);

alter table education_articles
  add column location_id uuid references locations(id) on delete cascade,
  add column sort int not null default 0,
  add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now(),
  add constraint education_title_len check (length(btrim(title)) between 1 and 120);

-- =========================================================
-- AKTUALNOŚCI I PROMOCJE
-- =========================================================
-- Przycisk we wpisie prowadzi tylko do ekranów aplikacji (żadnych obcych linków).
create or replace function post_cta_label(p_target text) returns text
language sql immutable set search_path = public as $$
  select case p_target when '/masaz' then 'Zarezerwuj masaż' when '/sauna' then 'Zarezerwuj saunę'
    when '/wydarzenia' then 'Zobacz wydarzenia' when '/zapytanie' then 'Zapytaj o termin' when '/wiedza' then 'Czytaj' end;
$$;

-- Dla klientów: opublikowane i aktualne, najnowsze najpierw (najwyżej 10).
create or replace function app_posts() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'kind', p.kind, 'title', p.title, 'body', coalesce(p.body, ''),
    'ctaLabel', p.cta_label, 'ctaTarget', p.cta_target, 'publishedAt', p.published_at, 'expiresAt', p.expires_at
  ) order by p.published_at desc), '[]'::jsonb)
  from (select * from posts
        where location_id = current_location() and published_at <= now() and (expires_at is null or expires_at > now())
        order by published_at desc limit 10) p;
$$;

-- Dla właściciela: wszystkie wpisy ze stanem draft | live | expired.
create or replace function admin_posts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text := coalesce((select timezone from locations where id = current_location()), 'Europe/Warsaw');
begin
  perform assert_owner();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'kind', p.kind, 'title', p.title, 'body', coalesce(p.body, ''),
      'ctaLabel', p.cta_label, 'ctaTarget', p.cta_target, 'publishedAt', p.published_at,
      'showUntil', case when p.expires_at is not null then ((p.expires_at at time zone v_tz)::date - 1) end,
      'state', case when p.published_at is null then 'draft' when p.expires_at <= now() then 'expired' else 'live' end
    ) order by (p.published_at is not null and (p.expires_at is null or p.expires_at > now())) desc, p.created_at desc)
    from posts p where p.location_id = current_location()), '[]'::jsonb);
end;
$$;

-- {id?, kind: news|promo|event, title, body, ctaTarget, ctaLabel, published, showUntil: 'RRRR-MM-DD' (ostatni dzień) | null}
create or replace function admin_save_post(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_kind text := coalesce(nullif(p->>'kind', ''), 'news');
  v_title text := btrim(coalesce(p->>'title', ''));
  v_body text := nullif(btrim(coalesce(p->>'body', '')), '');
  v_target text := nullif(btrim(coalesce(p->>'ctaTarget', '')), '');
  v_label text := nullif(btrim(coalesce(p->>'ctaLabel', '')), '');
  v_published boolean;
  v_until date;
  v_tz text := coalesce((select timezone from locations where id = current_location()), 'Europe/Warsaw');
  v_expires timestamptz;
begin
  perform assert_owner();
  if v_kind not in ('news', 'promo', 'event') then raise exception 'Nieprawidłowy rodzaj wpisu.'; end if;
  if length(v_title) < 1 then raise exception 'Wpisz tytuł.'; end if;
  if length(v_title) > 80 then raise exception 'Tytuł może mieć najwyżej 80 znaków.'; end if;
  if length(v_body) > 1000 then raise exception 'Treść może mieć najwyżej 1000 znaków.'; end if;
  if v_target is not null and post_cta_label(v_target) is null then raise exception 'Przycisk może prowadzić tylko do ekranów aplikacji.'; end if;
  if v_target is null then v_label := null; else v_label := coalesce(v_label, post_cta_label(v_target)); end if;
  if length(v_label) > 30 then raise exception 'Napis na przycisku: najwyżej 30 znaków.'; end if;
  begin
    v_published := coalesce((p->>'published')::boolean, false);
    v_until := nullif(btrim(coalesce(p->>'showUntil', '')), '')::date;
  exception when others then
    raise exception 'Nieprawidłowa data albo ustawienie publikacji.';
  end;
  if v_until is not null and v_until < (now() at time zone v_tz)::date then raise exception 'Data „pokazuj do” nie może być w przeszłości.'; end if;
  v_expires := case when v_until is not null then (v_until + 1)::timestamp at time zone v_tz end;

  if v_id is null then
    insert into posts (location_id, kind, title, body, cta_label, cta_target, published_at, expires_at)
      values (current_location(), v_kind, v_title, v_body, v_label, v_target, case when v_published then now() end, v_expires)
      returning id into v_id;
    return v_id;
  end if;
  update posts set kind = v_kind, title = v_title, body = v_body, cta_label = v_label, cta_target = v_target,
                   published_at = case when v_published then coalesce(published_at, now()) end,
                   expires_at = v_expires, updated_at = now()
    where id = v_id and location_id = current_location();
  if not found then raise exception 'Nie ma takiego wpisu.'; end if;
  return v_id;
end;
$$;

create or replace function admin_delete_post(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  delete from posts where id = p_id and location_id = current_location();
  if not found then raise exception 'Nie ma takiego wpisu.'; end if;
end;
$$;

-- =========================================================
-- WIEDZA (artykuły)
-- =========================================================
create or replace function app_articles() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'topic', coalesce(a.topic, ''), 'body', a.body)
                            order by a.sort, a.created_at), '[]'::jsonb)
  from education_articles a
  where a.published and (a.location_id = current_location() or a.location_id is null);
$$;

create or replace function admin_articles() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'topic', coalesce(a.topic, ''), 'body', a.body,
                                        'published', a.published, 'sort', a.sort) order by a.sort, a.created_at)
    from education_articles a where a.location_id = current_location() or a.location_id is null), '[]'::jsonb);
end;
$$;

-- {id?, title, topic, body, published}
create or replace function admin_save_article(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_title text := btrim(coalesce(p->>'title', ''));
  v_topic text := nullif(btrim(coalesce(p->>'topic', '')), '');
  v_body text := btrim(coalesce(p->>'body', ''));
  v_published boolean;
begin
  perform assert_owner();
  if length(v_title) < 1 then raise exception 'Wpisz tytuł artykułu.'; end if;
  if length(v_title) > 120 then raise exception 'Tytuł może mieć najwyżej 120 znaków.'; end if;
  if length(v_topic) > 40 then raise exception 'Temat może mieć najwyżej 40 znaków.'; end if;
  if length(v_body) < 1 then raise exception 'Wpisz treść artykułu.'; end if;
  if length(v_body) > 10000 then raise exception 'Artykuł może mieć najwyżej 10 000 znaków.'; end if;
  begin
    v_published := coalesce((p->>'published')::boolean, false);
  exception when others then
    raise exception 'Nieprawidłowe ustawienie publikacji.';
  end;
  if v_id is null then
    insert into education_articles (location_id, title, topic, body, published, sort)
      values (current_location(), v_title, v_topic, v_body, v_published,
              coalesce((select max(sort) + 1 from education_articles where location_id = current_location() or location_id is null), 0))
      returning id into v_id;
    return v_id;
  end if;
  update education_articles set title = v_title, topic = v_topic, body = v_body, published = v_published, updated_at = now()
    where id = v_id and (location_id = current_location() or location_id is null);
  if not found then raise exception 'Nie ma takiego artykułu.'; end if;
  return v_id;
end;
$$;

create or replace function admin_delete_article(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  delete from education_articles where id = p_id and (location_id = current_location() or location_id is null);
  if not found then raise exception 'Nie ma takiego artykułu.'; end if;
end;
$$;

-- Kolejność na liście (p_dir: -1 wyżej, 1 niżej).
create or replace function admin_move_article(p_id uuid, p_dir int) returns void
language plpgsql security definer set search_path = public as $$
declare
  ids uuid[];
  i int;
  j int;
begin
  perform assert_owner();
  select array_agg(id order by sort, created_at) into ids
    from education_articles where location_id = current_location() or location_id is null;
  i := array_position(ids, p_id);
  if i is null then raise exception 'Nie ma takiego artykułu.'; end if;
  j := i + sign(coalesce(p_dir, 0))::int;
  if j < 1 or j > array_length(ids, 1) or j = i then return; end if;
  ids[i] := ids[j];
  ids[j] := p_id;
  update education_articles a set sort = x.n - 1 from unnest(ids) with ordinality as x(id, n) where a.id = x.id;
end;
$$;

-- =========================================================
-- UPRAWNIENIA
-- =========================================================
revoke execute on function post_cta_label(text) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['app_posts()', 'app_articles()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
  foreach f in array array['admin_posts()', 'admin_save_post(jsonb)', 'admin_delete_post(uuid)', 'admin_articles()',
    'admin_save_article(jsonb)', 'admin_delete_article(uuid)', 'admin_move_article(uuid, int)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
