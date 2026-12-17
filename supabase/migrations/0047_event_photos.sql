-- 0047_event_photos.sql — client feedback 17.12.2026 (#4): "do funkcji dodawania zdjęć do wydarzeń".
-- Photos (up to 30 each, the first is the cover) for events, event types (suggested for new events) and promotions.
-- The owner may also edit past and cancelled events (name, description, price, photos).
-- Photo paths are files the owner uploaded to the public "media" bucket under site/ (same rule as the sauna page).

alter table sessions add column if not exists photos text[] not null default '{}';
alter table services add column if not exists photos text[] not null default '{}';
alter table promotions add column if not exists photos text[] not null default '{}';

-- internal: validates a JSON array of photo paths -> text[] (order kept, duplicates dropped)
create or replace function clean_photo_paths(p jsonb) returns text[]
language plpgsql immutable set search_path = public as $$
declare
  v_out text[] := '{}';
  v_path text;
begin
  if p is null or jsonb_typeof(p) = 'null' then return '{}'; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'Zdjęcia: lista ścieżek.'; end if;
  if jsonb_array_length(p) > 60 then raise exception 'Najwyżej 30 zdjęć.'; end if;
  for v_path in select jsonb_array_elements_text(p) loop
    if v_path !~ '^site/[A-Za-z0-9._/-]{1,120}$' or v_path like '%..%' then raise exception 'Nieprawidłowe zdjęcie.'; end if;
    if not (v_path = any (v_out)) then v_out := v_out || v_path; end if;
  end loop;
  if coalesce(array_length(v_out, 1), 0) > 30 then raise exception 'Najwyżej 30 zdjęć.'; end if;
  return v_out;
end;
$$;
revoke all on function clean_photo_paths(jsonb) from public, anon, authenticated;

-- p_kind: event | type | promotion. Wydarzenie: każde (także minione i odwołane).
create or replace function admin_set_photos(p_kind text, p_id uuid, p_photos jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_photos text[];
begin
  perform assert_owner();
  v_photos := clean_photo_paths(p_photos);
  if p_kind = 'event' then
    update sessions set photos = v_photos where id = p_id and kind = 'event';
  elsif p_kind = 'type' then
    update services set photos = v_photos where id = p_id and location_id = current_location() and category = 'wydarzenie' and archived_at is null;
  elsif p_kind = 'promotion' then
    update promotions set photos = v_photos, updated_at = now() where id = p_id and location_id = current_location() and archived_at is null;
  else
    raise exception 'Nieznany rodzaj.';
  end if;
  if not found then raise exception 'Nie ma takiej pozycji.'; end if;
end;
$$;
revoke all on function admin_set_photos(text, uuid, jsonb) from public, anon;
grant execute on function admin_set_photos(text, uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Wydarzenia dla klientów i właściciela: + zdjęcia (reszta bez zmian względem 0007)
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
        'mine', q.mine, 'waiting', q.waiting, 'meWaiting', q.me_waiting, 'photos', to_jsonb(q.photos),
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
               session_taken(e.id) as taken, coalesce(e.price, t.price) as price, e.cancelled, e.photos,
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

-- Minione i odwołane wydarzenia: właściciel poprawia nazwę, opis i cenę (termin, limit i rodzaj zostają jak były).
-- Reszta funkcji jak w 0007.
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
begin
  perform assert_owner();
  if v_type is null or not exists (select 1 from services where id = v_type and category = 'wydarzenie'
                                     and location_id = current_location() and archived_at is null) then
    raise exception 'Wybierz rodzaj wydarzenia.';
  end if;
  if length(v_title) < 1 then raise exception 'Wpisz nazwę wydarzenia.'; end if;
  if length(v_title) > 80 then raise exception 'Nazwa może mieć najwyżej 80 znaków.'; end if;
  if length(v_desc) > 2000 then raise exception 'Opis może mieć najwyżej 2000 znaków.'; end if;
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
  -- miejsce wydarzenia: strefa przypisana do rodzaju → strefa saun → cały obiekt
  v_res := coalesce(
    (select sr.resource_id from service_resources sr join resources r on r.id = sr.resource_id
     where sr.service_id = v_type and r.active order by (r.kind = 'zone') desc, r.id limit 1),
    (select c.zone_id from sauna_config() c),
    (select id from resources where location_id = current_location() and kind = 'venue' and active order by id limit 1));
  if v_res is null then raise exception 'Najpierw dodaj strefę obiektu.'; end if;

  if v_id is null then
    if v_start <= now() then raise exception 'Wydarzenie musi być w przyszłości.'; end if;
    insert into sessions (service_id, resource_id, title, description, starts_at, ends_at, capacity, price, kind)
      values (v_type, v_res, v_title, v_desc, v_start, v_end, v_cap, v_price, 'event')
      returning id into v_id;
    return v_id;
  end if;

  select * into s from sessions where id = v_id and kind = 'event' for update;
  if not found then raise exception 'Nie ma takiego wydarzenia.'; end if;
  if s.cancelled or s.ends_at <= now() then
    update sessions set title = v_title, description = v_desc, price = v_price where id = v_id;
    return v_id;
  end if;
  if v_start <> s.starts_at and v_start <= now() then raise exception 'Nowy termin musi być w przyszłości.'; end if;
  v_taken := session_taken(v_id);
  if v_cap < v_taken then raise exception 'Zapisanych jest już % os. — limit nie może być mniejszy.', v_taken; end if;
  update sessions set service_id = v_type, resource_id = v_res, title = v_title, description = v_desc,
                      starts_at = v_start, ends_at = v_end, capacity = v_cap, price = v_price
    where id = v_id;
  return v_id;
end;
$$;

-- Powielenie kopiuje też zdjęcia.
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
  v_new := admin_save_event(jsonb_build_object('typeId', s.service_id, 'title', s.title, 'description', s.description,
    'start', ((s.starts_at at time zone v_tz) + make_interval(days => p_days)) at time zone v_tz,
    'end', ((s.ends_at at time zone v_tz) + make_interval(days => p_days)) at time zone v_tz,
    'capacity', s.capacity, 'price', s.price));
  update sessions set photos = s.photos where id = v_new;
  return v_new;
end;
$$;

-- Rodzaje wydarzeń: + zdjęcia (podpowiadane w nowym wydarzeniu)
create or replace function admin_event_types() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'short', coalesce(t.short_description, ''), 'description', coalesce(t.description, ''),
      'minutes', t.duration_minutes, 'price', t.price, 'health', t.requires_health_statement, 'visible', t.active, 'sort', t.sort,
      'photos', to_jsonb(t.photos),
      'events', (select count(*) from sessions s where s.service_id = t.id and s.kind = 'event'),
      'upcoming', (select count(*) from sessions s where s.service_id = t.id and s.kind = 'event' and not s.cancelled and s.ends_at > now())
    ) order by t.sort, t.name)
    from services t where t.location_id = current_location() and t.category = 'wydarzenie' and t.archived_at is null), '[]'::jsonb);
end;
$$;

-- Promocje: + zdjęcia
create or replace function promotion_json(pr promotions) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_used int := (select count(*) from bookings b where b.promotion_id = pr.id and b.promotion_main and b.status in ('pending', 'confirmed'));
  v_today date := voucher_today();
  v_state text;
begin
  v_state := case when not pr.visible then 'hidden'
                  when pr.valid_from is not null and pr.valid_from > v_today then 'scheduled'
                  when pr.valid_to is not null and pr.valid_to < v_today then 'expired'
                  when pr.max_uses is not null and v_used >= pr.max_uses then 'soldout'
                  else 'live' end;
  return jsonb_build_object('id', pr.id, 'title', pr.title, 'body', coalesce(pr.body, ''), 'image', pr.image, 'photos', to_jsonb(pr.photos),
    'serviceId', pr.service_id, 'variantId', pr.variant_id,
    'serviceName', (select s.name from services s where s.id = pr.service_id),
    'minutes', (select v.duration_minutes from service_variants v where v.id = pr.variant_id),
    'eveningMode', pr.evening_mode, 'eveningDates', to_jsonb(pr.evening_dates), 'eveningSeats', pr.evening_seats,
    'price', pr.price, 'validFrom', pr.valid_from, 'validTo', pr.valid_to, 'maxUses', pr.max_uses,
    'used', v_used, 'left', case when pr.max_uses is not null then greatest(pr.max_uses - v_used, 0) end,
    'dukaty', pr.dukaty, 'visible', pr.visible, 'sort', pr.sort, 'state', v_state);
end;
$$;

-- Kopia promocji zachowuje zdjęcia.
create or replace function admin_duplicate_promotion(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_new uuid;
begin
  perform assert_owner();
  insert into promotions (location_id, title, body, image, photos, service_id, variant_id, evening_mode, evening_dates, evening_seats, price,
                          valid_from, valid_to, max_uses, dukaty, visible, sort)
    select location_id, left(title || ' (kopia)', 80), body, image, photos, service_id, variant_id, evening_mode, evening_dates, evening_seats, price,
           valid_from, valid_to, max_uses, dukaty, false, sort
    from promotions where id = p_id and location_id = current_location() and archived_at is null
    returning id into v_new;
  if v_new is null then raise exception 'Nie ma takiej promocji.'; end if;
  return v_new;
end;
$$;
