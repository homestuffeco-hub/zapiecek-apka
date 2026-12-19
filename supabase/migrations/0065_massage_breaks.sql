-- Feedback no. 26 (19.12.2026): a break between two massages of the same therapist, so they can get ready.
-- "90 min at 12:00 -> the next one at 14:00, 60 min at 12:00 -> the next one at 13:30" = 30 minutes after every massage.
-- Everything is editable, no presets:
--   1. the general break, the step and the lead time of bookings, the cancellation hours, the cleaning time of every room (owner),
--   2. the therapist's own break and their own break after a chosen treatment (the therapist for themselves, the owner for everyone).
-- The break binds clients only. The owner and the therapist can still put visits closer together; two visits at once are impossible for everyone.
-- The cleaning time (resources.buffer_minutes) keeps the ROOM busy, the break keeps the THERAPIST free.

create table if not exists massage_breaks (
  provider_id uuid not null references providers(id) on delete cascade,
  variant_id uuid references service_variants(id) on delete cascade, -- null = after every treatment of this person
  minutes int not null check (minutes between 0 and 600),
  updated_at timestamptz not null default now()
);
create unique index if not exists massage_breaks_one on massage_breaks (provider_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists massage_breaks_variant on massage_breaks (variant_id) where variant_id is not null;
alter table massage_breaks enable row level security; -- no policies: only through the functions below
revoke all on massage_breaks from anon, authenticated;

-- ===== Rules: locations.settings -> 'massage', missing keys = defaults
create or replace function massage_rules() returns jsonb
language sql stable security definer set search_path = public as $$
  select '{"breakMin": 30, "stepMin": 30, "leadMin": 120, "cancelHours": null}'::jsonb
    || coalesce((select settings->'massage' from locations where id = current_location()), '{}'::jsonb);
$$;

-- The break after a treatment: this treatment of this person, else this person, else the general one.
create or replace function massage_break(p_provider uuid, p_variant uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select minutes from massage_breaks where provider_id = p_provider and variant_id = p_variant),
    (select minutes from massage_breaks where provider_id = p_provider and variant_id is null),
    (massage_rules()->>'breakMin')::int);
$$;

create or replace function booking_variant(p_booking uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select variant_id from booking_items where booking_id = p_booking and service_id is not null and session_id is null and addon_id is null order by id limit 1;
$$;

-- A whole number from JSON; text, fractions and numbers out of range get one clear message.
create or replace function massage_number(p jsonb, p_key text, p_from int, p_to int, p_name text) returns int
language plpgsql immutable set search_path = public as $$
declare v numeric;
begin
  begin v := nullif(btrim(p->>p_key), '')::numeric; exception when others then v := null; end;
  if v is null or v <> trunc(v) or v < p_from or v > p_to then raise exception '%: wpisz liczbę od % do %.', p_name, p_from, p_to; end if;
  return v::int;
end;
$$;

-- Owner. Keys (missing = no change): breakMin, stepMin, leadMin, cancelHours (null = no text for the client), rooms: [{id, bufferMin}].
create or replace function admin_save_massage_rules(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb := '{}';
  r jsonb;
  k text;
begin
  perform assert_owner();
  for k in select jsonb_object_keys(p) loop
    if k not in ('breakMin', 'stepMin', 'leadMin', 'cancelHours', 'rooms') then raise exception 'Nieznane pole: %', k; end if;
  end loop;
  if p ? 'breakMin' then v := v || jsonb_build_object('breakMin', massage_number(p, 'breakMin', 0, 600, 'Przerwa (minuty)')); end if;
  if p ? 'stepMin' then v := v || jsonb_build_object('stepMin', massage_number(p, 'stepMin', 5, 480, 'Co ile minut pokazywać godziny')); end if;
  if p ? 'leadMin' then v := v || jsonb_build_object('leadMin', massage_number(p, 'leadMin', 0, 20160, 'Najpóźniej przed wizytą (minuty)')); end if;
  if p ? 'cancelHours' then
    v := v || jsonb_build_object('cancelHours', case when nullif(btrim(p->>'cancelHours'), '') is null then null else massage_number(p, 'cancelHours', 0, 720, 'Odwołanie (godziny)') end);
  end if;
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

-- The therapist for themselves, the owner for everyone (id). Keys: variantId (null = after every treatment), minutes (null = back to the wider rule).
create or replace function therapist_save_break(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_can_manage(p);
  v_var uuid := try_uuid(p->>'variantId');
  v_min int;
begin
  if nullif(p->>'variantId', '') is not null and not exists (
    select 1 from service_variants v join services s on s.id = v.service_id
    where v.id = v_var and s.category = 'masaz' and (v.provider_id is null or v.provider_id = v_id) and (s.provider_id is null or s.provider_id = v_id)) then
    raise exception 'Nie ma takiego zabiegu.';
  end if;
  if nullif(btrim(p->>'minutes'), '') is not null then v_min := massage_number(p, 'minutes', 0, 600, 'Przerwa (minuty)'); end if;
  if v_min is null then delete from massage_breaks where provider_id = v_id and variant_id is not distinct from v_var;
  else
    insert into massage_breaks (provider_id, variant_id, minutes) values (v_id, v_var, v_min)
      on conflict (provider_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid)) do update set minutes = excluded.minutes, updated_at = now();
  end if;
  return massage_break(v_id, v_var);
end;
$$;

revoke all on function massage_rules(), massage_break(uuid, uuid), booking_variant(uuid), massage_number(jsonb, text, int, int, text) from public, anon, authenticated;
revoke all on function admin_save_massage_rules(jsonb), therapist_save_break(jsonb) from public, anon;
grant execute on function admin_save_massage_rules(jsonb), therapist_save_break(jsonb) to authenticated;

-- ===== What the app needs to show free hours (0005 + the break after every visit + the rules). Old apps ignore the new keys.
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
  );
end;
$$;

-- ===== Booking by a client (version from 0025 + the break + the lead time from the rules)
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
  v_lead int := (massage_rules()->>'leadMin')::int;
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
    -- aplikacja nie pokazuje godzin bliższych niż leadMin; baza zostawia 30 min zapasu na wypełnienie formularza
    if p_start < now() + make_interval(mins => greatest(v_lead - 30, 0)) then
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
    -- dwie rezerwacje u tej samej osoby naraz czekają na siebie: samych przerw nie pilnuje „exclude”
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
