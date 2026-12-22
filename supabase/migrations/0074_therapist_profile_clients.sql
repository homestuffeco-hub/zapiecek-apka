-- 0074_therapist_profile_clients.sql - "edycja na maxa", batch 6 (22.12.2026): the therapist's richer profile (M5) and their
-- private client notes with regular clients (M6). Rule of the builder: the owner sets everything himself, every number is a field.
--   * M5 - new columns on providers: gallery (photo paths, up to 30), certificates ([{name, year, photo}], up to 20),
--     specialties (free tags, up to 15) and languages (codes from the fixed list in languages_allowed(), shared with the app).
--     therapist_save_profile takes them like every other key (missing key = unchanged, null or an empty list = cleared),
--     app_catalog shows them to clients, therapist_unused_photos treats gallery and certificate photos as "in use".
--   * M6 - provider_client_notes: one private note per therapist and client (up to 2000 characters); provider_client_prefs:
--     from how many visits a client counts as a regular (default 5) and whether the owner may read the notes (off by default,
--     only the therapist flips it). therapist_clients lists the therapist's clients (visits, last and next visit, note, regular
--     flag; search and the regulars-only filter), therapist_client_note saves or clears a note, therapist_save_client_prefs
--     saves the settings. The owner sees every list with 'id'; the notes only when the therapist shares them.
--     Both tables have RLS without policies and no table grants: access only through the functions.
--     A deleted account takes its notes along (foreign keys cascade); delete_my_account / profiles_before_delete stay as they are.
-- Older apps keep working: new JSON keys are optional, existing keys keep their shape.

-- =====================================================================
-- M5: profile columns
alter table providers add column if not exists gallery text[] not null default '{}';
alter table providers add column if not exists certificates jsonb not null default '[]'::jsonb;
alter table providers add column if not exists specialties text[] not null default '{}';
alter table providers add column if not exists languages text[] not null default '{}';
alter table providers drop constraint if exists providers_certificates_arr;
alter table providers add constraint providers_certificates_arr check (jsonb_typeof(certificates) = 'array');
comment on column providers.gallery is 'Gallery of the therapist (0074): photo paths in the media bucket (providers/<id>/... or site/...), up to 30';
comment on column providers.certificates is 'Certificates of the therapist (0074): [{name, year, photo}], up to 20; year and photo may be null';
comment on column providers.specialties is 'Specialties of the therapist (0074): free tags, 2-40 characters each, up to 15';
comment on column providers.languages is 'Languages of the therapist (0074): codes from languages_allowed()';

-- The fixed list of language codes, the same in the app.
create or replace function languages_allowed() returns text[]
language sql immutable set search_path = public as $$
  select array['pl', 'en', 'de', 'uk', 'ru', 'be', 'lt', 'fr', 'es', 'it', 'cs'];
$$;
revoke all on function languages_allowed() from public, anon, authenticated;

-- Certificates as the profile stores them: [{name, year, photo}], year and photo as JSON null when absent.
create or replace function profile_certificates(p jsonb, p_provider uuid) returns jsonb
language plpgsql stable set search_path = public as $$
declare
  v_out jsonb := '[]'::jsonb;
  c jsonb;
  v_name text;
  v_year int;
  v_num numeric;
  v_photo text;
  v_max int := extract(year from now() at time zone 'Europe/Warsaw')::int + 1;
begin
  if p is null or jsonb_typeof(p) = 'null' then return v_out; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'Certyfikaty mają zły format.'; end if;
  if jsonb_array_length(p) > 20 then raise exception 'Najwyżej 20 certyfikatów.'; end if;
  for c in select * from jsonb_array_elements(p) loop
    if jsonb_typeof(c) <> 'object' then raise exception 'Certyfikaty mają zły format.'; end if;
    v_name := btrim(coalesce(c->>'name', ''));
    if length(v_name) not between 1 and 80 then raise exception 'Nazwa certyfikatu: od 1 do 80 znaków.'; end if;
    v_year := null;
    if c ? 'year' and jsonb_typeof(c->'year') <> 'null' and not (jsonb_typeof(c->'year') = 'string' and btrim(c->>'year') = '') then
      begin
        v_num := case when jsonb_typeof(c->'year') in ('number', 'string') then btrim(c->>'year')::numeric end;
      exception when others then v_num := null;
      end;
      if v_num is null or v_num <> trunc(v_num) or v_num < 1950 or v_num > v_max then
        raise exception 'Rok certyfikatu: wpisz rok od 1950 do %.', v_max;
      end if;
      v_year := v_num::int;
    end if;
    v_photo := nullif(btrim(coalesce(c->>'photo', '')), '');
    if v_photo is not null and (v_photo like '%..%'
        or not (v_photo ~ ('^providers/' || p_provider::text || '/[A-Za-z0-9._-]{1,80}$') or v_photo ~ '^site/[A-Za-z0-9._/-]{1,120}$')) then
      raise exception 'Nieprawidłowe zdjęcie.';
    end if;
    v_out := v_out || jsonb_build_object('name', v_name, 'year', v_year, 'photo', v_photo);
  end loop;
  return v_out;
end;
$$;
revoke all on function profile_certificates(jsonb, uuid) from public, anon, authenticated;

-- Specialties: trimmed, 2-40 characters each, duplicates dropped regardless of letter case (the first spelling stays), up to 15.
create or replace function profile_specialties(p jsonb) returns text[]
language plpgsql immutable set search_path = public as $$
declare
  v_out text[] := '{}';
  e jsonb;
  v_txt text;
begin
  if p is null or jsonb_typeof(p) = 'null' then return v_out; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'Specjalizacje mają zły format.'; end if;
  for e in select * from jsonb_array_elements(p) loop
    if jsonb_typeof(e) <> 'string' then raise exception 'Specjalizacje mają zły format.'; end if;
    v_txt := btrim(e #>> '{}');
    if length(v_txt) not between 2 and 40 then raise exception 'Specjalizacja: od 2 do 40 znaków.'; end if;
    if not exists (select 1 from unnest(v_out) s where lower(s) = lower(v_txt)) then v_out := v_out || v_txt; end if;
  end loop;
  if cardinality(v_out) > 15 then raise exception 'Najwyżej 15 specjalizacji.'; end if;
  return v_out;
end;
$$;
revoke all on function profile_specialties(jsonb) from public, anon, authenticated;

-- Languages: codes from languages_allowed() (letter case does not matter), duplicates dropped.
create or replace function profile_languages(p jsonb) returns text[]
language plpgsql immutable set search_path = public as $$
declare
  v_out text[] := '{}';
  e jsonb;
  v_code text;
begin
  if p is null or jsonb_typeof(p) = 'null' then return v_out; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'Języki mają zły format.'; end if;
  for e in select * from jsonb_array_elements(p) loop
    v_code := lower(btrim(coalesce(e #>> '{}', '')));
    if not (v_code = any (languages_allowed())) then raise exception 'Nieznany język: %.', coalesce(e #>> '{}', ''); end if;
    if not (v_code = any (v_out)) then v_out := v_out || v_code; end if;
  end loop;
  return v_out;
end;
$$;
revoke all on function profile_languages(jsonb) from public, anon, authenticated;

-- Last definition: 0058. New keys: gallery (service_photo_paths: own folder or site/, deduped, up to 30), certificates,
-- specialties, languages. A missing key = unchanged, null or an empty list = cleared. The rest as before.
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
  -- 0074 (M5): gallery, certificates, specialties, languages
  if p ? 'gallery' then r.gallery := service_photo_paths(p->'gallery', v_id); end if;
  if p ? 'certificates' then r.certificates := profile_certificates(p->'certificates', v_id); end if;
  if p ? 'specialties' then r.specialties := profile_specialties(p->'specialties'); end if;
  if p ? 'languages' then r.languages := profile_languages(p->'languages'); end if;
  update providers set display_name = r.display_name, bio = r.bio, about = r.about, color = r.color, profile_bg = r.profile_bg,
         photo_path = r.photo_path, cover_path = r.cover_path,
         gallery = r.gallery, certificates = r.certificates, specialties = r.specialties, languages = r.languages
   where id = v_id;
  return jsonb_build_object('id', v_id, 'name', r.display_name, 'bio', coalesce(r.bio, ''), 'about', coalesce(r.about, ''),
    'color', r.color, 'profileBg', r.profile_bg, 'photo', r.photo_path, 'cover', r.cover_path,
    'gallery', to_jsonb(r.gallery), 'certificates', r.certificates, 'specialties', to_jsonb(r.specialties), 'languages', to_jsonb(r.languages));
end;
$$;
revoke all on function therapist_save_profile(jsonb) from public, anon;
grant execute on function therapist_save_profile(jsonb) to authenticated;

-- Last definition: 0058. Only change: the therapist object gets gallery, certificates, specialties and languages.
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
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'bufferMin', r.buffer_minutes) order by r.name)
      from resources r where r.kind = 'massage_room' and r.active), '[]'::jsonb)
  );
$$;
revoke all on function app_catalog(boolean) from public;
grant execute on function app_catalog(boolean) to anon, authenticated;

-- Last definition: 0058 with the text patch of 0061 (promotions). New: a photo in the gallery or on a certificate is in use.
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
      and not exists (select 1 from services s where o.name = any (s.photos)) and not exists (select 1 from promotions pm where o.name = any (pm.photos))
      -- 0074: gallery and certificate photos
      and not exists (select 1 from providers p where o.name = any (p.gallery))
      and not exists (select 1 from providers p cross join lateral jsonb_array_elements(p.certificates) c where c->>'photo' = o.name)
    order by o.created_at limit 100) x), '[]'::jsonb);
end;
$$;
revoke all on function therapist_unused_photos() from public, anon;
grant execute on function therapist_unused_photos() to authenticated;

-- =====================================================================
-- M6: private client notes and regular clients
create table if not exists provider_client_notes (
  provider_id uuid not null references providers(id) on delete cascade,
  client_id uuid not null references profiles(id) on delete cascade,
  note text not null default '' check (char_length(note) <= 2000),
  updated_at timestamptz not null default now(),
  primary key (provider_id, client_id)
);
comment on table provider_client_notes is 'Private note of a therapist about a client (0074): the therapist sees their own; the owner only when the therapist shares them (provider_client_prefs.share_notes). Access only through functions.';
alter table provider_client_notes enable row level security;
revoke all on provider_client_notes from anon, authenticated;
create index if not exists provider_client_notes_client_idx on provider_client_notes (client_id);

create table if not exists provider_client_prefs (
  provider_id uuid primary key references providers(id) on delete cascade,
  regular_from int not null default 5 check (regular_from between 1 and 100),
  share_notes boolean not null default false,
  updated_at timestamptz not null default now()
);
comment on table provider_client_prefs is 'Client-list settings of a therapist (0074): regular_from = visits that make a regular client, share_notes = the owner may read the notes. Access only through functions.';
alter table provider_client_prefs enable row level security;
revoke all on provider_client_prefs from anon, authenticated;

-- The therapist's clients: everyone with a booking (pending / confirmed) held by this person. p = {id? (owner), q? (name or phone),
-- only?: 'regular'}. Visits = past ones; regular = visits >= regular_from (5 when the therapist has not set it). Notes only for
-- the therapist, or for the owner when the therapist shares them. Up to 500 rows, total = all matching clients.
create or replace function therapist_clients(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid := provider_target(p);
  v_self boolean := coalesce(my_provider_id() = v_id, false);
  v_from int := coalesce((select regular_from from provider_client_prefs where provider_id = v_id), 5);
  v_share boolean := coalesce((select share_notes from provider_client_prefs where provider_id = v_id), false);
  v_can_notes boolean := false;
  v_q text := nullif(btrim(coalesce(p->>'q', '')), '');
  v_like text;
  v_only_regular boolean := coalesce(p->>'only', '') = 'regular';
  v_list jsonb;
  v_total int;
begin
  v_can_notes := v_self or (is_owner() and v_share);
  -- the typed text is searched literally: %, _ and \ are not wildcards
  v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  select coalesce(jsonb_agg(jsonb_build_object(
           'clientId', y.client_id, 'name', y.name, 'phone', y.phone, 'visits', y.visits,
           'lastVisit', y.last_visit, 'nextVisit', y.next_visit, 'regular', y.regular,
           'note', case when v_can_notes then y.note end, 'noteUpdatedAt', case when v_can_notes then y.note_at end)
           order by y.rn) filter (where y.rn <= 500), '[]'::jsonb), count(*)
    into v_list, v_total
  from (
    select x.*, row_number() over (order by x.regular desc, x.last_visit desc nulls last, x.name, x.client_id) as rn
    from (
      select c.client_id, coalesce(nullif(pr.full_name, ''), pr.email, 'Gość') as name, pr.phone,
             c.visits, c.last_visit, c.next_visit, c.visits >= v_from as regular, n.note, n.updated_at as note_at
      from (
        select b.client_id,
               (count(distinct b.id) filter (where upper(rr.during) <= now()))::int as visits,
               max(lower(rr.during)) filter (where upper(rr.during) <= now()) as last_visit,
               min(lower(rr.during)) filter (where upper(rr.during) > now()) as next_visit
        from bookings b join resource_reservations rr on rr.booking_id = b.id
        where rr.provider_id = v_id and rr.active and b.client_id is not null and b.status in ('pending', 'confirmed')
        group by b.client_id
      ) c
      join profiles pr on pr.id = c.client_id
      left join provider_client_notes n on n.provider_id = v_id and n.client_id = c.client_id
    ) x
    where (v_q is null or x.name ilike v_like or coalesce(x.phone, '') ilike v_like)
      and (not v_only_regular or x.regular)
  ) y;
  return jsonb_build_object(
    'clients', v_list,
    'settings', jsonb_build_object('regularFrom', v_from, 'shareNotes', v_share),
    'canSeeNotes', v_can_notes, 'canEditShare', v_self, 'total', v_total);
end;
$$;
revoke all on function therapist_clients(jsonb) from public, anon;
grant execute on function therapist_clients(jsonb) to authenticated;

-- Saves the note about a client. p = {id? (owner), clientId, note}. An empty note removes the row. The owner only when the
-- therapist shares the notes; the client must have had a booking (any status) with this therapist.
create or replace function therapist_client_note(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_target(p);
  v_self boolean := coalesce(my_provider_id() = v_id, false);
  v_client uuid := try_uuid(p->>'clientId');
  v_note text := btrim(coalesce(p->>'note', ''));
  v_at timestamptz;
begin
  if not (v_self or (is_owner() and coalesce((select share_notes from provider_client_prefs where provider_id = v_id), false))) then
    raise exception 'Masażysta nie udostępnia notatek właścicielowi.';
  end if;
  if v_client is null then raise exception 'Nieprawidłowe dane.'; end if;
  if not exists (select 1 from bookings b join resource_reservations rr on rr.booking_id = b.id
                 where b.client_id = v_client and rr.provider_id = v_id) then
    raise exception 'Ta osoba nie miała wizyty u tego masażysty.';
  end if;
  if char_length(v_note) > 2000 then raise exception 'Notatka może mieć najwyżej 2000 znaków.'; end if;
  if v_note = '' then
    delete from provider_client_notes where provider_id = v_id and client_id = v_client;
    return jsonb_build_object('clientId', v_client, 'note', null, 'updatedAt', null);
  end if;
  insert into provider_client_notes (provider_id, client_id, note) values (v_id, v_client, v_note)
    on conflict (provider_id, client_id) do update set note = excluded.note, updated_at = now()
    returning updated_at into v_at;
  return jsonb_build_object('clientId', v_client, 'note', v_note, 'updatedAt', v_at);
end;
$$;
revoke all on function therapist_client_note(jsonb) from public, anon;
grant execute on function therapist_client_note(jsonb) to authenticated;

-- Settings of the client list. p = {id? (owner), regularFrom? (1-100, also as text from the number field), shareNotes? (boolean,
-- only the therapist)}. A missing key = unchanged.
create or replace function therapist_save_client_prefs(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_target(p);
  v_self boolean := coalesce(my_provider_id() = v_id, false);
  v_from int := coalesce((select regular_from from provider_client_prefs where provider_id = v_id), 5);
  v_share boolean := coalesce((select share_notes from provider_client_prefs where provider_id = v_id), false);
begin
  if p ? 'regularFrom' then v_from := massage_number(p, 'regularFrom', 1, 100, 'Stały klient od'); end if;
  if p ? 'shareNotes' then
    if not v_self then raise exception 'Tylko masażysta decyduje, czy pokazać notatki właścicielowi.'; end if;
    if jsonb_typeof(p->'shareNotes') <> 'boolean' then raise exception 'Przełącznik „Notatki dla właściciela”: tak albo nie.'; end if;
    v_share := (p->>'shareNotes')::boolean;
  end if;
  insert into provider_client_prefs (provider_id, regular_from, share_notes) values (v_id, v_from, v_share)
    on conflict (provider_id) do update set regular_from = excluded.regular_from, share_notes = excluded.share_notes, updated_at = now();
  return jsonb_build_object('regularFrom', v_from, 'shareNotes', v_share);
end;
$$;
revoke all on function therapist_save_client_prefs(jsonb) from public, anon;
grant execute on function therapist_save_client_prefs(jsonb) to authenticated;
