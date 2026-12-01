-- 0018 (01.12.2026): poprawki po przeglądzie kodu. Opis każdego błędu: docs/06-przeglad-bledow-2026-12-01.md.
-- Nic nie kasuje z danych. Zmienia tylko funkcje, wyzwalacze, reguły dostępu i działanie kluczy obcych przy usuwaniu konta.
-- Testy: supabase/tests/fixes_2026_12_01.sql (run_local.sh).

-- =====================================================================================================
-- B1. Podszycie się pod masażystę. Klient mógł sam (z pominięciem aplikacji) zmienić e-mail w swoim profilu
--     na adres masażysty; „Konto do logowania” w Panelu łączyło wtedy masażystę z kontem napastnika, a ten widział
--     klientów masażysty (imiona, telefony, uwagi do wizyt) i jego grafik.
--     Teraz: łączymy po POTWIERDZONYM adresie konta logowania (auth.users), a profilu nie da się zmieniać bezpośrednio
--     (aplikacja i tak tego nie robi — wszystko idzie przez funkcje bazy).
-- =====================================================================================================
drop policy if exists own_profile_upd on profiles;
-- e-mail w profilu zawsze taki jak w koncie logowania (naprawia ewentualne wcześniejsze podmiany)
update profiles p set email = u.email from auth.users u where u.id = p.id and p.email is distinct from u.email;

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
  -- adres z konta logowania (potwierdzony linkiem z e-maila), nie z profilu
  select u.id into v_profile from auth.users u
   where lower(u.email) = lower(v_email) and u.email_confirmed_at is not null
   order by u.id limit 1;
  if v_profile is null then
    if exists (select 1 from auth.users u where lower(u.email) = lower(v_email)) then
      raise exception 'Konto % nie jest jeszcze potwierdzone — masażysta musi kliknąć link w e-mailu od nas.', v_email;
    end if;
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

-- B2. Zmiana adresu e-mail konta: profil zostawał ze starym adresem (wyzwalacz reagował tylko na potwierdzenie konta).
drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed after update of email, email_confirmed_at on auth.users
  for each row when (new.email is distinct from old.email or (new.email_confirmed_at is not null and old.email_confirmed_at is null))
  execute function handle_auth_user();

-- =====================================================================================================
-- B3. Godziny pracy = SUMA dyżurów i stałych godzin. Dwa dyżury jeden po drugim (np. „Rano” 10–14 + „Popołudnie” 14–18)
--     albo stałe godziny + dodatkowy dyżur (Ania 12–20 + dyżur 20–22) nie pozwalały zarezerwować wizyty na styku
--     (13:30–14:30, 19:30–20:30): baza wymagała, żeby JEDEN dyżur obejmował całą wizytę.
-- =====================================================================================================
create or replace function provider_works(p_provider uuid, p_during tstzrange) returns boolean
language sql stable security definer set search_path = public as $$
  with tz as (
    select coalesce((select l.timezone from providers p join locations l on l.id = p.location_id where p.id = p_provider),
                    'Europe/Warsaw') as name
  ), spans as (
    select s.during from provider_shifts s
     where s.provider_id = p_provider and s.during && p_during
    union all
    select tstzrange((g.d::date + r.start_time) at time zone tz.name, (g.d::date + r.end_time) at time zone tz.name, '[)')
      from tz
      -- dni (czas lokalny bez strefy), w które wypada wizyta, plus dzień wcześniej
      cross join generate_series(((lower(p_during) at time zone tz.name)::date - 1)::timestamp,
                                 ((upper(p_during) at time zone tz.name)::date)::timestamp, interval '1 day') as g(d)
      join availability_rules r on r.provider_id = p_provider and r.weekday = extract(isodow from g.d)::int
  )
  select coalesce((select range_agg(during) from spans) @> p_during, false);
$$;

create or replace function provider_available(p_provider uuid, p_during tstzrange) returns boolean
language sql stable security definer set search_path = public as $$
  select provider_works(p_provider, p_during)
     and not exists (select 1 from availability_exceptions e where e.provider_id = p_provider and e.during && p_during);
$$;
revoke execute on function provider_works(uuid, tstzrange) from public, anon, authenticated;
revoke execute on function provider_available(uuid, tstzrange) from public, anon, authenticated;

-- B4. Ochrona zapisanych klientów liczona tak samo (suma dyżurów i stałych godzin) i sprawdzana na koniec zmiany
--     (np. wydłużenie dyżuru, do którego przylega drugi, nie jest już odrzucane; usunięcie jednego z dwóch sąsiednich
--     dyżurów, na których styku jest wizyta — jest).
create or replace function protect_booked_shift() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_at timestamptz;
begin
  select min(lower(rr.during)) into v_at
    from resource_reservations rr
   where rr.provider_id = old.provider_id and rr.active
     and rr.during && old.during
     and not provider_works(old.provider_id, rr.during);
  if v_at is not null then
    raise exception 'Masz w tym czasie klientów — najpierw przenieś ich wizyty. (Najbliższa: %)',
      to_char(v_at at time zone 'Europe/Warsaw', 'DD.MM, HH24:MI');
  end if;
  return null;
end;
$$;
-- AFTER (a nie BEFORE): sprawdzamy stan PO zmianie — czy klienci dalej mają masażystę w pracy.
drop trigger if exists protect_booked_shift on provider_shifts;
create trigger protect_booked_shift after update or delete on provider_shifts
  for each row execute function protect_booked_shift();
revoke execute on function protect_booked_shift() from public, anon, authenticated;

-- B5. Zmiana stałych godzin masażysty (Panel → Masażyści) zostawiała zapisanych klientów poza nowymi godzinami
--     (np. piątek 12–21 → 12–20 przy wizycie o 20:00; albo przełączenie „na etacie” → „dochodzi”):
--     klient przychodził, a masażysty nie było w grafiku. Teraz zapis jest odrzucany z datą najbliższej takiej wizyty.
CREATE OR REPLACE FUNCTION public.admin_save_therapist(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  v_conflict timestamptz;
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
  -- (0018) nowe godziny nie mogą zostawić zapisanych klientów bez masażysty
  select min(lower(rr.during)) into v_conflict
    from resource_reservations rr
   where rr.provider_id = v_id and rr.active and upper(rr.during) > now()
     and not provider_works(v_id, rr.during);
  if v_conflict is not null then
    raise exception '% ma zapisanych klientów poza nowymi godzinami (najbliższa wizyta: %) — najpierw przenieś ich wizyty.',
      v_name, to_char(v_conflict at time zone 'Europe/Warsaw', 'DD.MM, HH24:MI');
  end if;
  return v_id;
end;
$function$;

-- B6. book_appointment: blokada wszystkich dyżurów, na które przypada wizyta (wcześniej tylko jednego, który ją
--     w całości obejmował — przy dwóch sąsiednich dyżurach równoległe usunięcie mogło zostawić klienta bez masażysty).
CREATE OR REPLACE FUNCTION public.book_appointment(p_service uuid, p_resource uuid, p_provider uuid, p_start timestamp with time zone, p_addons uuid[] DEFAULT '{}'::uuid[], p_for_name text DEFAULT NULL::text, p_variant uuid DEFAULT NULL::uuid, p_pass uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  svc services;
  var service_variants;
  res resources;
  extra int;
  dur int;
  price numeric(10,2);
  b_id uuid;
  a uuid;
  v_end timestamptz;
  v_owner boolean := is_owner();
  v_upcoming int;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  select * into svc from services where id = p_service and active and archived_at is null;
  select * into res from resources where id = p_resource and active;
  if svc.id is null or res.id is null then raise exception 'Usługa lub gabinet niedostępne'; end if;
  -- tylko wizyty (masaże) i tylko w gabinecie masażu — nie strefa saun, nie cały obiekt
  if svc.model <> 'appointment' or res.kind <> 'massage_room' then raise exception 'Usługa lub gabinet niedostępne'; end if;
  if p_provider is null and not v_owner then raise exception 'Wybierz masażystę albo „Dowolna osoba”.'; end if;
  if p_variant is not null then
    select * into var from service_variants where id = p_variant and service_id = p_service and active;
    if var.id is null then raise exception 'Wybrany wariant jest niedostępny'; end if;
    dur := var.duration_minutes; price := var.price;
  elsif exists (select 1 from service_variants where service_id = p_service and active) then
    raise exception 'Wybierz czas masażu.';
  else
    dur := svc.duration_minutes; price := svc.price;
  end if;
  if p_start is null or p_start < now() then raise exception 'Termin w przeszłości'; end if;
  if not v_owner then
    if p_start < now() + interval '30 minutes' then
      raise exception 'Ten termin jest już zbyt blisko — zadzwoń do nas, sprawdzimy.';
    end if;
    if p_start > now() + interval '180 days' then raise exception 'Masaże rezerwujemy najwyżej pół roku do przodu.'; end if;
    select count(*) into v_upcoming from bookings b
      where b.client_id = auth.uid() and b.status in ('pending', 'confirmed')
        and exists (select 1 from resource_reservations rr
                    where rr.booking_id = b.id and rr.active and rr.provider_id is not null and upper(rr.during) > now());
    if v_upcoming >= 8 then
      raise exception 'Masz już 8 zaplanowanych masaży. Kolejne zarezerwujemy telefonicznie.';
    end if;
  end if;
  select coalesce(sum(extra_minutes), 0) into extra from addons where id = any(coalesce(p_addons, '{}')) and active;
  v_end := p_start + make_interval(mins => dur + extra);

  if p_provider is not null then
    if not provider_does_service(p_provider, p_service) then
      raise exception 'Ten masażysta nie wykonuje tego masażu';
    end if;
    if not provider_available(p_provider, tstzrange(p_start, v_end, '[)')) then
      raise exception 'Masażysta nie pracuje w tym czasie. Wybierz inną godzinę.';
    end if;
    -- dyżury, na które przypada ta wizyta (także dwa sąsiednie), nie znikną w trakcie rezerwacji (równoległe usunięcie poczeka i zobaczy klienta)
    perform 1 from provider_shifts s where s.provider_id = p_provider and s.during && tstzrange(p_start, v_end, '[)') for share;
  end if;

  insert into bookings (location_id, client_id, booked_for_name, status)
    values (res.location_id, auth.uid(), p_for_name,
            case when svc.requires_approval then 'pending'::booking_status else 'confirmed' end)
    returning id into b_id;
  insert into booking_items (booking_id, service_id, variant_id, unit_price) values (b_id, p_service, p_variant, price);
  foreach a in array coalesce(p_addons, '{}') loop
    insert into booking_items (booking_id, addon_id, unit_price)
      select b_id, id, addons.price from addons where id = a and active;
  end loop;
  insert into resource_reservations (booking_id, resource_id, provider_id, during)
    values (b_id, p_resource, p_provider, tstzrange(p_start, v_end, '[)'));
  if res.buffer_minutes > 0 then
    insert into resource_reservations (booking_id, resource_id, during)
      values (b_id, p_resource, tstzrange(v_end, v_end + make_interval(mins => res.buffer_minutes), '[)'));
  end if;
  if p_pass is not null then
    perform pass_consume(p_pass, b_id, auth.uid(), p_service, p_variant, 1, (p_start at time zone push_tz())::date);
  end if;
  return b_id;
exception when exclusion_violation then
  raise exception 'Ten termin właśnie się zajął. Wybierz inny.';
end;
$function$

;

-- =====================================================================================================
-- B7. Usuwanie konta inną drogą niż przycisk w aplikacji (np. prośba klienta telefonicznie / e-mailem,
--     usunięcie w panelu Supabase): baza odmawiała („klucz obcy”), bo zostawały rezerwacje i bony przypisane do osoby.
--     Teraz każde usunięcie konta robi to samo co „Usuń konto” w aplikacji.
-- =====================================================================================================
create or replace function profiles_before_delete() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := old.id;
begin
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
  update bookings set client_id = null, booked_for_name = null, notes = null where client_id = v_uid;
  update vouchers set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Konto usunięte', updated_at = now()
    where buyer_id = v_uid and status = 'pending';
  update vouchers set buyer_id = null where buyer_id = v_uid;
  update vouchers set holder_id = null where holder_id = v_uid;
  update passes set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Konto usunięte', updated_at = now()
    where client_id = v_uid and status = 'pending';
  update passes set client_id = null, holder_name = null, holder_phone = null where client_id = v_uid;
  update tasks set owner_id = null where owner_id = v_uid;
  update profiles set referred_by = null where referred_by = v_uid;
  return old;
end;
$$;
drop trigger if exists profiles_before_delete on profiles;
create trigger profiles_before_delete before delete on profiles for each row execute function profiles_before_delete();
revoke execute on function profiles_before_delete() from public, anon, authenticated;

alter table bookings drop constraint bookings_client_id_fkey,
  add constraint bookings_client_id_fkey foreign key (client_id) references profiles(id) on delete set null;
alter table vouchers drop constraint vouchers_buyer_id_fkey,
  add constraint vouchers_buyer_id_fkey foreign key (buyer_id) references profiles(id) on delete set null;
alter table tasks drop constraint tasks_owner_id_fkey,
  add constraint tasks_owner_id_fkey foreign key (owner_id) references profiles(id) on delete set null;
alter table profiles drop constraint profiles_referred_by_fkey,
  add constraint profiles_referred_by_fkey foreign key (referred_by) references profiles(id) on delete set null;

-- =====================================================================================================
-- B8. Opinie (feedback): klient mógł dopisać ocenę do CUDZEJ rezerwacji (identyfikatory rezerwacji są widoczne
--     w zajętości). Teraz tylko do swojej.
-- =====================================================================================================
drop policy if exists own_feedback on feedback;
create policy own_feedback on feedback for all using (client_id = auth.uid())
  with check (client_id = auth.uid()
              and (booking_id is null or exists (select 1 from bookings b where b.id = booking_id and b.client_id = auth.uid())));
