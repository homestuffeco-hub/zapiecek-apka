-- 0064_privacy_fixes.sql — fixes after the full audit of 18.12.2026 (docs/AUDYT-BEZPIECZENSTWA-2026-12-18.md: Z3, Z7, Z8, Z9) and a backup that can be restored completely.

-- ===== Z7: deleting an account also removes contact data from rental requests =====
alter table venue_inquiries add column if not exists erase_after timestamptz;
comment on column venue_inquiries.erase_after is 'Account deleted: contact data of this confirmed rental is erased after this time (0064)';

create or replace function public.erase_inquiry(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  q venue_inquiries;
begin
  select * into q from venue_inquiries where id = p_id for update;
  if not found then return; end if;
  -- rental_booking_sync copies name, phone and e-mail to the booking
  update bookings set booked_for_name = 'Konto usunięte', notes = null, contact_phone = null where id = q.booking_id;
  if btrim(q.contact_name) ~ '\S{2,}\s+\S' then
    update push_messages set body = replace(body, btrim(q.contact_name), 'Konto usunięte')
      where position(btrim(q.contact_name) in body) > 0 and user_id is distinct from q.client_id;
  end if;
  update venue_inquiries set contact_name = 'Konto usunięte', company = null, phone = null, email = null, message = null, owner_note = null,
         source_key = null, erase_after = null, status = case when status in ('new', 'offer_sent') then 'cancelled' else status end, updated_at = now()
    where id = p_id;
end $$;

create or replace function public.erase_due_inquiries() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r record;
  n int := 0;
begin
  for r in select id from venue_inquiries where erase_after <= now() loop
    perform erase_inquiry(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.erase_inquiry(uuid) from public, anon, authenticated;
revoke all on function public.erase_due_inquiries() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.profiles_before_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := old.id;
begin
  with future as (
    select b.id from bookings b
    where b.client_id = v_uid and b.status in ('pending', 'confirmed')
      and (exists (select 1 from resource_reservations rr where rr.booking_id = b.id and upper(rr.during) > now())
        or exists (select 1 from booking_items bi join sessions s on s.id = bi.session_id
                   where bi.booking_id = b.id and s.starts_at > now()))
  ), cancelled as (
    update bookings set status = 'cancelled', cancelled_at = now() where id in (select id from future) returning id
  )
  update resource_reservations set active = false where booking_id in (select id from cancelled);
  update bookings set client_id = null, booked_for_name = null, notes = null where client_id = v_uid;
  update vouchers set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Konto usunięte', updated_at = now(),
                      recipient_name = null, from_name = null, message = null
    where buyer_id = v_uid and status = 'pending';
  update vouchers set buyer_id = null where buyer_id = v_uid;
  update vouchers set holder_id = null where holder_id = v_uid;
  update passes set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Konto usunięte', updated_at = now()
    where client_id = v_uid and status = 'pending';
  update passes set client_id = null, holder_name = null, holder_phone = null where client_id = v_uid;
  update tasks set owner_id = null where owner_id = v_uid;
  update profiles set referred_by = null where referred_by = v_uid;
  -- rentals (0064): contact data goes now; a confirmed future rental keeps it until the day after, so the owner knows who is coming
  update venue_inquiries set erase_after = upper(wanted) + interval '1 day'
    where client_id = v_uid and status = 'accepted' and upper(wanted) > now();
  perform erase_inquiry(q.id) from venue_inquiries q where q.client_id = v_uid and q.erase_after is null;
  -- the name in messages kept by the owner and therapists
  if btrim(coalesce(old.full_name, '')) ~ '\S{2,}\s+\S' then -- name and surname: a first name alone could be part of another word
    update push_messages set body = replace(body, btrim(old.full_name), 'Konto usunięte')
      where user_id <> v_uid and position(btrim(old.full_name) in body) > 0;
  end if;
  return old;
end;
$function$;

CREATE OR REPLACE FUNCTION public.delete_my_account()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Zaloguj się'; end if;
  if exists (select 1 from profiles where id = v_uid and role = 'admin')
     and not exists (select 1 from profiles where role = 'admin' and id <> v_uid) then
    raise exception 'Jesteś jedynym właścicielem — tego konta nie można usunąć z aplikacji.';
  end if;

  -- przyszłe wizyty: odwołaj i zwolnij terminy
  with future as (
    select b.id from bookings b
    where b.client_id = v_uid and b.status in ('pending', 'confirmed')
      and (exists (select 1 from resource_reservations rr where rr.booking_id = b.id and upper(rr.during) > now())
        or exists (select 1 from booking_items bi join sessions s on s.id = bi.session_id
                   where bi.booking_id = b.id and s.starts_at > now()))
  ), cancelled as (
    update bookings set status = 'cancelled', cancelled_at = now() where id in (select id from future) returning id
  )
  update resource_reservations set active = false where booking_id in (select id from cancelled);

  -- historia zostaje, ale bez powiązania z osobą
  update bookings set client_id = null, booked_for_name = null, notes = null where client_id = v_uid;
  update vouchers set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Konto usunięte', updated_at = now(),
                      recipient_name = null, from_name = null, message = null
    where buyer_id = v_uid and status = 'pending';
  update vouchers set buyer_id = null where buyer_id = v_uid;
  update vouchers set holder_id = null where holder_id = v_uid;
  update vouchers set created_by = null where created_by = v_uid;
  update voucher_redemptions set created_by = null where created_by = v_uid;
  update passes set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Konto usunięte', updated_at = now()
    where client_id = v_uid and status = 'pending';
  update passes set client_id = null, holder_name = null, holder_phone = null where client_id = v_uid;
  update passes set created_by = null where created_by = v_uid;
  update pass_uses set created_by = null where created_by = v_uid;
  update tasks set owner_id = null where owner_id = v_uid;
  update profiles set referred_by = null where referred_by = v_uid;
  update providers set profile_id = null where profile_id = v_uid;

  delete from auth.users where id = v_uid;
end;
$function$;

-- before the nightly backup (02:23 UTC), so the copy no longer contains this data
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('zapiecek-erase') where exists (select 1 from cron.job where jobname = 'zapiecek-erase');
    perform cron.schedule('zapiecek-erase', '13 2 * * *', 'select public.erase_due_inquiries()');
  end if;
end $$;

-- ===== Z3: hidden number of free seats is hidden in the API too =====
CREATE OR REPLACE FUNCTION public.app_events(p_all boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_all boolean := coalesce(p_all, false) and is_owner();
begin
  return jsonb_build_object(
    'types', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.sort, t.name)
      from services t
      where t.location_id = current_location() and t.category = 'wydarzenie' and t.active and t.archived_at is null), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'typeId', q.service_id, 'type', q.type_name, 'title', q.title, 'description', q.description,
        'start', q.starts_at, 'end', q.ends_at, 'capacity', case when q.masked then 100 else q.capacity end, 'taken', case when q.masked then 100 - m.seats else q.taken end,
        'left', case when q.masked then m.seats else greatest(q.capacity - q.taken, 0) end, 'price', q.price, 'cancelled', q.cancelled,
        'mine', q.mine, 'waiting', q.waiting, 'meWaiting', q.me_waiting, 'photos', to_jsonb(q.photos), 'hideSeats', q.hide_seats,
        'withRental', case when v_all then q.with_rental and q.rented end, -- tylko dla właściciela (0056)
        'status', case
          when q.cancelled then 'cancelled'
          when now() >= q.ends_at then 'past'
          when q.private then 'private'
          when now() >= q.starts_at then 'started'
          when q.taken >= q.capacity then 'full'
          else 'open' end
      ) order by q.starts_at)
      from (
        select e.id, e.service_id, t.name as type_name, coalesce(e.title, t.name) as title,
               coalesce(e.description, '') as description, e.starts_at, e.ends_at, e.capacity,
               session_taken(e.id) as taken, coalesce(e.price, t.price) as price, e.cancelled, e.photos, e.hide_seats, e.hide_seats and not is_owner() as masked,
               e.is_private or (not e.with_rental and zone_rented(e.resource_id, e.starts_at, e.ends_at)) as private,
               e.with_rental, zone_rented(e.resource_id, e.starts_at, e.ends_at) as rented,
               coalesce((select sum(bi.seats) from booking_items bi join bookings b on b.id = bi.booking_id
                         where bi.session_id = e.id and b.client_id = auth.uid() and b.status in ('pending', 'confirmed')), 0)::int as mine,
               (select count(*) from waitlist wl where wl.session_id = e.id)::int as waiting,
               exists (select 1 from waitlist wl where wl.session_id = e.id and wl.client_id = auth.uid()) as me_waiting
        from sessions e join services t on t.id = e.service_id
        where e.kind = 'event' and t.location_id = current_location()
          and case when v_all then e.ends_at > now() - interval '30 days'
                   else not e.cancelled and e.ends_at > now() end
      ) q
      -- hidden seats (0064): 20 = there are places, 5 = last places, 0 = none; the app turns it into words
      cross join lateral (select case when q.capacity - q.taken <= 0 then 0
                                      when q.capacity - q.taken <= least(5, ceil(q.capacity * 0.2)) then 5 else 20 end as seats) m), '[]'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.session_book(p_session uuid, p_seats integer, p_client uuid, p_for_name text, p_note text, p_source text, p_by_owner boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  s sessions;
  v_evening boolean;
  v_left int;
  v_mine int;
  v_price numeric(10,2);
  b_id uuid;
begin
  -- blokada wiersza: równoległe rezerwacje ustawiają się w kolejce → brak nadsprzedaży
  select * into s from sessions where id = p_session for update;
  if not found then raise exception 'Nie ma takiego terminu.'; end if;
  -- kolejka z wynajmem całego obiektu (venue_block): najpierw on, potem sprawdzamy wynajem
  perform 1 from resources where id = s.resource_id for share;
  v_evening := s.kind = 'sauna_evening';
  if s.cancelled then
    raise exception '%', case when v_evening then 'Tego dnia sauna jest nieczynna.' else 'To wydarzenie zostało odwołane.' end;
  end if;
  if s.is_private or (not s.with_rental and zone_rented(s.resource_id, s.starts_at, s.ends_at)) then
    raise exception 'W tym czasie obiekt jest wynajęty na wydarzenie prywatne.';
  end if;
  if p_by_owner then
    if now() >= s.ends_at then raise exception 'Ten termin już się skończył.'; end if;
  elsif v_evening then
    -- na wieczór można się zapisać jeszcze w trakcie — do 2 godzin przed końcem
    if now() >= s.ends_at - interval '2 hours' then raise exception 'Zapisy na ten wieczór są już zamknięte.'; end if;
  elsif now() >= s.starts_at then
    raise exception 'To wydarzenie już się rozpoczęło.';
  end if;
  if p_seats is null or p_seats < 1 or (not p_by_owner and p_seats > 20) then
    raise exception 'Jedna rezerwacja to od 1 do 20 osób. Większa grupa? Napisz do nas.';
  end if;
  if not p_by_owner and p_client is not null then
    select coalesce(sum(bi.seats), 0) into v_mine
      from booking_items bi join bookings b on b.id = bi.booking_id
      where bi.session_id = p_session and b.client_id = p_client and b.status in ('pending', 'confirmed');
    if v_mine + p_seats > 20 then
      raise exception 'Na jeden termin możesz zarezerwować najwyżej 20 miejsc (masz już %). Większa grupa? Napisz do nas.', v_mine;
    end if;
  end if;
  v_left := s.capacity - session_taken(p_session);
  if v_left <= 0 then raise exception 'Brak wolnych miejsc.'; end if;
  if p_seats > v_left then
    if s.kind = 'event' and s.hide_seats and not p_by_owner then raise exception 'Wolnych miejsc jest mniej, niż wybrano.'; end if; -- the number stays hidden (0064)
    raise exception 'Wolnych miejsc: %.', v_left;
  end if;
  v_price := coalesce(s.price, (select price from services where id = s.service_id));

  insert into bookings (location_id, client_id, booked_for_name, notes, source)
    select r.location_id, p_client, nullif(btrim(coalesce(p_for_name, '')), ''), nullif(btrim(coalesce(p_note, '')), ''), p_source
    from resources r where r.id = s.resource_id
    returning id into b_id;
  insert into booking_items (booking_id, service_id, session_id, seats, unit_price)
    values (b_id, s.service_id, p_session, p_seats, v_price);
  -- kto zarezerwował, schodzi z listy oczekujących
  if p_client is not null then
    delete from waitlist where client_id = p_client and session_id = p_session;
  end if;
  return b_id;
end;
$function$;

-- the app does not use it; inside the database it still works
revoke execute on function public.session_seats_left(uuid) from public, anon, authenticated;

-- ===== Z8: notes on a booking =====
CREATE OR REPLACE FUNCTION public.set_my_booking_note(p_booking uuid, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  if length(v_note) > 500 then raise exception 'Uwagi mogą mieć najwyżej 500 znaków.'; end if;
  -- one field for the client's remarks and the staff's note: the client fills it once and cannot overwrite the staff (0064)
  if exists (select 1 from bookings where id = p_booking and client_id = auth.uid() and status in ('pending', 'confirmed')
               and notes is not null and notes is distinct from v_note) then
    raise exception 'Uwagi do tej wizyty są już zapisane. Zmianę zgłoś nam telefonicznie.';
  end if;
  update bookings set notes = v_note
    where id = p_booking and client_id = auth.uid() and status in ('pending', 'confirmed');
  if not found then raise exception 'Nie ma takiej rezerwacji.'; end if;
end;
$function$;

-- the app reads bookings only through functions; a direct API read no longer shows staff notes, phones and who settled the visit
revoke select on public.bookings from anon, authenticated;
do $$
begin
  execute (select format('grant select (%s) on public.bookings to anon, authenticated', string_agg(quote_ident(attname), ', ' order by attnum))
             from pg_attribute where attrelid = 'public.bookings'::regclass and attnum > 0 and not attisdropped
              and attname not in ('notes', 'contact_phone', 'settled_by'));
end $$;

-- ===== Z9: checking whether an address has an account counts towards the sign-up limit =====
CREATE OR REPLACE FUNCTION public.register_with_password(p jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_email text := lower(btrim(coalesce(p->>'email', '')));
  v_pw text := coalesce(p->>'password', '');
  v_name text := btrim(regexp_replace(coalesce(p->>'name', ''), '\s+', ' ', 'g'));
  v_ref text := nullif(upper(regexp_replace(coalesce(p->>'ref', ''), '[^0-9A-Za-z]', '', 'g')), '');
  v_consents jsonb := case when jsonb_typeof(p->'consents') = 'object' then p->'consents' end;
  v_source text := request_source_key();
  v_id uuid := gen_random_uuid();
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then raise exception 'Sprawdź adres e-mail.'; end if;
  if length(v_name) < 2 or length(v_name) > 80 then raise exception 'Wpisz imię i nazwisko.'; end if;
  if length(v_pw) < 8 then raise exception 'Hasło musi mieć co najmniej 8 znaków.'; end if;
  if octet_length(v_pw) > 72 then raise exception 'Hasło może mieć najwyżej 72 znaki.'; end if;
  if v_source is not null and (select count(*) from signup_attempts
                               where source_key = v_source and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Za dużo nowych kont w krótkim czasie. Spróbuj za godzinę.';
  end if;
  if (select count(*) from signup_attempts where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Za dużo nowych kont w krótkim czasie. Spróbuj za kilka minut.';
  end if;
  insert into signup_attempts (source_key) values (v_source);
  -- returned, not raised (0064): an exception would undo the attempt counted above and allow unlimited checking of addresses
  if exists (select 1 from auth.users where lower(email) = v_email) then return 'exists'; end if;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
          crypt(v_pw, gen_salt('bf', 10)), now(),
          '{"provider": "email", "providers": ["email"]}'::jsonb,
          jsonb_strip_nulls(jsonb_build_object('full_name', v_name, 'consents', v_consents, 'ref', v_ref)),
          now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text, 'email',
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
          now(), now());
  return 'ok';
end;
$function$;

-- ===== Backup: counters, migration names and the list of photos =====
CREATE OR REPLACE FUNCTION public.backup_export()
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  r record;
  tables jsonb := '{}'::jsonb;
  rows jsonb;
  skip text[] := array['push_requests', 'calendar_requests', 'signup_attempts', 'voucher_claim_attempts', 'backup_runs'];
begin
  for r in
    select c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and c.relname <> all (skip)
     order by c.relname
  loop
    execute format(
      'select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), ''[]''::jsonb) from public.%I t',
      r.relname) into rows;
    tables := tables || jsonb_build_object(r.relname, rows);
  end loop;

  return jsonb_build_object(
    'format', 'zapiecek-backup-2',
    'createdAt', now(),
    'migrations', (select coalesce(jsonb_agg(version order by version), '[]'::jsonb)
                     from supabase_migrations.schema_migrations),
    -- 0064: what a restore needs besides the rows
    'migrationNames', (select coalesce(jsonb_agg(m.name order by m.version), '[]'::jsonb) from supabase_migrations.schema_migrations m),
    'sequences', (select coalesce(jsonb_object_agg(s.sequencename, s.last_value), '{}'::jsonb) from pg_sequences s where s.schemaname = 'public'),
    'files', (select coalesce(jsonb_agg(jsonb_build_object('name', o.name, 'bytes', o.metadata->>'size') order by o.name), '[]'::jsonb)
                from storage.objects o where o.bucket_id = 'media'),
    'authUsers', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', u.id, 'email', u.email, 'phone', u.phone,
                     'emailConfirmedAt', u.email_confirmed_at, 'createdAt', u.created_at,
                     'lastSignInAt', u.last_sign_in_at, 'meta', u.raw_user_meta_data) order by u.created_at), '[]'::jsonb)
                    from auth.users u),
    'authIdentities', (select coalesce(jsonb_agg(jsonb_build_object(
                     'userId', i.user_id, 'provider', i.provider, 'providerId', i.provider_id,
                     'email', i.identity_data->>'email', 'createdAt', i.created_at) order by i.created_at), '[]'::jsonb)
                    from auth.identities i),
    'tables', tables
  )::text;
end $function$;
