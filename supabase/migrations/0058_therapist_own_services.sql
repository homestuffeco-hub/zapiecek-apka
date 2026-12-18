-- 0058_therapist_own_services.sql — client feedback 17.12.2026 (Paweł): "masażysta może sam dodać rodzaj masażu, sam zrobić opis
-- i go edytować"; "zmiana koloru tła ciemne/jasne" on the therapist's profile. Rule: a therapist runs their own "small country".
--   * services.provider_id — a massage that belongs to one therapist (null = shared, Zapiecek's); only that person performs it;
--   * provider_service_texts — the therapist's own description of a shared massage, shown to clients only at that person;
--   * service_variants.provider_id — an extra length of a shared massage, offered only by that therapist;
--   * providers.self_manage — the owner's switch per therapist (on by default); the owner can edit everything anyway;
--   * providers.profile_bg — app | light | dark | color; massages get photos (services.photos, 0047).
-- A therapist changes only their own things: provider_target (0025) decides who "me" is, never the client.

alter table services add column if not exists provider_id uuid references providers(id) on delete set null;
create index if not exists services_provider on services (provider_id) where provider_id is not null;
alter table service_variants add column if not exists provider_id uuid references providers(id) on delete set null;
alter table providers add column if not exists self_manage boolean not null default true;
alter table providers add column if not exists profile_bg text not null default 'app' check (profile_bg in ('app', 'light', 'dark', 'color'));

create table if not exists provider_service_texts (
  provider_id uuid not null references providers(id) on delete cascade,
  service_id uuid not null references services(id) on delete cascade,
  short_description text check (length(short_description) <= 120),
  description text check (length(description) <= 4000),
  updated_at timestamptz not null default now(),
  primary key (provider_id, service_id)
);
create index if not exists provider_service_texts_service on provider_service_texts (service_id);
alter table provider_service_texts enable row level security;
drop policy if exists public_read on provider_service_texts;
create policy public_read on provider_service_texts for select using (true); -- opis jest jawny (app_catalog)
revoke all on provider_service_texts from anon, authenticated;
grant select on provider_service_texts to anon, authenticated;

-- Usunięty masażysta: jego masaże do archiwum (nie mogą same stać się ofertą Zapiecka), jego czasy wyłączone.
create or replace function providers_archive_own() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update services set active = false, badge = null, archived_at = coalesce(archived_at, now()) where provider_id = old.id;
  update service_variants set active = false where provider_id = old.id;
  return old;
end;
$$;
revoke all on function providers_archive_own() from public, anon, authenticated;
drop trigger if exists providers_archive_own on providers;
create trigger providers_archive_own before delete on providers for each row execute function providers_archive_own();

create or replace function provider_does_service(p_provider uuid, p_service uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from providers p join services s on s.id = p_service
    where p.id = p_provider and p.active
      and case when s.provider_id is not null then s.provider_id = p.id
               else p.all_services or exists (select 1 from service_providers sp where sp.provider_id = p.id and sp.service_id = s.id) end
  );
$$;

create or replace function provider_offers_variant(p_provider uuid, p_variant uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select offered from provider_variant_prices where provider_id = p_provider and variant_id = p_variant), true)
     and not exists (select 1 from service_variants v where v.id = p_variant and v.provider_id is not null and v.provider_id is distinct from p_provider);
$$;

create or replace function provider_set_does(p_therapist uuid, p_service uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_all_ids uuid[];
  v_cur uuid[];
  v_next uuid[];
  v_is_all boolean;
begin
  if exists (select 1 from services where id = p_service and provider_id is not null) then
    raise exception 'To własny masaż jednej osoby — ukryj go albo usuń, zamiast przełączać.';
  end if;
  select array_agg(id) into v_all_ids from services where category = 'masaz' and archived_at is null and provider_id is null;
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

-- „Kto wykonuje ten masaż” w panelu właściciela: te same zasady co u masażysty
create or replace function admin_set_therapist_does(p_therapist uuid, p_service uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  perform provider_set_does(p_therapist, p_service, p_on);
end;
$$;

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
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'bufferMin', r.buffer_minutes) order by r.name)
      from resources r where r.kind = 'massage_room' and r.active), '[]'::jsonb)
  );
$$;

-- ---------------------------------------------------------------------------------------------
-- Zdjęcia masażu: właściciel z folderu site/, masażysta (i właściciel za niego) z folderu tej osoby.
create or replace function service_photo_paths(p jsonb, p_provider uuid) returns text[]
language plpgsql stable set search_path = public as $$
declare
  v_out text[] := '{}';
  v_path text;
begin
  if p is null or jsonb_typeof(p) = 'null' then return v_out; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'Zdjęcia: lista ścieżek.'; end if;
  for v_path in select jsonb_array_elements_text(p) loop
    if v_path like '%..%' or not (v_path ~ '^site/[A-Za-z0-9._/-]{1,120}$'
        or (p_provider is not null and v_path ~ ('^providers/' || p_provider::text || '/[A-Za-z0-9._-]{1,80}$'))) then
      raise exception 'Nieprawidłowe zdjęcie.';
    end if;
    if not (v_path = any (v_out)) then v_out := v_out || v_path; end if;
  end loop;
  if cardinality(v_out) > 30 then raise exception 'Najwyżej 30 zdjęć.'; end if;
  return v_out;
end;
$$;
revoke all on function service_photo_paths(jsonb, uuid) from public, anon, authenticated;

-- Wspólny zapis masażu (wewnętrzny): p_provider = do kogo należy, null = Zapiecek.
create or replace function service_save(p jsonb, p_provider uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_name text := btrim(coalesce(p->>'name', ''));
  v_short text := btrim(coalesce(p->>'short', ''));
  v_desc text := btrim(coalesce(p->>'description', ''));
  v_badge text := nullif(p->>'badge', '');
  v_visible boolean := coalesce((p->>'visible')::boolean, true);
  v_cat uuid := try_uuid(p->>'categoryId');
  v_variants jsonb := coalesce(p->'variants', '[]'::jsonb);
  v jsonb;
  v_vid uuid;
  v_keep uuid[] := '{}';
  v_sort int := 0;
  v_first_min int;
  v_first_price numeric(10,2);
  v_dup text;
  v_photos text[] := case when p ? 'photos' then service_photo_paths(p->'photos', p_provider) end; -- brak = bez zmian
begin
  if v_name = '' then raise exception 'Wpisz nazwę masażu.'; end if;
  if length(v_name) > 60 then raise exception 'Nazwa jest za długa (max 60 znaków).'; end if;
  if length(v_short) > 120 then raise exception 'Krótki opis jest za długi (max 120 znaków).'; end if;
  if length(v_desc) > 4000 then raise exception 'Pełny opis jest za długi (max 4000 znaków).'; end if;
  if jsonb_typeof(v_variants) <> 'array' or jsonb_array_length(v_variants) = 0 then
    raise exception 'Dodaj przynajmniej jeden czas trwania.';
  end if;
  if v_badge is not null and v_badge not in ('new', 'popular', 'promo') then
    raise exception 'Nieznane oznaczenie: %', v_badge;
  end if;
  for v in select * from jsonb_array_elements(v_variants) loop
    if coalesce((v->>'minutes')::int, 0) not between 5 and 480 then
      raise exception 'Czas masażu musi być od 5 do 480 minut.';
    end if;
    if (v->>'price') is not null and (v->>'price')::numeric < 0 then
      raise exception 'Cena nie może być ujemna.';
    end if;
    if (v->>'price') is not null and (v->>'price')::numeric > 10000 then
      raise exception 'Cena: najwyżej 10 000 zł.';
    end if;
    if length(btrim(coalesce(v->>'label', ''))) > 40 then raise exception 'Nazwa czasu: najwyżej 40 znaków.'; end if;
  end loop;
  if v_id is not null and not exists (select 1 from services where id = v_id) then v_id := null; end if;
  if v_id is not null and not exists (select 1 from services where id = v_id and category = 'masaz' and provider_id is not distinct from p_provider) then
    raise exception 'Nie ma takiego masażu.';
  end if;
  if v_cat is not null and not exists (select 1 from service_categories where id = v_cat) then v_cat := null; end if;

  select name into v_dup from services
   where category = 'masaz' and archived_at is null and lower(name) = lower(v_name) and id is distinct from v_id
     and provider_id is not distinct from p_provider -- każdy masażysta ma własną listę nazw
   limit 1;
  if v_dup is not null then raise exception 'Masaż „%” już istnieje.', v_dup; end if;

  select (x->>'minutes')::int, nullif(x->>'price', '')::numeric into v_first_min, v_first_price
    from jsonb_array_elements(v_variants) x order by (x->>'minutes')::int limit 1;

  if v_id is null then
    insert into services (location_id, category_id, name, short_description, description, category, model,
                          duration_minutes, price, badge, active, sort, requires_health_statement, provider_id, photos)
    values (current_location(), v_cat, v_name, nullif(v_short, ''), nullif(v_desc, ''), 'masaz', 'appointment',
            v_first_min, v_first_price, v_badge, v_visible,
            coalesce((select max(sort) + 1 from services where category = 'masaz'), 0), true, p_provider, coalesce(v_photos, '{}'))
    returning id into v_id;
  else
    update services set category_id = v_cat, name = v_name, short_description = nullif(v_short, ''),
           description = nullif(v_desc, ''), badge = v_badge, active = v_visible,
           duration_minutes = v_first_min, price = v_first_price, photos = coalesce(v_photos, photos)
     where id = v_id;
  end if;

  -- warianty: aktualizuj istniejące, dodaj nowe, usuń brakujące (a te z historią rezerwacji tylko wyłącz)
  for v in select x from jsonb_array_elements(v_variants) x order by (x->>'minutes')::int loop
    v_vid := try_uuid(v->>'id');
    if v_vid is not null and exists (select 1 from service_variants where id = v_vid and service_id = v_id) then
      update service_variants set duration_minutes = (v->>'minutes')::int, price = nullif(v->>'price', '')::numeric,
             label = nullif(btrim(coalesce(v->>'label', '')), ''), sort = v_sort, active = true
       where id = v_vid;
    else
      insert into service_variants (service_id, label, duration_minutes, price, sort)
      values (v_id, nullif(btrim(coalesce(v->>'label', '')), ''), (v->>'minutes')::int, nullif(v->>'price', '')::numeric, v_sort)
      returning id into v_vid;
    end if;
    v_keep := v_keep || v_vid;
    v_sort := v_sort + 1;
  end loop;
  update service_variants set active = false
   where service_id = v_id and not (id = any(v_keep)) and provider_id is null
     and exists (select 1 from booking_items bi where bi.variant_id = service_variants.id);
  delete from service_variants
   where service_id = v_id and not (id = any(v_keep)) and provider_id is null
     and not exists (select 1 from booking_items bi where bi.variant_id = service_variants.id);
  return v_id;
end;
$$;
revoke all on function service_save(jsonb, uuid) from public, anon, authenticated;

create or replace function admin_save_service(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  return service_save(p, (select provider_id from services where id = try_uuid(p->>'id')));
end;
$$;

-- Czyje to masaże i czy wolno je zmieniać. Masażysta: swoje (gdy właściciel nie wyłączył); właściciel: każde, z „id”.
create or replace function provider_can_manage(p jsonb) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid := provider_target(p);
begin
  if not is_owner() and not (select self_manage from providers where id = v_id) then
    raise exception 'Samodzielna zmiana oferty jest teraz wyłączona — napisz do właściciela Zapiecka.';
  end if;
  return v_id;
end;
$$;
revoke all on function provider_can_manage(jsonb) from public, anon, authenticated;

-- Moje własne masaże, także ukryte i z archiwum (p: {id?} — id tylko dla właściciela).
create or replace function therapist_services(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid := provider_target(p);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'categoryId', s.category_id, 'name', s.name, 'short', coalesce(s.short_description, ''),
        'description', coalesce(s.description, ''), 'badge', s.badge, 'visible', s.active, 'archived', s.archived_at is not null,
        'providerId', s.provider_id, 'photos', to_jsonb(s.photos),
        'variants', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'minutes', v.duration_minutes, 'price', v.price, 'label', v.label, 'providerId', v.provider_id)
                                order by v.sort, v.duration_minutes) from service_variants v where v.service_id = s.id and v.active), '[]'::jsonb))
      order by s.archived_at is not null, s.sort, s.name)
    from services s where s.provider_id = v_id and s.category = 'masaz'), '[]'::jsonb);
end;
$$;

-- p: {id?, service: {id?, name, short, description, categoryId, badge, visible, photos, variants: [{id?, minutes, price, label}]}}
create or replace function therapist_save_service(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_can_manage(p);
  v jsonb := p->'service';
begin
  if jsonb_typeof(v) is distinct from 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  if not exists (select 1 from services where id = try_uuid(v->>'id')) and (select count(*) from services where provider_id = v_id) >= 200 then
    raise exception 'Masz już 200 masaży. Usuń te, których nie używasz.';
  end if;
  return service_save(v, v_id);
end;
$$;

-- p: {id?, serviceId, action: show | hide | delete | restore | duplicate | up | down} → duplicate: id kopii, delete: deleted | archived
create or replace function therapist_service_action(p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_can_manage(p);
  a text := p->>'action';
  s services;
  v_new uuid; v_name text; n int := 1;
  ids uuid[]; v_min int; i int; j int;
begin
  select * into s from services where id = try_uuid(p->>'serviceId') and provider_id = v_id and category = 'masaz' for update;
  if not found then raise exception 'Nie ma takiego masażu.'; end if;
  if a in ('show', 'hide') then
    if s.archived_at is not null then raise exception 'Ten masaż jest w archiwum — najpierw go przywróć.'; end if;
    update services set active = (a = 'show') where id = s.id;
  elsif a = 'restore' then
    if exists (select 1 from services x where x.provider_id = v_id and x.archived_at is null and lower(x.name) = lower(s.name) and x.id <> s.id) then
      raise exception 'Masz już masaż „%” — zmień nazwę jednego z nich.', s.name;
    end if;
    update services set archived_at = null, active = false where id = s.id;
  elsif a = 'delete' then
    if not exists (select 1 from booking_items where service_id = s.id) then
      begin
        delete from services where id = s.id;
        return 'deleted';
      exception when foreign_key_violation then null; -- np. karnet albo promocja na ten masaż
      end;
    end if;
    update services set archived_at = now(), active = false, badge = null where id = s.id;
    return 'archived';
  elsif a = 'duplicate' then
    v_name := left(s.name, 52) || ' (kopia)';
    while exists (select 1 from services x where x.provider_id = v_id and x.archived_at is null and lower(x.name) = lower(v_name)) loop
      n := n + 1;
      v_name := left(s.name, 49) || ' (kopia ' || n || ')';
    end loop;
    insert into services (location_id, category_id, name, short_description, description, category, model, duration_minutes, price, badge, active, sort,
                          requires_approval, requires_health_statement, provider_id, photos)
      values (s.location_id, s.category_id, v_name, s.short_description, s.description, s.category, s.model, s.duration_minutes, s.price, null, false, s.sort,
              s.requires_approval, s.requires_health_statement, v_id, s.photos)
      returning id into v_new;
    insert into service_variants (service_id, label, duration_minutes, price, sort)
      select v_new, label, duration_minutes, price, sort from service_variants where service_id = s.id and active;
    return v_new::text;
  elsif a in ('up', 'down') then
    select array_agg(x.id order by x.sort, x.name), min(x.sort) into ids, v_min from services x where x.provider_id = v_id and x.archived_at is null;
    i := array_position(ids, s.id);
    j := i + case when a = 'up' then -1 else 1 end;
    if i is null or j < 1 or j > cardinality(ids) then return 'ok'; end if;
    ids[i] := ids[j];
    ids[j] := s.id;
    update services x set sort = v_min + o.ord - 1 from unnest(ids) with ordinality o(id, ord) where x.id = o.id;
  else
    raise exception 'Nieznana operacja.';
  end if;
  return 'ok';
end;
$$;

-- Własny opis wspólnego masażu; dwa puste pola = wraca opis Zapiecka. p: {id?, serviceId, short, description}
create or replace function therapist_save_text(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_can_manage(p);
  v_service uuid := try_uuid(p->>'serviceId');
  v_short text := nullif(btrim(coalesce(p->>'short', '')), '');
  v_desc text := nullif(btrim(coalesce(p->>'description', '')), '');
begin
  if not exists (select 1 from services where id = v_service and category = 'masaz' and provider_id is null and archived_at is null) then
    raise exception 'Nie ma takiego masażu.';
  end if;
  if length(v_short) > 120 then raise exception 'Krótki opis jest za długi (max 120 znaków).'; end if;
  if length(v_desc) > 4000 then raise exception 'Pełny opis jest za długi (max 4000 znaków).'; end if;
  if v_short is null and v_desc is null then
    delete from provider_service_texts where provider_id = v_id and service_id = v_service;
  else
    insert into provider_service_texts (provider_id, service_id, short_description, description) values (v_id, v_service, v_short, v_desc)
      on conflict (provider_id, service_id) do update set short_description = excluded.short_description, description = excluded.description, updated_at = now();
  end if;
end;
$$;

-- Własny czas wspólnego masażu. p: {id?, serviceId, variantId?, minutes, price, remove?}
create or replace function therapist_save_variant(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_can_manage(p);
  v_service uuid := try_uuid(p->>'serviceId');
  v_var uuid := try_uuid(p->>'variantId');
  v_min int; v_price numeric(10,2);
begin
  if not exists (select 1 from services where id = v_service and category = 'masaz' and provider_id is null and archived_at is null) then
    raise exception 'Nie ma takiego masażu.';
  end if;
  if v_var is not null and not exists (select 1 from service_variants where id = v_var and service_id = v_service and provider_id = v_id) then
    raise exception 'Nie ma takiego czasu.';
  end if;
  if coalesce((p->>'remove') = 'true', false) then
    if v_var is null then raise exception 'Nie ma takiego czasu.'; end if;
    if not exists (select 1 from booking_items where variant_id = v_var) then
      begin
        delete from service_variants where id = v_var;
        return null;
      exception when foreign_key_violation then null;
      end;
    end if;
    update service_variants set active = false where id = v_var;
    return null;
  end if;
  begin
    v_min := (p->>'minutes')::int;
    v_price := nullif(p->>'price', '')::numeric;
  exception when others then raise exception 'Czas i cena muszą być liczbami.';
  end;
  if v_min is null or v_min not between 5 and 480 then raise exception 'Czas masażu musi być od 5 do 480 minut.'; end if;
  if v_price is null or v_price < 0 or v_price > 10000 then raise exception 'Wpisz cenę od 0 do 10 000 zł.'; end if;
  if exists (select 1 from service_variants v where v.service_id = v_service and v.active and v.duration_minutes = v_min
             and (v.provider_id is null or v.provider_id = v_id) and v.id is distinct from v_var) then
    raise exception 'Ten masaż ma już czas % min — zmień tam swoją cenę.', v_min;
  end if;
  if v_var is null then
    insert into service_variants (service_id, duration_minutes, price, sort, provider_id)
      values (v_service, v_min, v_price, coalesce((select max(sort) + 1 from service_variants where service_id = v_service), 0), v_id)
      returning id into v_var;
  else
    update service_variants set duration_minutes = v_min, price = v_price, active = true where id = v_var;
    delete from provider_variant_prices where provider_id = v_id and variant_id = v_var;
  end if;
  return v_var;
end;
$$;

-- Zdjęcia w folderze masażysty, których nic już nie używa od doby — aplikacja usuwa je z kosza.
create or replace function therapist_unused_photos() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid := my_provider_id();
begin
  if v_id is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x.name) from (
    select o.name from storage.objects o
    where o.bucket_id = 'media' and o.name like 'providers/' || v_id || '/%' and o.created_at < now() - interval '1 day'
      and not exists (select 1 from providers p where p.photo_path = o.name or p.cover_path = o.name)
      and not exists (select 1 from services s where o.name = any (s.photos))
    order by o.created_at limit 100) x), '[]'::jsonb);
end;
$$;

-- Przełącznik właściciela „Sam zarządza swoją ofertą”
create or replace function admin_set_therapist_self(p_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  update providers set self_manage = coalesce(p_on, true) where id = p_id;
  if not found then raise exception 'Nie ma takiego masażysty.'; end if;
end;
$$;

create or replace function therapist_save_profile(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_mine uuid := my_provider_id();
  v_name text;
  v_bio text;
  v_about text;
  v_color text;
  r providers;
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  begin
    v_id := coalesce(nullif(p->>'id', '')::uuid, v_mine);
  exception when others then raise exception 'Nieprawidłowe dane.';
  end;
  if v_id is null then raise exception 'To konto nie jest kontem masażysty.'; end if;
  if not is_owner() and v_id is distinct from v_mine then raise exception 'Możesz zmienić tylko swój profil.'; end if;
  select * into r from providers where id = v_id for update;
  if not found then raise exception 'Nie ma takiego masażysty.'; end if;

  if p ? 'name' then
    v_name := btrim(coalesce(p->>'name', ''));
    if length(v_name) not between 2 and 40 then raise exception 'Imię: od 2 do 40 znaków.'; end if;
    r.display_name := v_name;
  end if;
  if p ? 'bio' then
    v_bio := nullif(btrim(coalesce(p->>'bio', '')), '');
    if length(v_bio) > 200 then raise exception 'Krótki opis jest za długi (max 200 znaków).'; end if;
    r.bio := v_bio;
  end if;
  if p ? 'about' then
    v_about := nullif(btrim(coalesce(p->>'about', '')), '');
    if length(v_about) > 2000 then raise exception 'Opis „o mnie” jest za długi (max 2000 znaków).'; end if;
    r.about := v_about;
  end if;
  if p ? 'color' then
    v_color := upper(btrim(coalesce(p->>'color', '')));
    if v_color !~ '^#[0-9A-F]{6}$' then raise exception 'Wybierz kolor.'; end if;
    r.color := v_color;
  end if;
  if p ? 'bg' then
    if coalesce(p->>'bg', '') not in ('app', 'light', 'dark', 'color') then raise exception 'Wybierz tło profilu.'; end if;
    r.profile_bg := p->>'bg';
  end if;
  if p ? 'photoPath' then
    r.photo_path := nullif(p->>'photoPath', '');
    if r.photo_path is not null and r.photo_path !~ ('^providers/' || v_id::text || '/[A-Za-z0-9._-]{1,80}$') then
      raise exception 'Nieprawidłowe zdjęcie.';
    end if;
  end if;
  if p ? 'coverPath' then
    r.cover_path := nullif(p->>'coverPath', '');
    if r.cover_path is not null and r.cover_path !~ ('^providers/' || v_id::text || '/[A-Za-z0-9._-]{1,80}$') then
      raise exception 'Nieprawidłowe zdjęcie w tle.';
    end if;
  end if;
  update providers set display_name = r.display_name, bio = r.bio, about = r.about, color = r.color, profile_bg = r.profile_bg,
         photo_path = r.photo_path, cover_path = r.cover_path
   where id = v_id;
  return jsonb_build_object('id', v_id, 'name', r.display_name, 'bio', coalesce(r.bio, ''), 'about', coalesce(r.about, ''),
    'color', r.color, 'profileBg', r.profile_bg, 'photo', r.photo_path, 'cover', r.cover_path);
end;
$$;

create or replace function admin_unused_photos() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((select jsonb_agg(x.name) from (
    select o.name from storage.objects o
    where o.bucket_id = 'media' and o.name ~ '^site/(wydarzenia|rodzaje|promocje|masaze)/' and o.created_at < now() - interval '1 day'
      and not exists (select 1 from sessions s where o.name = any (s.photos))
      and not exists (select 1 from services s where o.name = any (s.photos))
      and not exists (select 1 from promotions pr where o.name = any (pr.photos) or pr.image = o.name)
    order by o.created_at limit 100) x), '[]'::jsonb);
end;
$$;

do $do$
declare f text;
begin
  foreach f in array array['therapist_services(jsonb)', 'therapist_save_service(jsonb)', 'therapist_service_action(jsonb)', 'therapist_save_text(jsonb)',
                           'therapist_save_variant(jsonb)', 'therapist_unused_photos()', 'admin_set_therapist_self(uuid, boolean)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end
$do$;
