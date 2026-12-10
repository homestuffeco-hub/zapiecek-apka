-- 0030 (10.12.2026): JEDNO LOGOWANIE DLA WSZYSTKICH — właściciel, masażyści i klienci wchodzą tak samo:
-- Facebook, Google, WhatsApp (kod w wiadomości WhatsApp) albo e-mail z hasłem (bez maila potwierdzającego).
--   * Profil zakłada się z każdej drogi: e-mail albo telefon, imię z Google/Facebooka (full_name albo name).
--   * Właściciel z zaproszenia (owner_invites) TYLKO przez konto Google/Facebook z tym adresem — e-mail z hasłem
--     nie jest już potwierdzany mailem, więc sam adres nie dowodzi, że to Ty. Konto Google musi być pierwszym
--     sposobem logowania tego konta (ochrona przed „zajęciem” adresu przez kogoś obcego zanim się zalogujesz).
--     Ręcznie (przez connector) właściciel może nadać rolę każdemu kontu.
--   * Masażysta: właściciel wpisuje jego e-mail ALBO numer telefonu (WhatsApp) — konto dowolnej drogi.
--   * app_me: telefon, data założenia konta, drogi logowania (ostrzeżenie „to będzie drugie konto”).
--   * set_my_name: imię dla kont z WhatsAppa (bez imienia z Google/Facebooka).

-- =====================================================================
-- Telefon z konta logowania (GoTrue zapisuje bez „+”): „48600100200” → „+48600100200”.
create or replace function auth_phone(p text) returns text
language sql immutable set search_path = public as $$
  select case when nullif(btrim(coalesce(p, '')), '') is null then null
              when btrim(p) like '+%' then btrim(p) else '+' || btrim(p) end;
$$;

create or replace function handle_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, phone, full_name)
  values (new.id, new.email, auth_phone(new.phone),
          nullif(btrim(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '')), ''))
  on conflict (id) do update set email = excluded.email, phone = coalesce(profiles.phone, excluded.phone),
                                 full_name = coalesce(profiles.full_name, excluded.full_name);
  if tg_op = 'INSERT' and jsonb_typeof(new.raw_user_meta_data->'consents') = 'object' then
    insert into consents (user_id, kind, granted, document_version)
    select new.id, k::consent_kind, (new.raw_user_meta_data->'consents'->>k)::boolean, 'v1-rejestracja'
    from jsonb_object_keys(new.raw_user_meta_data->'consents') as k
    where k in ('marketing_push', 'marketing_sms', 'marketing_email')
      and jsonb_typeof(new.raw_user_meta_data->'consents'->k) = 'boolean';
  end if;
  -- sprawdzenie zaproszenia właściciela nigdy nie blokuje założenia konta
  begin perform owner_promote(new.id); exception when others then null; end;
  return new;
end;
$$;

-- Właściciel z zaproszenia: konto, którego PIERWSZY sposób logowania to Google albo Facebook z zaproszonym adresem.
create or replace function owner_promote(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update profiles set role = 'admin'
   where id = p_user and role <> 'admin'
     and exists (
       select 1 from (select i.provider, i.identity_data from auth.identities i where i.user_id = p_user
                      order by i.created_at, i.id limit 1) f
        where f.provider in ('google', 'facebook')
          and lower(btrim(coalesce(f.identity_data->>'email', ''))) in (select email from owner_invites));
  return found;
end;
$$;

-- Nowy sposób logowania (np. pierwsze wejście przez Google) — sprawdź zaproszenie właściciela.
create or replace function handle_auth_identity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin perform owner_promote(new.user_id); exception when others then null; end; -- nigdy nie blokuje logowania
  return null;
end;
$$;
-- Wyzwalacz na auth.identities — jeśli Supabase nie pozwala go założyć, wystarczy ten przy logowaniu (niżej).
do $$
begin
  drop trigger if exists on_auth_identity_created on auth.identities;
  create trigger on_auth_identity_created after insert on auth.identities
    for each row execute function handle_auth_identity();
exception when insufficient_privilege then
  raise notice 'auth.identities: bez wyzwalacza (brak uprawnień) — zaproszenie sprawdzi się przy logowaniu';
end $$;

-- Każde logowanie (GoTrue zapisuje last_sign_in_at) — sprawdź zaproszenie właściciela.
create or replace function handle_auth_signin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin perform owner_promote(new.id); exception when others then null; end; -- nigdy nie blokuje logowania
  return null;
end;
$$;
drop trigger if exists on_auth_user_signin on auth.users;
create trigger on_auth_user_signin after update of last_sign_in_at on auth.users
  for each row execute function handle_auth_signin();

create or replace function admin_invite_owner(p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_user uuid;
  v_done boolean := false;
begin
  perform assert_owner();
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Sprawdź adres e-mail.'; end if;
  insert into owner_invites (email) values (v_email) on conflict (email) do nothing;
  for v_user in select distinct i.user_id from auth.identities i where lower(i.identity_data->>'email') = v_email loop
    if owner_promote(v_user) then v_done := true; end if;
  end loop;
  return case when v_done then 'promoted' else 'invited' end;
end;
$$;

-- =====================================================================
-- Masażysta: konto po e-mailu ALBO numerze telefonu (WhatsApp). Pusty = odłącz.
create or replace function admin_link_therapist_account(p_therapist uuid, p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_login text := btrim(coalesce(p_email, ''));
  v_digits text := regexp_replace(coalesce(p_email, ''), '\D', '', 'g');
  v_profile uuid;
  v_other text;
  v_external boolean;
begin
  perform assert_owner();
  select is_external into v_external from providers where id = p_therapist;
  if v_external is null then raise exception 'Nie ma takiego masażysty.'; end if;
  if v_login = '' then
    update providers set profile_id = null where id = p_therapist;
    return 'unlinked';
  end if;
  if position('@' in v_login) > 0 then
    select u.id into v_profile from auth.users u where lower(u.email) = lower(v_login) order by u.created_at limit 1;
    if v_profile is null then
      raise exception 'Nie ma konta z adresem %. Poproś masażystę, żeby najpierw zalogował się w aplikacji.', v_login;
    end if;
  else
    if length(v_digits) = 9 then v_digits := '48' || v_digits; end if;
    if length(v_digits) < 9 then raise exception 'Wpisz e-mail albo numer telefonu masażysty.'; end if;
    select u.id into v_profile from auth.users u where regexp_replace(coalesce(u.phone, ''), '\D', '', 'g') = v_digits
      order by u.created_at limit 1;
    if v_profile is null then
      raise exception 'Nie ma konta z numerem %. Poproś masażystę, żeby najpierw zalogował się przez WhatsApp.', v_login;
    end if;
  end if;
  select display_name into v_other from providers where profile_id = v_profile and id <> p_therapist;
  if v_other is not null then raise exception 'To konto jest już powiązane z: %.', v_other; end if;
  update providers set profile_id = v_profile where id = p_therapist;
  update profiles set role = case when v_external then 'external_therapist'::user_role else 'staff'::user_role end
   where id = v_profile and role = 'client';
  return 'linked';
end;
$$;

-- =====================================================================
-- Ja: + telefon, data założenia konta, sposoby logowania (email, google, facebook, phone).
create or replace function app_me() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else (
    select jsonb_build_object('id', pr.id, 'email', pr.email, 'phone', pr.phone, 'fullName', pr.full_name, 'role', pr.role,
                              'therapistId', (select id from providers where profile_id = pr.id),
                              'createdAt', pr.created_at,
                              'methods', coalesce((select jsonb_agg(distinct i.provider) from auth.identities i where i.user_id = pr.id), '[]'::jsonb))
    from profiles pr where pr.id = auth.uid()) end;
$$;

-- Imię (konto z WhatsAppa nie ma imienia z Google/Facebooka).
create or replace function set_my_name(p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  if auth.uid() is null then raise exception 'Zaloguj się.'; end if;
  if length(v) < 2 then raise exception 'Wpisz imię (co najmniej 2 litery).'; end if;
  if length(v) > 80 then raise exception 'Imię może mieć najwyżej 80 znaków.'; end if;
  update profiles set full_name = v where id = auth.uid();
  return v;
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
-- =====================================================================
revoke execute on function auth_phone(text) from public, anon, authenticated;
revoke execute on function handle_auth_user() from public, anon, authenticated;
revoke execute on function owner_promote(uuid) from public, anon, authenticated;
revoke execute on function handle_auth_identity() from public, anon, authenticated;
revoke execute on function handle_auth_signin() from public, anon, authenticated;
revoke execute on function admin_invite_owner(text) from public, anon;
grant execute on function admin_invite_owner(text) to authenticated;
revoke execute on function admin_link_therapist_account(uuid, text) from public, anon;
grant execute on function admin_link_therapist_account(uuid, text) to authenticated;
revoke execute on function app_me() from public, anon;
grant execute on function app_me() to authenticated;
revoke execute on function set_my_name(text) from public, anon;
grant execute on function set_my_name(text) to authenticated;
