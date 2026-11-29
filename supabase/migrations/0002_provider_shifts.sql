-- 0002: grafik masażystów.
-- Stały masażysta: stałe godziny tygodniowe (availability_rules).
-- Dochodzący masażyści: sami otwierają dyżury na konkretne dni (provider_shifts).
-- Rezerwacja masażu jest możliwa tylko w czasie, gdy masażysta pracuje.

create table provider_shifts (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  during tstzrange not null,
  created_at timestamptz not null default now(),
  check (not isempty(during)),
  constraint no_overlap_shift exclude using gist (provider_id with =, during with &&)
);
create index on provider_shifts using gist (during);

alter table provider_shifts enable row level security;
create policy public_read on provider_shifts for select using (true); -- klient widzi, kiedy ktoś pracuje
create policy admin_all on provider_shifts for all using (is_admin()) with check (is_admin());
create policy own_shifts on provider_shifts for all
  using (provider_id = my_provider_id()) with check (provider_id = my_provider_id());

-- Czy masażysta pracuje przez cały podany czas (dyżur albo stałe godziny, bez urlopu/wyjątku).
create or replace function provider_available(p_provider uuid, p_during tstzrange) returns boolean
language sql stable security definer set search_path = public as $$
  select
    (
      exists (select 1 from provider_shifts s where s.provider_id = p_provider and s.during @> p_during)
      or exists (
        select 1 from availability_rules r
        where r.provider_id = p_provider
          and r.weekday = extract(isodow from lower(p_during) at time zone 'Europe/Warsaw')
          and (lower(p_during) at time zone 'Europe/Warsaw')::date = (upper(p_during) at time zone 'Europe/Warsaw')::date
          and r.start_time <= (lower(p_during) at time zone 'Europe/Warsaw')::time
          and r.end_time >= (upper(p_during) at time zone 'Europe/Warsaw')::time
      )
    )
    and not exists (
      select 1 from availability_exceptions e where e.provider_id = p_provider and e.during && p_during
    );
$$;

-- Rezerwacja masażu: jak w 0001 + sprawdzenie, czy masażysta pracuje i czy robi ten masaż.
create or replace function book_appointment(
  p_service uuid, p_resource uuid, p_provider uuid, p_start timestamptz,
  p_addons uuid[] default '{}', p_for_name text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  svc services;
  res resources;
  extra int;
  b_id uuid;
  a uuid;
  v_end timestamptz;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  select * into svc from services where id = p_service and active;
  select * into res from resources where id = p_resource and active;
  if svc.id is null or res.id is null then raise exception 'Usługa lub gabinet niedostępne'; end if;
  if p_start < now() then raise exception 'Termin w przeszłości'; end if;
  select coalesce(sum(extra_minutes), 0) into extra from addons where id = any(p_addons);
  v_end := p_start + make_interval(mins => svc.duration_minutes + extra);

  if p_provider is not null then
    if not exists (select 1 from providers where id = p_provider and active) then
      raise exception 'Masażysta niedostępny';
    end if;
    if exists (select 1 from service_providers where service_id = p_service)
       and not exists (select 1 from service_providers where service_id = p_service and provider_id = p_provider) then
      raise exception 'Ten masażysta nie wykonuje tego masażu';
    end if;
    if not provider_available(p_provider, tstzrange(p_start, v_end, '[)')) then
      raise exception 'Masażysta nie pracuje w tym czasie. Wybierz inną godzinę.';
    end if;
  end if;

  insert into bookings (location_id, client_id, booked_for_name, status)
    values (res.location_id, auth.uid(), p_for_name,
            case when svc.requires_approval then 'pending'::booking_status else 'confirmed' end)
    returning id into b_id;
  insert into booking_items (booking_id, service_id, unit_price) values (b_id, p_service, svc.price);
  foreach a in array p_addons loop
    insert into booking_items (booking_id, addon_id, unit_price)
      select b_id, id, price from addons where id = a;
  end loop;
  -- Bufor blokuje gabinet, ale nie osobę. Konflikt = wyjątek exclusion_violation.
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

-- Nie można usunąć ani skrócić dyżuru, na który są już zapisani klienci.
create or replace function protect_booked_shift() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (
    select 1 from resource_reservations rr
    where rr.provider_id = old.provider_id and rr.active
      and rr.during && old.during
      and (tg_op = 'DELETE' or not new.during @> rr.during)
  ) then
    raise exception 'Masz w tym czasie klientów — najpierw przenieś ich wizyty.';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger protect_booked_shift before update or delete on provider_shifts
  for each row execute function protect_booked_shift();
