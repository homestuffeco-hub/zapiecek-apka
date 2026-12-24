-- What the terms, the privacy policy and the forum rules promise, and the app did not do yet (0_SPIS.md, points 7a, 7b, 7e, 24.12.2026).
-- 1. Forum: the author of a hidden post or a blocked person gets the reason and the way to appeal, the person who reported gets an answer.
-- 2. Remarks for the visit: the client can remove them, they are erased 30 days after the visit, the staff's notes are kept apart.
-- 3. Package: when we cancel one part, the other one stays; the client chooses, the staff gets a task to ask.
-- 4. Blocked online bookings: a warning first, and the reason sent to the client.
-- 5. Health: the name of a massage stays in the app, messages and Google Calendar say just "Masaż".
-- 6. Promotions: the lowest price of the last 30 days next to the reduced one.
-- 7. Google Calendar: when an account is deleted, past visits stay there without the name and the phone number.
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

-- the reason given in admin_forum_decide goes into hidden_reason, although admin_forum_moderate writes there its own text;
-- a post deleted by its author stays deleted, also when the staff closes an old report about it ("Zostaw") or tries to bring it back
create or replace function forum_set_reason() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.hidden_at is null and old.hidden_at is not null and old.hidden_reason = 'Usunięte przez autora' then
    new.hidden_at := old.hidden_at;
    new.hidden_reason := old.hidden_reason;
  elsif new.hidden_at is not null and new.hidden_reason = 'Ukryte przez Zapiecek' then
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
  v_person boolean; -- posts of Zapiecek and of deleted accounts have no "Zablokuj u mnie tę osobę"
begin
  if new.reporter_id is null or new.reporter_id is not distinct from auth.uid() then return null; end if;
  if v_topic is not null then
    select hidden_at is not null, author_id is not null and not as_staff into v_hidden, v_person from forum_topics where id = v_topic;
  else
    select p.hidden_at is not null, p.topic_id, p.author_id is not null and not p.as_staff into v_hidden, v_topic, v_person from forum_posts p where p.id = new.post_id;
  end if;
  if v_hidden is null then return null; end if;
  -- the post is not quoted: it may be rude, and the reporter knows which one it was
  perform push_personal(new.reporter_id, 'info', 'Twoje zgłoszenie z forum',
    'Sprawdziliśmy wpis zgłoszony ' || to_char(new.created_at at time zone 'Europe/Warsaw', 'DD.MM.YYYY') || '. '
      || case when v_hidden then 'Nie ma go już na forum. Dziękujemy za pomoc.'
              else 'Nie łamie zasad, więc zostaje na forum.'
                || case when v_person then ' Możesz go ukryć u siebie: dotknij przy nim „Zablokuj u mnie tę osobę”.' else '' end end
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

-- =====================================================================
-- 2. Remarks for the visit: the client's own ones apart from the staff's notes
-- Until now bookings.notes held both, and the label of a promotion and of a returned voucher as well. Now there are two columns, and notes stays as the
-- joined text for everything that reads it (the day plan, the guest list, old apps). It is filled by the trigger, never by hand:
-- * who writes only notes (old functions and old apps) changes the staff's note; the client's part is recognised and taken out, wherever it stands,
-- * the new app writes the staff's note by set_staff_note, word for word,
-- * the client's remarks are written by set_my_booking_note and removed by delete_booking_remarks,
-- * 30 days after the visit the nightly job removes the client's remarks; the staff's notes stay.
-- Everything saved so far becomes the staff's note: who wrote it cannot be told, so it must not be shown to a client or erased by itself. Before sending
-- this to the live database check whether a client has written something in the meantime, and move it by hand:
--   select id from bookings where notes is not null and source = 'app' and client_id is not null;
alter table bookings add column if not exists client_note text check (length(client_note) <= 500);
alter table bookings add column if not exists staff_note text;
revoke select (client_note, staff_note), insert (client_note, staff_note), update (client_note, staff_note) on bookings from anon, authenticated;
update bookings set staff_note = notes where notes is not null and staff_note is null and client_note is null;

-- the staff's part of the joined text: without the client's remarks, whole words only, so that "Usuń uwagi" really removes them
create or replace function booking_staff_part(p_text text, p_client text) returns text
language plpgsql immutable set search_path = public as $$
declare
  v_cut text;
begin
  if p_client is null or p_text is null then return p_text; end if;
  if p_text = p_client then return null; end if;
  if starts_with(p_text, p_client || ' · ') then return nullif(btrim(substr(p_text, length(p_client) + 4)), ''); end if;
  v_cut := regexp_replace(p_text, '(^|[^[:alnum:]])' || regexp_replace(p_client, '([^[:alnum:][:space:]])', '\\\1', 'g') || '(?![[:alnum:]])', E'\\1\x01'); -- the first one
  if position(E'\x01' in v_cut) = 0 then return p_text; end if;
  return nullif(concat_ws(' · ', nullif(btrim(split_part(v_cut, E'\x01', 1), E' ·\n\r\t'), ''), nullif(btrim(ltrim(split_part(v_cut, E'\x01', 2), E' ·.,;\n\r\t')), '')), '');
end;
$$;
revoke all on function booking_staff_part(text, text) from public, anon, authenticated;

create or replace function bookings_join_notes() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_text text := nullif(btrim(new.notes), '');
begin
  if tg_op = 'INSERT' then
    if new.client_note is null and new.staff_note is null then new.staff_note := v_text; end if;
  elsif old.client_id is not null and new.client_id is null then
    new.client_note := null; -- the account is deleted: nothing about the person stays
    new.staff_note := null;
  elsif new.notes is distinct from old.notes and new.client_note is not distinct from old.client_note and new.staff_note is not distinct from old.staff_note then
    new.staff_note := booking_staff_part(v_text, new.client_note);
  end if;
  new.notes := nullif(concat_ws(' · ', new.client_note, new.staff_note), '');
  return new;
end;
$$;
revoke all on function bookings_join_notes() from public, anon, authenticated;
drop trigger if exists bookings_join_notes on bookings;
create trigger bookings_join_notes before insert or update of notes, client_note, staff_note, client_id on bookings for each row execute function bookings_join_notes();

create or replace function set_my_booking_note(p_booking uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_old text;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  if length(v_note) > 500 then raise exception 'Uwagi mogą mieć najwyżej 500 znaków.'; end if;
  select client_note into v_old from bookings where id = p_booking and client_id = auth.uid() and status in ('pending', 'confirmed') for update;
  if not found then raise exception 'Nie ma takiej rezerwacji.'; end if;
  -- written once (0064); a client who changed their mind removes the remarks in the account
  if v_old is not null and v_old is distinct from v_note then raise exception 'Uwagi do tej wizyty są już zapisane. Zmianę zgłoś nam telefonicznie.'; end if;
  update bookings set client_note = v_note where id = p_booking;
end;
$$;

-- the client's own remarks, also for visits that are over or cancelled, until they are erased
create or replace function my_booking_remarks() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('bookingId', b.id, 'start', booking_start(b.id), 'note', b.client_note) order by booking_start(b.id) desc nulls last), '[]'::jsonb)
  from bookings b where auth.uid() is not null and b.client_id = auth.uid() and b.client_note is not null;
$$;

-- the two texts apart, for the owner and for the therapist of the visit (jsonb and not uuid[], so that the preview of the app can call it too)
create or replace function booking_remarks(p_bookings jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('bookingId', b.id, 'clientNote', b.client_note, 'staffNote', b.staff_note)), '[]'::jsonb)
  from bookings b
  where b.id in (select x::uuid from jsonb_array_elements_text(p_bookings) x) and b.location_id = current_location() and (is_owner() or booking_provider(b.id) = my_provider_id());
$$;

-- the staff's note alone (the new app); the limits are the ones of admin_edit_booking and therapist_edit_visit
create or replace function set_staff_note(p_booking uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if length(v_note) > 500 then raise exception 'Notatka: najwyżej 500 znaków.'; end if;
  update bookings b set staff_note = v_note
    where b.id = p_booking and b.status in ('pending', 'confirmed') and b.location_id = current_location() and (is_owner() or booking_provider(b.id) = my_provider_id());
  if not found then raise exception 'Nie ma takiej rezerwacji albo jest już odwołana.'; end if;
end;
$$;

-- "Usuń uwagi": the client, or the staff of this visit when the client asks for it
create or replace function delete_booking_remarks(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update bookings b set client_note = null
    where b.id = p_booking and (b.client_id = auth.uid() or (b.location_id = current_location() and (is_owner() or booking_provider(b.id) = my_provider_id())));
  if not found then raise exception 'Nie ma takiej rezerwacji.'; end if;
end;
$$;
revoke all on function my_booking_remarks(), booking_remarks(jsonb), set_staff_note(uuid, text), delete_booking_remarks(uuid) from public, anon;
grant execute on function my_booking_remarks(), booking_remarks(jsonb), set_staff_note(uuid, text), delete_booking_remarks(uuid) to authenticated;

create or replace function erase_old_remarks() returns void
language sql security definer set search_path = public as $$
  update bookings b set client_note = null
  where b.client_note is not null
    and coalesce((select max(upper(rr.during)) from resource_reservations rr where rr.booking_id = b.id),
                 (select max(se.ends_at) from booking_items bi join sessions se on se.id = bi.session_id where bi.booking_id = b.id),
                 b.cancelled_at, b.created_at) < now() - interval '30 days';
$$;
revoke all on function erase_old_remarks() from public, anon, authenticated;
select pg_temp.patch('erase_due_inquiries()', $x$  perform erase_old_reports();
$x$, $x$  perform erase_old_reports();
  perform erase_old_remarks();
$x$);

-- =====================================================================
-- 3. A package when we cancel one part of it
-- The terms promise: the client chooses, keeps the other part for a part of the price or gives up both for free, also at the last moment. Until now the
-- other part disappeared by itself. Now, when the owner says "we cancel" in the new app (admin_cancel_package_part) or cancels a whole event, the other
-- part stays, the client gets a clear message and the staff gets a task to ask and to agree the price. A client who cancels, and the old app of the
-- owner (its question says that both parts go), work as before.
alter table bookings add column if not exists part_left boolean not null default false; -- we cancelled the other part of this package
alter table tasks add column if not exists booking_id uuid references bookings (id) on delete cascade;
create index if not exists tasks_booking_idx on tasks (booking_id) where booking_id is not null;
revoke select (part_left), insert (part_left), update (part_left) on bookings from anon, authenticated;

create or replace function package_part_stays() returns boolean
language sql stable set search_path = public as $$ select coalesce(current_setting('zapiecek.package_part_stays', true), '') = '1' $$;

-- the name of a booking for messages: a massage without the name of the treatment, because it can tell something about health
create or replace function booking_short_title(p_booking uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when booking_kind(p_booking) = 'masaz' then 'Masaż' else booking_title(p_booking) end;
$$;

-- true for a package to be paid on site and for one paid with a voucher
create or replace function package_part_choice() returns text
language sql immutable set search_path = public as $$
  select 'Możesz ją zostawić albo odwołać w Koncie bez kosztów, także w ostatniej chwili. Za odwołaną część nie płacisz, a opłaconą, na przykład bonem, rozliczymy. Odezwiemy się w tej sprawie'::text;
$$;

-- the sentence about the other part of a package in the message about cancelling this one
create or replace function package_other_text(p_booking uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when package_part_stays() then 'Druga część pakietu zostaje: ' || x.what || '. ' || package_part_choice()
              else 'Odwołana jest też druga część pakietu: ' || x.what end
  from (select coalesce(booking_short_title(s.id) || ', ', '') || to_char(booking_start(s.id) at time zone push_tz(), 'DD.MM, HH24:MI') as what
          from bookings s
         where s.id = booking_package_sibling(p_booking) and s.status in ('pending', 'confirmed') and s.settled_at is null and booking_start(s.id) > now()) x;
$$;

create or replace function bookings_cancel_package() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  s bookings;
  v_all numeric := booking_price(new.id);
  v_voucher text;
begin
  for s in select * from bookings where promotion_group = new.promotion_group and id <> new.id
             and status in ('pending', 'confirmed') and settled_at is null loop
    if package_part_stays() and booking_start(s.id) > now() then
      update bookings set part_left = true where id = s.id;
      update vouchers set evening_booking_id = null where evening_booking_id in (s.id, new.id); -- the voucher has nothing to do with this part any more
      if not s.promotion_main then
        perform booking_return_vouchers(new.id); -- before the price: it counts what is lost
        perform package_evening_alone(s.id);
        update booking_items set unit_price = least(unit_price, trunc(v_all / seats, 2)) where booking_id = s.id and v_all is not null;
      end if;
      -- a voucher given back a moment ago has undone_at from this transaction
      select case when s.promotion_main then '. Opłacone bonem nr ' || v.number || coalesce(', w nim za saunę ' || replace(trim_scale(v.sauna_part)::text, '.', ',') || ' zł', '')
                  else '. Bon nr ' || v.number || ' wrócił do klienta' end into v_voucher
        from voucher_redemptions r join vouchers v on v.id = r.voucher_id
        where r.booking_id in (s.id, new.id) and (r.undone_at is null or r.undone_at = now()) order by r.id desc limit 1;
      insert into tasks (location_id, title, due_date, important, booking_id)
        select s.location_id, left('Zapytaj klienta, czy zostawia drugą część pakietu, i ustal cenę: '
            || left(coalesce(nullif(btrim(s.booked_for_name), ''), nullif(btrim((select full_name from profiles where id = s.client_id)), ''), 'Gość'), 60)
            || ', ' || coalesce(booking_short_title(s.id) || ', ', '') || to_char(booking_start(s.id) at time zone push_tz(), 'DD.MM, HH24:MI'), 200 - length(coalesce(v_voucher, '')))
            || coalesce(v_voucher, ''),
          (now() at time zone push_tz())::date, true, s.id;
      perform notify_owners('Odwołana część pakietu', 'Druga część została. Zapytaj klienta, czy ją zostawia, i ustal cenę. Kogo zapytać, mówią zadania w planie dnia.',
        '/plan', 'packleft:' || txid_current());
    elsif coalesce(booking_start(s.id) > now(), true) then
      update bookings set status = 'cancelled', cancelled_at = now(), late_cancel = new.late_cancel where id = s.id and status in ('pending', 'confirmed');
      update resource_reservations set active = false where booking_id = s.id;
    elsif not s.promotion_main then
      if not booking_keeps_payment(new) then perform booking_return_vouchers(new.id); end if; -- before the price: it counts what is lost
      perform package_evening_alone(s.id);
    end if;
  end loop;
  update tasks set done = true, done_at = now() where booking_id = new.id and not done; -- the client gave up this part too: nothing to ask about
  return null;
end;
$$;

-- a deleted account: the task has the person's name
create or replace function bookings_forget_tasks() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from tasks where booking_id = new.id;
  return null;
end;
$$;
drop trigger if exists bookings_forget_tasks on bookings;
create trigger bookings_forget_tasks after update of client_id on bookings for each row
  when (old.client_id is not null and new.client_id is null) execute function bookings_forget_tasks();

-- "We cancel" in the Panel for one part of a package
create or replace function admin_cancel_package_part(p_booking uuid, p_client_note text default null, p_notify boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  perform 1 from bookings where id in (p_booking, booking_package_sibling(p_booking)) order by promotion_main desc, id for update; -- the order of cancel_booking
  if booking_package_sibling(p_booking) is null then raise exception 'To nie jest część pakietu. Odwołaj ją jak zwykłą rezerwację.'; end if;
  perform set_config('zapiecek.package_part_stays', '1', true);
  if booking_kind(p_booking) = 'masaz' then
    perform therapist_cancel_visit(p_booking, p_client_note, p_notify, false);
  else
    perform cancel_booking(p_booking, false);
  end if;
  perform set_config('zapiecek.package_part_stays', '', true);
end;
$$;
revoke all on function admin_cancel_package_part(uuid, text, boolean) from public, anon;
grant execute on function admin_cancel_package_part(uuid, text, boolean) to authenticated;
revoke all on function package_part_stays(), booking_short_title(uuid), package_part_choice(), package_other_text(uuid), bookings_forget_tasks() from public, anon, authenticated;

select pg_temp.patch('cancel_booking(uuid, boolean)', $x$    select 'Odwołana jest też druga część pakietu: ' || coalesce(booking_title(s.id) || ', ', '') || to_char(booking_start(s.id) at time zone push_tz(), 'DD.MM, HH24:MI')
      into v_also from bookings s
      where s.id = v_other and s.status in ('pending', 'confirmed') and s.settled_at is null and booking_start(s.id) > now();
$x$, $x$    v_also := package_other_text(p_booking);
$x$);
select pg_temp.patch('therapist_cancel_visit(uuid, text, boolean, boolean)', $x$case when v_late then booking_kept_text(b.id) end, v_note$x$,
  $x$nullif(concat_ws('. ', package_other_text(b.id), case when v_late then booking_kept_text(b.id) end), ''), v_note$x$);
select pg_temp.patch('booking_cancel_until(uuid)', $x$  where h.before is not null;$x$,
  $x$  where h.before is not null and not coalesce((select b.part_left from bookings b where b.id = p_booking), false); -- we cancelled the other part: free until it starts$x$);
-- a cancelled event: the massages from packages stay; the flag is set here, because the bookings are cancelled right after this message
select pg_temp.patch('event_tell(uuid, text)', $x$  select * into s from sessions where id = p_session;
$x$, $x$  if p_change = 'cancel' then perform set_config('zapiecek.package_part_stays', '1', true); end if;
  select * into s from sessions where id = p_session;
$x$);
select pg_temp.patch('event_tell(uuid, text)', $x$|| ') też jest odwołany.', ''),$x$, $x$|| ') zostaje. ' || replace(package_part_choice(), 'Możesz ją', 'Możesz go') || '.', ''),$x$);
select pg_temp.patch('app_my_bookings()', $x$      'cancelUntil', booking_cancel_until(b.id)
$x$, $x$      'cancelUntil', booking_cancel_until(b.id),
      'partLeft', b.part_left
$x$);

-- =====================================================================
-- 4. A warning before the block, and the reason of the block sent to the client
-- The terms promise both. block_reason was described to the owner as "only for you", so it never goes out; the reason for the client is a separate text.
-- The automatic block (0078) works only after a warning: one no-show before the limit the client is warned, and only a no-show from a visit after the
-- warning can block. Late cancellations never block by themselves, the owner may send a warning about them.
alter table client_flags add column if not exists warned_at timestamptz;
alter table client_flags add column if not exists client_reason text not null default '' check (length(client_reason) <= 200); -- the last reason sent to the client

create or replace function client_contact_text() returns text
language sql immutable set search_path = public as $$
  select 'Zadzwoń lub napisz: saunazapiecek@gmail.com.'::text;
$$;
create or replace function client_no_show_text(p_count int) returns text
language sql immutable set search_path = public as $$
  select p_count || ' ' || pl_plural(p_count, 'nieobecność', 'nieobecności', 'nieobecności') || ' na umówionych wizytach';
$$;

create or replace function client_send_warning(p_client uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into client_flags as f (client_id, location_id, warned_at, client_reason) values (p_client, current_location(), now(), p_reason)
    on conflict (client_id) do update set warned_at = now(), client_reason = p_reason, updated_at = now();
  perform push_personal(p_client, 'info', 'Uwaga: możliwa blokada rezerwacji',
    'Powód: ' || p_reason || '. Jeśli to się powtórzy, możemy zablokować Ci rezerwacje online. To pomyłka albo był ważny powód? ' || client_contact_text(),
    '/konto', 'warn:' || p_client || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint);
end;
$$;

-- one no-show before the limit (or at the limit, if nobody warned the client yet); once until the counter starts again.
-- A no-show marked by mistake and taken back takes back the warning sent by itself, so the next real one warns first again.
create or replace function bookings_warn_no_show() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_limit int := (client_settings()->>'noShowLimit')::int;
  v_count int := client_no_show_count(new.client_id);
begin
  if new.status <> 'no_show' then
    if v_count < greatest(coalesce(v_limit, 1) - 1, 1) then
      update client_flags f set warned_at = null, client_reason = '', updated_at = now()
        where f.client_id = new.client_id and f.warned_at is not null and not f.blocked and f.client_reason ~ '^\d+ nieobecno[^ ]+ na umówionych wizytach$';
    end if;
    return null;
  end if;
  if v_limit is null or v_count < greatest(v_limit - 1, 1)
     or exists (select 1 from client_flags f where f.client_id = new.client_id and (f.blocked or f.warned_at > coalesce(f.no_show_reset_at, '-infinity')))
     or exists (select 1 from profiles p where p.id = new.client_id and p.role = 'admin')
     or exists (select 1 from providers t where t.profile_id = new.client_id) then
    return null;
  end if;
  perform client_send_warning(new.client_id, client_no_show_text(v_count));
  return null;
end;
$$;
drop trigger if exists bookings_warn_no_show on bookings;
create trigger bookings_warn_no_show after update of status on bookings for each row
  when ((new.status = 'no_show') is distinct from (old.status = 'no_show') and new.client_id is not null) execute function bookings_warn_no_show();

create or replace function client_flags_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not new.blocked or (tg_op = 'UPDATE' and old.blocked) then return new; end if;
  if not new.blocked_auto then
    new.client_reason := coalesce(current_setting('zapiecek.block_reason', true), ''); -- empty = an old app, which asks only for the private reason
  elsif new.warned_at > coalesce(new.no_show_reset_at, '-infinity')
        and exists (select 1 from bookings b where b.client_id = new.client_id and b.status = 'no_show' and booking_start(b.id) > new.warned_at) then
    new.client_reason := client_no_show_text(client_no_show_count(new.client_id));
  else -- nobody warned the client before this no-show: no block yet
    new.blocked := false;
    new.blocked_auto := false;
    new.blocked_at := null;
    if tg_op = 'UPDATE' then new.block_reason := old.block_reason; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists client_flags_block on client_flags;
create trigger client_flags_block before insert or update of blocked on client_flags for each row execute function client_flags_block();

create or replace function client_flags_tell() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.blocked and not (tg_op = 'UPDATE' and old.blocked) then
    perform push_personal(new.client_id, 'info', 'Rezerwacje online zablokowane',
      case when new.client_reason = '' then 'O powód zapytaj nas' else 'Powód: ' || new.client_reason end
        || '. Nadal umówisz się telefonicznie, a opłacone bony i karnety pozostają ważne. Uważasz, że to pomyłka? ' || client_contact_text()
        || ' Sprawdzi to człowiek i odpowie w ciągu 14 dni.',
      '/konto', 'block:' || new.client_id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint);
  end if;
  return null;
end;
$$;
drop trigger if exists client_flags_tell on client_flags;
create trigger client_flags_tell after insert or update of blocked on client_flags for each row execute function client_flags_tell();

-- the trimmed reason for the client, without the full stop at the end (the message adds its own)
create or replace function client_reason_checked(p_client uuid, p_reason text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v text := btrim(rtrim(btrim(coalesce(p_reason, '')), '.'));
begin
  if not exists (select 1 from profiles where id = p_client and role <> 'admin') then raise exception 'Nie ma takiego klienta.'; end if;
  if length(v) not between 3 and 200 then raise exception 'Powód dla klienta: od 3 do 200 znaków.'; end if;
  return v;
end;
$$;

create or replace function admin_client_notice(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((select jsonb_build_object('warnedAt', case when f.warned_at > coalesce(f.no_show_reset_at, '-infinity') then f.warned_at end, 'reason', f.client_reason)
                     from client_flags f where f.client_id = p_client), '{"warnedAt": null, "reason": ""}'::jsonb);
end;
$$;

create or replace function admin_warn_client(p_client uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  if client_is_blocked(p_client) then raise exception 'Ten klient ma już zablokowane rezerwacje.'; end if;
  perform client_send_warning(p_client, client_reason_checked(p_client, p_reason));
  return admin_client_notice(p_client);
end;
$$;

create or replace function admin_block_client(p_client uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  perform assert_owner();
  perform set_config('zapiecek.block_reason', client_reason_checked(p_client, p_reason), true);
  v := admin_save_client_flags(jsonb_build_object('clientId', p_client, 'blocked', true));
  perform set_config('zapiecek.block_reason', '', true);
  return v;
end;
$$;
revoke all on function admin_client_notice(uuid), admin_warn_client(uuid, text), admin_block_client(uuid, text) from public, anon;
grant execute on function admin_client_notice(uuid), admin_warn_client(uuid, text), admin_block_client(uuid, text) to authenticated;
revoke all on function client_contact_text(), client_no_show_text(int), client_send_warning(uuid, text), bookings_warn_no_show(), client_flags_block(), client_flags_tell(),
  client_reason_checked(uuid, text) from public, anon, authenticated;

-- =====================================================================
-- 5. The name of a massage may tell something about health ("Masaż dla kobiet w ciąży"), so it stays inside the app
-- Every personal message goes through push_personal, so the name is hidden there, once for all texts (also the ones edited by the owner, vouchers and passes).
-- Forum messages quote a public topic and stay as they are. Mass messages (push_fanout) are written by the owner and are not about anyone's visit.
-- What the staff writes to the client about a visit stays word for word (zapiecek.own_words, set in visit_tell).
create or replace function massage_names_hidden(p_text text) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_names text;
  v_own text := nullif(current_setting('zapiecek.own_words', true), '');
  v_at int := coalesce(position(v_own in p_text), 0);
begin
  if v_at > 0 then
    return massage_names_hidden(left(p_text, v_at - 1)) || v_own || massage_names_hidden(substr(p_text, v_at + length(v_own)));
  end if;
  -- the longest name first: one name may be the beginning of another
  select string_agg(regexp_replace(btrim(name), '([^[:alnum:][:space:]])', '\\\1', 'g'), '|' order by length(name) desc) into v_names
    from services where category = 'masaz' and length(btrim(name)) >= 4 and lower(btrim(name)) <> 'masaż';
  return case when v_names is null then p_text else regexp_replace(p_text, '(?<![[:alnum:]])(' || v_names || ')(?![[:alnum:]])', 'Masaż', 'gi') end;
end;
$$;
revoke all on function massage_names_hidden(text) from public, anon, authenticated;

select pg_temp.patch('push_personal(uuid, text, text, text, text, text)', $x$select p_user, p_kind, p_title, p_body, p_route, p_dedupe,$x$,
  $x$select p_user, p_kind, case when p_route ~ '^/(admin/)?lawka' then p_title else massage_names_hidden(p_title) end,
         case when p_route ~ '^/(admin/)?lawka' then p_body else massage_names_hidden(p_body) end, p_route, p_dedupe,$x$);
select pg_temp.patch('visit_tell(uuid, text, text, text, boolean, boolean)', $x$    perform push_personal(b.client_id, 'info', m->>'title', m->>'body', '/konto', 'visit' || v_key);$x$,
  $x$    perform set_config('zapiecek.own_words', coalesce('Wiadomość: ' || p_note, ''), true);
    perform push_personal(b.client_id, 'info', m->>'title', m->>'body', '/konto', 'visit' || v_key);$x$);
select pg_temp.patch('calendar_desired(text, uuid)', $x$v_title := coalesce(booking_title(p_ref), 'Masaż');$x$, $x$v_title := 'Masaż';$x$);
-- the examples next to the texts in the Panel say the same
select pg_temp.patch('automation_text_defaults()', $x$"masaz": {"label": "Masaż", "sample": "Masaż relaksacyjny"}$x$, $x$"masaz": {"label": "Masaż (bez nazwy zabiegu)", "sample": "Masaż"}$x$);
select pg_temp.patch('automation_text_defaults()', $x$"sample": " (Masaż relaksacyjny)"}$x$, $x$"sample": " (Masaż)"}$x$);
-- entries already in Google get the short title too (the queue sends only what has changed)
select calendar_enqueue('booking', e.ref) from (select distinct ref from calendar_events where kind = 'booking') e;

-- =====================================================================
-- 6. Promotions: the lowest price of the last 30 days, shown next to the reduced one
-- The database keeps no history of prices, so it cannot count this number honestly: the person who sets the promotion types it.
-- {"": 170} for one price, {"1 osoba": 170, "Para": 300} for a promotion with several prices (the key is the label of the option).
alter table promotions add column if not exists lowest_prices jsonb not null default '{}'::jsonb;

create or replace function set_promotion_lowest(p_id uuid, p_prices jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pr promotions;
  r record;
  v_price numeric;
  v_out jsonb := '{}'::jsonb;
begin
  select * into pr from promotions where id = p_id and location_id = current_location() and archived_at is null for update;
  if not found or not (is_owner() or coalesce(pr.provider_id = my_provider_id(), false)) then raise exception 'Nie ma takiej promocji.'; end if;
  if jsonb_typeof(coalesce(p_prices, '{}'::jsonb)) <> 'object' then raise exception 'Nie ma takiego wariantu ceny.'; end if;
  for r in select key, value from jsonb_each(coalesce(p_prices, '{}'::jsonb)) loop
    continue when r.value = 'null'::jsonb;
    if (jsonb_array_length(pr.options) = 0) <> (r.key = '')
       or (r.key <> '' and not exists (select 1 from jsonb_array_elements(pr.options) o where o->>'label' = r.key)) then
      raise exception 'Nie ma takiego wariantu ceny.';
    end if;
    v_price := case when jsonb_typeof(r.value) = 'number' then round((r.value)::numeric, 2) end;
    if v_price is null or v_price <= 0 or v_price > 10000 then raise exception 'Najniższa cena z 30 dni: od 0,01 do 10 000 zł.'; end if;
    v_out := v_out || jsonb_build_object(r.key, trim_scale(v_price));
  end loop;
  update promotions set lowest_prices = v_out, updated_at = now() where id = p_id;
  return v_out;
end;
$$;
revoke all on function set_promotion_lowest(uuid, jsonb) from public, anon;
grant execute on function set_promotion_lowest(uuid, jsonb) to authenticated;
select pg_temp.patch('promotion_json(promotions)', $x$'massageTiming', pr.massage_timing, 'options', pr.options,$x$, $x$'massageTiming', pr.massage_timing, 'options', pr.options, 'lowest', pr.lowest_prices,$x$);

-- =====================================================================
-- 7. Google Calendar: the entry of a visit has the client's name and phone number, and it was sent again only when the status changed.
-- Deleting an account (delete_my_account and profiles_before_delete) clears the person from past visits without touching their status.
-- Only visits that already have an entry are queued: an old visit that never was in the calendar does not appear there now.
create or replace function calendar_on_booking_person() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if exists (select 1 from calendar_events where kind = 'booking' and ref = new.id) then
      perform calendar_enqueue('booking', new.id);
    end if;
  exception when others then null; -- like calendar_on_booking: the calendar never stops a booking or the deletion of an account
  end;
  return null;
end;
$$;
revoke all on function calendar_on_booking_person() from public, anon, authenticated;
drop trigger if exists calendar_booking_person on bookings;
create trigger calendar_booking_person after update of client_id, booked_for_name on bookings for each row
  when (old.client_id is distinct from new.client_id or old.booked_for_name is distinct from new.booked_for_name)
  execute function calendar_on_booking_person();
