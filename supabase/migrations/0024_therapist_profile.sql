-- 0024: profil masażysty — „mały kraj”, krok 1 (feedback klienta 08.12.2026).
-- Masażysta SAM opisuje siebie: imię, krótki opis, dłuższy opis („o mnie”), kolor, zdjęcie i zdjęcie w tle.
-- Właściciel może poprawić każdy profil. Zdjęcia w Supabase Storage, kosz „media” (publiczny odczyt po adresie),
-- zapis tylko do własnego folderu providers/<id masażysty>/ (właściciel — do każdego). W bazie trzymamy ścieżkę pliku,
-- pełny adres składa aplikacja (mobile/src/media.ts).

-- =====================================================================
alter table providers add column if not exists about text;
alter table providers add column if not exists photo_path text;
alter table providers add column if not exists cover_path text;
alter table providers drop constraint if exists providers_about_len;
alter table providers add constraint providers_about_len check (about is null or length(about) <= 2000);
alter table providers drop constraint if exists providers_photo_path_chk;
alter table providers add constraint providers_photo_path_chk
  check (photo_path is null or photo_path ~ ('^providers/' || id::text || '/[A-Za-z0-9._-]{1,80}$'));
alter table providers drop constraint if exists providers_cover_path_chk;
alter table providers add constraint providers_cover_path_chk
  check (cover_path is null or cover_path ~ ('^providers/' || id::text || '/[A-Za-z0-9._-]{1,80}$'));

-- =====================================================================
-- Kto może zapisać plik w koszu „media”: masażysta — tylko w swoim folderze; właściciel — w folderach masażystów
-- i w site/ (zdjęcia do wpisów i artykułów, później). Nikt inny.
create or replace function media_can_write(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_name ~ '^providers/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$'
      then is_admin() or split_part(p_name, '/', 2) = coalesce(my_provider_id()::text, '-')
    when p_name ~ '^site/[A-Za-z0-9._/-]{1,120}$' then is_admin()
    else false end;
$$;
revoke execute on function media_can_write(text) from public, anon;
grant execute on function media_can_write(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists media_select on storage.objects;
drop policy if exists media_insert on storage.objects;
drop policy if exists media_update on storage.objects;
drop policy if exists media_delete on storage.objects;
-- odczyt przez API tylko własnych plików (do podmiany / usuwania); zdjęcia oglądamy publicznym adresem
create policy media_select on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.media_can_write(name));
create policy media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.media_can_write(name));
create policy media_update on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.media_can_write(name)) with check (bucket_id = 'media' and public.media_can_write(name));
create policy media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.media_can_write(name));

-- =====================================================================
-- Zapis profilu: tylko pola podane w p. Masażysta — swój profil; właściciel — każdy (p.id).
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
  update providers set display_name = r.display_name, bio = r.bio, about = r.about, color = r.color,
         photo_path = r.photo_path, cover_path = r.cover_path
   where id = v_id;
  return jsonb_build_object('id', v_id, 'name', r.display_name, 'bio', coalesce(r.bio, ''), 'about', coalesce(r.about, ''),
    'color', r.color, 'photo', r.photo_path, 'cover', r.cover_path);
end;
$$;
revoke execute on function therapist_save_profile(jsonb) from public, anon;
grant execute on function therapist_save_profile(jsonb) to authenticated;

-- =====================================================================
-- Katalog: + opis „o mnie”, zdjęcie, tło (ścieżki w koszu „media”).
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
        'about', coalesce(p.about, ''), 'photo', p.photo_path, 'cover', p.cover_path,
        'serviceIds', coalesce((select jsonb_agg(sp.service_id) from service_providers sp where sp.provider_id = p.id), '[]'::jsonb),
        'hours', (select jsonb_object_agg((r.weekday % 7)::text,
                    jsonb_build_array(to_char(r.start_time, 'HH24:MI'), to_char(r.end_time, 'HH24:MI')))
                  from availability_rules r where r.provider_id = p.id),
        'accountEmail', (select pr.email from profiles pr where pr.id = p.profile_id)
      ) order by p.sort, p.display_name)
      from providers p where p_include_hidden or p.active), '[]'::jsonb),
    'rooms', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'bufferMin', r.buffer_minutes) order by r.name)
      from resources r where r.kind = 'massage_room' and r.active), '[]'::jsonb)
  );
$$;
