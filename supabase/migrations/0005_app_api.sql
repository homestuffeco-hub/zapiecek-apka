-- 0005: API aplikacji — jedno miejsce prawdy dla telefonu, panelu właściciela i podglądu.
-- Aplikacja nie składa zapytań do tabel: woła te funkcje (supabase.rpc / SQL przez connector).
-- Walidacja i uprawnienia są tutaj, w bazie, a nie w telefonie.

-- =========================================================
-- KTO JEST WŁAŚCICIELEM
-- =========================================================
-- Właściciel = zalogowany admin (is_admin) ALBO bezpośrednia sesja właściciela bazy
-- (Supabase SQL Editor / connector Supabase w Claude: session_user = postgres).
-- Z aplikacji (PostgREST) session_user to zawsze 'authenticator', więc tej drogi nie da się nadużyć.
create or replace function is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or session_user in ('postgres', 'supabase_admin');
$$;

create or replace function assert_owner() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_owner() then
    raise exception 'Tylko właściciel może to zmienić' using errcode = '42501';
  end if;
end;
$$;

create or replace function current_location() returns uuid
language sql stable security definer set search_path = public as $$
  select id from locations order by created_at, id limit 1;
$$;

-- Warianty ukrytych masaży nie są widoczne dla klientów.
drop policy if exists public_read on service_variants;
create policy public_read on service_variants for select using (
  active and exists (select 1 from services s where s.id = service_id and s.active and s.archived_at is null));

-- =========================================================
-- ODCZYT: KATALOG (masaże, kategorie, masażyści, gabinety)
-- =========================================================
-- security invoker: klient widzi tylko to, na co pozwalają reguły dostępu (RLS);
-- właściciel z p_include_hidden widzi też ukryte i zarchiwizowane.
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
        'serviceIds', coalesce((select jsonb_agg(sp.service_id) from service_providers sp where sp.provider_id = p.id), '[]'::jsonb),
        -- klucz dnia jak w JavaScript: 0 = niedziela … 6 = sobota (w bazie 1 = poniedziałek … 7 = niedziela)
        'hours', (select jsonb_object_agg((r.weekday % 7)::text,
                    jsonb_build_array(to_char(r.start_time, 'HH24:MI'), to_char(r.end_time, 'HH24:MI')))
                  from availability_rules r where r.provider_id = p.id)
      ) order by p.sort, p.display_name)
      from providers p where p_include_hidden or p.active), '[]'::jsonb),
    'rooms', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'bufferMin', r.buffer_minutes) order by r.name)
      from resources r where r.kind = 'massage_room' and r.active), '[]'::jsonb)
  );
$$;

-- =========================================================
-- ODCZYT: ZAJĘTOŚĆ (bez danych klientów)
-- =========================================================
-- busy: masaże (gabinet + masażysta) i blokady gabinetów (sprzątanie, wynajem obiektu; therapistId = null),
-- urlopy masażystów (roomId = null), dyżury dochodzących.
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
                                  'start', lower(rr.during), 'end', upper(rr.during)) as x
        from resource_reservations rr where rr.active and rr.during && win
        union all
        select jsonb_build_object('roomId', null, 'therapistId', e.provider_id,
                                  'start', lower(e.during), 'end', upper(e.during))
        from availability_exceptions e where e.provider_id is not null and e.during && win
      ) q), '[]'::jsonb),
    'shifts', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'therapistId', s.provider_id,
                                          'start', lower(s.during), 'end', upper(s.during)) order by lower(s.during))
      from provider_shifts s where s.during && win), '[]'::jsonb)
  );
end;
$$;

-- =========================================================
-- PANEL WŁAŚCICIELA: MASAŻE
-- =========================================================
create or replace function try_uuid(p text) returns uuid
language plpgsql immutable set search_path = public as $$
begin
  return p::uuid;
exception when others then
  return null;
end;
$$;

create or replace function admin_save_service(p jsonb) returns uuid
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
begin
  perform assert_owner();
  if v_name = '' then raise exception 'Wpisz nazwę masażu.'; end if;
  if length(v_name) > 60 then raise exception 'Nazwa jest za długa (max 60 znaków).'; end if;
  if length(v_short) > 120 then raise exception 'Krótki opis jest za długi (max 120 znaków).'; end if;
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
  end loop;
  if v_id is not null and not exists (select 1 from services where id = v_id) then v_id := null; end if;
  if v_cat is not null and not exists (select 1 from service_categories where id = v_cat) then v_cat := null; end if;

  select name into v_dup from services
   where category = 'masaz' and archived_at is null and lower(name) = lower(v_name) and id is distinct from v_id
   limit 1;
  if v_dup is not null then raise exception 'Masaż „%” już istnieje.', v_dup; end if;

  select (x->>'minutes')::int, nullif(x->>'price', '')::numeric into v_first_min, v_first_price
    from jsonb_array_elements(v_variants) x order by (x->>'minutes')::int limit 1;

  if v_id is null then
    insert into services (location_id, category_id, name, short_description, description, category, model,
                          duration_minutes, price, badge, active, sort, requires_health_statement)
    values (current_location(), v_cat, v_name, nullif(v_short, ''), nullif(v_desc, ''), 'masaz', 'appointment',
            v_first_min, v_first_price, v_badge, v_visible,
            coalesce((select max(sort) + 1 from services where category = 'masaz'), 0), true)
    returning id into v_id;
  else
    update services set category_id = v_cat, name = v_name, short_description = nullif(v_short, ''),
           description = nullif(v_desc, ''), badge = v_badge, active = v_visible,
           duration_minutes = v_first_min, price = v_first_price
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
   where service_id = v_id and not (id = any(v_keep))
     and exists (select 1 from booking_items bi where bi.variant_id = service_variants.id);
  delete from service_variants
   where service_id = v_id and not (id = any(v_keep))
     and not exists (select 1 from booking_items bi where bi.variant_id = service_variants.id);
  return v_id;
end;
$$;

create or replace function admin_set_service_visible(p_id uuid, p_visible boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  update services set active = p_visible where id = p_id and archived_at is null;
end;
$$;

-- „Usuń” w panelu = archiwum (można przywrócić; historia rezerwacji zostaje).
create or replace function admin_archive_service(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  update services set archived_at = now(), active = false, badge = null where id = p_id;
end;
$$;

-- Przywrócony masaż wraca jako ukryty — właściciel sprawdza go i włącza.
create or replace function admin_restore_service(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  update services set archived_at = null, active = false where id = p_id;
end;
$$;

create or replace function admin_duplicate_service(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s services;
  v_new uuid;
  v_name text;
  n int := 1;
begin
  perform assert_owner();
  select * into s from services where id = p_id;
  if s.id is null then raise exception 'Nie ma takiego masażu.'; end if;
  v_name := left(s.name, 52) || ' (kopia)';
  while exists (select 1 from services where archived_at is null and lower(name) = lower(v_name)) loop
    n := n + 1;
    v_name := left(s.name, 49) || ' (kopia ' || n || ')';
  end loop;
  update services set sort = sort + 1 where category = 'masaz' and sort > s.sort;
  insert into services (location_id, category_id, name, short_description, description, category, model,
                        duration_minutes, price, badge, active, sort, requires_approval, requires_health_statement)
  values (s.location_id, s.category_id, v_name, s.short_description, s.description, s.category, s.model,
          s.duration_minutes, s.price, null, false, s.sort + 1, s.requires_approval, s.requires_health_statement)
  returning id into v_new;
  insert into service_variants (service_id, label, duration_minutes, price, sort)
    select v_new, label, duration_minutes, price, sort from service_variants where service_id = p_id and active;
  insert into service_providers (service_id, provider_id)
    select v_new, provider_id from service_providers where service_id = p_id;
  return v_new;
end;
$$;

-- Przesuń masaż o jedno miejsce w górę (-1) lub w dół (+1) w obrębie kategorii.
create or replace function admin_move_service(p_id uuid, p_dir int) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_cat uuid;
  ids uuid[];
  i int;
  j int;
begin
  perform assert_owner();
  select category_id into v_cat from services where id = p_id;
  select array_agg(id order by sort, name) into ids from services
   where category = 'masaz' and archived_at is null and category_id is not distinct from v_cat;
  i := array_position(ids, p_id);
  if i is null then return; end if;
  j := i + sign(p_dir)::int;
  if j < 1 or j > array_length(ids, 1) then return; end if;
  ids[i] := ids[j];
  ids[j] := p_id;
  update services s set sort = o.ord - 1
    from unnest(ids) with ordinality as o(id, ord) where s.id = o.id;
end;
$$;

-- =========================================================
-- PANEL WŁAŚCICIELA: KATEGORIE
-- =========================================================
create or replace function admin_save_category(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_name text := btrim(coalesce(p->>'name', ''));
begin
  perform assert_owner();
  if v_name = '' then raise exception 'Wpisz nazwę kategorii.'; end if;
  if length(v_name) > 60 then raise exception 'Nazwa kategorii jest za długa (max 60 znaków).'; end if;
  if exists (select 1 from service_categories where active and lower(name) = lower(v_name) and id is distinct from v_id) then
    raise exception 'Taka kategoria już jest.';
  end if;
  if v_id is not null and exists (select 1 from service_categories where id = v_id) then
    update service_categories set name = v_name where id = v_id;
  else
    insert into service_categories (location_id, name, sort)
    values (current_location(), v_name, coalesce((select max(sort) + 1 from service_categories), 0))
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

-- Usunięcie kategorii nie kasuje masaży — trafiają do „Bez kategorii”.
create or replace function admin_delete_category(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  update services set category_id = null where category_id = p_id;
  delete from service_categories where id = p_id;
end;
$$;

create or replace function admin_move_category(p_id uuid, p_dir int) returns void
language plpgsql security definer set search_path = public as $$
declare
  ids uuid[];
  i int;
  j int;
begin
  perform assert_owner();
  select array_agg(id order by sort, name) into ids from service_categories where active;
  i := array_position(ids, p_id);
  if i is null then return; end if;
  j := i + sign(p_dir)::int;
  if j < 1 or j > array_length(ids, 1) then return; end if;
  ids[i] := ids[j];
  ids[j] := p_id;
  update service_categories c set sort = o.ord - 1
    from unnest(ids) with ordinality as o(id, ord) where c.id = o.id;
end;
$$;

-- =========================================================
-- PANEL WŁAŚCICIELA: MASAŻYŚCI
-- =========================================================
create or replace function admin_save_therapist(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_name text := btrim(coalesce(p->>'name', ''));
  v_bio text := btrim(coalesce(p->>'bio', ''));
  v_external boolean := coalesce((p->>'external')::boolean, true);
  v_active boolean := coalesce((p->>'active')::boolean, true);
  v_all boolean := coalesce((p->>'allServices')::boolean, true);
  v_color text := nullif(p->>'color', '');
  v_hours jsonb := coalesce(p->'hours', '{}'::jsonb);
  d text;
  h jsonb;
begin
  perform assert_owner();
  if v_name = '' then raise exception 'Wpisz imię masażysty.'; end if;
  if length(v_name) > 40 then raise exception 'Imię jest za długie (max 40 znaków).'; end if;
  if length(v_bio) > 200 then raise exception 'Opis jest za długi (max 200 znaków).'; end if;
  if v_color is not null and v_color !~ '^#[0-9A-Fa-f]{6}$' then v_color := null; end if;
  if not v_all and jsonb_array_length(coalesce(p->'serviceIds', '[]'::jsonb)) = 0 then
    raise exception 'Wybierz przynajmniej jeden masaż albo włącz „Wszystkie masaże”.';
  end if;
  if not v_external then
    for d, h in select key, value from jsonb_each(v_hours) loop
      if h is not null and jsonb_typeof(h) = 'array' and (h->>1)::time <= (h->>0)::time then
        raise exception 'Koniec pracy musi być po początku.';
      end if;
    end loop;
  end if;

  if v_id is not null and exists (select 1 from providers where id = v_id) then
    update providers set display_name = v_name, bio = nullif(v_bio, ''), is_external = v_external,
           active = v_active, all_services = v_all, color = coalesce(v_color, color)
     where id = v_id;
  else
    insert into providers (location_id, display_name, bio, is_external, active, all_services, color, sort)
    values (current_location(), v_name, nullif(v_bio, ''), v_external, v_active, v_all, v_color,
            coalesce((select max(sort) + 1 from providers), 0))
    returning id into v_id;
  end if;

  delete from service_providers where provider_id = v_id;
  if not v_all then
    insert into service_providers (service_id, provider_id)
      select distinct s.id, v_id from jsonb_array_elements_text(p->'serviceIds') x
      join services s on s.id = try_uuid(x);
  end if;

  delete from availability_rules where provider_id = v_id;
  if not v_external then
    insert into availability_rules (provider_id, weekday, start_time, end_time)
      select v_id, case when key::int = 0 then 7 else key::int end, (value->>0)::time, (value->>1)::time
      from jsonb_each(v_hours)
      where jsonb_typeof(value) = 'array' and key ~ '^[0-6]$';
  end if;
  return v_id;
end;
$$;

-- Masażysta z historią wizyt jest tylko wyłączany (historia zostaje); bez historii — usuwany.
create or replace function admin_delete_therapist(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  if exists (select 1 from resource_reservations where provider_id = p_id) then
    update providers set active = false where id = p_id;
    return 'deactivated';
  end if;
  begin
    delete from providers where id = p_id;
    return 'deleted';
  exception when foreign_key_violation then
    update providers set active = false where id = p_id;
    return 'deactivated';
  end;
end;
$$;

create or replace function admin_move_therapist(p_id uuid, p_dir int) returns void
language plpgsql security definer set search_path = public as $$
declare
  ids uuid[];
  i int;
  j int;
begin
  perform assert_owner();
  select array_agg(id order by sort, display_name) into ids from providers;
  i := array_position(ids, p_id);
  if i is null then return; end if;
  j := i + sign(p_dir)::int;
  if j < 1 or j > array_length(ids, 1) then return; end if;
  ids[i] := ids[j];
  ids[j] := p_id;
  update providers pr set sort = o.ord - 1
    from unnest(ids) with ordinality as o(id, ord) where pr.id = o.id;
end;
$$;

-- „Kto wykonuje ten masaż” — przełącznik z poziomu masażu.
create or replace function admin_set_therapist_does(p_therapist uuid, p_service uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_all_ids uuid[];
  v_cur uuid[];
  v_next uuid[];
  v_is_all boolean;
begin
  perform assert_owner();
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

-- =========================================================
-- GRAFIK: DYŻURY (masażysta swoje, właściciel wszystkich)
-- =========================================================
create or replace function shift_add(p_therapist uuid, p_start timestamptz, p_end timestamptz) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  -- coalesce: osoba bez powiązanego grafiku (my_provider_id() = null) NIE przechodzi tego warunku
  if not (is_owner() or coalesce(my_provider_id() = p_therapist, false)) then
    raise exception 'Możesz zmieniać tylko swój grafik.' using errcode = '42501';
  end if;
  if p_end <= p_start then raise exception 'Koniec musi być po początku.'; end if;
  if p_end - p_start > interval '16 hours' then raise exception 'Dyżur może trwać najwyżej 16 godzin.'; end if;
  if p_end < now() then raise exception 'Nie można dodać dyżuru w przeszłości.'; end if;
  if p_start > now() + interval '180 days' then raise exception 'Grafik można otwierać najwyżej pół roku do przodu.'; end if;
  insert into provider_shifts (provider_id, during) values (p_therapist, tstzrange(p_start, p_end, '[)'))
  returning id into v_id;
  return v_id;
exception when exclusion_violation then
  raise exception 'Ten dyżur nachodzi na inny Twój dyżur.';
end;
$$;

create or replace function shift_remove(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_provider uuid;
begin
  select provider_id into v_provider from provider_shifts where id = p_id;
  if v_provider is null then return; end if;
  if not (is_owner() or coalesce(my_provider_id() = v_provider, false)) then
    raise exception 'Możesz zmieniać tylko swój grafik.' using errcode = '42501';
  end if;
  delete from provider_shifts where id = p_id; -- wyzwalacz nie pozwoli usunąć dyżuru z klientami
end;
$$;

-- =========================================================
-- KONTA: profil przy rejestracji, pierwszy potwierdzony = właściciel
-- =========================================================
create or replace function handle_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, full_name)
  values (new.id, new.email, nullif(btrim(coalesce(new.raw_user_meta_data->>'full_name', '')), ''))
  on conflict (id) do update set email = excluded.email;
  -- Start aplikacji: pierwsze konto z potwierdzonym e-mailem zostaje właścicielem (admin).
  -- Przy sprzedaży innym salonom zastąpić zaproszeniami właścicieli (wielodostępność).
  if new.email_confirmed_at is not null and not exists (select 1 from profiles where role = 'admin') then
    update profiles set role = 'admin' where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_auth_user();
drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users
  for each row when (new.email_confirmed_at is not null and old.email_confirmed_at is null)
  execute function handle_auth_user();

-- Kim jestem (dla ekranu Konto)
create or replace function app_me() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else (
    select jsonb_build_object('id', pr.id, 'email', pr.email, 'fullName', pr.full_name, 'role', pr.role,
                              'therapistId', (select id from providers where profile_id = pr.id))
    from profiles pr where pr.id = auth.uid()) end;
$$;

-- Moje rezerwacje (klient widzi tylko swoje)
create or replace function app_my_bookings() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'start'), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', b.id, 'status', b.status,
      'service', (select s.name from booking_items bi join services s on s.id = bi.service_id
                  where bi.booking_id = b.id and bi.service_id is not null limit 1),
      'minutes', (select v.duration_minutes from booking_items bi join service_variants v on v.id = bi.variant_id
                  where bi.booking_id = b.id limit 1),
      'price', (select bi.unit_price from booking_items bi where bi.booking_id = b.id and bi.service_id is not null limit 1),
      'therapist', (select pr.display_name from resource_reservations rr join providers pr on pr.id = rr.provider_id
                    where rr.booking_id = b.id limit 1),
      'room', (select r.name from resource_reservations rr join resources r on r.id = rr.resource_id
               where rr.booking_id = b.id and rr.provider_id is not null limit 1),
      'start', (select min(lower(rr.during)) from resource_reservations rr where rr.booking_id = b.id)
    ) as x
    from bookings b
    where b.client_id = auth.uid() and b.status in ('pending', 'confirmed')
  ) q where (x->>'start') is null or (x->>'start')::timestamptz > now() - interval '1 day';
$$;

-- =========================================================
-- UPRAWNIENIA DO FUNKCJI
-- =========================================================
do $$
declare f text;
begin
  foreach f in array array[
    'is_owner()', 'assert_owner()', 'current_location()', 'try_uuid(text)', 'handle_auth_user()',
    'app_catalog(boolean)', 'app_availability(timestamptz, timestamptz)', 'app_me()', 'app_my_bookings()',
    'admin_save_service(jsonb)', 'admin_set_service_visible(uuid, boolean)', 'admin_archive_service(uuid)',
    'admin_restore_service(uuid)', 'admin_duplicate_service(uuid)', 'admin_move_service(uuid, int)',
    'admin_save_category(jsonb)', 'admin_delete_category(uuid)', 'admin_move_category(uuid, int)',
    'admin_save_therapist(jsonb)', 'admin_delete_therapist(uuid)', 'admin_move_therapist(uuid, int)',
    'admin_set_therapist_does(uuid, uuid, boolean)', 'shift_add(uuid, timestamptz, timestamptz)', 'shift_remove(uuid)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

grant execute on function app_catalog(boolean) to anon, authenticated;
grant execute on function app_availability(timestamptz, timestamptz) to anon, authenticated;
grant execute on function app_me() to authenticated;
grant execute on function app_my_bookings() to authenticated;
grant execute on function admin_save_service(jsonb) to authenticated;
grant execute on function admin_set_service_visible(uuid, boolean) to authenticated;
grant execute on function admin_archive_service(uuid) to authenticated;
grant execute on function admin_restore_service(uuid) to authenticated;
grant execute on function admin_duplicate_service(uuid) to authenticated;
grant execute on function admin_move_service(uuid, int) to authenticated;
grant execute on function admin_save_category(jsonb) to authenticated;
grant execute on function admin_delete_category(uuid) to authenticated;
grant execute on function admin_move_category(uuid, int) to authenticated;
grant execute on function admin_save_therapist(jsonb) to authenticated;
grant execute on function admin_delete_therapist(uuid) to authenticated;
grant execute on function admin_move_therapist(uuid, int) to authenticated;
grant execute on function admin_set_therapist_does(uuid, uuid, boolean) to authenticated;
grant execute on function shift_add(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function shift_remove(uuid) to authenticated;
