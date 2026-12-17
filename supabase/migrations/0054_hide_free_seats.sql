-- 0054_hide_free_seats.sql — client feedback (Paweł, 16.12.2026): "dodać funkcję, aby klient nie widział ilości wolnych miejsc".
-- Reason: a guest who sees 20 of 25 seats still free thinks nobody is coming and does not book either.
--   * sessions.hide_seats — hidden by default, also for events added earlier; the owner can show the number per event;
--   * app_events returns "hideSeats", the app then says "Są wolne miejsca" / "Ostatnie miejsca" instead of the number.
-- Older apps ignore the new key and keep working; saving from them does not change the setting.

alter table sessions add column if not exists hide_seats boolean not null default true;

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
               e.is_private or zone_rented(e.resource_id, e.starts_at, e.ends_at) as private,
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

  if v_id is null then
    if v_start <= now() then raise exception 'Wydarzenie musi być w przyszłości.'; end if;
    insert into sessions (service_id, resource_id, title, description, starts_at, ends_at, capacity, price, kind, photos, hide_seats)
      values (v_type, v_res, v_title, v_desc, v_start, v_end, v_cap, v_price, 'event', coalesce(v_photos, '{}'), coalesce(v_hide, true))
      returning id into v_id;
    return v_id;
  end if;

  if v_start <> s.starts_at and v_start <= now() then raise exception 'Nowy termin musi być w przyszłości.'; end if;
  v_taken := session_taken(v_id);
  if v_cap < v_taken then raise exception 'Zapisanych jest już % os. — limit nie może być mniejszy.', v_taken; end if;
  update sessions set service_id = v_type, resource_id = v_res, title = v_title, description = v_desc,
                      starts_at = v_start, ends_at = v_end, capacity = v_cap, price = v_price,
                      photos = coalesce(v_photos, photos), hide_seats = coalesce(v_hide, hide_seats)
    where id = v_id;
  return v_id;
end;
$$;

create or replace function admin_duplicate_event(p_id uuid, p_days int default 7) returns uuid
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
    'capacity', s.capacity, 'price', s.price, 'hideSeats', s.hide_seats));
  update sessions set photos = s.photos where id = v_new;
  return v_new;
end;
$$;
