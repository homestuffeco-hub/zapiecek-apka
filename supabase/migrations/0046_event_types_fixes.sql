-- 0046_event_types_fixes.sql — audit of 0045 (17.12.2026).
--   * services.short_description is limited to 120 characters in the table: the function allowed 160 (raw database error).
--   * a new event type requires the health statement by default (the app asks every guest for it anyway).
--   * duplicating an event adds days in Warsaw local time, so the hour stays the same across the clock change in March / October.

create or replace function admin_save_event_type(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_name text := btrim(coalesce(p->>'name', ''));
  v_short text := nullif(btrim(coalesce(p->>'short', '')), '');
  v_desc text := nullif(btrim(coalesce(p->>'description', '')), '');
  v_min int;
  v_price numeric(10,2);
  v_health boolean := coalesce((p->>'health')::boolean, true);
  v_visible boolean := coalesce((p->>'visible')::boolean, true);
begin
  perform assert_owner();
  if length(v_name) < 2 then raise exception 'Nazwa rodzaju: co najmniej 2 znaki.'; end if;
  if length(v_name) > 60 then raise exception 'Nazwa rodzaju: najwyżej 60 znaków.'; end if;
  if length(v_short) > 120 then raise exception 'Krótki opis: najwyżej 120 znaków.'; end if;
  if length(v_desc) > 2000 then raise exception 'Opis: najwyżej 2000 znaków.'; end if;
  begin v_min := coalesce(nullif(p->>'minutes', '')::int, 120); exception when others then v_min := null; end;
  if v_min is null or v_min < 15 or v_min > 1440 then raise exception 'Domyślny czas: od 15 minut do 24 godzin.'; end if;
  if nullif(btrim(coalesce(p->>'price', '')), '') is null then
    v_price := null;
  else
    begin v_price := (p->>'price')::numeric; exception when others then raise exception 'Cena musi być liczbą.'; end;
    if v_price < 0 or v_price > 100000 then raise exception 'Cena: od 0 do 100 000 zł.'; end if;
  end if;
  if exists (select 1 from services s where s.location_id = current_location() and s.category = 'wydarzenie' and s.archived_at is null
             and lower(s.name) = lower(v_name) and s.id is distinct from v_id) then
    raise exception 'Rodzaj o takiej nazwie już istnieje.';
  end if;

  if v_id is null then
    insert into services (location_id, name, short_description, description, category, model, duration_minutes, price, active, sort, requires_health_statement)
      values (current_location(), v_name, v_short, v_desc, 'wydarzenie', 'event', v_min, v_price, v_visible,
              coalesce((select max(s.sort) from services s where s.location_id = current_location() and s.category = 'wydarzenie'), 199) + 1, v_health)
      returning id into v_id;
    insert into service_resources (service_id, resource_id)
      select v_id, c.zone_id from sauna_config() c where c.zone_id is not null
      on conflict do nothing;
    return v_id;
  end if;
  update services set name = v_name, short_description = v_short, description = v_desc, duration_minutes = v_min, price = v_price,
                      requires_health_statement = v_health, active = v_visible
    where id = v_id and location_id = current_location() and category = 'wydarzenie' and archived_at is null;
  if not found then raise exception 'Nie ma takiego rodzaju.'; end if;
  return v_id;
end;
$$;

create or replace function admin_duplicate_event(p_id uuid, p_days int default 7) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s sessions;
  v_tz text := coalesce((select timezone from locations where id = current_location()), 'Europe/Warsaw');
begin
  perform assert_owner();
  if p_days is null or p_days < 1 or p_days > 366 then raise exception 'Przesunięcie: od 1 do 366 dni.'; end if;
  select * into s from sessions where id = p_id and kind = 'event';
  if not found then raise exception 'Nie ma takiego wydarzenia.'; end if;
  return admin_save_event(jsonb_build_object('typeId', s.service_id, 'title', s.title, 'description', s.description,
    -- dni liczone w czasie lokalnym (godzina zostaje ta sama przez zmianę czasu)
    'start', ((s.starts_at at time zone v_tz) + make_interval(days => p_days)) at time zone v_tz,
    'end', ((s.ends_at at time zone v_tz) + make_interval(days => p_days)) at time zone v_tz,
    'capacity', s.capacity, 'price', s.price));
end;
$$;
