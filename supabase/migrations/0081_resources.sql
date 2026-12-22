-- Batch 11 (W6): the owner manages the resources - massage rooms, saunas, hot tub - in the Panel instead of asking for a change in the database.
-- New: order (resources.sort), admin_resources / admin_save_resource / admin_move_resource / admin_archive_resource (hiding = active false,
-- the history keeps the name). Changed: admin_save_rental_settings (a price list item may point to a sauna, information only - a rental
-- still blocks the whole sauna zone) and app_catalog (rooms in the owner's order, new key saunas). No rows are created here.

alter table resources add column if not exists sort int not null default 0;
comment on column resources.sort is 'Order within the kind (0081), set by the owner; equal numbers go by name';

-- Numbers the resources of every kind 1, 2, 3... in the current order (new installations start with zeros from the seed).
create or replace function resource_renumber() returns void
language sql security definer set search_path = public as $$
  update resources r set sort = x.rn
    from (select id, row_number() over (partition by location_id, kind order by sort, name, id)::int as rn from resources) x
    where r.id = x.id and r.sort <> x.rn;
$$;
revoke all on function resource_renumber() from public, anon, authenticated;
select resource_renumber();

-- Whole number from JSON; anything else (also null and out of range) = the given message.
create or replace function resource_number(p jsonb, k text, p_min int, p_max int, p_error text) returns int
language plpgsql immutable set search_path = public as $$
declare v int;
begin
  begin
    v := btrim(p->>k)::int;
  exception when others then
    v := null;
  end;
  if v is null or v < p_min or v > p_max then raise exception '%', p_error; end if;
  return v;
end;
$$;
revoke all on function resource_number(jsonb, text, int, int, text) from public, anon, authenticated;

-- Another active resource of this location with the same name (upper / lower case does not matter).
create or replace function resource_name_taken(p_name text, p_except uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from resources r
    where r.location_id = current_location() and r.active and r.id is distinct from p_except and lower(btrim(r.name)) = lower(btrim(p_name)));
$$;
revoke all on function resource_name_taken(text, uuid) from public, anon, authenticated;

-- =====================================================================
-- Owner: everything on the list, hidden ones included. zone.capacity = the evening limit (edited in the sauna settings).
create or replace function admin_resources() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_loc uuid := current_location();
  v_packages jsonb := rental_settings()->'packages';
begin
  perform assert_owner();
  return jsonb_build_object(
    'venue', (select jsonb_build_object('id', r.id, 'name', r.name) from resources r
              where r.location_id = v_loc and r.kind = 'venue' and r.parent_id is null and r.active order by r.id limit 1),
    'zone', (select jsonb_build_object('id', r.id, 'name', r.name, 'capacity', r.capacity) from sauna_config() c join resources r on r.id = c.zone_id),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'kind', r.kind, 'name', r.name, 'capacity', r.capacity, 'bufferMin', r.buffer_minutes, 'active', r.active,
        'sort', r.sort, 'parentId', r.parent_id,
        'futureVisits', (select count(*) from resource_reservations rr
                         where rr.resource_id = r.id and rr.active and rr.provider_id is not null and upper(rr.during) > now()),
        'packages', coalesce((select jsonb_agg(e.x->>'key' order by e.n) from jsonb_array_elements(v_packages) with ordinality e(x, n)
                              where e.x->>'resourceId' = r.id::text), '[]'::jsonb)
      ) order by r.kind, r.sort, r.name)
      from resources r where r.location_id = v_loc and r.kind not in ('venue', 'zone')), '[]'::jsonb));
end;
$$;
revoke all on function admin_resources() from public, anon;
grant execute on function admin_resources() to authenticated;

-- Keys: id (none = a new resource), kind (new only), name, capacity, bufferMin, active (only true = show again).
-- A missing key keeps the saved value. The parent is set here: rooms under the venue, saunas and the rest under the sauna zone.
create or replace function admin_save_resource(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_loc uuid := current_location();
  v_new boolean;
  r resources;
  v_kind text;
  v_name text;
  v_cap int;
  v_buf int;
  v_parent uuid;
  k text;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('id', 'kind', 'name', 'capacity', 'bufferMin', 'active') then raise exception 'Nieznane pole: %.', k; end if;
  end loop;
  v_new := nullif(btrim(coalesce(p->>'id', '')), '') is null;

  -- one owner's change at a time; the same lock and order as venue_block, so a rental being confirmed and a new room cannot miss each other
  perform 1 from resources where location_id = v_loc order by id for update;

  if not v_new then
    select * into r from resources where id = try_uuid(p->>'id') and location_id = v_loc and kind not in ('venue', 'zone');
    if not found then raise exception 'Nie ma takiego zasobu.'; end if;
  end if;
  v_kind := coalesce(p->>'kind', r.kind::text);
  if v_kind is null or v_kind not in ('massage_room', 'sauna', 'other') then raise exception 'Nieznany rodzaj zasobu.'; end if;
  if not v_new and v_kind <> r.kind::text then raise exception 'Rodzaju zasobu nie da się zmienić.'; end if;
  if p ? 'active' and p->'active' <> 'true'::jsonb then raise exception 'Żeby schować zasób, użyj „Ukryj”.'; end if;

  v_name := btrim(coalesce(case when p ? 'name' then p->>'name' else r.name end, ''));
  if char_length(v_name) not between 2 and 40 then raise exception 'Nazwa: od 2 do 40 znaków.'; end if;
  if resource_name_taken(v_name, r.id) then raise exception 'Taki zasób już jest.'; end if;
  v_cap := case when p ? 'capacity' then resource_number(p, 'capacity', 1, 200, 'Pojemność: wpisz liczbę od 1 do 200.') else coalesce(r.capacity, 1) end;
  v_buf := case when p ? 'bufferMin' then resource_number(p, 'bufferMin', 0, 600, 'Czas sprzątania: od 0 do 600 minut.') else coalesce(r.buffer_minutes, 0) end;

  if not v_new then
    update resources set name = v_name, capacity = v_cap, buffer_minutes = v_buf, active = active or p ? 'active' where id = r.id;
    return admin_resources();
  end if;

  if v_kind = 'massage_room' then
    select x.id into v_parent from resources x where x.location_id = v_loc and x.kind = 'venue' and x.parent_id is null and x.active order by x.id limit 1;
    if v_parent is null then raise exception 'Brak zasobu „cały obiekt”.'; end if;
  else
    select c.zone_id into v_parent from sauna_config() c;
    if v_parent is null then raise exception 'Sauna nie jest jeszcze skonfigurowana.'; end if;
  end if;
  perform resource_renumber();
  insert into resources (location_id, parent_id, kind, name, capacity, buffer_minutes, sort)
    values (v_loc, v_parent, v_kind::resource_kind, v_name, v_cap, v_buf,
            coalesce((select max(x.sort) from resources x where x.location_id = v_loc and x.kind = v_kind::resource_kind), 0) + 1)
    returning * into r;
  -- rentals confirmed earlier (whole venue / sauna zone) cover the new place too
  insert into resource_reservations (booking_id, resource_id, provider_id, during, active)
    select rr.booking_id, r.id, null, rr.during, true
    from resource_reservations rr
    where rr.resource_id = v_parent and rr.active and rr.provider_id is null and upper(rr.during) > now();
  return admin_resources();
end;
$$;
revoke all on function admin_save_resource(jsonb) from public, anon;
grant execute on function admin_save_resource(jsonb) to authenticated;

-- Order within the kind: p_dir -1 = up, 1 = down; nothing happens at the edge. Hidden ones keep their place on the owner's list.
create or replace function admin_move_resource(p_id uuid, p_dir int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_loc uuid := current_location();
  r resources;
  o resources;
begin
  perform assert_owner();
  if p_dir is null or p_dir not in (-1, 1) then raise exception 'Nieprawidłowy kierunek.'; end if;
  perform 1 from resources where location_id = v_loc order by id for update;
  perform resource_renumber();
  select * into r from resources where id = p_id and location_id = v_loc and kind not in ('venue', 'zone');
  if not found then raise exception 'Nie ma takiego zasobu.'; end if;
  select * into o from resources where location_id = v_loc and kind = r.kind and sort = r.sort + p_dir;
  if found then
    update resources set sort = case when id = r.id then o.sort else r.sort end where id in (r.id, o.id);
  end if;
  return admin_resources();
end;
$$;
revoke all on function admin_move_resource(uuid, int) from public, anon;
grant execute on function admin_move_resource(uuid, int) to authenticated;

-- { id, active: false } hides, { id, active: true } brings back. Hidden rooms stay in resource_tree, so rentals keep blocking them
-- and bringing one back is safe. Returns admin_resources() + unlinkedPackages (price list items that pointed to the hidden sauna).
create or replace function admin_archive_resource(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_loc uuid := current_location();
  r resources;
  v_n int;
  v_unlinked jsonb := '[]'::jsonb;
  v_packages jsonb;
  k text;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('id', 'active') then raise exception 'Nieznane pole: %.', k; end if;
  end loop;
  if jsonb_typeof(p->'active') is distinct from 'boolean' then raise exception 'Nieprawidłowe dane.'; end if;
  perform 1 from resources where location_id = v_loc order by id for update;
  select * into r from resources where id = try_uuid(p->>'id') and location_id = v_loc;
  if not found then raise exception 'Nie ma takiego zasobu.'; end if;
  if r.kind in ('venue', 'zone') then raise exception 'Tego zasobu nie da się ukryć.'; end if;

  if (p->>'active')::boolean then
    if resource_name_taken(r.name, r.id) then raise exception 'Taki zasób już jest.'; end if;
    update resources set active = true where id = r.id;
    return admin_resources() || jsonb_build_object('unlinkedPackages', v_unlinked);
  end if;

  if r.kind = 'massage_room' and r.active then
    select count(*) into v_n from resource_reservations rr
      where rr.resource_id = r.id and rr.active and rr.provider_id is not null and upper(rr.during) > now();
    if v_n > 0 then raise exception 'Na ten gabinet są jeszcze % wizyt. Przenieś je albo odwołaj.', v_n; end if;
    if not exists (select 1 from resources x where x.location_id = v_loc and x.kind = 'massage_room' and x.active and x.id <> r.id) then
      raise exception 'Musi zostać przynajmniej jeden gabinet.';
    end if;
  elsif r.kind in ('sauna', 'other') then
    perform 1 from locations where id = v_loc for no key update;
    v_packages := rental_settings()->'packages';
    select coalesce(jsonb_agg(e.x->>'key' order by e.n), '[]'::jsonb) into v_unlinked
      from jsonb_array_elements(v_packages) with ordinality e(x, n) where e.x->>'resourceId' = r.id::text;
    if v_unlinked <> '[]'::jsonb then
      select jsonb_agg(case when e.x->>'resourceId' = r.id::text then e.x || '{"resourceId": null}' else e.x end order by e.n) into v_packages
        from jsonb_array_elements(v_packages) with ordinality e(x, n);
      update locations set settings = jsonb_set(settings, '{rental,packages}', v_packages) where id = v_loc;
    end if;
  end if;
  update resources set active = false where id = r.id;
  return admin_resources() || jsonb_build_object('unlinkedPackages', v_unlinked);
end;
$$;
revoke all on function admin_archive_resource(jsonb) from public, anon;
grant execute on function admin_archive_resource(jsonb) to authenticated;

-- =====================================================================
-- Last definition: 0073. Only change: resourceId of a price list item.
create or replace function admin_save_rental_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cur jsonb := rental_settings();
  e jsonb;
  v_pk jsonb := '[]'::jsonb;
  v_keys text[] := '{}';
  v_key text; v_name text; v_desc text; v_mode text;
  v_price int; v_hours int; v_full int; v_fullh int;
  v_from time; v_to time;
  v_intro text := btrim(coalesce(p->>'intro', cur->>'intro'));
  v_hb jsonb;
  v_day text; v_val jsonb; v_f time; v_t time;
  v_days text[] := array['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'];
  v jsonb;
  v_res jsonb; v_link jsonb; v_rid uuid;
begin
  perform assert_owner();
  if length(v_intro) > 600 then raise exception 'Opis może mieć najwyżej 600 znaków.'; end if;
  begin
    v_from := coalesce(p->>'openFrom', cur->>'openFrom')::time;
    v_to := coalesce(p->>'openTo', cur->>'openTo')::time;
  exception when others then
    raise exception 'Godziny wynajmu wpisz jak 10:00.';
  end;
  if v_to <= v_from then raise exception 'Koniec godzin wynajmu musi być później niż początek.'; end if;
  if p ? 'packages' then
    if jsonb_typeof(p->'packages') <> 'array' or jsonb_array_length(p->'packages') > 10 then raise exception 'Najwyżej 10 pozycji w cenniku.'; end if;
    -- 0081: linked saunas stay as they are until this save ends (the same order as in admin_archive_resource)
    perform 1 from resources where location_id = current_location() and kind in ('sauna', 'other') order by id for share;
    for e in select x from jsonb_array_elements(p->'packages') x loop
      v_key := coalesce(nullif(btrim(e->>'key'), ''), 'p' || (cardinality(v_keys) + 1));
      if v_key !~ '^[a-z0-9-]{1,20}$' then raise exception 'Nieprawidłowy klucz pozycji.'; end if;
      if v_key = any(v_keys) then raise exception 'Dwie pozycje mają ten sam klucz.'; end if;
      v_keys := v_keys || v_key;
      v_name := btrim(coalesce(e->>'name', ''));
      if length(v_name) < 2 or length(v_name) > 60 then raise exception 'Nazwa pozycji: od 2 do 60 znaków.'; end if;
      v_desc := btrim(coalesce(e->>'description', ''));
      if length(v_desc) > 300 then raise exception '%: opis może mieć najwyżej 300 znaków.', v_name; end if;
      v_mode := coalesce(e->>'whisks', 'none');
      if v_mode not in ('none', 'free', 'paid') then raise exception '%: witki — brak, gratis albo płatne.', v_name; end if;
      v_price := rental_int(e, 'price', v_name || ' — cena', 0, 20000, false);
      v_hours := rental_int(e, 'hours', v_name || ' — godziny', 1, 12, false);
      v_full := rental_int(e, 'fullPeople', v_name || ' — komplet osób', 1, 100);
      v_fullh := rental_int(e, 'fullHours', v_name || ' — godziny w komplecie', 1, 12);
      -- 0081: resourceId - the sauna this item is about (information only); no key (an older app) = the saved link of the item stays
      v_link := '{}'::jsonb;
      if e ? 'resourceId' then
        v_res := e->'resourceId';
      else
        v_res := (select o->'resourceId' from jsonb_array_elements(cur->'packages') o where o->>'key' = nullif(btrim(e->>'key'), '') limit 1);
      end if;
      if v_res is not null then
        v_rid := (select r.id from resources r
          where r.id = try_uuid(v_res #>> '{}') and r.location_id = current_location() and r.active and r.kind in ('sauna', 'other'));
        if v_rid is null and e ? 'resourceId' and jsonb_typeof(v_res) <> 'null' then raise exception 'Wybierz saunę albo jacuzzi z listy zasobów.'; end if;
        v_link := jsonb_build_object('resourceId', v_rid);
      end if;
      v_pk := v_pk || (jsonb_build_object('key', v_key, 'name', v_name, 'description', v_desc,
        'visible', coalesce((e->>'visible')::boolean, true), 'price', v_price, 'hours', v_hours,
        'includedPeople', rental_int(e, 'includedPeople', v_name || ' — osób w cenie', 1, 100),
        'extraPerson', coalesce(rental_int(e, 'extraPerson', v_name || ' — dopłata za osobę', 0, 2000), 0),
        'freeEvery', rental_int(e, 'freeEvery', v_name || ' — co która osoba gratis', 2, 100),
        'maxPeople', rental_int(e, 'maxPeople', v_name || ' — najwięcej osób', 1, 100),
        'whisks', v_mode,
        'whiskSetPrice', coalesce(rental_int(e, 'whiskSetPrice', v_name || ' — cena zestawu witek', 0, 1000), 0),
        'whiskSetCount', coalesce(rental_int(e, 'whiskSetCount', v_name || ' — witek w zestawie', 1, 20), 2),
        'whiskExtra', coalesce(rental_int(e, 'whiskExtra', v_name || ' — każda kolejna witka', 0, 200), 0),
        'fullPeople', v_full, 'fullHours', case when v_full is null then null else v_fullh end) || v_link);
    end loop;
  else
    v_pk := cur->'packages';
  end if;
  -- 0073: hours per weekday
  if p ? 'hoursByDay' then
    if jsonb_typeof(p->'hoursByDay') <> 'object' then raise exception 'Godziny na dni tygodnia mają zły format.'; end if;
    v_hb := '{}'::jsonb;
    for v_day, v_val in select key, value from jsonb_each(p->'hoursByDay') loop
      if v_day !~ '^[1-7]$' then raise exception 'Godziny na dni tygodnia mają zły format.'; end if;
      if jsonb_typeof(v_val) = 'null' then
        v_hb := v_hb || jsonb_build_object(v_day, 'null'::jsonb);
        continue;
      end if;
      if jsonb_typeof(v_val) <> 'array' or jsonb_array_length(v_val) <> 2
         or jsonb_typeof(v_val->0) <> 'string' or jsonb_typeof(v_val->1) <> 'string' then
        raise exception 'Godziny dla dnia „%” są nieprawidłowe.', v_days[v_day::int];
      end if;
      begin
        v_f := (v_val->>0)::time;
        v_t := (v_val->>1)::time;
      exception when others then
        raise exception 'Godziny dla dnia „%” są nieprawidłowe.', v_days[v_day::int];
      end;
      if v_f >= v_t then raise exception 'Godziny dla dnia „%” są nieprawidłowe.', v_days[v_day::int]; end if;
      if v_f < v_from or v_t > v_to then
        raise exception 'Godziny dla dnia „%” muszą mieścić się w ogólnych godzinach wynajmu %–%.',
          v_days[v_day::int], to_char(v_from, 'HH24:MI'), to_char(v_to, 'HH24:MI');
      end if;
      v_hb := v_hb || jsonb_build_object(v_day, jsonb_build_array(to_char(v_f, 'HH24:MI'), to_char(v_t, 'HH24:MI')));
    end loop;
  else
    -- No key (an older app, or only the general hours changed): the saved days stay, trimmed to the general hours being
    -- saved, so app_rental never advertises hours that submit_private_sauna refuses. A day left with no time inside them
    -- drops back to the general hours; null (no rental that day) stays.
    v_hb := '{}'::jsonb;
    for v_day, v_val in select key, value from jsonb_each(case when jsonb_typeof(cur->'hoursByDay') = 'object' then cur->'hoursByDay' else '{}'::jsonb end) loop
      if jsonb_typeof(v_val) <> 'array' then
        v_hb := v_hb || jsonb_build_object(v_day, v_val);
        continue;
      end if;
      v_f := greatest((v_val->>0)::time, v_from);
      v_t := least((v_val->>1)::time, v_to);
      if v_f < v_t then
        v_hb := v_hb || jsonb_build_object(v_day, jsonb_build_array(to_char(v_f, 'HH24:MI'), to_char(v_t, 'HH24:MI')));
      end if;
    end loop;
  end if;
  v := jsonb_build_object(
    'enabled', coalesce((p->>'enabled')::boolean, (cur->>'enabled')::boolean, true),
    'intro', v_intro, 'openFrom', to_char(v_from, 'HH24:MI'), 'openTo', to_char(v_to, 'HH24:MI'),
    'minHoursAhead', coalesce(rental_int(p, 'minHoursAhead', 'Najpóźniej przed terminem (h)', 0, 168), (cur->>'minHoursAhead')::int),
    'maxDaysAhead', coalesce(rental_int(p, 'maxDaysAhead', 'Najdalej do przodu (dni)', 7, 365), (cur->>'maxDaysAhead')::int),
    'hoursByDay', v_hb,
    'packages', v_pk);
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{rental}', v) where id = current_location();
  return v;
end;
$$;
revoke all on function admin_save_rental_settings(jsonb) from public, anon;
grant execute on function admin_save_rental_settings(jsonb) to authenticated;

-- =====================================================================
-- Last definition: 0077. Only changes: rooms in the owner's order and the key saunas.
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
        'badge', s.badge, 'providerId', s.provider_id, 'photos', to_jsonb(s.photos), 'visible', s.active, 'archived', s.archived_at is not null,
        'variants', coalesce((
          select jsonb_agg(jsonb_build_object('id', v.id, 'minutes', v.duration_minutes, 'price', v.price, 'label', v.label, 'providerId', v.provider_id)
                           order by v.sort, v.duration_minutes)
          from service_variants v where v.service_id = s.id and v.active), '[]'::jsonb)
      ) order by s.sort, s.name)
      from services s
      where s.category = 'masaz' and (p_include_hidden or (s.active and s.archived_at is null
              and (s.provider_id is null or exists (select 1 from providers o where o.id = s.provider_id and o.active))))), '[]'::jsonb),
    'therapists', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.display_name, 'bio', coalesce(p.bio, ''), 'external', p.is_external,
        'active', p.active, 'allServices', p.all_services, 'color', coalesce(p.color, '#8A7B6E'),
        'about', coalesce(p.about, ''), 'photo', p.photo_path, 'cover', p.cover_path, 'selfManage', p.self_manage, 'profileBg', p.profile_bg,
        'gallery', p.gallery, 'certificates', p.certificates, 'specialties', p.specialties, 'languages', p.languages,
        'texts', coalesce((select jsonb_object_agg(x.service_id, jsonb_build_object('short', coalesce(x.short_description, ''), 'description', coalesce(x.description, '')))
                           from provider_service_texts x where x.provider_id = p.id), '{}'::jsonb),
        'prices', coalesce((select jsonb_object_agg(pv.variant_id, jsonb_build_object('price', pv.price, 'offered', pv.offered))
                            from provider_variant_prices pv where pv.provider_id = p.id), '{}'::jsonb),
        'serviceIds', coalesce((select jsonb_agg(sp.service_id) from service_providers sp where sp.provider_id = p.id), '[]'::jsonb),
        'hours', (select jsonb_object_agg((r.weekday % 7)::text,
                    jsonb_build_array(to_char(r.start_time, 'HH24:MI'), to_char(r.end_time, 'HH24:MI')))
                  from availability_rules r where r.provider_id = p.id),
        'accountEmail', (select coalesce(pr.email, pr.phone) from profiles pr where pr.id = p.profile_id)
      ) order by p.sort, p.display_name)
      from providers p where p_include_hidden or p.active), '[]'::jsonb),
    'rooms', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'bufferMin', r.buffer_minutes) order by r.sort, r.name)
      from resources r where r.kind = 'massage_room' and r.active), '[]'::jsonb),
    'saunas', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'kind', r.kind, 'capacity', r.capacity) order by r.sort, r.name)
      from resources r where r.kind in ('sauna', 'other') and r.active), '[]'::jsonb),
    'priceRules', coalesce((
      select jsonb_agg(price_rule_json(pr) order by price_rule_rank(pr) desc, pr.created_at desc, pr.id)
      from price_rules pr
      where pr.active and pr.location_id = (select l.id from locations l order by l.created_at, l.id limit 1)
        and (pr.ends_on is null or pr.ends_on >= (now() at time zone 'Europe/Warsaw')::date)), '[]'::jsonb)
  );
$$;
revoke all on function app_catalog(boolean) from public;
grant execute on function app_catalog(boolean) to anon, authenticated;
