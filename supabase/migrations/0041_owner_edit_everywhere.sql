-- 0041_owner_edit_everywhere.sql — client feedback 17.12.2026: the owner must be able to edit everything himself.
--   * admin_edit_booking: change an existing booking (massage: time / person / room; evening or event: seats / move to
--     another date; any: name of the guest and note). The client is told about the change.
--   * admin_edit_push: change a scheduled (not yet sent) notification.
--   * admin_update_client: fix a client's name, phone and birth date.
-- Ordinary users get none of these (decision of the builder 17.12.2026).

-- ---------------------------------------------------------------------------------------------
-- 1. Booking
-- p keys (all optional): forName, note, start (ISO time), providerId (null = anyone), resourceId, seats, sessionId
create or replace function admin_edit_booking(p_booking uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  m resource_reservations;
  f resource_reservations;
  v_dur interval;
  v_buf interval;
  v_start timestamptz;
  v_end timestamptz;
  v_prov uuid;
  v_room uuid;
  v_service uuid;
  v_item booking_items;
  s sessions;
  v_seats int;
  v_new_session uuid;
  v_left int;
  v_changes text[] := '{}';
  v_when text;
begin
  perform assert_owner();
  select * into b from bookings where id = p_booking and location_id = current_location() for update;
  if not found or b.status not in ('pending', 'confirmed') then
    raise exception 'Nie ma takiej rezerwacji albo jest już odwołana.';
  end if;

  -- imię gościa i notatka (każda rezerwacja)
  if p ? 'forName' then
    if length(btrim(coalesce(p->>'forName', ''))) > 80 then raise exception 'Imię i nazwisko: najwyżej 80 znaków.'; end if;
    update bookings set booked_for_name = nullif(btrim(coalesce(p->>'forName', '')), '') where id = b.id;
  end if;
  if p ? 'note' then
    if length(btrim(coalesce(p->>'note', ''))) > 500 then raise exception 'Notatka: najwyżej 500 znaków.'; end if;
    update bookings set notes = nullif(btrim(coalesce(p->>'note', '')), '') where id = b.id;
  end if;

  -- masaż: termin, masażysta, gabinet
  if p ?| array['start', 'providerId', 'resourceId'] then
    if b.settled_at is not null then raise exception 'Ta wizyta jest rozliczona — najpierw cofnij rozliczenie.'; end if;
    select * into m from resource_reservations where booking_id = b.id and active order by lower(during) limit 1;
    if not found then raise exception 'To nie jest wizyta w gabinecie masażu.'; end if;
    select * into f from resource_reservations where booking_id = b.id and active and id <> m.id order by lower(during) limit 1;
    v_dur := upper(m.during) - lower(m.during);
    v_buf := case when f.id is not null then upper(f.during) - lower(f.during) else interval '0' end;
    v_start := coalesce(nullif(p->>'start', '')::timestamptz, lower(m.during));
    v_end := v_start + v_dur;
    v_prov := case when p ? 'providerId' then nullif(p->>'providerId', '')::uuid else m.provider_id end;
    v_room := coalesce(nullif(p->>'resourceId', '')::uuid, m.resource_id);
    if v_start <> lower(m.during) and v_start < now() then raise exception 'Termin w przeszłości.'; end if;
    if not exists (select 1 from resources r where r.id = v_room and r.active and r.kind = 'massage_room') then
      raise exception 'Wybierz gabinet masażu.';
    end if;
    select service_id into v_service from booking_items where booking_id = b.id and service_id is not null limit 1;
    if v_prov is not null then
      if not exists (select 1 from providers pr where pr.id = v_prov and pr.active) then raise exception 'Ten masażysta jest nieaktywny.'; end if;
      if v_service is not null and not provider_does_service(v_prov, v_service) then
        raise exception 'Ten masażysta nie wykonuje tego masażu.';
      end if;
      if (v_prov is distinct from m.provider_id or v_start <> lower(m.during))
         and not provider_available(v_prov, tstzrange(v_start, v_end, '[)')) then
        raise exception 'Masażysta nie pracuje w tym czasie. Wybierz inną godzinę albo osobę.';
      end if;
    end if;
    -- najpierw zwalniamy stare miejsca, potem zajmujemy nowe (baza pilnuje nakładania)
    update resource_reservations set active = false where id in (m.id, f.id);
    update resource_reservations set resource_id = v_room, provider_id = v_prov, during = tstzrange(v_start, v_end, '[)'), active = true where id = m.id;
    if f.id is not null then
      update resource_reservations set resource_id = v_room, during = tstzrange(v_end, v_end + v_buf, '[)'), active = true where id = f.id;
    end if;
    v_changes := array_append(v_changes, 'termin');
    v_when := to_char(v_start at time zone 'Europe/Warsaw', 'DD.MM, HH24:MI');
  end if;

  -- wieczór / wydarzenie: liczba osób albo inny termin
  if p ?| array['seats', 'sessionId'] then
    if b.settled_at is not null then raise exception 'Ta rezerwacja jest rozliczona — najpierw cofnij rozliczenie.'; end if;
    select * into v_item from booking_items where booking_id = b.id and session_id is not null limit 1;
    if not found then raise exception 'To nie jest rezerwacja na wieczór ani wydarzenie.'; end if;
    if exists (select 1 from pass_uses u where u.booking_id = b.id and u.undone_at is null) then
      raise exception 'Ta rezerwacja jest opłacona karnetem — odwołaj ją i zarezerwuj od nowa (karnet wróci).';
    end if;
    v_new_session := coalesce(nullif(p->>'sessionId', '')::uuid, v_item.session_id);
    v_seats := coalesce(nullif(p->>'seats', '')::int, v_item.seats);
    if v_seats < 1 or v_seats > 200 then raise exception 'Liczba osób: od 1 do 200.'; end if;
    select * into s from sessions where id = v_new_session for update;
    if not found then raise exception 'Nie ma takiego terminu.'; end if;
    if s.cancelled then raise exception 'Ten termin jest odwołany.'; end if;
    if v_new_session <> v_item.session_id then
      if now() >= s.ends_at then raise exception 'Ten termin już się skończył.'; end if;
      if s.is_private or zone_rented(s.resource_id, s.starts_at, s.ends_at) then
        raise exception 'W tym czasie obiekt jest wynajęty na wydarzenie prywatne.';
      end if;
      if (select kind from sessions where id = v_item.session_id) <> s.kind then
        raise exception 'Można przenieść tylko na ten sam rodzaj terminu (wieczór na wieczór, wydarzenie na wydarzenie).';
      end if;
      v_left := s.capacity - session_taken(v_new_session);
    else
      v_left := s.capacity - session_taken(v_new_session) + v_item.seats;
    end if;
    if v_seats > v_left then raise exception 'Wolnych miejsc: %.', greatest(v_left, 0); end if;
    update booking_items set session_id = v_new_session, seats = v_seats,
      service_id = s.service_id,
      unit_price = case when v_new_session <> v_item.session_id
                        then coalesce(s.price, (select price from services where id = s.service_id)) else unit_price end
      where id = v_item.id;
    if v_new_session <> v_item.session_id then v_changes := array_append(v_changes, 'termin'); end if;
    if v_seats <> v_item.seats then v_changes := array_append(v_changes, 'liczba osób'); end if;
    v_when := to_char(s.starts_at at time zone 'Europe/Warsaw', 'DD.MM, HH24:MI');
  end if;

  if array_length(v_changes, 1) > 0 and b.client_id is not null then
    perform push_personal(b.client_id, 'info', 'Zmiana w Twojej rezerwacji',
      'Zapiecek zmienił: ' || array_to_string(v_changes, ', ') || coalesce(' (' || v_when || ')', '') || '. Szczegóły w zakładce Konto.',
      '/konto', 'bk:' || b.id || ':' || floor(extract(epoch from now()))::text);
  end if;
exception when exclusion_violation then
  raise exception 'Ten termin jest już zajęty (masażysta albo gabinet). Wybierz inny.';
end;
$$;
revoke all on function admin_edit_booking(uuid, jsonb) from public, anon;
grant execute on function admin_edit_booking(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Zaplanowane powiadomienie: tytuł, treść, termin (tylko jeszcze niewysłane)
create or replace function admin_edit_push(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  c push_campaigns;
  v_title text;
  v_body text;
  v_at timestamptz;
begin
  perform assert_owner();
  select * into c from push_campaigns where id = p_id and location_id = current_location() for update;
  if not found or c.status <> 'scheduled' then
    raise exception 'Tej wiadomości nie da się już zmienić (została wysłana albo odwołana).';
  end if;
  v_title := case when p ? 'title' then btrim(coalesce(p->>'title', '')) else c.title end;
  v_body := case when p ? 'body' then btrim(coalesce(p->>'body', '')) else c.body end;
  v_at := case when p ? 'scheduledFor' then (p->>'scheduledFor')::timestamptz else c.scheduled_for end;
  if length(v_title) not between 1 and 65 then raise exception 'Tytuł: od 1 do 65 znaków.'; end if;
  if length(v_body) not between 1 and 240 then raise exception 'Treść: od 1 do 240 znaków.'; end if;
  if v_at is null or v_at < now() - interval '1 minute' then raise exception 'Wybierz termin w przyszłości.'; end if;
  update push_campaigns set title = v_title, body = v_body, scheduled_for = v_at where id = c.id;
end;
$$;
revoke all on function admin_edit_push(uuid, jsonb) from public, anon;
grant execute on function admin_edit_push(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Dane klienta: imię i nazwisko, telefon, data urodzenia (e-mail należy do konta logowania — bez zmian)
create or replace function admin_update_client(p_client uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
  v_phone text;
  v_birth date;
begin
  perform assert_owner();
  if not exists (select 1 from profiles where id = p_client) then raise exception 'Nie ma takiego klienta.'; end if;
  if p ? 'fullName' then
    v_name := nullif(btrim(coalesce(p->>'fullName', '')), '');
    if v_name is not null and length(v_name) > 80 then raise exception 'Imię i nazwisko: najwyżej 80 znaków.'; end if;
    update profiles set full_name = v_name where id = p_client;
  end if;
  if p ? 'phone' then
    v_phone := nullif(btrim(coalesce(p->>'phone', '')), '');
    if v_phone is not null and length(v_phone) > 30 then raise exception 'Numer telefonu jest za długi.'; end if;
    update profiles set phone = v_phone where id = p_client;
  end if;
  if p ? 'birthDate' then
    v_birth := nullif(p->>'birthDate', '')::date;
    if v_birth is not null and (v_birth > current_date or v_birth < date '1900-01-01') then raise exception 'Nieprawidłowa data urodzenia.'; end if;
    update profiles set birth_date = v_birth where id = p_client;
  end if;
end;
$$;
revoke all on function admin_update_client(uuid, jsonb) from public, anon;
grant execute on function admin_update_client(uuid, jsonb) to authenticated;
