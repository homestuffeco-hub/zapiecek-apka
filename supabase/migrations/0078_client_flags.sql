-- 0078_client_flags.sql - "edycja na maxa", batch 9 (22.12.2026): W9, clients for the owner. Rule of the builder: the owner sets
-- everything himself, every number is a field, every automatic action has a switch.
--   * client_flags - one row per client account: the owner's private note, labels (e.g. VIP), a block on booking in the app and the
--     moment from which no-shows count. RLS without policies and no table grants: a client may read their own profile and bookings
--     through the API, so these data live in a separate table reached only through functions. A deleted account takes the row along.
--   * settings->'clients' - noShowLimit (null = never block automatically) and blockedMessage (the text a blocked client sees).
--     locations is publicly readable, so nothing private about a person may be stored there.
--   * admin_mark_no_show - marks a visit that has started and is not settled as 'no_show' (or takes the mark back). The status is
--     NOT a cancellation: a pass entry, voucher or dukaty used for the visit are not returned (those triggers fire on 'cancelled'
--     only). To return them the owner takes the mark back and then cancels the booking: everything used for it comes back by itself
--     (cancel_booking refuses a booking still marked no_show). The database also accepts admin_undo_pass_use and
--     admin_undo_voucher_redemption for a no_show booking, but the pass screen hides that button for entries tied to a booking.
--     Visits of guests without an account (client_id null) can be marked, but there is nobody to count or block.
--   * the block is checked in the five functions a client books with: book_appointment, book_sauna_evening, book_session,
--     book_promotion, join_waitlist. What the owner or a therapist enters by hand is not affected (client_id is null there).
--     Enquiries (private sauna, whole venue), vouchers and passes stay open.
--   * admin_clients / admin_export_clients - the client list with search, filters and labels; app_me tells the app about the block.
-- Older apps keep working: they show the message of the refused booking as any other error.

-- =====================================================================
-- Private data about a client
create table if not exists client_flags (
  client_id uuid primary key references profiles(id) on delete cascade,
  location_id uuid not null references locations(id),
  note text not null default '' check (length(note) <= 2000),
  labels text[] not null default '{}',
  blocked boolean not null default false,
  block_reason text not null default '' check (length(block_reason) <= 200),
  blocked_at timestamptz,
  blocked_auto boolean not null default false,
  no_show_reset_at timestamptz,
  updated_at timestamptz not null default now()
);
comment on table client_flags is 'Owner''s private data about a client (0078): note, labels, booking block, start of no-show counting. Never shown to the client. Access only through functions.';
comment on column client_flags.block_reason is 'Private reason of the owner; the client sees only settings->clients->blockedMessage';
comment on column client_flags.blocked_auto is 'true = blocked by the no-show limit, false = by the owner';
comment on column client_flags.no_show_reset_at is 'No-shows of visits before this moment do not count';
alter table client_flags enable row level security;
revoke all on client_flags from public, anon, authenticated;
create index if not exists client_flags_location_idx on client_flags (location_id);

-- =====================================================================
-- Settings
create or replace function client_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('noShowLimit', null,
                            'blockedMessage', 'Nie możemy teraz przyjąć Twojej rezerwacji online. Zadzwoń do nas, chętnie pomożemy.')
    || coalesce((select settings->'clients' from locations where id = current_location()), '{}'::jsonb);
$$;
revoke all on function client_settings() from public, anon, authenticated;

-- Owner. Keys (missing = no change): noShowLimit (null / empty = never automatically, else 1-20), blockedMessage (empty = the default).
create or replace function admin_save_client_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
  k text;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('noShowLimit', 'blockedMessage') then raise exception 'Nieznane pole: %.', k; end if;
  end loop;
  select coalesce(settings->'clients', '{}'::jsonb) into v from locations where id = current_location() for update;
  if p ? 'noShowLimit' then
    v := v || jsonb_build_object('noShowLimit', case when nullif(btrim(p->>'noShowLimit'), '') is null then null
                                                     else massage_number(p, 'noShowLimit', 1, 20, 'Liczba nieobecności') end);
  end if;
  if p ? 'blockedMessage' then v := config_text(v, 'blockedMessage', p->'blockedMessage', 300, 'Komunikat dla klienta'); end if;
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{clients}', v) where id = current_location();
  return client_settings();
end;
$$;
revoke all on function admin_save_client_settings(jsonb) from public, anon;
grant execute on function admin_save_client_settings(jsonb) to authenticated;

-- =====================================================================
-- The block
-- An owner's account is never blocked, also when it was flagged before it became the owner's.
create or replace function client_is_blocked(p_client uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from client_flags f join profiles pr on pr.id = f.client_id
                 where f.client_id = p_client and f.blocked and pr.role <> 'admin');
$$;
revoke all on function client_is_blocked(uuid) from public, anon, authenticated;

-- Called at the start of every booking made by a client. No errcode 42501: the app replaces such messages with its own text.
create or replace function client_blocked_check() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if client_is_blocked(auth.uid()) then raise exception '%', client_settings()->>'blockedMessage'; end if;
end;
$$;
revoke all on function client_blocked_check() from public, anon, authenticated;

-- One line added to the latest definitions (0077, 0017, 0057 + 0061, 0007), right after the sign-in check.
-- The text must occur exactly once, otherwise the migration stops. create or replace keeps the grants.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception 'patch %: text not found exactly once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $f$;
select pg_temp.patch(f::regprocedure, $x$if auth.uid() is null then raise exception 'Zaloguj się'; end if;$x$,
                     $x$if auth.uid() is null then raise exception 'Zaloguj się'; end if; perform client_blocked_check();$x$)
  from unnest(array[
    'book_appointment(uuid, uuid, uuid, timestamptz, uuid[], text, uuid, uuid)',
    'book_sauna_evening(date, int, text, uuid)',
    'book_session(uuid, int, text, uuid)',
    'book_promotion(uuid, uuid, uuid, timestamptz, date, text, uuid, int, numeric)',
    'join_waitlist(uuid, int)']) f;
do $$
begin
  if (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%perform client_blocked_check();%'
        and proname in ('book_appointment', 'book_sauna_evening', 'book_session', 'book_promotion', 'join_waitlist')) <> 5 then
    raise exception '0078: the block check is missing in a booking function';
  end if;
end $$;

-- =====================================================================
-- No-shows
-- Visits the client missed, counted from the last reset (unblocking).
create or replace function client_no_show_count(p_client uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from bookings b
  where b.client_id = p_client and b.status = 'no_show'
    and booking_start(b.id) > coalesce((select f.no_show_reset_at from client_flags f where f.client_id = p_client), '-infinity'::timestamptz);
$$;
revoke all on function client_no_show_count(uuid) from public, anon, authenticated;

-- p_on = true: the client did not come; false: the mark was a mistake (the block, if any, stays - the owner decides).
-- Returns {status, blocked, noShows}. Reaching noShowLimit blocks the client; accounts of the owner and therapists are not blocked
-- automatically (they are not on the client list, so nobody would notice).
-- Seats: a no-show frees the seats of an evening / event that is still running (and may invite people from the waitlist). Taking the
-- mark back does not check the limit on purpose: the guest did come, so the list shows the truth even if somebody took the seats.
create or replace function admin_mark_no_show(p_booking uuid, p_on boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  v_limit int := (client_settings()->>'noShowLimit')::int;
  v_count int := 0;
begin
  perform assert_owner();
  select * into b from bookings where id = p_booking and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiej rezerwacji.'; end if;
  if coalesce(p_on, true) then
    if b.status not in ('pending', 'confirmed') then raise exception 'Tę rezerwację można oznaczyć tylko, gdy jest aktywna.'; end if;
    if coalesce(booking_start(b.id) > now(), true) then raise exception 'Nieobecność można zaznaczyć dopiero po godzinie wizyty.'; end if;
    if b.settled_at is not null then raise exception 'Ta wizyta jest już rozliczona.'; end if;
    -- two marks for the same client at once wait for each other, so the limit is counted correctly
    perform 1 from profiles where id = b.client_id for no key update;
    update bookings set status = 'no_show' where id = b.id returning * into b;
  else
    if b.status <> 'no_show' then raise exception 'Ta rezerwacja nie jest oznaczona jako nieobecność.'; end if;
    update bookings set status = 'confirmed' where id = b.id returning * into b;
  end if;
  if b.client_id is not null then
    v_count := client_no_show_count(b.client_id);
    if b.status = 'no_show' and v_limit is not null and v_count >= v_limit
       and exists (select 1 from profiles pr where pr.id = b.client_id and pr.role <> 'admin')
       and not exists (select 1 from providers t where t.profile_id = b.client_id) then
      insert into client_flags as f (client_id, location_id, blocked, blocked_auto, blocked_at)
        values (b.client_id, b.location_id, true, true, now())
        on conflict (client_id) do update set blocked = true, blocked_auto = true, blocked_at = now(), block_reason = '', updated_at = now()
          where not f.blocked; -- a block set by the owner stays the owner's; a reason left from an earlier block does not fit this one
    end if;
  end if;
  return jsonb_build_object('status', b.status, 'blocked', client_is_blocked(b.client_id), 'noShows', v_count);
end;
$$;
revoke all on function admin_mark_no_show(uuid, boolean) from public, anon;
grant execute on function admin_mark_no_show(uuid, boolean) to authenticated;

-- =====================================================================
-- The client card
-- Labels: trimmed, every run of whitespace (also tabs, new lines) made one space, as addLabel in the app; 2-30 characters each, duplicates dropped regardless of letter case (the first spelling stays), up to 15.
create or replace function client_labels(p jsonb) returns text[]
language plpgsql immutable set search_path = public as $$
declare
  v_out text[] := '{}';
  e jsonb;
  v_txt text;
begin
  if p is null or jsonb_typeof(p) = 'null' then return v_out; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'Etykiety mają zły format.'; end if;
  for e in select * from jsonb_array_elements(p) loop
    if jsonb_typeof(e) <> 'string' then raise exception 'Etykiety mają zły format.'; end if;
    v_txt := btrim(regexp_replace(e #>> '{}', '\s+', ' ', 'g'));
    if length(v_txt) not between 2 and 30 then raise exception 'Etykieta: od 2 do 30 znaków.'; end if;
    if not exists (select 1 from unnest(v_out) s where lower(s) = lower(v_txt)) then v_out := v_out || v_txt; end if;
  end loop;
  if cardinality(v_out) > 15 then raise exception 'Najwyżej 15 etykiet.'; end if;
  return v_out;
end;
$$;
revoke all on function client_labels(jsonb) from public, anon, authenticated;

-- {clientId, note, labels, blocked, blockReason, blockedAt, blockedAuto, noShows, noShowResetAt, bookings (last 30, any status), settings}
-- price = the whole booking (all people and add-ons), null = not set.
create or replace function admin_client_flags(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  f client_flags;
begin
  perform assert_owner();
  if not exists (select 1 from profiles where id = p_client) then raise exception 'Nie ma takiego klienta.'; end if;
  select * into f from client_flags where client_id = p_client;
  return jsonb_build_object(
    'clientId', p_client,
    'note', coalesce(f.note, ''),
    'labels', to_jsonb(coalesce(f.labels, '{}'::text[])),
    'blocked', coalesce(f.blocked, false),
    'blockReason', coalesce(f.block_reason, ''),
    'blockedAt', f.blocked_at,
    'blockedAuto', coalesce(f.blocked_auto, false),
    'noShows', client_no_show_count(p_client),
    'noShowResetAt', f.no_show_reset_at,
    'bookings', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'kind', booking_kind(x.id), 'title', booking_title(x.id), 'start', x.start,
                                          'status', x.status, 'settled', x.settled_at is not null, 'price', booking_price(x.id))
                       order by x.start desc nulls last, x.created_at desc)
      from (select b.id, b.status, b.settled_at, b.created_at, booking_start(b.id) as start
            from bookings b where b.client_id = p_client
            order by 5 desc nulls last, b.created_at desc limit 30) x), '[]'::jsonb),
    'settings', client_settings());
end;
$$;
revoke all on function admin_client_flags(uuid) from public, anon;
grant execute on function admin_client_flags(uuid) to authenticated;

-- p = {clientId, note?, labels?, blocked?, blockReason?}; a missing key = no change. blocked = false always restarts the no-show count,
-- so the app must send this key only when the owner changes the block.
create or replace function admin_save_client_flags(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_client uuid := try_uuid(p->>'clientId');
  v_note text := btrim(coalesce(p->>'note', ''));
  v_reason text := btrim(coalesce(p->>'blockReason', ''));
  v_labels text[];
  v_on boolean;
  k text;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('clientId', 'note', 'labels', 'blocked', 'blockReason') then raise exception 'Nieznane pole: %.', k; end if;
  end loop;
  if not exists (select 1 from profiles where id = v_client and role <> 'admin') then raise exception 'Nie ma takiego klienta.'; end if;
  if length(v_note) > 2000 then raise exception 'Notatka może mieć najwyżej 2000 znaków.'; end if;
  if length(v_reason) > 200 then raise exception 'Powód blokady może mieć najwyżej 200 znaków.'; end if;
  if p ? 'labels' then v_labels := client_labels(p->'labels'); end if;
  if p ? 'blocked' then v_on := (massage_flag(p, 'blocked', 'Blokada')->>'blocked')::boolean; end if;

  insert into client_flags (client_id, location_id) values (v_client, current_location()) on conflict (client_id) do nothing;
  update client_flags f set
      note = case when p ? 'note' then v_note else f.note end,
      labels = case when p ? 'labels' then v_labels else f.labels end,
      block_reason = case when p ? 'blockReason' then v_reason else f.block_reason end,
      blocked = coalesce(v_on, f.blocked),
      blocked_auto = case when v_on is null then f.blocked_auto else false end,
      blocked_at = case when v_on is null then f.blocked_at when v_on then now() end,
      no_show_reset_at = case when v_on = false then now() else f.no_show_reset_at end,
      updated_at = now()
    where f.client_id = v_client;
  return admin_client_flags(v_client);
end;
$$;
revoke all on function admin_save_client_flags(jsonb) from public, anon;
grant execute on function admin_save_client_flags(jsonb) to authenticated;

-- =====================================================================
-- The client list
-- Rows shared by the list and the export. p = {q?, filter?}. Everyone with an account except owners and accounts linked to a therapist.
-- visits = bookings that took place: neither cancelled nor a no-show, and either settled or confirmed / completed with the end in the past
-- (massages, evenings and events alike). last_visit = the start of the latest of them, next_visit = the nearest active booking ahead.
create or replace function client_rows(p jsonb)
returns table (id uuid, name text, phone text, email text, created_at timestamptz, visits int, last_visit timestamptz, next_visit timestamptz,
               no_shows int, labels text[], blocked boolean, note text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_q text := nullif(btrim(coalesce(p->>'q', '')), '');
  v_filter text := coalesce(nullif(btrim(p->>'filter'), ''), 'all');
  v_label text;
  v_like text;
  v_digits text;
  k text;
begin
  if jsonb_typeof(p) not in ('object', 'null') then raise exception 'Nieprawidłowe dane.'; end if;
  if jsonb_typeof(p) = 'object' then
    for k in select jsonb_object_keys(p) loop
      if k not in ('q', 'filter') then raise exception 'Nieznane pole: %.', k; end if;
    end loop;
  end if;
  if v_filter = 'vip' then v_label := 'vip';
  elsif v_filter like 'label:%' then v_label := lower(btrim(substr(v_filter, 7)));
  elsif v_filter not in ('all', 'blocked', 'noshow', 'new', 'inactive') then raise exception 'Nieznany filtr.';
  end if;
  if v_label = '' then raise exception 'Nieznany filtr.'; end if;
  -- the typed text is searched literally: %, _ and \ are not wildcards
  v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  -- a phone number is compared by its digits, with or without spaces and the +48 prefix
  if v_q ~ '^[0-9 +()-]+$' then
    v_digits := regexp_replace(regexp_replace(v_q, '[^0-9]', '', 'g'), '^48(?=[0-9]{9}$)', '');
    if length(v_digits) < 3 then v_digits := null; end if;
  end if;
  return query
    with visit as (
      select b.client_id, b.status, b.settled_at, coalesce(r.v_start, s.starts_at) as v_start, coalesce(r.v_end, s.ends_at) as v_end
      from bookings b
      -- the same start and end as booking_start / booking_end, for all bookings at once
      left join (select rr.booking_id, min(lower(rr.during)) as v_start, max(upper(rr.during)) as v_end
                 from resource_reservations rr where rr.provider_id is not null group by rr.booking_id) r on r.booking_id = b.id
      left join (select distinct on (bi.booking_id) bi.booking_id, se.starts_at, se.ends_at
                 from booking_items bi join sessions se on se.id = bi.session_id
                 where bi.service_id is not null order by bi.booking_id, bi.id) s on s.booking_id = b.id
      where b.client_id is not null and b.status <> 'cancelled'
    ), stat as (
      select x.client_id,
             (count(*) filter (where x.took_place))::int as visits,
             max(x.v_start) filter (where x.took_place and x.v_start <= now()) as last_visit,
             min(x.v_start) filter (where x.status in ('pending', 'confirmed') and x.v_start > now()) as next_visit,
             (count(*) filter (where x.status = 'no_show' and x.v_start > coalesce(f.no_show_reset_at, '-infinity'::timestamptz)))::int as no_shows
      from (select v.*, v.status <> 'no_show' and (v.settled_at is not null
                     or (v.status in ('confirmed', 'completed') and coalesce(v.v_end < now(), false))) as took_place from visit v) x
      left join client_flags f on f.client_id = x.client_id
      group by x.client_id
    ), everyone as (
      select pr.id, coalesce(nullif(btrim(pr.full_name), ''), pr.email, pr.phone, 'Klient') as name, pr.phone, pr.email, pr.created_at,
             coalesce(st.visits, 0) as visits, st.last_visit, st.next_visit, coalesce(st.no_shows, 0) as no_shows,
             coalesce(f.labels, '{}'::text[]) as labels, coalesce(f.blocked, false) as blocked, coalesce(f.note, '') as note
      from profiles pr
      left join stat st on st.client_id = pr.id
      left join client_flags f on f.client_id = pr.id
      where pr.role <> 'admin' and not exists (select 1 from providers t where t.profile_id = pr.id)
    )
    select e.id, e.name, e.phone, e.email, e.created_at, e.visits, e.last_visit, e.next_visit, e.no_shows, e.labels, e.blocked, e.note
    from everyone e
    where (v_q is null or e.name ilike v_like or e.email ilike v_like or e.phone ilike v_like
           or regexp_replace(e.phone, '[^0-9]', '', 'g') like '%' || v_digits || '%')
      and (v_label is null or exists (select 1 from unnest(e.labels) l where lower(l) = v_label))
      and case v_filter
            when 'blocked' then e.blocked
            when 'noshow' then e.no_shows > 0
            when 'new' then e.created_at > now() - interval '30 days'
            when 'inactive' then coalesce(e.last_visit < now() - interval '90 days', true) -- no visit in 90 days, also none at all
            else true end;
end;
$$;
revoke all on function client_rows(jsonb) from public, anon, authenticated;

-- p = {q? (name, phone, e-mail), filter?: all | vip | blocked | noshow | label:<name> | new | inactive}. Up to 500 rows by name,
-- total = all matching clients, labels = every label in use (regardless of the search).
create or replace function admin_clients(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_list jsonb;
  v_total int;
begin
  perform assert_owner();
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'name', x.name, 'phone', x.phone, 'email', x.email, 'createdAt', x.created_at, 'visits', x.visits,
           'lastVisit', x.last_visit, 'nextVisit', x.next_visit, 'noShows', x.no_shows, 'labels', to_jsonb(x.labels),
           'blocked', x.blocked, 'notePreview', left(x.note, 80)) order by x.rn) filter (where x.rn <= 500), '[]'::jsonb), count(*)
    into v_list, v_total
  from (select r.*, row_number() over (order by lower(r.name), r.id) as rn from client_rows(coalesce(p, '{}'::jsonb)) r) x;
  return jsonb_build_object(
    'clients', v_list,
    'total', v_total,
    'labels', coalesce((
      select jsonb_agg(jsonb_build_object('label', y.label, 'count', y.n) order by lower(y.label))
      from (select min(l) as label, count(*) as n
            from client_flags f join profiles pr on pr.id = f.client_id cross join lateral unnest(f.labels) l
            where pr.role <> 'admin' and not exists (select 1 from providers t where t.profile_id = pr.id)
            group by lower(l)) y), '[]'::jsonb),
    'settings', client_settings());
end;
$$;
revoke all on function admin_clients(jsonb) from public, anon;
grant execute on function admin_clients(jsonb) to authenticated;

-- The same search and filters, all rows, with the whole note and the push marketing consent (latest entry, none = granted, as in 0012).
create or replace function admin_export_clients(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return jsonb_build_object('rows', coalesce((
    select jsonb_agg(jsonb_build_object(
             'name', r.name, 'phone', r.phone, 'email', r.email, 'createdAt', r.created_at, 'visits', r.visits, 'lastVisit', r.last_visit,
             'noShows', r.no_shows, 'labels', to_jsonb(r.labels), 'blocked', r.blocked,
             'marketing', coalesce((select c.granted from consents c where c.user_id = r.id and c.kind = 'marketing_push'
                                    order by c.created_at desc, c.id desc limit 1), true),
             'note', r.note) order by lower(r.name), r.id)
    from client_rows(coalesce(p, '{}'::jsonb)) r), '[]'::jsonb));
end;
$$;
revoke all on function admin_export_clients(jsonb) from public, anon;
grant execute on function admin_export_clients(jsonb) to authenticated;

-- =====================================================================
-- Me (version from 0030 + blocked, blockedMessage: null unless blocked)
create or replace function app_me() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else (
    select jsonb_build_object('id', pr.id, 'email', pr.email, 'phone', pr.phone, 'fullName', pr.full_name, 'role', pr.role,
                              'therapistId', (select id from providers where profile_id = pr.id),
                              'createdAt', pr.created_at,
                              'methods', coalesce((select jsonb_agg(distinct i.provider) from auth.identities i where i.user_id = pr.id), '[]'::jsonb),
                              'blocked', client_is_blocked(pr.id),
                              'blockedMessage', case when client_is_blocked(pr.id) then client_settings()->>'blockedMessage' end)
    from profiles pr where pr.id = auth.uid()) end;
$$;
revoke execute on function app_me() from public, anon;
grant execute on function app_me() to authenticated;
