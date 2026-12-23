-- Accounts, forum and the rental price list: fixes after the audit of 23.12.2026 (docs/AUDYT-BEZPIECZENSTWA-2026-12-23.md, Z13, Z21, Z23, Z24, Z25, Z30).
-- 1. Z13 / a1-1, va1-1. A removed therapist with past visits kept the account link, so also the names, phones and notes of the clients.
--    admin_delete_therapist takes the link away in both "deactivated" branches. The role stays: an owner can be a therapist too.
--    With visits still ahead it refuses and says how many there are and when the nearest one is. The Google calendar is disconnected too.
-- 2. Z21 / f-1. Deleting an account called e.g. "na Ciebie" changed the text of everybody's messages. The name of the deleted person is
--    now replaced only in the inboxes of the staff (profiles_before_delete, erase_inquiry).
-- 3. Z23 / c-2, c-8. The sign-up limit was counted without a lock and by the account of a signed-in caller. Now: a lock, always the
--    address (IPv6 by its /64 network), 20 accounts an hour from one address (it was 5: mobile networks and hotels put many people behind
--    one address), 300 for everybody together. Senders' addresses older than 7 days are erased.
-- 4. Z24 / c-1. After the real person proves the address, a stranger's Google/Facebook linked to the account is removed too, and a
--    changed password removes the phones that get notifications. An account without a password is not touched: its phone may be the
--    only way in of an honest client.
-- 5. Z25 / n3-2. A message about a client's reply on the forum has neither the signature nor the text. A client's name with "Zapiecek"
--    or a web address is refused by the app and shown as "Gość" on the forum. Signing in with Google is never blocked by a name.
-- 6. Z30 / d1-1. A new item of the rental price list gets a random key; its place on the list gave a key that was already taken.
-- 7. The hint after linking a therapist by an unknown phone number named WhatsApp, which the app no longer has. It names Google now.
-- Old apps work with this database without an update: no key, parameter or answer is removed.
--
-- Changed: calendar_tick (0032), admin_delete_therapist (0005), profiles_before_delete (0064), erase_inquiry (0064), erase_due_inquiries (0064),
--   register_with_password (0064), drop_unproven_access (0063), forum_nick (0029), forum_reply (0049), set_my_name (0030),
--   admin_save_rental_settings (0085), admin_link_therapist_account (0063).
-- New, internal: signup_source_key, erase_old_senders, drop_push_after_password (trigger on auth.users), has_web_address, name_problem.
--
-- Functions are changed in place, like in 0083 and 0088: each text must occur exactly once, otherwise the migration stops.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare
  d text := replace(pg_get_functiondef(p_fn), E'\r', '');
  v_old text := replace(p_old, E'\r', '');
begin
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception 'patch %: text not found exactly once: %', p_fn, p_old; end if;
  execute replace(d, v_old, replace(p_new, E'\r', ''));
end $f$;

-- =====================================================================
-- 1. Removing a therapist
create or replace function admin_delete_therapist(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  n int;
  v_next timestamptz;
begin
  perform assert_owner();
  -- a booking that is being saved right now finishes first, so it is counted below
  perform 1 from providers where id = p_id for update;
  select count(distinct rr.booking_id), min(lower(rr.during)) into n, v_next
    from resource_reservations rr join bookings b on b.id = rr.booking_id
   where rr.provider_id = p_id and rr.active and upper(rr.during) > now() and b.status in ('pending', 'confirmed');
  if n > 0 then
    raise exception 'Ta osoba ma zaplanowane wizyty: %, najbliższa %. Najpierw przenieś je albo odwołaj.',
      n, to_char(v_next at time zone push_tz(), 'DD.MM.YYYY, HH24:MI');
  end if;
  -- history stays, so the person is only switched off; without the account link every therapist_* function refuses.
  -- The role of the account is left alone: alone it gives nothing, and an owner who gives massages must stay the owner.
  -- and the calendar of a person who does not work here any more gets nothing and is not read (as in calendar_set_provider)
  delete from calendar_targets where provider_id = p_id;
  delete from availability_exceptions where provider_id = p_id and source = 'google';
  if exists (select 1 from resource_reservations where provider_id = p_id) then
    update providers set active = false, profile_id = null where id = p_id;
    return 'deactivated';
  end if;
  begin
    delete from providers where id = p_id;
    return 'deleted';
  exception when foreign_key_violation then
    update providers set active = false, profile_id = null where id = p_id;
    return 'deactivated';
  end;
end;
$$;

-- The entries in Google of the only connected calendar were never deleted: without any calendar nothing was sent at all.
select pg_temp.patch('calendar_tick()', $x$if not exists (select 1 from calendar_targets) then return 'no-targets'; end if;$x$,
  $x$if not exists (select 1 from calendar_targets) and not exists (select 1 from calendar_events) then return 'no-targets'; end if;$x$);

-- =====================================================================
-- 2. The name of a deleted person: replaced only in the inboxes of the staff, never in a client's
select pg_temp.patch('profiles_before_delete()',
  $x$where user_id <> v_uid and position(btrim(old.full_name) in body) > 0;$x$,
  $x$where user_id <> v_uid and position(btrim(old.full_name) in body) > 0
        and exists (select 1 from profiles s where s.id = push_messages.user_id and s.role <> 'client');$x$);
select pg_temp.patch('erase_inquiry(uuid)',
  $x$and user_id is distinct from q.client_id;$x$,
  $x$and user_id is distinct from q.client_id
        and exists (select 1 from profiles s where s.id = push_messages.user_id and s.role <> 'client');$x$);

-- =====================================================================
-- 3. Signing up with a password: who is counted
-- Always the address, also for a signed-in caller: every fresh account gave 5 more attempts. request_source_key stays as it is,
-- because the rental forms count a signed-in client by the account on purpose.
create or replace function signup_source_key() returns text
language plpgsql stable set search_path = public as $$
declare
  h json;
  v_ip text;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then h := null;
  end;
  v_ip := btrim(split_part(coalesce(h->>'cf-connecting-ip', h->>'x-real-ip', h->>'x-forwarded-for', ''), ',', 1));
  if v_ip = '' then return request_source_key(); end if;
  begin
    -- one home or phone gets a whole IPv6 network, so its addresses count as one; IPv4 written as IPv6 (::ffff:…) is not such a network
    if family(v_ip::inet) = 6 and not v_ip::inet <<= '::ffff:0:0/96'::inet then
      v_ip := network(set_masklen(v_ip::inet, 64))::text;
    end if;
  exception when others then null; -- not an address: counted as it is written
  end;
  return 'ip:' || left(v_ip, 64);
end;
$$;
revoke all on function signup_source_key() from public, anon, authenticated;

-- The limits look one hour back; after a week nobody needs the sender. The inquiry itself stays. 'owner' is not a sender: it marks a
-- rental written down by the owner (admin_inquiries reads it).
create or replace function erase_old_senders() returns void
language sql security definer set search_path = public as $$
  delete from signup_attempts where created_at < now() - interval '7 days';
  update venue_inquiries set source_key = null where source_key <> 'owner' and created_at < now() - interval '7 days';
$$;
revoke all on function erase_old_senders() from public, anon, authenticated;

select pg_temp.patch('register_with_password(jsonb)', $x$v_source text := request_source_key();$x$, $x$v_source text := signup_source_key();$x$);
select pg_temp.patch('register_with_password(jsonb)',
  $x$  if v_source is not null and (select count(*) from signup_attempts$x$,
  $x$  -- one sign-up at a time (0089): calls sent together did not see each other's attempts
  perform pg_advisory_xact_lock(hashtext('zapiecek_signup'));
  perform erase_old_senders();
  if v_source is not null and (select count(*) from signup_attempts$x$);
select pg_temp.patch('register_with_password(jsonb)', $x$interval '1 hour') >= 5 then$x$, $x$interval '1 hour') >= 20 then$x$);
select pg_temp.patch('register_with_password(jsonb)', $x$interval '1 hour') >= 60 then$x$, $x$interval '1 hour') >= 300 then$x$);
-- the same every night (the job zapiecek-erase from 0064): most clients use Google, so weeks can pass without a sign-up by e-mail
select pg_temp.patch('erase_due_inquiries()', $x$  return n;$x$, $x$  perform erase_old_senders();
  return n;$x$);

-- =====================================================================
-- 4. Ways in left by a stranger
-- A linked Google/Facebook with another address is somebody else's. An identity with this address cannot be here: then the address was
-- proved earlier and the function has already returned. The new identity and 'email' stay.
select pg_temp.patch('drop_unproven_access()',
  $x$delete from auth.identities where user_id = new.user_id and provider = 'phone';$x$,
  $x$delete from auth.identities where user_id = new.user_id and id <> new.id and provider <> 'email';$x$);

-- "Nie pamiętam hasła" also gives the account back to its real owner, but the trigger above does not run then. Phones saved before the
-- change stop getting this person's notifications; the owner's phone is saved again right after the change (USER_UPDATED in the app)
-- or at the next start. The first password of a Google account changes nothing.
create or replace function drop_push_after_password() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from push_tokens where user_id = new.id;
  return null;
end;
$$;
revoke all on function drop_push_after_password() from public, anon, authenticated;
-- not in the queue: behind a long save of an account everybody signing in would wait
do $$ begin
  for i in 1..200 loop
    begin lock table auth.users in share row exclusive mode nowait; return; exception when lock_not_available then perform pg_sleep(0.05); end;
  end loop;
  raise exception 'Baza jest zajęta. Spróbuj wgrać tę część jeszcze raz.';
end $$;
drop trigger if exists on_auth_password_changed on auth.users;
create trigger on_auth_password_changed after update of encrypted_password on auth.users
  for each row when (coalesce(old.encrypted_password, '') <> '' and new.encrypted_password is distinct from old.encrypted_password)
  execute function drop_push_after_password();

select pg_temp.patch('admin_link_therapist_account(uuid, text)', $x$żeby najpierw zalogował się przez WhatsApp.$x$,
  $x$żeby raz wszedł do aplikacji przez „Kontynuuj z Google”, i wpisz e-mail tego konta.$x$);

-- =====================================================================
-- 5. Names and the forum
create or replace function has_web_address(p_text text) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(lower(normalize(p_text, NFKC)) ~
    '(https?:|\mwww|[a-z0-9]@[a-z0-9]|\.(pl|com|eu|net|org|info|biz|io|me|app|shop|online|site|store|xyz|ly)([^a-z0-9]|$))', false);
$$;
revoke all on function has_web_address(text) from public, anon, authenticated;

-- null = the name is fine, otherwise a message for the client. "Zapiecek" is recognised without Polish marks and invisible characters, with
-- Cyrillic and Greek letters that look the same, inside a longer word, and spelled with spaces, dots or hyphens (they count as spaces).
-- With spaces it must start a word and be spelled to the end: "Eliza Piechota", "Róża-Piecuch" and "Z. A. Piechota" are ordinary names,
-- although they have "za piec" inside. Without any marks the whole word must be there ("SaunaZa-piecek").
create or replace function name_problem(p_name text) returns text
language sql immutable set search_path = public as $$
  select case
    when has_web_address(p_name) then 'W imieniu nie może być adresu strony ani e-maila. Wpisz samo imię i nazwisko.'
    when (select regexp_replace(regexp_replace(x.t, '[-.\u2010-\u2015]', ' ', 'g'), '[^a-z0-9\s]', '', 'g') ~ '(zapiec|\mz\s*a\s*p\s*i\s*e\s*c\s*e\s*k)'
              or regexp_replace(x.t, '[^a-z0-9\s]', '', 'g') ~ 'zapiecek'
            from (select lower(translate(normalize(p_name, NFKD),
              U&'\0417\0437\0410\0430\0420\0440\0406\0456\0415\0435\0421\0441\0396\0391\03B1\03A1\03C1\0399\03B9\0395\03B5',
              'zzaappiieecczaappiiee')) as t) x)
      then 'Nazwa „Zapiecek” jest zarezerwowana dla nas. Wpisz swoje imię, a nazwisko możesz skrócić do pierwszej litery.' end;
$$;
revoke all on function name_problem(text) from public, anon, authenticated;

select pg_temp.patch('set_my_name(text)', $x$  update profiles set full_name = v$x$,
  $x$  if name_problem(v) is not null and not is_owner() then raise exception '%', name_problem(v); end if;
  update profiles set full_name = v$x$);
select pg_temp.patch('register_with_password(jsonb)', $x$then raise exception 'Wpisz imię i nazwisko.'; end if;$x$,
  $x$then raise exception 'Wpisz imię i nazwisko.'; end if;
  if name_problem(v_name) is not null then raise exception '%', name_problem(v_name); end if;$x$);

-- A name that is already saved or came from Google: the sign-in works, the forum shows "Gość". The owner may be called "Sauna Zapiecek".
create or replace function forum_nick(p_user uuid, p_staff boolean) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p_staff then 'Sauna Zapiecek'
    when p_user is null then 'Konto usunięte'
    else coalesce(
      (select display_name from providers where profile_id = p_user and active limit 1),
      (select case when role <> 'admin' and name_problem(full_name) is not null then 'Gość'
              else nullif(split_part(btrim(full_name), ' ', 1), '')
                   || coalesce(' ' || upper(left(nullif(split_part(btrim(full_name), ' ', 2), ''), 1)) || '.', '') end
       from profiles where id = p_user),
      'Gość Zapiecka')
  end;
$$;

-- The message on other people's phones: the signature and the text only when Zapiecek or a therapist writes. The title comes from a
-- client too: short, and left out when it carries a web address (checked after cutting, because "tanio.plan" can be cut to "tanio.pl").
select pg_temp.patch('forum_reply(uuid, text, boolean)', $x$  v_nick text;$x$, $x$  v_nick text;
  v_title text;
  v_text text;$x$);
select pg_temp.patch('forum_reply(uuid, text, boolean)', $x$  v_nick := forum_nick(w.v_user, w.v_staff);$x$,
  $x$  v_nick := forum_nick(w.v_user, w.v_staff);
  v_title := btrim(left(t.title, 40)) || case when length(t.title) > 40 then '…' else '' end;
  if not t.as_staff and has_web_address(v_title) then v_title := null; end if;
  if forum_badge(w.v_user, w.v_staff) is not null then
    v_text := v_nick || coalesce(' w „' || v_title || '”', ' na forum') || ': ' || left(regexp_replace(v_body, '\s+', ' ', 'g'), 80);
  else
    v_text := 'Ktoś odpowiedział w temacie' || coalesce(' „' || v_title || '”', ', w którym piszesz') || '.';
  end if;$x$);
select pg_temp.patch('forum_reply(uuid, text, boolean)',
  $x$v_nick || ' w „' || left(t.title, 40) || '”: ' || left(regexp_replace(v_body, '\s+', ' ', 'g'), 80),$x$, $x$v_text,$x$);

-- =====================================================================
-- 6. Rental price list: the key of a new item
select pg_temp.patch('admin_save_rental_settings(jsonb)',
  $x$      v_key := coalesce(nullif(btrim(e->>'key'), ''), 'p' || (cardinality(v_keys) + 1));$x$,
  $x$      v_key := nullif(btrim(e->>'key'), '');
      -- a new item (0089): random, so it is neither the key of another item nor of a removed one that an old rental still points to
      if v_key is null then
        loop
          v_key := 'p' || left(replace(gen_random_uuid()::text, '-', ''), 8);
          exit when v_key <> all(v_keys)
            and not exists (select 1 from jsonb_array_elements((p->'packages') || coalesce(cur->'packages', '[]'::jsonb)) o where o->>'key' = v_key);
        end loop;
      end if;$x$);
