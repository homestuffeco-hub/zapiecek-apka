-- 0003: edytowalny katalog masaży i masażystów (panel właściciela).
-- Zasady:
--  * właściciel sam dodaje, nazywa, opisuje, wycenia, ukrywa i usuwa masaże — bez programisty,
--  * jeden masaż może mieć kilka wariantów (np. 60 min / 90 min) z własną ceną,
--  * „usuń” = archiwum (archived_at), żeby nie zepsuć historii rezerwacji; cena w rezerwacji jest zapamiętana,
--  * wszystko ma location_id — gotowe pod wiele obiektów / sprzedaż aplikacji innym salonom.

-- Kategorie (np. Relaks, Terapeutyczne, Twarz i stopy, Rytuały)
create table service_categories (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  sort int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index on service_categories (location_id, sort);

alter table services
  add column category_id uuid references service_categories(id) on delete set null,
  add column short_description text check (short_description is null or length(short_description) <= 120),
  add column badge text check (badge in ('new', 'popular', 'promo')),
  add column image_url text,
  add column archived_at timestamptz,
  add column updated_at timestamptz not null default now();
create index on services (location_id, category_id, sort) where archived_at is null;

-- Warianty: czas + cena. Rezerwuje się zawsze konkretny wariant.
create table service_variants (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references services(id) on delete cascade,
  label text, -- opcjonalnie, np. „plecy” / „całe ciało”; domyślnie pokazujemy czas
  duration_minutes int not null check (duration_minutes between 5 and 480),
  price numeric(10,2) check (price is null or price >= 0),
  sort int not null default 0,
  active boolean not null default true
);
create index on service_variants (service_id, sort);

alter table booking_items add column variant_id uuid references service_variants(id);

-- Masażyści: kolejność, kolor w kalendarzu, „robi wszystkie masaże” albo wybrane (service_providers).
alter table providers
  add column sort int not null default 0,
  add column color text,
  add column all_services boolean not null default true,
  add column updated_at timestamptz not null default now();

-- updated_at automatycznie
create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end; $$;
create trigger services_touch before update on services for each row execute function touch_updated_at();
create trigger providers_touch before update on providers for each row execute function touch_updated_at();

-- RLS
alter table service_categories enable row level security;
alter table service_variants enable row level security;
create policy public_read on service_categories for select using (active);
create policy public_read on service_variants for select using (active);
create policy admin_all on service_categories for all using (is_admin()) with check (is_admin());
create policy admin_all on service_variants for all using (is_admin()) with check (is_admin());
-- klient nie widzi zarchiwizowanych masaży
drop policy public_read on services;
create policy public_read on services for select using (active and archived_at is null);

-- Czy masażysta wykonuje dany masaż
create or replace function provider_does_service(p_provider uuid, p_service uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from providers p
    where p.id = p_provider and p.active
      and (p.all_services or exists (select 1 from service_providers sp where sp.provider_id = p.id and sp.service_id = p_service))
  );
$$;

-- Rezerwacja masażu z wariantem (czas i cena z wariantu). Zastępuje wersję z 0002.
drop function book_appointment(uuid, uuid, uuid, timestamptz, uuid[], text);
create function book_appointment(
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
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  select * into svc from services where id = p_service and active and archived_at is null;
  select * into res from resources where id = p_resource and active;
  if svc.id is null or res.id is null then raise exception 'Usługa lub gabinet niedostępne'; end if;
  if p_variant is not null then
    select * into var from service_variants where id = p_variant and service_id = p_service and active;
    if var.id is null then raise exception 'Wybrany wariant jest niedostępny'; end if;
    dur := var.duration_minutes; price := var.price;
  else
    dur := svc.duration_minutes; price := svc.price;
  end if;
  if p_start < now() then raise exception 'Termin w przeszłości'; end if;
  select coalesce(sum(extra_minutes), 0) into extra from addons where id = any(p_addons);
  v_end := p_start + make_interval(mins => dur + extra);

  if p_provider is not null then
    if not provider_does_service(p_provider, p_service) then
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
  insert into booking_items (booking_id, service_id, variant_id, unit_price) values (b_id, p_service, p_variant, price);
  foreach a in array p_addons loop
    insert into booking_items (booking_id, addon_id, unit_price)
      select b_id, id, addons.price from addons where id = a;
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

-- Bezpieczne „usuń” z panelu: masaż z historią rezerwacji idzie do archiwum, bez historii — kasujemy naprawdę.
create or replace function remove_service(p_service uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Tylko właściciel'; end if;
  if exists (select 1 from booking_items where service_id = p_service) then
    update services set archived_at = now(), active = false where id = p_service;
    return 'archived';
  end if;
  begin
    delete from services where id = p_service;
    return 'deleted';
  exception when foreign_key_violation then -- np. lista oczekujących na ten masaż
    update services set archived_at = now(), active = false where id = p_service;
    return 'archived';
  end;
end;
$$;
