-- 0029: FORUM „ŁAWKA” (feedback klienta 08.12.2026: „forum — każdy, kto ma aplikację, może zabrać głos”).
--   * Działy i zasady ustawia właściciel (locations.settings->'forum'); tematy i odpowiedzi piszą zalogowani klienci,
--     masażyści (z oznaczeniem „masażysta”) i Zapiecek (właściciel pisze jako „Sauna Zapiecek”).
--   * Wymogi sklepów dla treści od użytkowników: filtr słów (wbudowany + lista właściciela), linki tylko od Zapiecka,
--     zgłaszanie wpisów (3 zgłoszenia = wpis ukryty do decyzji), ukrywanie / przypinanie / zamykanie / blokada autora
--     przez właściciela, „nie pokazuj mi tej osoby” (wyciszenie), limity pisania.
--   * Podpis: imię + pierwsza litera nazwiska („Anna K.”) — nigdy e-mail ani telefon.
--   * Odpowiedź w temacie → powiadomienie do autora tematu i osób, które w nim pisały.
--   * Usunięcie konta usuwa odpowiedzi tej osoby i treść jej tematów.

-- =====================================================================
create table if not exists forum_topics (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id),
  section text not null,
  title text not null check (length(title) between 3 and 120),
  body text not null check (length(body) between 1 and 4000),
  author_id uuid references profiles(id) on delete set null,
  as_staff boolean not null default false,
  pinned boolean not null default false,
  locked boolean not null default false,
  hidden_at timestamptz,
  hidden_reason text,
  created_at timestamptz not null default now(),
  last_post_at timestamptz not null default now()
);
create index if not exists forum_topics_list on forum_topics (location_id, section, pinned desc, last_post_at desc);
create index if not exists forum_topics_author on forum_topics (author_id, created_at);

create table if not exists forum_posts (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references forum_topics(id) on delete cascade,
  author_id uuid references profiles(id) on delete set null,
  as_staff boolean not null default false,
  body text not null check (length(body) between 1 and 4000),
  hidden_at timestamptz,
  hidden_reason text,
  created_at timestamptz not null default now()
);
create index if not exists forum_posts_topic on forum_posts (topic_id, created_at);
create index if not exists forum_posts_author on forum_posts (author_id, created_at);

create table if not exists forum_reports (
  id bigint generated always as identity primary key,
  topic_id uuid references forum_topics(id) on delete cascade,
  post_id uuid references forum_posts(id) on delete cascade,
  reporter_id uuid references profiles(id) on delete cascade,
  reason text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check ((topic_id is null) <> (post_id is null))
);
create unique index if not exists forum_reports_once on forum_reports (reporter_id, coalesce(topic_id, post_id));

create table if not exists forum_mutes (
  user_id uuid not null references profiles(id) on delete cascade,
  muted_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, muted_id)
);

create table if not exists forum_bans (
  user_id uuid primary key references profiles(id) on delete cascade,
  until timestamptz,
  reason text,
  created_at timestamptz not null default now()
);

alter table forum_topics enable row level security;
alter table forum_posts enable row level security;
alter table forum_reports enable row level security;
alter table forum_mutes enable row level security;
alter table forum_bans enable row level security;
-- wszystko przez funkcje (jak reszta aplikacji, 0019) — bez bezpośredniego dostępu do tabel
revoke all on forum_topics, forum_posts, forum_reports, forum_mutes, forum_bans from anon, authenticated;

-- =====================================================================
-- USTAWIENIA: działy, zasady, słowa niedozwolone
create or replace function forum_defaults() returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object(
    'enabled', true,
    'rules', E'Ławka to miejsce dla gości Zapiecka. Piszemy życzliwie i po imieniu.\n'
      || E'• Bez wulgaryzmów, obrażania i reklam — takie wpisy znikają.\n'
      || E'• Nie podawaj tu telefonu ani adresu — swoich ani cudzych.\n'
      || E'• Pytania o zdrowie: dzielimy się doświadczeniem, ale to nie porada lekarska.\n'
      || E'• Coś nie tak? Dotknij „Zgłoś” — sprawdzimy.\n'
      || 'Rezerwacje i sprawy pilne: telefon albo wiadomość do Zapiecka.',
    'sections', jsonb_build_array(
      jsonb_build_object('key', 'pierwszy-raz', 'name', 'Pierwszy raz w saunie', 'description', 'Pytania początkujących — nie ma głupich pytań'),
      jsonb_build_object('key', 'ceremonie', 'name', 'Ceremonie i zapachy', 'description', 'Aufguss, olejki, ulubione zapachy'),
      jsonb_build_object('key', 'masaze', 'name', 'Masaże', 'description', 'Jaki masaż wybrać, wrażenia po wizycie'),
      jsonb_build_object('key', 'zdrowie', 'name', 'Saunowanie a zdrowie', 'description', 'Odporność, regeneracja, przeciwwskazania'),
      jsonb_build_object('key', 'wydarzenia', 'name', 'Wydarzenia', 'description', 'Noce saunowe, ceremonie — przed i po'),
      jsonb_build_object('key', 'domowe-spa', 'name', 'Domowe SPA', 'description', 'Sposoby na relaks między wizytami'),
      jsonb_build_object('key', 'pomysly', 'name', 'Pomysły dla Zapiecka', 'description', 'Czego chcecie więcej? Czytamy wszystko'),
      jsonb_build_object('key', 'luzne', 'name', 'Luźne rozmowy', 'description', 'Wszystko inne — przy ognisku')),
    'bannedWords', '[]'::jsonb);
$$;

create or replace function forum_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select forum_defaults() || coalesce((select settings->'forum' from locations where id = current_location()), '{}'::jsonb);
$$;

-- Podpis autora: „Anna K.” (imię + pierwsza litera nazwiska), masażysta — jego imię z profilu, Zapiecek — „Sauna Zapiecek”.
create or replace function forum_nick(p_user uuid, p_staff boolean) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p_staff then 'Sauna Zapiecek'
    when p_user is null then 'Konto usunięte'
    else coalesce(
      (select display_name from providers where profile_id = p_user and active limit 1),
      (select nullif(split_part(btrim(full_name), ' ', 1), '')
              || coalesce(' ' || upper(left(nullif(split_part(btrim(full_name), ' ', 2), ''), 1)) || '.', '')
       from profiles where id = p_user),
      'Gość Zapiecka')
  end;
$$;

-- Oznaczenie przy podpisie: Zapiecek / masażysta.
create or replace function forum_badge(p_user uuid, p_staff boolean) returns text
language sql stable security definer set search_path = public as $$
  select case when p_staff then 'zapiecek'
              when p_user is not null and exists (select 1 from providers where profile_id = p_user and active) then 'masazysta' end;
$$;

-- Filtr: wulgaryzmy (rdzenie) + słowa właściciela; linki tylko od Zapiecka.
create or replace function forum_check_text(p_text text, p_staff boolean) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  t text := lower(coalesce(p_text, ''));
  w text;
begin
  if t ~ '(kurw|chuj|huj[aeiouy]|pierdol|pierdal|jeba|jebi|jebn|jebie|pizd|cipa|cipe|cipy|fiut|dziwk|cwel|skurwi|szmat[ao])' then
    raise exception 'Wpis zawiera słowa, których nie publikujemy na Ławce. Popraw go, proszę.';
  end if;
  for w in select lower(btrim(x)) from jsonb_array_elements_text(forum_settings()->'bannedWords') x loop
    if w <> '' and position(w in t) > 0 then
      raise exception 'Wpis zawiera słowa, których nie publikujemy na Ławce. Popraw go, proszę.';
    end if;
  end loop;
  if not p_staff and t ~ '(https?://|www\.|\.(pl|com|eu|net|org)(/|\s|$))' then
    raise exception 'Linki na Ławce może dodawać tylko Zapiecek — opisz to słowami.';
  end if;
end;
$$;

-- Kto pisze: zalogowany (bez blokady) albo właściciel. Zwraca (autor, czy jako Zapiecek).
create or replace function forum_writer(p_as_staff boolean, out v_user uuid, out v_staff boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  b forum_bans;
begin
  v_user := auth.uid();
  v_staff := is_owner() and (coalesce(p_as_staff, false) or v_user is null);
  if not coalesce((forum_settings()->>'enabled')::boolean, true) and not is_owner() then
    raise exception 'Ławka jest chwilowo zamknięta.';
  end if;
  if v_user is null and not v_staff then raise exception 'Zaloguj się, żeby pisać na Ławce.'; end if;
  if v_user is not null and not v_staff then
    select * into b from forum_bans where user_id = v_user and (until is null or until > now());
    if found then
      raise exception '%', case when b.until is null then 'Twoje konto ma blokadę pisania na Ławce.'
        else 'Twoje konto ma blokadę pisania na Ławce do ' || to_char(b.until at time zone 'Europe/Warsaw', 'DD.MM.YYYY HH24:MI') || '.' end;
    end if;
  end if;
end;
$$;

-- =====================================================================
-- CZYTANIE (także bez logowania)
create or replace function forum_topic_json(t forum_topics) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', t.id, 'section', t.section, 'title', t.title,
    'excerpt', left(regexp_replace(t.body, '\s+', ' ', 'g'), 140),
    'author', forum_nick(t.author_id, t.as_staff), 'authorId', case when t.as_staff then null else t.author_id end,
    'badge', forum_badge(t.author_id, t.as_staff), 'mine', t.author_id is not null and t.author_id = auth.uid() and not t.as_staff,
    'posts', (select count(*) from forum_posts p where p.topic_id = t.id and p.hidden_at is null),
    'lastAt', t.last_post_at, 'createdAt', t.created_at, 'pinned', t.pinned, 'locked', t.locked,
    'hidden', t.hidden_at is not null, 'hiddenReason', case when is_owner() then t.hidden_reason end);
$$;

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
      'banned', b.user_id is not null, 'bannedUntil', b.until,
      'muted', coalesce((select jsonb_agg(jsonb_build_object('id', m.muted_id, 'nick', forum_nick(m.muted_id, false)))
                         from forum_mutes m where m.user_id = v_uid), '[]'::jsonb)),
    'reports', case when is_owner() then (select count(distinct coalesce(r.topic_id, r.post_id)) from forum_reports r where r.resolved_at is null) end);
end;
$$;

-- Tematy: dział (albo wszystkie), przypięte na górze, potem wg ostatniej odpowiedzi; bez wyciszonych osób.
create or replace function app_forum_topics(p_section text default null, p_before timestamptz default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(forum_topic_json(t) order by (p_section is not null and t.pinned) desc, t.last_post_at desc), '[]'::jsonb)
  from (select t.* from forum_topics t
        where t.location_id = current_location()
          and (p_section is null or t.section = p_section)
          and (t.hidden_at is null or is_owner() or (t.author_id = auth.uid() and auth.uid() is not null))
          and (p_before is null or t.last_post_at < p_before)
          and not exists (select 1 from forum_mutes m where m.user_id = auth.uid() and m.muted_id = t.author_id and not t.as_staff)
        order by (p_section is not null and t.pinned) desc, t.last_post_at desc
        limit 40) t;
$$;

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
        'createdAt', p.created_at, 'hidden', p.hidden_at is not null, 'hiddenReason', case when v_owner then p.hidden_reason end)
        order by p.created_at)
      from (select * from forum_posts p where p.topic_id = t.id
              and (p.hidden_at is null or v_owner or (p.author_id = auth.uid() and auth.uid() is not null))
              and not exists (select 1 from forum_mutes m where m.user_id = auth.uid() and m.muted_id = p.author_id and not p.as_staff)
            order by p.created_at limit 300) p), '[]'::jsonb));
end;
$$;

-- =====================================================================
-- PISANIE
-- {section, title, body, asStaff}
create or replace function forum_new_topic(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  w record;
  v_section text := btrim(coalesce(p->>'section', ''));
  v_title text := btrim(regexp_replace(coalesce(p->>'title', ''), '\s+', ' ', 'g'));
  v_body text := btrim(coalesce(p->>'body', ''));
  v_id uuid;
begin
  select * into w from forum_writer((p->>'asStaff')::boolean);
  if not exists (select 1 from jsonb_array_elements(forum_settings()->'sections') s where s->>'key' = v_section) then
    raise exception 'Wybierz dział.';
  end if;
  if length(v_title) < 3 then raise exception 'Tytuł: co najmniej 3 znaki.'; end if;
  if length(v_title) > 120 then raise exception 'Tytuł może mieć najwyżej 120 znaków.'; end if;
  if length(v_body) < 2 then raise exception 'Napisz coś w treści.'; end if;
  if length(v_body) > 4000 then raise exception 'Wpis może mieć najwyżej 4000 znaków.'; end if;
  perform forum_check_text(v_title || ' ' || v_body, w.v_staff);
  if not w.v_staff and (select count(*) from forum_topics where author_id = w.v_user and created_at > now() - interval '24 hours') >= 3 then
    raise exception 'Najwyżej 3 nowe tematy na dobę — dopisz się do istniejącego albo wróć jutro.';
  end if;
  insert into forum_topics (location_id, section, title, body, author_id, as_staff)
    values (current_location(), v_section, v_title, v_body, w.v_user, w.v_staff)
    returning id into v_id;
  return v_id;
end;
$$;

create or replace function forum_reply(p_topic uuid, p_body text, p_as_staff boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  w record;
  t forum_topics;
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
  v_nick text;
  r record;
begin
  select * into w from forum_writer(p_as_staff);
  select * into t from forum_topics where id = p_topic and location_id = current_location() for update;
  if not found or t.hidden_at is not null then raise exception 'Tego tematu już nie ma.'; end if;
  if t.locked and not w.v_staff then raise exception 'Ten temat jest zamknięty — można go tylko czytać.'; end if;
  if length(v_body) < 2 then raise exception 'Napisz coś w odpowiedzi.'; end if;
  if length(v_body) > 4000 then raise exception 'Odpowiedź może mieć najwyżej 4000 znaków.'; end if;
  perform forum_check_text(v_body, w.v_staff);
  if not w.v_staff and (select count(*) from forum_posts where author_id = w.v_user and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Dużo piszesz! Odpocznij chwilę — najwyżej 20 odpowiedzi na godzinę.';
  end if;
  insert into forum_posts (topic_id, author_id, as_staff, body) values (t.id, w.v_user, w.v_staff, v_body) returning id into v_id;
  update forum_topics set last_post_at = now() where id = t.id;
  -- powiadomienie: autor tematu + osoby, które w nim pisały (bez piszącego i bez tych, którzy go wyciszyli)
  v_nick := forum_nick(w.v_user, w.v_staff);
  for r in
    select distinct u from (
      select t.author_id u where not t.as_staff
      union select author_id from forum_posts where topic_id = t.id and not as_staff and hidden_at is null) x
    where u is not null and u is distinct from w.v_user
      and not exists (select 1 from forum_mutes m where m.user_id = x.u and m.muted_id = w.v_user)
    limit 50
  loop
    perform push_personal(r.u, 'info', 'Nowa odpowiedź na Ławce 💬',
      v_nick || ' w „' || left(t.title, 40) || '”: ' || left(regexp_replace(v_body, '\s+', ' ', 'g'), 80),
      '/lawka-temat?id=' || t.id, 'fr:' || v_id || ':' || r.u);
  end loop;
  return v_id;
end;
$$;

-- Autor usuwa swój wpis (zostaje ukryty z dopiskiem; temat z odpowiedziami innych zostaje dla nich).
create or replace function forum_delete_mine(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Zaloguj się.'; end if;
  if p_kind = 'topic' then
    update forum_topics set hidden_at = now(), hidden_reason = 'Usunięte przez autora'
      where id = p_id and author_id = auth.uid() and not as_staff and hidden_at is null;
  elsif p_kind = 'post' then
    update forum_posts set hidden_at = now(), hidden_reason = 'Usunięte przez autora'
      where id = p_id and author_id = auth.uid() and not as_staff and hidden_at is null;
  else
    raise exception 'Nieznany rodzaj wpisu.';
  end if;
  if not found then raise exception 'To nie jest Twój wpis albo już go nie ma.'; end if;
end;
$$;

-- Zgłoszenie: 3 różne osoby = wpis ukryty do decyzji Zapiecka; właściciel dostaje powiadomienie.
create or replace function forum_report(p_kind text, p_id uuid, p_reason text default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_author uuid;
  v_n int;
  v_text text;
begin
  if v_uid is null then raise exception 'Zaloguj się, żeby zgłosić wpis.'; end if;
  if length(p_reason) > 300 then raise exception 'Powód: najwyżej 300 znaków.'; end if;
  if p_kind = 'topic' then
    select author_id, title into v_author, v_text from forum_topics where id = p_id and location_id = current_location();
  elsif p_kind = 'post' then
    select p.author_id, left(p.body, 60) into v_author, v_text from forum_posts p join forum_topics t on t.id = p.topic_id
      where p.id = p_id and t.location_id = current_location();
  else
    raise exception 'Nieznany rodzaj wpisu.';
  end if;
  if v_text is null then raise exception 'Tego wpisu już nie ma.'; end if;
  if v_author = v_uid then raise exception 'To Twój wpis — możesz go usunąć.'; end if;
  insert into forum_reports (topic_id, post_id, reporter_id, reason)
    values (case when p_kind = 'topic' then p_id end, case when p_kind = 'post' then p_id end, v_uid, nullif(btrim(coalesce(p_reason, '')), ''))
    on conflict do nothing;
  select count(distinct reporter_id) into v_n from forum_reports
    where coalesce(topic_id, post_id) = p_id and resolved_at is null;
  if v_n >= 3 then
    if p_kind = 'topic' then
      update forum_topics set hidden_at = now(), hidden_reason = 'Ukryte po zgłoszeniach — czeka na decyzję Zapiecka' where id = p_id and hidden_at is null;
    else
      update forum_posts set hidden_at = now(), hidden_reason = 'Ukryte po zgłoszeniach — czeka na decyzję Zapiecka' where id = p_id and hidden_at is null;
    end if;
  end if;
  perform notify_owners('Zgłoszenie na Ławce ⚠️', '„' || v_text || '” — ' || v_n || ' ' || pl_plural(v_n, 'zgłoszenie', 'zgłoszenia', 'zgłoszeń')
      || case when v_n >= 3 then ' (wpis ukryty)' else '' end, '/admin/lawka', 'frep:' || p_id || ':' || v_n);
  return case when v_n >= 3 then 'hidden' else 'reported' end;
end;
$$;

-- „Nie pokazuj mi wpisów tej osoby” (i z powrotem).
create or replace function forum_mute(p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Zaloguj się.'; end if;
  if p_user is null or p_user = auth.uid() then raise exception 'Nie można wyciszyć siebie.'; end if;
  if p_on then
    insert into forum_mutes (user_id, muted_id) select auth.uid(), p_user where exists (select 1 from profiles where id = p_user)
      on conflict do nothing;
  else
    delete from forum_mutes where user_id = auth.uid() and muted_id = p_user;
  end if;
end;
$$;

-- =====================================================================
-- WŁAŚCICIEL
-- Zgłoszone wpisy (otwarte), z treścią i powodami.
create or replace function admin_forum_reports() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((select jsonb_agg(x order by x->>'lastAt' desc) from (
    select jsonb_build_object('kind', case when r.topic_id is not null then 'topic' else 'post' end, 'id', coalesce(r.topic_id, r.post_id),
      'topicId', coalesce(r.topic_id, (select topic_id from forum_posts where id = r.post_id)),
      'text', coalesce((select title || ' — ' || left(body, 200) from forum_topics where id = r.topic_id), (select left(body, 300) from forum_posts where id = r.post_id)),
      'author', coalesce((select forum_nick(author_id, as_staff) from forum_topics where id = r.topic_id), (select forum_nick(author_id, as_staff) from forum_posts where id = r.post_id)),
      'hidden', coalesce((select hidden_at is not null from forum_topics where id = r.topic_id), (select hidden_at is not null from forum_posts where id = r.post_id)),
      'count', count(distinct r.reporter_id), 'reasons', jsonb_agg(distinct r.reason) filter (where r.reason is not null), 'lastAt', max(r.created_at)) x
    from forum_reports r where r.resolved_at is null
    group by r.topic_id, r.post_id) y), '[]'::jsonb);
end;
$$;

-- hide | unhide | keep (zostaw — zamyka zgłoszenia i przywraca) | pin | unpin | lock | unlock | delete (na zawsze)
create or replace function admin_forum_moderate(p_kind text, p_id uuid, p_action text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  if p_kind not in ('topic', 'post') then raise exception 'Nieznany rodzaj wpisu.'; end if;
  if p_kind = 'post' and p_action in ('pin', 'unpin', 'lock', 'unlock') then raise exception 'To działa tylko dla tematów.'; end if;
  if (p_kind = 'topic' and not exists (select 1 from forum_topics where id = p_id and location_id = current_location()))
     or (p_kind = 'post' and not exists (select 1 from forum_posts p join forum_topics t on t.id = p.topic_id
                                         where p.id = p_id and t.location_id = current_location())) then
    raise exception 'Nie ma takiego wpisu.';
  end if;
  if p_action = 'hide' then
    if p_kind = 'topic' then update forum_topics set hidden_at = now(), hidden_reason = 'Ukryte przez Zapiecek' where id = p_id;
    else update forum_posts set hidden_at = now(), hidden_reason = 'Ukryte przez Zapiecek' where id = p_id; end if;
    update forum_reports set resolved_at = now() where coalesce(topic_id, post_id) = p_id and resolved_at is null;
  elsif p_action in ('unhide', 'keep') then
    if p_kind = 'topic' then update forum_topics set hidden_at = null, hidden_reason = null where id = p_id;
    else update forum_posts set hidden_at = null, hidden_reason = null where id = p_id; end if;
    update forum_reports set resolved_at = now() where coalesce(topic_id, post_id) = p_id and resolved_at is null;
  elsif p_action in ('pin', 'unpin') then
    update forum_topics set pinned = (p_action = 'pin') where id = p_id;
  elsif p_action in ('lock', 'unlock') then
    update forum_topics set locked = (p_action = 'lock') where id = p_id;
  elsif p_action = 'delete' then
    if p_kind = 'topic' then delete from forum_topics where id = p_id; else delete from forum_posts where id = p_id; end if;
  else
    raise exception 'Nieznana operacja.';
  end if;
end;
$$;

-- Blokada pisania dla autora wpisu (dni; null = na stałe). Wpis zostaje ukryty.
create or replace function admin_forum_ban(p_kind text, p_id uuid, p_days int default 7, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
begin
  perform assert_owner();
  if p_days is not null and (p_days < 1 or p_days > 365) then raise exception 'Blokada: od 1 do 365 dni albo na stałe.'; end if;
  if p_kind = 'topic' then select author_id into v_user from forum_topics where id = p_id and not as_staff;
  elsif p_kind = 'post' then select author_id into v_user from forum_posts where id = p_id and not as_staff;
  else raise exception 'Nieznany rodzaj wpisu.'; end if;
  if v_user is null then raise exception 'Nie da się zablokować autora tego wpisu.'; end if;
  if exists (select 1 from profiles where id = v_user and role = 'admin') then raise exception 'Nie można zablokować właściciela.'; end if;
  insert into forum_bans (user_id, until, reason)
    values (v_user, case when p_days is null then null else now() + make_interval(days => p_days) end, nullif(btrim(coalesce(p_reason, '')), ''))
    on conflict (user_id) do update set until = excluded.until, reason = excluded.reason, created_at = now();
  perform admin_forum_moderate(p_kind, p_id, 'hide');
end;
$$;

create or replace function admin_forum_bans() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((select jsonb_agg(jsonb_build_object('userId', b.user_id, 'nick', forum_nick(b.user_id, false), 'until', b.until,
      'reason', b.reason, 'since', b.created_at) order by b.created_at desc)
    from forum_bans b where b.until is null or b.until > now()), '[]'::jsonb);
end;
$$;

create or replace function admin_forum_unban(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  delete from forum_bans where user_id = p_user;
end;
$$;

create or replace function admin_forum_settings() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return forum_settings();
end;
$$;

-- {enabled, rules, sections:[{key?, name, description}], bannedWords:[…]}
create or replace function admin_save_forum_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cur jsonb := forum_settings();
  e jsonb;
  v_secs jsonb := '[]'::jsonb;
  v_keys text[] := '{}';
  v_key text; v_name text; v_desc text;
  v_words jsonb := '[]'::jsonb;
  w text;
  v_rules text := btrim(coalesce(p->>'rules', cur->>'rules'));
  v jsonb;
begin
  perform assert_owner();
  if length(v_rules) > 2000 then raise exception 'Zasady mogą mieć najwyżej 2000 znaków.'; end if;
  if p ? 'sections' then
    if jsonb_typeof(p->'sections') <> 'array' or jsonb_array_length(p->'sections') not between 1 and 12 then
      raise exception 'Działów: od 1 do 12.';
    end if;
    for e in select x from jsonb_array_elements(p->'sections') x loop
      v_name := btrim(coalesce(e->>'name', ''));
      if length(v_name) < 2 or length(v_name) > 40 then raise exception 'Nazwa działu: od 2 do 40 znaków.'; end if;
      v_desc := btrim(coalesce(e->>'description', ''));
      if length(v_desc) > 120 then raise exception '%: opis może mieć najwyżej 120 znaków.', v_name; end if;
      v_key := coalesce(nullif(btrim(e->>'key'), ''), 'd' || (cardinality(v_keys) + 1) || '-' || substr(md5(v_name), 1, 4));
      if v_key !~ '^[a-z0-9-]{1,30}$' then raise exception 'Nieprawidłowy klucz działu.'; end if;
      if v_key = any(v_keys) then raise exception 'Dwa działy mają ten sam klucz.'; end if;
      v_keys := v_keys || v_key;
      v_secs := v_secs || jsonb_build_object('key', v_key, 'name', v_name, 'description', v_desc);
    end loop;
  else
    v_secs := cur->'sections';
  end if;
  if p ? 'bannedWords' then
    if jsonb_typeof(p->'bannedWords') <> 'array' or jsonb_array_length(p->'bannedWords') > 200 then raise exception 'Najwyżej 200 słów.'; end if;
    for w in select distinct lower(btrim(x)) from jsonb_array_elements_text(p->'bannedWords') x loop
      if w = '' then continue; end if;
      if length(w) > 30 then raise exception 'Słowo „%” jest za długie.', left(w, 30); end if;
      v_words := v_words || to_jsonb(w);
    end loop;
  else
    v_words := cur->'bannedWords';
  end if;
  v := jsonb_build_object('enabled', coalesce((p->>'enabled')::boolean, (cur->>'enabled')::boolean, true), 'rules', v_rules,
                          'sections', v_secs, 'bannedWords', v_words);
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{forum}', v) where id = current_location();
  return v;
end;
$$;

-- =====================================================================
-- Usunięcie konta: odpowiedzi tej osoby znikają, tematy z odpowiedziami innych zostają bez treści autora.
create or replace function forum_on_profile_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from forum_posts where author_id = old.id;
  delete from forum_topics t where t.author_id = old.id and not exists (select 1 from forum_posts p where p.topic_id = t.id);
  update forum_topics set body = '(Wpis usunięty razem z kontem autora.)', author_id = null where author_id = old.id;
  return old;
end;
$$;
drop trigger if exists forum_on_profile_delete on profiles;
create trigger forum_on_profile_delete before delete on profiles for each row execute function forum_on_profile_delete();

-- =====================================================================
do $$
declare f text;
begin
  foreach f in array array['forum_defaults()', 'forum_settings()', 'forum_nick(uuid, boolean)', 'forum_badge(uuid, boolean)',
                           'forum_check_text(text, boolean)', 'forum_writer(boolean)', 'forum_topic_json(forum_topics)',
                           'forum_on_profile_delete()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['app_forum()', 'app_forum_topics(text, timestamptz)', 'app_forum_topic(uuid)'] loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
  foreach f in array array['forum_new_topic(jsonb)', 'forum_reply(uuid, text, boolean)', 'forum_delete_mine(text, uuid)', 'forum_report(text, uuid, text)', 'forum_mute(uuid, boolean)',
                           'admin_forum_reports()', 'admin_forum_moderate(text, uuid, text)', 'admin_forum_ban(text, uuid, int, text)',
                           'admin_forum_bans()', 'admin_forum_unban(uuid)', 'admin_forum_settings()', 'admin_save_forum_settings(jsonb)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
