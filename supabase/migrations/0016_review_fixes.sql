-- 0016: poprawki po przeglądzie kodu (30.11.2026).
--  1. Właściciel tylko z zaproszenia (koniec z „pierwsze potwierdzone konto = właściciel”: przy pustej bazie
--     obca osoba mogła założyć konto jako pierwsza i dostać pełen panel z danymi klientów).
--  2. book_appointment: tylko masaż, tylko gabinet masażu, zawsze z masażystą (wcześniej dało się „zarezerwować”
--     strefę saun albo cały obiekt i zablokować wieczór w saunie), min. 30 min wyprzedzenia, max pół roku,
--     najwyżej 8 zaplanowanych masaży na klienta, dyżur nie zniknie w trakcie rezerwacji.
--  3. cancel_booking: klient nie odwoła wizyty, która już się zaczęła (właściciel — zawsze).
--  4. session_book: jeden klient najwyżej 20 miejsc na ten sam wieczór/wydarzenie (łącznie, nie tylko w jednej rezerwacji).
--  5. venue_block: wynajem obiektu i równoległy zapis na saunę ustawiają się w kolejce (bez gości w czasie wynajmu).
--  6. Indeksy pod najczęstsze zapytania (wolne miejsca, odwołania, moje wizyty).

-- =========================================================
-- 1. WŁAŚCICIEL TYLKO Z ZAPROSZENIA
-- =========================================================
-- Adresy e-mail, które po potwierdzeniu konta dostają rolę właściciela. Bez dostępu z aplikacji:
-- dopisuje je właściciel bazy (connector / SQL Editor) albo zalogowany właściciel przez admin_invite_owner.
create table if not exists owner_invites (
  email text primary key check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  created_at timestamptz not null default now()
);
alter table owner_invites enable row level security;
revoke all on owner_invites from public, anon, authenticated;

create or replace function handle_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, full_name)
  values (new.id, new.email, nullif(btrim(coalesce(new.raw_user_meta_data->>'full_name', '')), ''))
  on conflict (id) do update set email = excluded.email;
  if tg_op = 'INSERT' and jsonb_typeof(new.raw_user_meta_data->'consents') = 'object' then
    insert into consents (user_id, kind, granted, document_version)
    select new.id, k::consent_kind, (new.raw_user_meta_data->'consents'->>k)::boolean, 'v1-rejestracja'
    from jsonb_object_keys(new.raw_user_meta_data->'consents') as k
    where k in ('marketing_push', 'marketing_sms', 'marketing_email')
      and jsonb_typeof(new.raw_user_meta_data->'consents'->k) = 'boolean';
  end if;
  -- Właścicielem zostaje tylko potwierdzony adres z listy zaproszeń (owner_invites).
  if new.email_confirmed_at is not null
     and exists (select 1 from owner_invites i where i.email = lower(btrim(coalesce(new.email, '')))) then
    update profiles set role = 'admin' where id = new.id;
  end if;
  return new;
end;
$$;

-- Dopisanie właściciela (np. wspólnika). Konto już potwierdzone → od razu właściciel; inaczej po potwierdzeniu e-maila.
create or replace function admin_invite_owner(p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  perform assert_owner();
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Sprawdź adres e-mail.'; end if;
  insert into owner_invites (email) values (v_email) on conflict (email) do nothing;
  update profiles p set role = 'admin'
    from auth.users u
    where u.id = p.id and lower(u.email) = v_email and u.email_confirmed_at is not null and p.role <> 'admin';
  if found then return 'promoted'; end if;
  return 'invited';
end;
$$;
revoke execute on function admin_invite_owner(text) from public, anon, authenticated;
grant execute on function admin_invite_owner(text) to authenticated;

-- =========================================================
-- 2. REZERWACJA MASAŻU
-- =========================================================
create or replace function book_appointment(
  p_service uuid, p_resource uuid, p_provider uuid, p_start timestamptz,
  p_addons uuid[] default '{}', p_for_name text default null, p_variant uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  svc services;
  var service_variants;
  res resources;
  extra int;
  dur int;
  price numeric(10,2);
  b_id uuid;
  a uuid;
  v_end timestamptz;
  v_owner boolean := is_owner();
  v_upcoming int;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  select * into svc from services where id = p_service and active and archived_at is null;
  select * into res from resources where id = p_resource and active;
  if svc.id is null or res.id is null then raise exception 'Usługa lub gabinet niedostępne'; end if;
  -- tylko wizyty (masaże) i tylko w gabinecie masażu — nie strefa saun, nie cały obiekt
  if svc.model <> 'appointment' or res.kind <> 'massage_room' then raise exception 'Usługa lub gabinet niedostępne'; end if;
  if p_provider is null and not v_owner then raise exception 'Wybierz masażystę albo „Dowolna osoba”.'; end if;
  if p_variant is not null then
    select * into var from service_variants where id = p_variant and service_id = p_service and active;
    if var.id is null then raise exception 'Wybrany wariant jest niedostępny'; end if;
    dur := var.duration_minutes; price := var.price;
  elsif exists (select 1 from service_variants where service_id = p_service and active) then
    raise exception 'Wybierz czas masażu.';
  else
    dur := svc.duration_minutes; price := svc.price;
  end if;
  if p_start is null or p_start < now() then raise exception 'Termin w przeszłości'; end if;
  if not v_owner then
    if p_start < now() + interval '30 minutes' then
      raise exception 'Ten termin jest już zbyt blisko — zadzwoń do nas, sprawdzimy.';
    end if;
    if p_start > now() + interval '180 days' then raise exception 'Masaże rezerwujemy najwyżej pół roku do przodu.'; end if;
    select count(*) into v_upcoming from bookings b
      where b.client_id = auth.uid() and b.status in ('pending', 'confirmed')
        and exists (select 1 from resource_reservations rr
                    where rr.booking_id = b.id and rr.active and rr.provider_id is not null and upper(rr.during) > now());
    if v_upcoming >= 8 then
      raise exception 'Masz już 8 zaplanowanych masaży. Kolejne zarezerwujemy telefonicznie.';
    end if;
  end if;
  select coalesce(sum(extra_minutes), 0) into extra from addons where id = any(coalesce(p_addons, '{}')) and active;
  v_end := p_start + make_interval(mins => dur + extra);

  if p_provider is not null then
    if not provider_does_service(p_provider, p_service) then
      raise exception 'Ten masażysta nie wykonuje tego masażu';
    end if;
    if not provider_available(p_provider, tstzrange(p_start, v_end, '[)')) then
      raise exception 'Masażysta nie pracuje w tym czasie. Wybierz inną godzinę.';
    end if;
    -- dyżur, w którym jest ta wizyta, nie zniknie w trakcie rezerwacji (równoległe usunięcie poczeka i zobaczy klienta)
    perform 1 from provider_shifts s where s.provider_id = p_provider and s.during @> tstzrange(p_start, v_end, '[)') for share;
  end if;

  insert into bookings (location_id, client_id, booked_for_name, status)
    values (res.location_id, auth.uid(), p_for_name,
            case when svc.requires_approval then 'pending'::booking_status else 'confirmed' end)
    returning id into b_id;
  insert into booking_items (booking_id, service_id, variant_id, unit_price) values (b_id, p_service, p_variant, price);
  foreach a in array coalesce(p_addons, '{}') loop
    insert into booking_items (booking_id, addon_id, unit_price)
      select b_id, id, addons.price from addons where id = a and active;
  end loop;
  insert into resource_reservations (booking_id, resource_id, provider_id, during)
    values (b_id, p_resource, p_provider, tstzrange(p_start, v_end, '[)'));
  if res.buffer_minutes > 0 then
    insert into resource_reservations (booking_id, resource_id, during)
      values (b_id, p_resource, tstzrange(v_end, v_end + make_interval(mins => res.buffer_minutes), '[)'));
  end if;
  return b_id;
exception when exclusion_violation then
  raise exception 'Ten termin właśnie się zajął. Wybierz inny.';
end;
$$;

-- =========================================================
-- 3. ODWOŁANIE
-- =========================================================
-- Klient: swoją rezerwację, dopóki wizyta się nie zaczęła (wieczór w saunie — do zamknięcia zapisów, 2 h przed końcem).
-- Właściciel: każdą, zawsze.
create or replace function cancel_booking(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_owner boolean := is_owner();
  v_client uuid;
  v_status booking_status;
  v_start timestamptz;
begin
  select client_id, status into v_client, v_status from bookings where id = p_booking;
  if not found or v_status not in ('pending', 'confirmed') or not (v_owner or coalesce(v_client = auth.uid(), false)) then
    raise exception 'Nie ma takiej rezerwacji albo jest już odwołana.';
  end if;
  if not v_owner then
    select least(
      (select min(lower(rr.during)) from resource_reservations rr where rr.booking_id = p_booking and rr.provider_id is not null),
      (select min(case when s.kind = 'sauna_evening' then s.ends_at - interval '2 hours' else s.starts_at end)
         from booking_items bi join sessions s on s.id = bi.session_id where bi.booking_id = p_booking)
    ) into v_start;
    if v_start is not null and now() >= v_start then
      raise exception 'Tej rezerwacji nie można już odwołać w aplikacji — zadzwoń do nas.';
    end if;
  end if;
  update bookings set status = 'cancelled', cancelled_at = now()
    where id = p_booking and status in ('pending', 'confirmed');
  update resource_reservations set active = false where booking_id = p_booking;
end;
$$;

-- =========================================================
-- 4. MIEJSCA NA WIECZÓR / WYDARZENIE
-- =========================================================
create or replace function session_book(p_session uuid, p_seats int, p_client uuid, p_for_name text,
                                        p_note text, p_source text, p_by_owner boolean) returns uuid
language plpgsql security definer set search_path = public as $$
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
  if s.is_private or zone_rented(s.resource_id, s.starts_at, s.ends_at) then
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
  if p_seats > v_left then raise exception 'Wolnych miejsc: %.', v_left; end if;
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
$$;

-- =========================================================
-- 5. WYNAJEM CAŁEGO OBIEKTU
-- =========================================================
create or replace function venue_block(p_location uuid, p_during tstzrange, p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_root uuid := (select id from resources where location_id = p_location and kind = 'venue' and parent_id is null and active
                  order by id limit 1);
begin
  if v_root is null then raise exception 'Brak zasobu „cały obiekt”.'; end if;
  -- zapisy na saunę/wydarzenia w tym obiekcie czekają, aż wynajem się zapisze (session_book bierze tę samą blokadę)
  perform 1 from resources where id in (select rid from resource_tree(v_root) as rid) order by id for update;
  if exists (
    select 1 from sessions s
    where s.resource_id in (select rid from resource_tree(v_root) as rid)
      and not s.cancelled and tstzrange(s.starts_at, s.ends_at, '[)') && p_during and session_taken(s.id) > 0) then
    raise exception 'W tym czasie są już goście w saunie albo na wydarzeniu — najpierw przenieś ich rezerwacje.';
  end if;
  insert into resource_reservations (booking_id, resource_id, during)
    select p_booking, rid, p_during from resource_tree(v_root) as rid;
exception when exclusion_violation then
  raise exception 'W tym czasie są już rezerwacje masaży albo inny wynajem — najpierw je przenieś.';
end;
$$;

-- =========================================================
-- 6. INDEKSY
-- =========================================================
create index if not exists booking_items_booking_idx on booking_items (booking_id);
create index if not exists booking_items_session_idx on booking_items (session_id) where session_id is not null;
create index if not exists resource_reservations_booking_idx on resource_reservations (booking_id);
create index if not exists bookings_client_idx on bookings (client_id) where client_id is not null;
create index if not exists waitlist_session_idx on waitlist (session_id) where session_id is not null;
create index if not exists push_tokens_user_idx on push_tokens (user_id);
