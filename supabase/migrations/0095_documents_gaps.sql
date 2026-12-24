-- What the terms, the privacy policy and the forum rules promise, and the app did not do yet (0_SPIS.md, points 7a, 7b, 7e, 24.12.2026).
-- 1. Forum: the author of a hidden post or a blocked person gets the reason and the way to appeal, the person who reported gets an answer.
--
-- Old apps work without an update. Undo: supabase/rollback/0095_cofnij.sql.
--
-- Existing functions are changed in place, like in 0089 and 0093: each text must occur exactly once, otherwise the migration stops.
-- So changes made to the same functions by 0094 stay. When the file is sent in parts, each part starts with this helper.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare
  d text := replace(pg_get_functiondef(p_fn), E'\r', '');
  v_old text := replace(p_old, E'\r', '');
begin
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception 'patch %: text not found exactly once: %', p_fn, p_old; end if;
  execute replace(d, v_old, replace(p_new, E'\r', ''));
end $f$;

-- =====================================================================
-- 1. Forum: reasons for the author, answers for the reporter
-- Messages come from triggers, so they are sent also when the old app hides a post (then with a general reason).
-- Nothing is sent when the author deletes the post or the account, and nothing about the posts signed by Zapiecek.
create or replace function forum_excerpt(p text) returns text
language sql immutable set search_path = public as $$
  select case when length(x) > 60 then btrim(left(x, 60)) || '…' else x end from (select btrim(regexp_replace(p, '\s+', ' ', 'g')) x) y;
$$;
create or replace function forum_appeal_text() returns text
language sql immutable set search_path = public as $$
  select 'Nie zgadzasz się? Napisz do nas w ciągu 6 miesięcy: saunazapiecek@gmail.com.'::text;
$$;
revoke all on function forum_excerpt(text), forum_appeal_text() from public, anon, authenticated;

-- the reason given in admin_forum_decide goes into hidden_reason, although admin_forum_moderate writes there its own text
create or replace function forum_set_reason() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.hidden_at is not null and new.hidden_reason = 'Ukryte przez Zapiecek' then
    new.hidden_reason := coalesce(nullif(current_setting('zapiecek.forum_reason', true), ''), new.hidden_reason);
  end if;
  return new;
end;
$$;
revoke all on function forum_set_reason() from public, anon, authenticated;

create or replace function forum_tell_author() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c_deleted constant text := 'Usunięte przez autora';
  c_auto constant text := 'Ukryte po zgłoszeniach%';
  v_topic uuid := case when tg_table_name = 'forum_topics' then new.id else (to_jsonb(new)->>'topic_id')::uuid end;
  v_what text := '„' || forum_excerpt(coalesce(to_jsonb(new)->>'title', new.body)) || '”';
  v_reason text;
  v_ban forum_bans;
  v_title text;
  v_body text;
begin
  if new.author_id is null or new.as_staff or new.author_id is not distinct from auth.uid() then return null; end if;
  if new.hidden_at is null then
    if old.hidden_at is null or old.hidden_reason is not distinct from c_deleted then return null; end if;
    v_title := 'Twój wpis wrócił na forum 🌿';
    v_body := 'Sprawdziliśmy go i znowu widzą go wszyscy: ' || v_what || '.';
  else
    if new.hidden_reason is not distinct from c_deleted then return null; end if;
    -- admin_forum_ban saves the ban and hides the post in one transaction: one message for both
    select * into v_ban from forum_bans where user_id = new.author_id and created_at = now();
    if v_ban.user_id is null and old.hidden_at is not null
       and (old.hidden_reason is not distinct from new.hidden_reason or old.hidden_reason is not distinct from c_deleted) then return null; end if;
    v_reason := coalesce(nullif(btrim(v_ban.reason), ''), new.hidden_reason);
    v_reason := 'Powód: ' || case when v_reason is null or v_reason = 'Ukryte przez Zapiecek' then 'wpis łamie zasady forum' else rtrim(btrim(v_reason), '.') end || '.';
    if v_ban.user_id is not null then
      v_title := 'Blokada na forum';
      v_body := 'Od teraz nie możesz pisać na forum' || coalesce(' do ' || to_char(v_ban.until at time zone 'Europe/Warsaw', 'DD.MM.YYYY, HH24:MI'), ', bez daty końca') || '. '
        || v_reason || ' Chodzi o wpis ' || v_what || ', który jest teraz ukryty. Czytać możesz dalej, a rezerwacje, bony i karnety działają jak dotąd. ' || forum_appeal_text();
    elsif new.hidden_reason like c_auto then
      v_title := 'Twój wpis jest ukryty do sprawdzenia';
      v_body := 'Zgłosiły go trzy osoby, więc aplikacja sama ukryła go do czasu naszej decyzji: ' || v_what
        || '. Ktoś z Zapiecka go sprawdzi i dostaniesz odpowiedź tutaj. Chcesz coś wyjaśnić? Napisz: saunazapiecek@gmail.com.';
    else
      v_title := 'Twój wpis na forum jest ukryty';
      v_body := 'Ukryliśmy Twój wpis ' || v_what || ', bez daty końca. ' || v_reason
        || case when old.hidden_reason like c_auto then ' Wcześniej ukryła go sama aplikacja po trzech zgłoszeniach, a teraz sprawdził go człowiek.' else '' end
        || ' ' || forum_appeal_text();
    end if;
  end if;
  perform push_personal(new.author_id, 'info', v_title, v_body, '/lawka-temat?id=' || v_topic,
    'fdec:' || new.id || ':' || case when new.hidden_at is null then 'on' else 'off' end || ':' || extract(epoch from clock_timestamp()));
  return null;
end;
$$;
revoke all on function forum_tell_author() from public, anon, authenticated;

create or replace function forum_tell_reporter() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_topic uuid := new.topic_id;
  v_hidden boolean;
begin
  if new.reporter_id is null or new.reporter_id is not distinct from auth.uid() then return null; end if;
  if v_topic is not null then
    select hidden_at is not null into v_hidden from forum_topics where id = v_topic;
  else
    select p.hidden_at is not null, p.topic_id into v_hidden, v_topic from forum_posts p where p.id = new.post_id;
  end if;
  if v_hidden is null then return null; end if;
  -- the post is not quoted: it may be rude, and the reporter knows which one it was
  perform push_personal(new.reporter_id, 'info', 'Twoje zgłoszenie z forum',
    'Sprawdziliśmy wpis zgłoszony ' || to_char(new.created_at at time zone 'Europe/Warsaw', 'DD.MM.YYYY') || '. '
      || case when v_hidden then 'Nie ma go już na forum. Dziękujemy za pomoc.'
              else 'Nie łamie zasad, więc zostaje na forum. Możesz go ukryć u siebie: dotknij przy nim „Zablokuj u mnie tę osobę”.' end
      || ' ' || forum_appeal_text(),
    case when v_hidden then '/lawka' else '/lawka-temat?id=' || v_topic end, 'frep-ans:' || new.id);
  return null;
end;
$$;
revoke all on function forum_tell_reporter() from public, anon, authenticated;

drop trigger if exists forum_topics_reason on forum_topics;
create trigger forum_topics_reason before update of hidden_at, hidden_reason on forum_topics for each row execute function forum_set_reason();
drop trigger if exists forum_posts_reason on forum_posts;
create trigger forum_posts_reason before update of hidden_at, hidden_reason on forum_posts for each row execute function forum_set_reason();
drop trigger if exists forum_topics_tell on forum_topics;
create trigger forum_topics_tell after update of hidden_at, hidden_reason on forum_topics for each row execute function forum_tell_author();
drop trigger if exists forum_posts_tell on forum_posts;
create trigger forum_posts_tell after update of hidden_at, hidden_reason on forum_posts for each row execute function forum_tell_author();
drop trigger if exists forum_reports_tell on forum_reports;
create trigger forum_reports_tell after update of resolved_at on forum_reports for each row
  when (old.resolved_at is null and new.resolved_at is not null) execute function forum_tell_reporter();

-- The Panel: hide a post or block its author, always with the reason. p_days null = without an end date.
create or replace function admin_forum_decide(p_kind text, p_id uuid, p_action text, p_reason text, p_days int default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform assert_owner();
  if p_action is null or p_action not in ('hide', 'ban') then raise exception 'Nieznana decyzja.'; end if;
  if length(v_reason) < 3 then raise exception 'Podaj powód. Autor wpisu go zobaczy.'; end if;
  if length(v_reason) > 200 then raise exception 'Powód może mieć najwyżej 200 znaków.'; end if;
  perform set_config('zapiecek.forum_reason', v_reason, true);
  if p_action = 'ban' then perform admin_forum_ban(p_kind, p_id, p_days, v_reason);
  else perform admin_forum_moderate(p_kind, p_id, 'hide'); end if;
  perform set_config('zapiecek.forum_reason', '', true);
end;
$$;
revoke all on function admin_forum_decide(text, uuid, text, text, int) from public, anon;
grant execute on function admin_forum_decide(text, uuid, text, text, int) to authenticated;

-- the author sees the reason next to the own hidden post, others still do not see the post at all
select pg_temp.patch('forum_topic_json(forum_topics)', $x$case when is_owner() then t.hidden_reason end$x$,
  $x$case when is_owner() or t.author_id = auth.uid() then t.hidden_reason end$x$);
select pg_temp.patch('app_forum_topic(uuid)', $x$case when v_owner then p.hidden_reason end$x$,
  $x$case when v_owner or p.author_id = auth.uid() then p.hidden_reason end$x$);
