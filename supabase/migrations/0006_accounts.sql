-- 0006: konta masażystów (powiązanie przez właściciela) i usuwanie konta przez użytkownika.

-- =========================================================
-- MASAŻYSTA ↔ KONTO
-- =========================================================
-- Masażysta zakłada konto w aplikacji, właściciel wpisuje jego e-mail w panelu.
-- Od tej chwili masażysta widzi i zmienia tylko swój grafik (my_provider_id()).
create or replace function admin_link_therapist_account(p_therapist uuid, p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_email text := btrim(coalesce(p_email, ''));
  v_profile uuid;
  v_other text;
  v_external boolean;
begin
  perform assert_owner();
  select is_external into v_external from providers where id = p_therapist;
  if v_external is null then raise exception 'Nie ma takiego masażysty.'; end if;
  if v_email = '' then
    update providers set profile_id = null where id = p_therapist;
    return 'unlinked';
  end if;
  select id into v_profile from profiles where lower(email) = lower(v_email) limit 1;
  if v_profile is null then
    raise exception 'Nie ma konta z adresem %. Poproś masażystę, żeby najpierw założył konto w aplikacji.', v_email;
  end if;
  select display_name into v_other from providers where profile_id = v_profile and id <> p_therapist;
  if v_other is not null then raise exception 'To konto jest już powiązane z: %.', v_other; end if;
  update providers set profile_id = v_profile where id = p_therapist;
  -- rola informacyjna (uprawnienia daje powiązanie, nie rola); właściciela nie zmieniamy
  update profiles set role = case when v_external then 'external_therapist'::user_role else 'staff'::user_role end
   where id = v_profile and role = 'client';
  return 'linked';
end;
$$;

-- Katalog jak w 0005 + e-mail powiązanego konta masażysty (widzi go tylko właściciel i sam masażysta — RLS na profiles).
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

-- =========================================================
-- USUNIĘCIE KONTA (wymóg Apple i Google: z poziomu aplikacji)
-- =========================================================
-- Przyszłe wizyty są odwoływane (terminy wracają do puli), historia wizyt zostaje bez danych osobowych,
-- a konto i dane osobowe (profil, zgody, notatki zdrowotne, tokeny push…) znikają kaskadowo.
create or replace function delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Zaloguj się'; end if;
  if exists (select 1 from profiles where id = v_uid and role = 'admin')
     and not exists (select 1 from profiles where role = 'admin' and id <> v_uid) then
    raise exception 'Jesteś jedynym właścicielem — tego konta nie można usunąć z aplikacji.';
  end if;

  -- przyszłe wizyty: odwołaj i zwolnij terminy
  with future as (
    select b.id from bookings b
    where b.client_id = v_uid and b.status in ('pending', 'confirmed')
      and (exists (select 1 from resource_reservations rr where rr.booking_id = b.id and upper(rr.during) > now())
        or exists (select 1 from booking_items bi join sessions s on s.id = bi.session_id
                   where bi.booking_id = b.id and s.starts_at > now()))
  ), cancelled as (
    update bookings set status = 'cancelled', cancelled_at = now() where id in (select id from future) returning id
  )
  update resource_reservations set active = false where booking_id in (select id from cancelled);

  -- historia zostaje, ale bez powiązania z osobą
  update bookings set client_id = null, booked_for_name = null, notes = null where client_id = v_uid;
  update vouchers set buyer_id = null where buyer_id = v_uid;
  update tasks set owner_id = null where owner_id = v_uid;
  update profiles set referred_by = null where referred_by = v_uid;
  update providers set profile_id = null where profile_id = v_uid;

  delete from auth.users where id = v_uid;
end;
$$;

revoke execute on function admin_link_therapist_account(uuid, text) from public, anon, authenticated;
grant execute on function admin_link_therapist_account(uuid, text) to authenticated;
revoke execute on function delete_my_account() from public, anon, authenticated;
grant execute on function delete_my_account() to authenticated;
-- app_catalog: create or replace zachowuje uprawnienia z 0005 (anon, authenticated)
