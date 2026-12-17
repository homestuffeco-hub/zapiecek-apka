-- 0045_event_types.sql — client feedback 17.12.2026 (#3): "dodać funkcję dodawania rodzajów i wydarzeń".
-- The owner manages event types himself (until now three fixed ones from the seed): add, rename, description,
-- default length and price, health statement, hide, reorder, delete (archive when events used it).
-- And repeats an event on another date in one tap.

create or replace function admin_event_types() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'short', coalesce(t.short_description, ''), 'description', coalesce(t.description, ''),
      'minutes', t.duration_minutes, 'price', t.price, 'health', t.requires_health_statement, 'visible', t.active, 'sort', t.sort,
      'events', (select count(*) from sessions s where s.service_id = t.id and s.kind = 'event'),
      'upcoming', (select count(*) from sessions s where s.service_id = t.id and s.kind = 'event' and not s.cancelled and s.ends_at > now())
    ) order by t.sort, t.name)
    from services t where t.location_id = current_location() and t.category = 'wydarzenie' and t.archived_at is null), '[]'::jsonb);
end;
$$;
revoke all on function admin_event_types() from public, anon;
grant execute on function admin_event_types() to authenticated;

-- {id?, name, short, description, minutes (domyślny czas), price (domyślna cena, puste = brak), health, visible}
create or replace function admin_save_event_type(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_name text := btrim(coalesce(p->>'name', ''));
  v_short text := nullif(btrim(coalesce(p->>'short', '')), '');
  v_desc text := nullif(btrim(coalesce(p->>'description', '')), '');
  v_min int;
  v_price numeric(10,2);
  v_health boolean := coalesce((p->>'health')::boolean, false);
  v_visible boolean := coalesce((p->>'visible')::boolean, true);
begin
  perform assert_owner();
  if length(v_name) < 2 then raise exception 'Nazwa rodzaju: co najmniej 2 znaki.'; end if;
  if length(v_name) > 60 then raise exception 'Nazwa rodzaju: najwyżej 60 znaków.'; end if;
  if length(v_short) > 160 then raise exception 'Krótki opis: najwyżej 160 znaków.'; end if;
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
revoke all on function admin_save_event_type(jsonb) from public, anon;
grant execute on function admin_save_event_type(jsonb) to authenticated;

-- kolejność: p_dir = -1 (wyżej) albo 1 (niżej)
create or replace function admin_move_event_type(p_id uuid, p_dir int) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_pos int;
  v_n int;
  v_other uuid;
begin
  perform assert_owner();
  if p_dir not in (-1, 1) then raise exception 'Nieprawidłowy kierunek.'; end if;
  -- numerujemy po kolei (naprawia też ewentualne równe numery), potem zamieniamy sąsiadów
  update services s set sort = 200 + x.rn
    from (select id, row_number() over (order by sort, name) rn from services
          where location_id = current_location() and category = 'wydarzenie' and archived_at is null) x
    where s.id = x.id;
  select sort - 200 into v_pos from services where id = p_id and location_id = current_location() and category = 'wydarzenie' and archived_at is null;
  if v_pos is null then raise exception 'Nie ma takiego rodzaju.'; end if;
  select count(*) into v_n from services where location_id = current_location() and category = 'wydarzenie' and archived_at is null;
  if v_pos + p_dir < 1 or v_pos + p_dir > v_n then return; end if;
  select id into v_other from services where location_id = current_location() and category = 'wydarzenie' and archived_at is null and sort = 200 + v_pos + p_dir;
  update services set sort = 200 + v_pos + p_dir where id = p_id;
  update services set sort = 200 + v_pos where id = v_other;
end;
$$;
revoke all on function admin_move_event_type(uuid, int) from public, anon;
grant execute on function admin_move_event_type(uuid, int) to authenticated;

-- Bez wydarzeń, karnetów i rezerwacji — usuwa; z historią — archiwum. Nadchodzące wydarzenia blokują usunięcie.
create or replace function admin_delete_event_type(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  if not exists (select 1 from services where id = p_id and location_id = current_location() and category = 'wydarzenie' and archived_at is null) then
    raise exception 'Nie ma takiego rodzaju.';
  end if;
  if exists (select 1 from sessions s where s.service_id = p_id and s.kind = 'event' and not s.cancelled and s.ends_at > now()) then
    raise exception 'Ten rodzaj ma nadchodzące wydarzenia — najpierw je odwołaj albo przenieś na inny rodzaj.';
  end if;
  begin
    delete from service_resources where service_id = p_id;
    delete from services where id = p_id;
    return 'deleted';
  exception when foreign_key_violation then
    -- historia (wydarzenia, karnety, bony) zostaje — rodzaj trafia do archiwum
    insert into service_resources (service_id, resource_id)
      select p_id, c.zone_id from sauna_config() c where c.zone_id is not null on conflict do nothing;
    update services set archived_at = now(), active = false where id = p_id;
    return 'archived';
  end;
end;
$$;
revoke all on function admin_delete_event_type(uuid) from public, anon;
grant execute on function admin_delete_event_type(uuid) to authenticated;

-- Powiela wydarzenie o p_days dni (domyślnie tydzień): ten sam rodzaj, nazwa, opis, godziny, limit i cena.
create or replace function admin_duplicate_event(p_id uuid, p_days int default 7) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s sessions;
begin
  perform assert_owner();
  if p_days is null or p_days < 1 or p_days > 366 then raise exception 'Przesunięcie: od 1 do 366 dni.'; end if;
  select * into s from sessions where id = p_id and kind = 'event';
  if not found then raise exception 'Nie ma takiego wydarzenia.'; end if;
  return admin_save_event(jsonb_build_object('typeId', s.service_id, 'title', s.title, 'description', s.description,
    'start', s.starts_at + make_interval(days => p_days), 'end', s.ends_at + make_interval(days => p_days),
    'capacity', s.capacity, 'price', s.price));
end;
$$;
revoke all on function admin_duplicate_event(uuid, int) from public, anon;
grant execute on function admin_duplicate_event(uuid, int) to authenticated;
