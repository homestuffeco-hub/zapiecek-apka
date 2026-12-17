-- 0044_promotions.sql — client feedback 17.12.2026: "edytuj promocje" (Paweł).
-- The owner builds promotions himself: which massage (and length), which sauna evenings (every evening in the period
-- or chosen dates), how many people, the price of the whole package, from–to dates, an optional limit of uses and
-- whether the visit earns dukaty. Any number of promotions, each editable at any time.
-- A client books a promotion in one step (book_promotion): the massage and/or the evening, priced as one package.

create table if not exists promotions (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id),
  title text not null check (length(btrim(title)) between 1 and 80),
  body text check (body is null or length(body) <= 1000),
  image text check (image is null or image ~ '^site/[A-Za-z0-9._/-]{1,120}$'),
  service_id uuid references services(id),
  variant_id uuid references service_variants(id),
  evening_mode text not null default 'none' check (evening_mode in ('none', 'any', 'dates')),
  evening_dates date[] not null default '{}',
  evening_seats int not null default 1 check (evening_seats between 1 and 20),
  price numeric(10,2) not null check (price between 0 and 10000),
  valid_from date,
  valid_to date,
  max_uses int check (max_uses is null or max_uses >= 1),
  dukaty boolean not null default true,
  visible boolean not null default true,
  sort int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (service_id is not null or evening_mode <> 'none'),
  check (valid_from is null or valid_to is null or valid_from <= valid_to)
);
alter table promotions enable row level security;
revoke all on promotions from anon, authenticated;

alter table bookings add column if not exists promotion_id uuid references promotions(id) on delete set null;
alter table bookings add column if not exists promotion_main boolean not null default false;
create index if not exists bookings_promotion on bookings (promotion_id) where promotion_id is not null;

-- ---------------------------------------------------------------------------------------------
-- JSON jednej promocji (wewnętrzna)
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
  return jsonb_build_object('id', pr.id, 'title', pr.title, 'body', coalesce(pr.body, ''), 'image', pr.image,
    'serviceId', pr.service_id, 'variantId', pr.variant_id,
    'serviceName', (select s.name from services s where s.id = pr.service_id),
    'minutes', (select v.duration_minutes from service_variants v where v.id = pr.variant_id),
    'eveningMode', pr.evening_mode, 'eveningDates', to_jsonb(pr.evening_dates), 'eveningSeats', pr.evening_seats,
    'price', pr.price, 'validFrom', pr.valid_from, 'validTo', pr.valid_to, 'maxUses', pr.max_uses,
    'used', v_used, 'left', case when pr.max_uses is not null then greatest(pr.max_uses - v_used, 0) end,
    'dukaty', pr.dukaty, 'visible', pr.visible, 'sort', pr.sort, 'state', v_state);
end;
$$;
revoke all on function promotion_json(promotions) from public, anon, authenticated;

-- Dla klientów: tylko aktualne, widoczne i niewyprzedane (także bez logowania).
create or replace function app_promotions() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(j order by (j->>'sort')::int, j->>'title'), '[]'::jsonb)
  from (select promotion_json(pr) j from promotions pr
        where pr.location_id = current_location() and pr.archived_at is null) x
  where x.j->>'state' = 'live';
$$;
revoke all on function app_promotions() from public;
grant execute on function app_promotions() to anon, authenticated;

-- Dla właściciela: wszystkie (poza zarchiwizowanymi) ze stanem live | scheduled | expired | soldout | hidden.
create or replace function admin_promotions() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((select jsonb_agg(promotion_json(pr) order by pr.sort, pr.created_at desc)
                   from promotions pr where pr.location_id = current_location() and pr.archived_at is null), '[]'::jsonb);
end;
$$;
revoke all on function admin_promotions() from public, anon;
grant execute on function admin_promotions() to authenticated;

-- {id?, title, body, image, serviceId, variantId, eveningMode: none|any|dates, eveningDates: ['RRRR-MM-DD'], eveningSeats,
--  price, validFrom, validTo, maxUses (null = bez limitu), dukaty, visible, sort}
create or replace function admin_save_promotion(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_title text := btrim(coalesce(p->>'title', ''));
  v_body text := nullif(btrim(coalesce(p->>'body', '')), '');
  v_image text := nullif(btrim(coalesce(p->>'image', '')), '');
  v_service uuid := nullif(p->>'serviceId', '')::uuid;
  v_variant uuid := nullif(p->>'variantId', '')::uuid;
  v_mode text := coalesce(nullif(p->>'eveningMode', ''), 'none');
  v_dates date[];
  v_seats int := coalesce(nullif(p->>'eveningSeats', '')::int, 1);
  v_price numeric;
  v_from date := nullif(p->>'validFrom', '')::date;
  v_to date := nullif(p->>'validTo', '')::date;
  v_max int := nullif(p->>'maxUses', '')::int;
  v_dukaty boolean := coalesce((p->>'dukaty')::boolean, true);
  v_visible boolean := coalesce((p->>'visible')::boolean, true);
  v_sort int := coalesce(nullif(p->>'sort', '')::int, 0);
begin
  perform assert_owner();
  if length(v_title) < 1 then raise exception 'Wpisz tytuł promocji.'; end if;
  if length(v_title) > 80 then raise exception 'Tytuł może mieć najwyżej 80 znaków.'; end if;
  if length(v_body) > 1000 then raise exception 'Opis może mieć najwyżej 1000 znaków.'; end if;
  if v_image is not null and v_image !~ '^site/[A-Za-z0-9._/-]{1,120}$' then raise exception 'Nieprawidłowe zdjęcie.'; end if;
  if v_mode not in ('none', 'any', 'dates') then raise exception 'Nieprawidłowy rodzaj wieczoru.'; end if;
  if v_service is null and v_mode = 'none' then raise exception 'Promocja musi mieć masaż albo wieczór w saunie.'; end if;
  if v_seats not between 1 and 20 then raise exception 'Liczba osób na wieczór: od 1 do 20.'; end if;
  begin v_price := (p->>'price')::numeric; exception when others then v_price := null; end;
  if v_price is null or v_price < 0 or v_price > 10000 then raise exception 'Cena: od 0 do 10 000 zł.'; end if;
  if v_from is not null and v_to is not null and v_from > v_to then raise exception 'Data „od” nie może być po dacie „do”.'; end if;
  if v_max is not null and v_max < 1 then raise exception 'Limit: co najmniej 1 albo puste (bez limitu).'; end if;
  if v_service is not null then
    if not exists (select 1 from services s where s.id = v_service and s.model = 'appointment' and s.category = 'masaz' and s.archived_at is null) then
      raise exception 'Wybierz masaż z oferty.';
    end if;
    if v_variant is not null and not exists (select 1 from service_variants v where v.id = v_variant and v.service_id = v_service and v.active) then
      raise exception 'Wybrany czas masażu jest niedostępny.';
    end if;
    if v_variant is null and exists (select 1 from service_variants v where v.service_id = v_service and v.active) then
      raise exception 'Wybierz czas masażu.';
    end if;
  else
    v_variant := null;
  end if;
  v_dates := coalesce((select array_agg(distinct d::date order by d::date) from jsonb_array_elements_text(coalesce(p->'eveningDates', '[]'::jsonb)) d), '{}');
  if v_mode = 'dates' and coalesce(array_length(v_dates, 1), 0) = 0 then raise exception 'Wybierz co najmniej jeden wieczór.'; end if;
  if coalesce(array_length(v_dates, 1), 0) > 180 then raise exception 'Najwyżej 180 wieczorów w jednej promocji.'; end if;
  if v_mode <> 'dates' then v_dates := '{}'; end if;

  if v_id is null then
    insert into promotions (location_id, title, body, image, service_id, variant_id, evening_mode, evening_dates, evening_seats, price,
                            valid_from, valid_to, max_uses, dukaty, visible, sort)
      values (current_location(), v_title, v_body, v_image, v_service, v_variant, v_mode, v_dates, v_seats, v_price,
              v_from, v_to, v_max, v_dukaty, v_visible, v_sort)
      returning id into v_id;
    return v_id;
  end if;
  update promotions set title = v_title, body = v_body, image = v_image, service_id = v_service, variant_id = v_variant,
      evening_mode = v_mode, evening_dates = v_dates, evening_seats = v_seats, price = v_price, valid_from = v_from, valid_to = v_to,
      max_uses = v_max, dukaty = v_dukaty, visible = v_visible, sort = v_sort, updated_at = now()
    where id = v_id and location_id = current_location() and archived_at is null;
  if not found then raise exception 'Nie ma takiej promocji.'; end if;
  return v_id;
end;
$$;
revoke all on function admin_save_promotion(jsonb) from public, anon;
grant execute on function admin_save_promotion(jsonb) to authenticated;

create or replace function admin_set_promotion_visible(p_id uuid, p_visible boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  update promotions set visible = coalesce(p_visible, true), updated_at = now() where id = p_id and location_id = current_location() and archived_at is null;
  if not found then raise exception 'Nie ma takiej promocji.'; end if;
end;
$$;
revoke all on function admin_set_promotion_visible(uuid, boolean) from public, anon;
grant execute on function admin_set_promotion_visible(uuid, boolean) to authenticated;

-- Kopia promocji (ukryta, do poprawienia): wygodne przy cyklicznych ofertach.
create or replace function admin_duplicate_promotion(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_new uuid;
begin
  perform assert_owner();
  insert into promotions (location_id, title, body, image, service_id, variant_id, evening_mode, evening_dates, evening_seats, price,
                          valid_from, valid_to, max_uses, dukaty, visible, sort)
    select location_id, left(title || ' (kopia)', 80), body, image, service_id, variant_id, evening_mode, evening_dates, evening_seats, price,
           valid_from, valid_to, max_uses, dukaty, false, sort
    from promotions where id = p_id and location_id = current_location() and archived_at is null
    returning id into v_new;
  if v_new is null then raise exception 'Nie ma takiej promocji.'; end if;
  return v_new;
end;
$$;
revoke all on function admin_duplicate_promotion(uuid) from public, anon;
grant execute on function admin_duplicate_promotion(uuid) to authenticated;

-- Bez rezerwacji — usuwa; z rezerwacjami — archiwum (historia zostaje).
create or replace function admin_delete_promotion(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  if not exists (select 1 from promotions where id = p_id and location_id = current_location() and archived_at is null) then
    raise exception 'Nie ma takiej promocji.';
  end if;
  if exists (select 1 from bookings where promotion_id = p_id) then
    update promotions set archived_at = now(), visible = false, updated_at = now() where id = p_id;
    return 'archived';
  end if;
  delete from promotions where id = p_id;
  return 'deleted';
end;
$$;
revoke all on function admin_delete_promotion(uuid) from public, anon;
grant execute on function admin_delete_promotion(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Rezerwacja pakietu: masaż (jeśli jest w promocji) + wieczór (jeśli jest) naraz, albo nic. Cena = cena promocji.
create or replace function book_promotion(p_promo uuid, p_resource uuid default null, p_provider uuid default null,
                                          p_start timestamptz default null, p_evening date default null, p_for_name text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pr promotions;
  v_today date := voucher_today();
  v_used int;
  v_main uuid;
  v_ev uuid;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  select * into pr from promotions where id = p_promo and location_id = current_location() and archived_at is null for update;
  if not found or not pr.visible then raise exception 'Ta promocja nie jest już dostępna.'; end if;
  if pr.valid_from is not null and pr.valid_from > v_today then raise exception 'Ta promocja jeszcze się nie zaczęła.'; end if;
  if pr.valid_to is not null and pr.valid_to < v_today then raise exception 'Ta promocja już się skończyła.'; end if;
  select count(*) into v_used from bookings b where b.promotion_id = pr.id and b.promotion_main and b.status in ('pending', 'confirmed');
  if pr.max_uses is not null and v_used >= pr.max_uses then raise exception 'Ta promocja jest już wyprzedana.'; end if;

  if pr.evening_mode <> 'none' then
    if p_evening is null then raise exception 'Wybierz wieczór w saunie.'; end if;
    if pr.evening_mode = 'dates' and not (p_evening = any (pr.evening_dates)) then
      raise exception 'W tej promocji nie ma wieczoru w tym dniu.';
    end if;
    if pr.evening_mode = 'any' and ((pr.valid_from is not null and p_evening < pr.valid_from) or (pr.valid_to is not null and p_evening > pr.valid_to)) then
      raise exception 'W tej promocji nie ma wieczoru w tym dniu.';
    end if;
  end if;
  if pr.service_id is not null and (p_resource is null or p_start is null) then raise exception 'Wybierz dzień i godzinę masażu.'; end if;

  if pr.service_id is not null then
    v_main := book_appointment(pr.service_id, p_resource, p_provider, p_start, '{}'::uuid[], p_for_name, pr.variant_id);
    update booking_items set unit_price = pr.price where booking_id = v_main and service_id is not null and addon_id is null;
  end if;
  if pr.evening_mode <> 'none' then
    v_ev := book_sauna_evening(p_evening, pr.evening_seats);
    update booking_items set unit_price = case when v_main is not null then 0 else round(pr.price / pr.evening_seats, 2) end
      where booking_id = v_ev and session_id is not null;
  end if;
  update bookings set promotion_id = pr.id, promotion_main = (id = coalesce(v_main, v_ev)) where id in (v_main, v_ev);
  return jsonb_build_object('bookingId', coalesce(v_main, v_ev), 'eveningBookingId', v_ev, 'price', pr.price);
end;
$$;
revoke all on function book_promotion(uuid, uuid, uuid, timestamptz, date, text) from public, anon;
grant execute on function book_promotion(uuid, uuid, uuid, timestamptz, date, text) to authenticated;

-- Dukaty: wizyta z promocji, której właściciel wyłączył dukaty, ich nie daje (reszta jak w 0026).
create or replace function dukat_earn(p_client uuid, p_kind text, p_points int, p_booking uuid default null, p_ref text default null,
                                      p_note text default null, p_by uuid default null, p_mult numeric default null,
                                      p_provider uuid default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := loyalty_settings_for(p_provider);
  v_id bigint;
begin
  if p_client is null or coalesce(p_points, 0) <= 0 or current_location() is null then return null; end if;
  if not (s->>'enabled')::boolean and p_kind not in ('manual', 'refund') then return null; end if;
  if p_kind = 'visit' and p_booking is not null
     and exists (select 1 from bookings b join promotions pr on pr.id = b.promotion_id where b.id = p_booking and not pr.dukaty) then
    return null;
  end if;
  insert into dukat_entries (location_id, client_id, kind, points, remaining, expires_on, booking_id, ref, note, multiplier, created_by, provider_id)
    values (current_location(), p_client, p_kind, p_points, p_points,
            (voucher_today() + make_interval(months => (s->>'validMonths')::int))::date,
            p_booking, p_ref, left(p_note, 200), p_mult, p_by, p_provider)
    on conflict (client_id, ref) where ref is not null and undone_at is null do nothing
    returning id into v_id;
  return v_id;
end;
$$;
