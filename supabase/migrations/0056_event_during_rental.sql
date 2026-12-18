-- 0056_event_during_rental.sql — client feedback (Paweł, 16.12.2026): "jeżeli jest sauna zarezerwowana, ja decyduję,
-- czy można zrobić wydarzenie w tych samych godzinach". Replaces the hard refusal added in 0055.
--   * saving an event over a confirmed rental raises ZR001; the app asks the owner and repeats with allowRental = true;
--   * sessions.with_rental remembers that consent (for this time only) — then clients see the event as open and can book it;
--   * app_events(p_all) tells the owner "withRental" while the rental is still there; clients never get it.
-- Unchanged: clients cannot ask for a rental during an event, and a rental cannot be accepted over an existing event.

alter table sessions add column if not exists with_rental boolean not null default false;

create or replace function app_events(p_all boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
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
        'start', q.starts_at, 'end', q.ends_at, 'capacity', q.capacity, 'taken', q.taken,
        'left', greatest(q.capacity - q.taken, 0), 'price', q.price, 'cancelled', q.cancelled,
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
               session_taken(e.id) as taken, coalesce(e.price, t.price) as price, e.cancelled, e.photos, e.hide_seats,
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
      ) q), '[]'::jsonb)
  );
end;
$$;

create or replace function admin_save_event(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_type uuid := try_uuid(p->>'typeId');
  v_title text := btrim(coalesce(p->>'title', ''));
  v_desc text := nullif(btrim(coalesce(p->>'description', '')), '');
  v_start timestamptz; v_end timestamptz;
  v_cap int; v_price numeric(10,2);
  v_res uuid;
  s sessions;
  v_taken int;
  v_photos text[] := case when p ? 'photos' then clean_photo_paths(p->'photos') end;
  v_hide boolean := case when jsonb_typeof(p->'hideSeats') = 'boolean' then (p->>'hideSeats')::boolean end; -- brak = bez zmian (nowe: ukryte)
  v_zone uuid; v_rent tstzrange; v_tz text;
  v_allow boolean := coalesce(jsonb_typeof(p->'allowRental') = 'boolean' and (p->>'allowRental')::boolean, false); -- zgoda właściciela (0056)
  v_moved boolean; v_with boolean;
  v_closed boolean := false; -- minione albo odwołane: tylko nazwa, opis, cena i zdjęcia
begin
  perform assert_owner();
  if v_id is not null then
    select * into s from sessions where id = v_id and kind = 'event' for update;
    if not found then raise exception 'Nie ma takiego wydarzenia.'; end if;
    v_closed := s.cancelled or s.ends_at <= now();
  end if;
  -- minione wydarzenie może mieć rodzaj, który jest już w archiwum
  if not v_closed and (v_type is null or not exists (select 1 from services where id = v_type and category = 'wydarzenie'
                                     and location_id = current_location() and archived_at is null)) then
    raise exception 'Wybierz rodzaj wydarzenia.';
  end if;
  if length(v_title) < 1 then raise exception 'Wpisz nazwę wydarzenia.'; end if;
  if length(v_title) > 80 then raise exception 'Nazwa może mieć najwyżej 80 znaków.'; end if;
  if length(v_desc) > 2000 then raise exception 'Opis może mieć najwyżej 2000 znaków.'; end if;
  if not v_closed then
  begin
    v_start := (p->>'start')::timestamptz;
    v_end := (p->>'end')::timestamptz;
  exception when others then
    raise exception 'Podaj datę i godzinę wydarzenia.';
  end;
  if v_start is null or v_end is null then raise exception 'Podaj datę i godzinę wydarzenia.'; end if;
  if v_end <= v_start then raise exception 'Koniec musi być później niż początek.'; end if;
  if v_end - v_start > interval '24 hours' then raise exception 'Wydarzenie może trwać najwyżej 24 godziny.'; end if;
  begin
    v_cap := (p->>'capacity')::int;
  exception when others then
    raise exception 'Limit miejsc musi być liczbą.';
  end;
  if v_cap is null or v_cap < 1 or v_cap > 500 then raise exception 'Limit miejsc: od 1 do 500.'; end if;
  end if;
  if jsonb_typeof(p->'price') is null or jsonb_typeof(p->'price') = 'null' or btrim(p->>'price') = '' then
    v_price := null;
  else
    begin
      v_price := (p->>'price')::numeric(10,2);
    exception when others then
      raise exception 'Cena musi być liczbą.';
    end;
    if v_price < 0 or v_price > 100000 then raise exception 'Cena: od 0 do 100 000 zł.'; end if;
  end if;
  if v_closed then
    update sessions set title = v_title, description = v_desc, price = v_price, photos = coalesce(v_photos, photos) where id = v_id;
    return v_id;
  end if;
  -- miejsce wydarzenia: strefa przypisana do rodzaju → strefa saun → cały obiekt
  v_res := coalesce(
    (select sr.resource_id from service_resources sr join resources r on r.id = sr.resource_id
     where sr.service_id = v_type and r.active order by (r.kind = 'zone') desc, r.id limit 1),
    (select c.zone_id from sauna_config() c),
    (select id from resources where location_id = current_location() and kind = 'venue' and active order by id limit 1));
  if v_res is null then raise exception 'Najpierw dodaj strefę obiektu.'; end if;
  -- potwierdzony wynajem w tych godzinach: decyduje właściciel (0056). Bez zgody błąd ZR001 — aplikacja pyta i ponawia z allowRental.
  -- Zgoda dotyczy tego terminu: po przeniesieniu pytamy znowu; zmiana nazwy czy ceny przechodzi bez pytania.
  v_moved := v_id is null or v_start <> s.starts_at or v_end <> s.ends_at;
  v_with := not v_moved and s.with_rental;
  select c.zone_id, c.tz into v_zone, v_tz from sauna_config() c;
  perform 1 from resources where id in (v_res, v_zone) order by id for update;
  select rr.during into v_rent from resource_reservations rr
    where rr.resource_id in (v_res, v_zone) and rr.active and rr.during && tstzrange(v_start, v_end, '[)') order by lower(rr.during) limit 1;
  if v_rent is not null then
    if v_allow then
      v_with := true;
    elsif v_moved then
      raise exception 'W tym czasie sauna jest wynajęta (%–%).', to_char(lower(v_rent) at time zone coalesce(v_tz, 'Europe/Warsaw'), 'DD.MM HH24:MI'),
        to_char(upper(v_rent) at time zone coalesce(v_tz, 'Europe/Warsaw'), 'HH24:MI') using errcode = 'ZR001';
    end if;
  end if;

  if v_id is null then
    if v_start <= now() then raise exception 'Wydarzenie musi być w przyszłości.'; end if;
    insert into sessions (service_id, resource_id, title, description, starts_at, ends_at, capacity, price, kind, photos, hide_seats, with_rental)
      values (v_type, v_res, v_title, v_desc, v_start, v_end, v_cap, v_price, 'event', coalesce(v_photos, '{}'), coalesce(v_hide, true), v_with)
      returning id into v_id;
    return v_id;
  end if;

  if v_start <> s.starts_at and v_start <= now() then raise exception 'Nowy termin musi być w przyszłości.'; end if;
  v_taken := session_taken(v_id);
  if v_cap < v_taken then raise exception 'Zapisanych jest już % os. — limit nie może być mniejszy.', v_taken; end if;
  update sessions set service_id = v_type, resource_id = v_res, title = v_title, description = v_desc,
                      starts_at = v_start, ends_at = v_end, capacity = v_cap, price = v_price,
                      photos = coalesce(v_photos, photos), hide_seats = coalesce(v_hide, hide_seats), with_rental = v_with
    where id = v_id;
  return v_id;
end;
$$;

-- new argument = new signature, so the old one goes; calls with two arguments keep working
drop function if exists admin_duplicate_event(uuid, int);
create or replace function admin_duplicate_event(p_id uuid, p_days int default 7, p_allow_rental boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s sessions;
  v_new uuid;
  v_tz text := coalesce((select timezone from locations where id = current_location()), 'Europe/Warsaw');
begin
  perform assert_owner();
  if p_days is null or p_days < 1 or p_days > 366 then raise exception 'Przesunięcie: od 1 do 366 dni.'; end if;
  select * into s from sessions where id = p_id and kind = 'event';
  if not found then raise exception 'Nie ma takiego wydarzenia.'; end if;
  if exists (select 1 from services where id = s.service_id and archived_at is not null) then
    raise exception 'Rodzaj tego wydarzenia jest w archiwum — dodaj nowe wydarzenie i wybierz inny rodzaj.';
  end if;
  v_new := admin_save_event(jsonb_build_object('typeId', s.service_id, 'title', s.title, 'description', s.description,
    'start', ((s.starts_at at time zone v_tz) + make_interval(days => p_days)) at time zone v_tz,
    'end', ((s.ends_at at time zone v_tz) + make_interval(days => p_days)) at time zone v_tz,
    'capacity', s.capacity, 'price', s.price, 'hideSeats', s.hide_seats, 'allowRental', coalesce(p_allow_rental, false)));
  update sessions set photos = s.photos where id = v_new;
  return v_new;
end;
$$;
revoke all on function admin_duplicate_event(uuid, int, boolean) from public, anon;
grant execute on function admin_duplicate_event(uuid, int, boolean) to authenticated;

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
    if v_start <> lower(m.during) then
      v_changes := array_append(v_changes, 'termin');
      perform reset_booking_reminders(b.id);
    end if;
    if v_prov is distinct from m.provider_id then v_changes := array_append(v_changes, 'masażystę'); end if;
    if v_room <> m.resource_id then v_changes := array_append(v_changes, 'gabinet'); end if;
    v_when := to_char(v_start at time zone 'Europe/Warsaw', 'DD.MM, HH24:MI');
    if v_prov is distinct from m.provider_id then
      perform staff_change_notice(m.provider_id, b.id, 'Wizyta przeszła do innej osoby',
        coalesce(booking_title(b.id), 'Masaż') || ' · ' || to_char(lower(m.during) at time zone 'Europe/Warsaw', 'DD.MM, HH24:MI') || ' — tej wizyty już nie masz.');
      perform staff_change_notice(v_prov, b.id, 'Nowa wizyta 💆', coalesce(booking_title(b.id), 'Masaż') || ' · ' || v_when);
    elsif array_length(v_changes, 1) > 0 then
      perform staff_change_notice(v_prov, b.id, 'Zmiana wizyty', coalesce(booking_title(b.id), 'Masaż') || ' · teraz: ' || v_when);
    end if;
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
      if s.is_private or (not s.with_rental and zone_rented(s.resource_id, s.starts_at, s.ends_at)) then
        raise exception 'W tym czasie obiekt jest wynajęty na wydarzenie prywatne.';
      end if;
      if s.kind = 'sauna_evening' and event_overlaps(s.starts_at, s.ends_at) then
        raise exception 'Tego wieczoru jest wydarzenie — wybierz inny wieczór.';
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
      unit_price = case when v_new_session <> v_item.session_id and b.promotion_id is null -- promocja: cena zostaje
                        then coalesce(s.price, (select price from services where id = s.service_id)) else unit_price end
      where id = v_item.id;
    if v_new_session <> v_item.session_id then
      v_changes := array_append(v_changes, 'termin');
      perform reset_booking_reminders(b.id);
    end if;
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
