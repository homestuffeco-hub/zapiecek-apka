-- 0072_booking_rules.sql - "edycja na maxa", batch 4 (22.12.2026): booking rules of the owner (W4) and the therapist's own
-- days off, lead time and daily limit (M1). Rule of the builder: every number is a field, every rule has a switch.
--   * owner, settings->'massage' (the same object as 0065, saved by admin_save_massage_rules):
--       maxAheadDays (180) - how far ahead a client may book a massage,
--       maxOpen (8) - planned massages per client,
--       eventMaxSeats (20) - seats per booking and per client on one event / evening,
--       anyPerson (true) - the client may choose "Dowolna osoba" (the app assigns a person; the database always gets one),
--       cancelEnforce (false) - the database refuses a client's cancellation later than cancelHours before the visit
--                               (until now cancelHours was only a text shown to the client);
--   * therapist, providers.rules: leadMin (own lead time in minutes, missing = the owner's), maxPerDay (visits a day, missing = no limit);
--   * therapist's days off: rows in availability_exceptions with source 'own' - provider_available (0018) and app_availability
--     already treat them as absence; new functions add, list and remove them (refused over booked client visits).
-- Older apps keep working: new keys are optional and every default equals today's behaviour.

-- ===== Owner's rules (0065 + the new keys)
create or replace function massage_rules() returns jsonb
language sql stable security definer set search_path = public as $$
  select '{"breakMin": 30, "stepMin": 30, "leadMin": 120, "cancelHours": null, "maxAheadDays": 180, "maxOpen": 8, "eventMaxSeats": 20, "anyPerson": true, "cancelEnforce": false}'::jsonb
    || coalesce((select settings->'massage' from locations where id = current_location()), '{}'::jsonb);
$$;

-- A yes / no key of the rules.
create or replace function massage_flag(p jsonb, p_key text, p_name text) returns jsonb
language plpgsql immutable set search_path = public as $$
begin
  if jsonb_typeof(p->p_key) <> 'boolean' then raise exception '%: tak albo nie.', p_name; end if;
  return jsonb_build_object(p_key, p->p_key);
end;
$$;

-- Owner. Keys (missing = no change): breakMin, stepMin, leadMin, cancelHours (null = no text), rooms: [{id, bufferMin}],
-- maxAheadDays, maxOpen, eventMaxSeats, anyPerson, cancelEnforce.
create or replace function admin_save_massage_rules(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb := '{}';
  r jsonb;
  k text;
begin
  perform assert_owner();
  for k in select jsonb_object_keys(p) loop
    if k not in ('breakMin', 'stepMin', 'leadMin', 'cancelHours', 'rooms', 'maxAheadDays', 'maxOpen', 'eventMaxSeats', 'anyPerson', 'cancelEnforce') then
      raise exception 'Nieznane pole: %', k;
    end if;
  end loop;
  if p ? 'breakMin' then v := v || jsonb_build_object('breakMin', massage_number(p, 'breakMin', 0, 600, 'Przerwa (minuty)')); end if;
  if p ? 'stepMin' then v := v || jsonb_build_object('stepMin', massage_number(p, 'stepMin', 5, 480, 'Co ile minut pokazywać godziny')); end if;
  if p ? 'leadMin' then v := v || jsonb_build_object('leadMin', massage_number(p, 'leadMin', 0, 20160, 'Najpóźniej przed wizytą (minuty)')); end if;
  if p ? 'cancelHours' then
    v := v || jsonb_build_object('cancelHours', case when nullif(btrim(p->>'cancelHours'), '') is null then null else massage_number(p, 'cancelHours', 0, 720, 'Odwołanie (godziny)') end);
  end if;
  if p ? 'maxAheadDays' then v := v || jsonb_build_object('maxAheadDays', massage_number(p, 'maxAheadDays', 1, 730, 'Najdalej dni naprzód')); end if;
  if p ? 'maxOpen' then v := v || jsonb_build_object('maxOpen', massage_number(p, 'maxOpen', 1, 100, 'Zaplanowane masaże na klienta')); end if;
  if p ? 'eventMaxSeats' then v := v || jsonb_build_object('eventMaxSeats', massage_number(p, 'eventMaxSeats', 1, 200, 'Miejsca w jednej rezerwacji')); end if;
  if p ? 'anyPerson' then v := v || massage_flag(p, 'anyPerson', 'Przełącznik „Dowolna osoba”'); end if;
  if p ? 'cancelEnforce' then v := v || massage_flag(p, 'cancelEnforce', 'Przełącznik „Odwołanie pilnuje aplikacja”'); end if;
  if jsonb_typeof(coalesce(p->'rooms', '[]')) <> 'array' then raise exception 'Nieprawidłowa lista gabinetów.'; end if;
  for r in select * from jsonb_array_elements(coalesce(p->'rooms', '[]')) loop
    update resources set buffer_minutes = massage_number(r, 'bufferMin', 0, 600, 'Sprzątanie gabinetu (minuty)')
      where id = try_uuid(r->>'id') and kind = 'massage_room' and location_id = current_location();
    if not found then raise exception 'Nie ma takiego gabinetu.'; end if;
  end loop;
  if v <> '{}' then
    update locations set settings = jsonb_set(coalesce(settings, '{}'), '{massage}', coalesce(settings->'massage', '{}') || v) where id = current_location();
  end if;
  return massage_rules();
end;
$$;
revoke all on function massage_flag(jsonb, text, text) from public, anon, authenticated;

-- ===== Therapist's own rules
alter table providers add column if not exists rules jsonb not null default '{}'::jsonb;
comment on column providers.rules is 'Own booking rules of the therapist (0072): leadMin (minutes), maxPerDay; a missing key = the owner''s rule / no limit';

create or replace function therapist_rules(p_provider uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select '{"leadMin": null, "maxPerDay": null}'::jsonb || coalesce((select rules from providers where id = p_provider), '{}'::jsonb);
$$;
revoke all on function therapist_rules(uuid) from public, anon, authenticated;

-- The therapist for themselves, the owner for everyone (id). Keys (missing = no change):
-- leadMin (null / empty = the owner's rule, else 0-20160 minutes), maxPerDay (null / empty = no limit, else 1-50).
create or replace function therapist_save_rules(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_can_manage(p);
  v jsonb := coalesce((select rules from providers where id = v_id), '{}'::jsonb);
  k text;
begin
  for k in select jsonb_object_keys(p) loop
    if k not in ('id', 'leadMin', 'maxPerDay') then raise exception 'Nieznane pole: %', k; end if;
  end loop;
  if p ? 'leadMin' then
    if jsonb_typeof(p->'leadMin') = 'null' or btrim(p->>'leadMin') = '' then v := v - 'leadMin';
    else v := v || jsonb_build_object('leadMin', massage_number(p, 'leadMin', 0, 20160, 'Najpóźniej przed wizytą (minuty)'));
    end if;
  end if;
  if p ? 'maxPerDay' then
    if jsonb_typeof(p->'maxPerDay') = 'null' or btrim(p->>'maxPerDay') = '' then v := v - 'maxPerDay';
    else v := v || jsonb_build_object('maxPerDay', massage_number(p, 'maxPerDay', 1, 50, 'Najwyżej wizyt dziennie'));
    end if;
  end if;
  update providers set rules = v where id = v_id;
  return therapist_rules(v_id);
end;
$$;
revoke all on function therapist_save_rules(jsonb) from public, anon;
grant execute on function therapist_save_rules(jsonb) to authenticated;

-- ===== Days off (own rows in availability_exceptions). Keys: id (owner only), start, end (timestamptz), reason (<= 120).
-- Refused when client visits fall inside: the therapist moves or cancels them first.
create or replace function therapist_time_off_add(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_can_manage(p);
  v_start timestamptz := nullif(p->>'start', '')::timestamptz;
  v_end timestamptz := nullif(p->>'end', '')::timestamptz;
  v_reason text := nullif(btrim(coalesce(p->>'reason', '')), '');
  v_n int;
  v_new uuid;
begin
  if v_start is null or v_end is null then raise exception 'Podaj początek i koniec wolnego.'; end if;
  if v_end <= v_start then raise exception 'Koniec wolnego musi być po początku.'; end if;
  if v_end - v_start > interval '92 days' then raise exception 'Jedno wolne może trwać najwyżej 92 dni — dłuższe wpisz w częściach.'; end if;
  if v_end < now() then raise exception 'To wolne już minęło.'; end if;
  if length(v_reason) > 120 then raise exception 'Powód: najwyżej 120 znaków.'; end if;
  select count(distinct rr.booking_id) into v_n
    from resource_reservations rr join bookings b on b.id = rr.booking_id
    where rr.provider_id = v_id and rr.active and b.status in ('pending', 'confirmed') and rr.during && tstzrange(v_start, v_end, '[)');
  if v_n > 0 then
    raise exception 'W tym czasie są już umówione wizyty (%). Najpierw przenieś je albo odwołaj, potem wpisz wolne.', v_n;
  end if;
  insert into availability_exceptions (provider_id, during, reason, source) values (v_id, tstzrange(v_start, v_end, '[)'), v_reason, 'own')
    returning id into v_new;
  return v_new;
end;
$$;
revoke all on function therapist_time_off_add(jsonb) from public, anon;
grant execute on function therapist_time_off_add(jsonb) to authenticated;

-- Keys: id (owner only), timeOffId. Only own rows; busy hours from Google (source 'google') are removed in Google.
create or replace function therapist_time_off_remove(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_can_manage(p);
begin
  delete from availability_exceptions where id = try_uuid(p->>'timeOffId') and provider_id = v_id and coalesce(source, 'own') = 'own';
  if not found then raise exception 'Nie ma takiego wolnego.'; end if;
end;
$$;
revoke all on function therapist_time_off_remove(jsonb) from public, anon;
grant execute on function therapist_time_off_remove(jsonb) to authenticated;

-- The therapist's own rules and days off (from yesterday on, Google's busy hours included, read-only). Keys: id (owner only).
create or replace function therapist_time_offs(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid := provider_target(p);
begin
  return jsonb_build_object(
    'rules', therapist_rules(v_id),
    'timeOffs', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'start', lower(e.during), 'end', upper(e.during), 'reason', e.reason, 'source', coalesce(e.source, 'own')) order by lower(e.during))
      from availability_exceptions e where e.provider_id = v_id and upper(e.during) > now() - interval '1 day'), '[]'::jsonb));
end;
$$;
revoke all on function therapist_time_offs(jsonb) from public, anon;
grant execute on function therapist_time_offs(jsonb) to authenticated;

-- ===== What the app needs (0065 + the therapists' own rules, so the app shows the right free hours). Old apps ignore the new key.
create or replace function app_availability(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  win tstzrange;
begin
  if p_to <= p_from or p_to - p_from > interval '62 days' then
    raise exception 'Zakres dat musi mieć od 1 minuty do 62 dni';
  end if;
  win := tstzrange(p_from, p_to, '[)');
  return jsonb_build_object(
    'busy', coalesce((
      select jsonb_agg(x order by x->>'start') from (
        select jsonb_build_object('roomId', rr.resource_id, 'therapistId', rr.provider_id,
                                  'start', lower(rr.during), 'end', upper(rr.during))
               || case when rr.provider_id is null then '{}'::jsonb
                       else jsonb_build_object('breakMin', massage_break(rr.provider_id, booking_variant(rr.booking_id))) end as x
        from resource_reservations rr where rr.active and rr.during && win
        union all
        select jsonb_build_object('roomId', null, 'therapistId', e.provider_id,
                                  'start', lower(e.during), 'end', upper(e.during))
        from availability_exceptions e where e.provider_id is not null and e.during && win
      ) q), '[]'::jsonb),
    'shifts', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'therapistId', s.provider_id,
                                          'start', lower(s.during), 'end', upper(s.during)) order by lower(s.during))
      from provider_shifts s where s.during && win), '[]'::jsonb),
    'rules', massage_rules() || jsonb_build_object('breaks', coalesce((
      select jsonb_agg(jsonb_build_object('therapistId', b.provider_id, 'variantId', b.variant_id, 'minutes', b.minutes)) from massage_breaks b), '[]'::jsonb))
      || jsonb_build_object('therapists', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'leadMin', p.rules->'leadMin', 'maxPerDay', p.rules->'maxPerDay'))
      from providers p where p.rules <> '{}'::jsonb), '[]'::jsonb))
  );
end;
$$;

-- ===== Booking by a client (version from 0065 + the owner's limits as fields + the therapist's own lead time and daily limit)
CREATE OR REPLACE FUNCTION public.book_appointment(p_service uuid, p_resource uuid, p_provider uuid, p_start timestamp with time zone, p_addons uuid[] DEFAULT '{}'::uuid[], p_for_name text DEFAULT NULL::text, p_variant uuid DEFAULT NULL::uuid, p_pass uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  v_rules jsonb := massage_rules();
  v_lead int := (v_rules->>'leadMin')::int;
  v_ahead int := (v_rules->>'maxAheadDays')::int;
  v_max_open int := (v_rules->>'maxOpen')::int;
  v_own jsonb;
  v_per_day int;
  v_today int;
  v_next timestamptz;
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
    -- własne wyprzedzenie masażysty (0072) zastępuje ogólne
    v_own := therapist_rules(p_provider);
    if jsonb_typeof(v_own->'leadMin') = 'number' then v_lead := (v_own->>'leadMin')::int; end if;
    -- aplikacja nie pokazuje godzin bliższych niż leadMin; baza zostawia 30 min zapasu na wypełnienie formularza
    if p_start < now() + make_interval(mins => greatest(v_lead - 30, 0)) then
      raise exception 'Ten termin jest już zbyt blisko — zadzwoń do nas, sprawdzimy.';
    end if;
    if p_start > now() + make_interval(days => v_ahead) then
      raise exception 'Masaże rezerwujemy najwyżej % dni do przodu.', v_ahead;
    end if;
    select count(*) into v_upcoming from bookings b
      where b.client_id = auth.uid() and b.status in ('pending', 'confirmed')
        and exists (select 1 from resource_reservations rr
                    where rr.booking_id = b.id and rr.active and rr.provider_id is not null and upper(rr.during) > now());
    if v_upcoming >= v_max_open then
      raise exception 'Masz już % %. Kolejne zarezerwujemy telefonicznie.', v_max_open,
        case when v_max_open = 1 then 'zaplanowany masaż' when v_max_open < 5 then 'zaplanowane masaże' else 'zaplanowanych masaży' end;
    end if;
    -- limit wizyt dziennie u tej osoby (0072); dzień liczony w Polsce
    if jsonb_typeof(v_own->'maxPerDay') = 'number' then
      v_per_day := (v_own->>'maxPerDay')::int;
      select count(distinct rr.booking_id) into v_today
        from resource_reservations rr join bookings b on b.id = rr.booking_id
        where rr.provider_id = p_provider and rr.active and b.status in ('pending', 'confirmed')
          and (lower(rr.during) at time zone 'Europe/Warsaw')::date = (p_start at time zone 'Europe/Warsaw')::date;
      if v_today >= v_per_day then
        raise exception 'Masażysta ma już komplet wizyt tego dnia. Wybierz inny dzień albo inną osobę.';
      end if;
    end if;
  end if;
  select coalesce(sum(extra_minutes), 0) into extra from addons where id = any(coalesce(p_addons, '{}')) and active;
  v_end := p_start + make_interval(mins => dur + extra);

  if p_provider is not null then
    if not provider_does_service(p_provider, p_service) then
      raise exception 'Ten masażysta nie wykonuje tego masażu';
    end if;
    -- „mały kraj” (0025): masażysta może nie robić danego czasu masażu i ma własną cenę
    if var.id is not null then
      if not provider_offers_variant(p_provider, var.id) then
        raise exception 'Ten masażysta nie robi masażu % min. Wybierz inny czas albo inną osobę.', var.duration_minutes;
      end if;
      price := provider_price(p_provider, var.id);
    end if;
    if not provider_available(p_provider, tstzrange(p_start, v_end, '[)')) then
      raise exception 'Masażysta nie pracuje w tym czasie. Wybierz inną godzinę.';
    end if;
    -- dyżury, na które przypada ta wizyta (także dwa sąsiednie), nie znikną w trakcie rezerwacji (równoległe usunięcie poczeka i zobaczy klienta)
    perform 1 from provider_shifts s where s.provider_id = p_provider and s.during && tstzrange(p_start, v_end, '[)') for share;
    -- dwie rezerwacje u tej samej osoby naraz czekają na siebie: samych przerw ani limitu dziennego nie pilnuje „exclude”
    perform 1 from providers where id = p_provider for no key update;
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
  -- przerwa masażysty przed i po tej wizycie (0065); właściciela nie dotyczy
  if p_provider is not null and not v_owner then
    select max(upper(rr.during) + make_interval(mins => massage_break(p_provider, booking_variant(rr.booking_id)))) into v_next
      from resource_reservations rr
      where rr.provider_id = p_provider and rr.active and rr.booking_id <> b_id and upper(rr.during) <= p_start
        and upper(rr.during) > p_start - interval '600 minutes'; -- najdłuższa możliwa przerwa
    if p_start < v_next then
      raise exception 'Masażysta ma przerwę między masażami do %. Wybierz inną godzinę.', to_char(v_next at time zone 'Europe/Warsaw', 'HH24:MI');
    end if;
    if exists (select 1 from resource_reservations rr
               where rr.provider_id = p_provider and rr.active and rr.booking_id <> b_id and lower(rr.during) >= v_end
                 and lower(rr.during) < v_end + make_interval(mins => massage_break(p_provider, p_variant))) then
      raise exception 'Po tym masażu masażysta nie miałby przerwy przed następnym klientem. Wybierz inną godzinę.';
    end if;
  end if;
  if p_pass is not null then
    perform pass_consume(p_pass, b_id, auth.uid(), p_service, p_variant, 1, (p_start at time zone push_tz())::date);
  end if;
  return b_id;
exception when exclusion_violation then
  raise exception 'Ten termin właśnie się zajął. Wybierz inny.';
end;
$function$;

-- ===== Cancellation by a client (version from 0049 + the binding free-cancellation window for massages)
create or replace function cancel_booking(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_owner boolean := is_owner();
  v_client uuid;
  v_status booking_status;
  v_start timestamptz;
  v_rules jsonb := massage_rules();
  v_hours int;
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
    if coalesce(booking_start(booking_package_sibling(p_booking)) <= now(), false) then
      raise exception 'Część tego pakietu już się odbyła — zmianę załatwisz telefonicznie.';
    end if;
    -- 0072: okno bezpłatnego odwołania pilnowane przez bazę (gdy właściciel to włączy); tylko masaże
    v_hours := nullif(v_rules->>'cancelHours', '')::int;
    if coalesce((v_rules->>'cancelEnforce')::boolean, false) and v_hours is not null
       and exists (select 1 from resource_reservations rr where rr.booking_id = p_booking and rr.provider_id is not null)
       and now() > v_start - make_interval(hours => v_hours) then
      raise exception 'Bezpłatne odwołanie było możliwe do % h przed wizytą. Zadzwoń do nas — rozwiążemy to razem.', v_hours;
    end if;
  end if;
  update bookings set status = 'cancelled', cancelled_at = now()
    where id = p_booking and status in ('pending', 'confirmed');
  update resource_reservations set active = false where booking_id = p_booking;
end;
$$;

-- ===== Seats on an event / evening (version from 0064 — hidden seat count kept — + the owner's limit as a field)
create or replace function session_book(p_session uuid, p_seats int, p_client uuid, p_for_name text,
                                        p_note text, p_source text, p_by_owner boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s sessions;
  v_evening boolean;
  v_left int;
  v_mine int;
  v_price numeric(10,2);
  v_max int := (massage_rules()->>'eventMaxSeats')::int;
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
  if p_seats is null or p_seats < 1 or (not p_by_owner and p_seats > v_max) then
    raise exception 'Jedna rezerwacja to od 1 do % osób. Większa grupa? Napisz do nas.', v_max;
  end if;
  if not p_by_owner and p_client is not null then
    select coalesce(sum(bi.seats), 0) into v_mine
      from booking_items bi join bookings b on b.id = bi.booking_id
      where bi.session_id = p_session and b.client_id = p_client and b.status in ('pending', 'confirmed');
    if v_mine + p_seats > v_max then
      raise exception 'Na jeden termin możesz zarezerwować najwyżej % miejsc (masz już %). Większa grupa? Napisz do nas.', v_max, v_mine;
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
$$;
