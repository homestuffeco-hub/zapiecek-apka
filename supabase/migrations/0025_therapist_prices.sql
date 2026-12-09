-- 0025: „mały kraj” masażysty, krok 2 — własne ceny i czasy (decyzja właściciela 08.12.2026: „każdy własna cena”).
-- Opisy masaży i czasy (warianty) są wspólne — ustala je właściciel. Masażysta sam:
--   * zaznacza, które masaże robi (jak dotąd właściciel w Panel → Masażyści),
--   * dla każdego czasu: robię / nie robię i własna cena (puste = cena Zapiecka).
-- Cena zapisuje się w rezerwacji (booking_items.unit_price) — zmiana cennika nie rusza zarezerwowanych wizyt.
-- Bon, dukaty i rozliczenie liczą się od ceny w rezerwacji, więc same widzą cenę masażysty.

-- =====================================================================
create table if not exists provider_variant_prices (
  provider_id uuid not null references providers(id) on delete cascade,
  variant_id uuid not null references service_variants(id) on delete cascade,
  price numeric(10,2) check (price is null or (price >= 0 and price <= 5000)),
  offered boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (provider_id, variant_id)
);
alter table provider_variant_prices enable row level security;
drop policy if exists public_read on provider_variant_prices;
create policy public_read on provider_variant_prices for select using (true); -- cennik jest jawny (app_catalog)

-- Czy masażysta robi ten czas masażu (brak wpisu = robi) i jego cena (brak / pusta = cena Zapiecka).
create or replace function provider_offers_variant(p_provider uuid, p_variant uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select offered from provider_variant_prices where provider_id = p_provider and variant_id = p_variant), true);
$$;
create or replace function provider_price(p_provider uuid, p_variant uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select price from provider_variant_prices where provider_id = p_provider and variant_id = p_variant and offered),
                  (select price from service_variants where id = p_variant));
$$;

-- Wewnętrzne: kto robi jaki masaż (ta sama zasada co admin_set_therapist_does, bez sprawdzania właściciela).
create or replace function provider_set_does(p_therapist uuid, p_service uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_all_ids uuid[];
  v_cur uuid[];
  v_next uuid[];
  v_is_all boolean;
begin
  select array_agg(id) into v_all_ids from services where category = 'masaz' and archived_at is null;
  select all_services into v_is_all from providers where id = p_therapist;
  if v_is_all is null then raise exception 'Nie ma takiego masażysty.'; end if;
  if v_is_all then
    v_cur := v_all_ids;
  else
    select coalesce(array_agg(service_id), '{}') into v_cur from service_providers where provider_id = p_therapist;
  end if;
  if p_on then
    v_next := array(select distinct unnest(v_cur || p_service));
  else
    v_next := array_remove(v_cur, p_service);
  end if;
  delete from service_providers where provider_id = p_therapist;
  if v_all_ids <@ v_next then
    update providers set all_services = true where id = p_therapist;
  else
    update providers set all_services = false where id = p_therapist;
    insert into service_providers (service_id, provider_id)
      select x, p_therapist from unnest(v_next) x where x = any(v_all_ids);
  end if;
end;
$$;

-- Masażysta (swój) albo właściciel (każdy, p.id): kogo dotyczy zmiana.
create or replace function provider_target(p jsonb) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid;
  v_mine uuid := my_provider_id();
begin
  begin
    v_id := coalesce(nullif(p->>'id', '')::uuid, v_mine);
  exception when others then raise exception 'Nieprawidłowe dane.';
  end;
  if v_id is null then raise exception 'To konto nie jest kontem masażysty.'; end if;
  if not is_owner() and v_id is distinct from v_mine then raise exception 'Możesz zmienić tylko swój cennik.'; end if;
  if not exists (select 1 from providers where id = v_id) then raise exception 'Nie ma takiego masażysty.'; end if;
  return v_id;
end;
$$;

-- {id?, serviceId, on}: robię / nie robię tego masażu.
create or replace function therapist_set_service(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_target(p);
  v_service uuid;
begin
  begin
    v_service := (p->>'serviceId')::uuid;
  exception when others then raise exception 'Nieprawidłowe dane.';
  end;
  if not exists (select 1 from services where id = v_service and category = 'masaz' and archived_at is null) then
    raise exception 'Nie ma takiego masażu.';
  end if;
  if (p->>'on') is null or (p->>'on') not in ('true', 'false') then raise exception 'Nieprawidłowe dane.'; end if;
  perform provider_set_does(v_id, v_service, (p->>'on')::boolean);
end;
$$;

-- {id?, variantId, offered (domyślnie true), price (liczba albo null = cena Zapiecka)}
create or replace function therapist_set_price(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_target(p);
  v_variant uuid;
  v_offered boolean;
  v_price numeric;
begin
  begin
    v_variant := (p->>'variantId')::uuid;
    v_offered := coalesce((p->>'offered')::boolean, true);
    v_price := case when jsonb_typeof(p->'price') = 'number' then (p->>'price')::numeric
                    when p->'price' is null or jsonb_typeof(p->'price') = 'null' then null
                    else (p->>'price')::numeric end;
  exception when others then raise exception 'Wpisz cenę liczbą, np. 150.';
  end;
  if not exists (select 1 from service_variants v join services s on s.id = v.service_id
                 where v.id = v_variant and v.active and s.category = 'masaz' and s.archived_at is null) then
    raise exception 'Nie ma takiego wariantu masażu.';
  end if;
  if v_price is not null and (v_price < 0 or v_price > 5000 or v_price <> round(v_price, 2)) then
    raise exception 'Cena od 0 do 5000 zł.';
  end if;
  if v_offered and v_price is null then
    delete from provider_variant_prices where provider_id = v_id and variant_id = v_variant;
  else
    insert into provider_variant_prices (provider_id, variant_id, price, offered, updated_at)
      values (v_id, v_variant, case when v_offered then v_price end, v_offered, now())
    on conflict (provider_id, variant_id) do update set price = excluded.price, offered = excluded.offered, updated_at = now();
  end if;
  return jsonb_build_object('variantId', v_variant, 'offered', v_offered, 'price', provider_price(v_id, v_variant));
end;
$$;

-- =====================================================================
-- Rezerwacja masażu: masażysta musi robić ten czas, cena = cena masażysty (wersja z 0018 + te dwie zmiany).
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
  if p_pass is not null then
    perform pass_consume(p_pass, b_id, auth.uid(), p_service, p_variant, 1, (p_start at time zone push_tz())::date);
  end if;
  return b_id;
exception when exclusion_violation then
  raise exception 'Ten termin właśnie się zajął. Wybierz inny.';
end;
$function$;

-- =====================================================================
-- Katalog: + cennik masażysty {variantId: {price, offered}} (tylko różnice od cennika Zapiecka).
create or replace function app_catalog(p_include_hidden boolean default false) returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'location', (select jsonb_build_object('id', l.id, 'name', l.name, 'address', l.address)
                 from locations l order by l.created_at, l.id limit 1),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'sort', c.sort) order by c.sort, c.name)
      from service_categories c where c.active), '[]'::jsonb),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'categoryId', s.category_id, 'name', s.name,
        'short', coalesce(s.short_description, ''), 'description', coalesce(s.description, ''),
        'badge', s.badge, 'visible', s.active, 'archived', s.archived_at is not null,
        'variants', coalesce((
          select jsonb_agg(jsonb_build_object('id', v.id, 'minutes', v.duration_minutes, 'price', v.price, 'label', v.label)
                           order by v.sort, v.duration_minutes)
          from service_variants v where v.service_id = s.id and v.active), '[]'::jsonb)
      ) order by s.sort, s.name)
      from services s
      where s.category = 'masaz' and (p_include_hidden or (s.active and s.archived_at is null))), '[]'::jsonb),
    'therapists', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.display_name, 'bio', coalesce(p.bio, ''), 'external', p.is_external,
        'active', p.active, 'allServices', p.all_services, 'color', coalesce(p.color, '#8A7B6E'),
        'about', coalesce(p.about, ''), 'photo', p.photo_path, 'cover', p.cover_path,
        'prices', coalesce((select jsonb_object_agg(pv.variant_id, jsonb_build_object('price', pv.price, 'offered', pv.offered))
                            from provider_variant_prices pv where pv.provider_id = p.id), '{}'::jsonb),
        'serviceIds', coalesce((select jsonb_agg(sp.service_id) from service_providers sp where sp.provider_id = p.id), '[]'::jsonb),
        'hours', (select jsonb_object_agg((r.weekday % 7)::text,
                    jsonb_build_array(to_char(r.start_time, 'HH24:MI'), to_char(r.end_time, 'HH24:MI')))
                  from availability_rules r where r.provider_id = p.id),
        'accountEmail', (select pr.email from profiles pr where pr.id = p.profile_id)
      ) order by p.sort, p.display_name)
      from providers p where p_include_hidden or p.active), '[]'::jsonb),
    'rooms', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'bufferMin', r.buffer_minutes) order by r.name)
      from resources r where r.kind = 'massage_room' and r.active), '[]'::jsonb)
  );
$$;

-- =====================================================================
revoke execute on function provider_offers_variant(uuid, uuid) from public, anon, authenticated;
revoke execute on function provider_price(uuid, uuid) from public, anon, authenticated;
revoke execute on function provider_set_does(uuid, uuid, boolean) from public, anon, authenticated;
revoke execute on function provider_target(jsonb) from public, anon, authenticated;
revoke execute on function therapist_set_service(jsonb) from public, anon;
grant execute on function therapist_set_service(jsonb) to authenticated;
revoke execute on function therapist_set_price(jsonb) from public, anon;
grant execute on function therapist_set_price(jsonb) to authenticated;
