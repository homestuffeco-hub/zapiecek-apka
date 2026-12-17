-- 0051_promotion_days.sql — client feedback 17.12.2026 (Paweł, 18:40): "po naciśnięciu zarezerwuj powinien pojawić się kalendarz
-- i Paweł wyznacza dni, kiedy można". The owner chooses the days of the massage in a promotion (empty = every day of the promotion);
-- until now the massage could be booked on any day, also long after the promotion ended.
alter table promotions add column if not exists massage_dates date[] not null default '{}';

create or replace function promotion_json(pr promotions) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_used int := (select count(*) from bookings b where b.promotion_id = pr.id and b.promotion_main and b.status <> 'cancelled');
  v_today date := voucher_today();
  v_state text;
begin
  v_state := case when not pr.visible then 'hidden'
                  when pr.valid_from is not null and pr.valid_from > v_today then 'scheduled'
                  when pr.valid_to is not null and pr.valid_to < v_today then 'expired'
                  when cardinality(pr.massage_dates) > 0 and not exists (select 1 from unnest(pr.massage_dates) d where d >= v_today) then 'expired'
                  when pr.evening_mode = 'dates' and not exists (select 1 from unnest(pr.evening_dates) d where d >= v_today) then 'expired'
                  when pr.max_uses is not null and v_used >= pr.max_uses then 'soldout'
                  when pr.service_id is not null and not exists (select 1 from services s where s.id = pr.service_id and s.active and s.archived_at is null) then 'unavailable'
                  when pr.service_id is not null and case when pr.variant_id is null
                         then exists (select 1 from service_variants v where v.service_id = pr.service_id and v.active)
                         else not exists (select 1 from service_variants v where v.id = pr.variant_id and v.active) end then 'unavailable'
                  else 'live' end;
  return jsonb_build_object('id', pr.id, 'title', pr.title, 'body', coalesce(pr.body, ''), 'image', pr.image, 'photos', to_jsonb(pr.photos),
    'serviceId', pr.service_id, 'variantId', pr.variant_id,
    'serviceName', (select s.name from services s where s.id = pr.service_id),
    'minutes', (select v.duration_minutes from service_variants v where v.id = pr.variant_id),
    'massageDates', to_jsonb(pr.massage_dates),
    'eveningMode', pr.evening_mode, 'eveningDates', to_jsonb(pr.evening_dates), 'eveningSeats', pr.evening_seats,
    'price', pr.price, 'validFrom', pr.valid_from, 'validTo', pr.valid_to, 'maxUses', pr.max_uses,
    'used', v_used, 'left', case when pr.max_uses is not null then greatest(pr.max_uses - v_used, 0) end,
    'dukaty', pr.dukaty, 'visible', pr.visible, 'sort', pr.sort, 'state', v_state);
end;
$$;

-- massageDates: [] = każdy dzień w okresie promocji; brak klucza (starsza aplikacja) = bez zmian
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
  v_mdates date[];
  v_seats int := coalesce(nullif(p->>'eveningSeats', '')::int, 1);
  v_price numeric;
  v_from date;
  v_to date;
  v_max int := nullif(p->>'maxUses', '')::int;
  v_dukaty boolean := coalesce((p->>'dukaty')::boolean, true);
  v_visible boolean := coalesce((p->>'visible')::boolean, true);
  v_sort int := nullif(p->>'sort', '')::int; -- brak = bez zmian (nowa: 0)
  v_photos text[] := case when p ? 'photos' then clean_photo_paths(p->'photos') end; -- brak = bez zmian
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
  begin
    v_from := nullif(p->>'validFrom', '')::date;
    v_to := nullif(p->>'validTo', '')::date;
    v_dates := coalesce((select array_agg(distinct d::date order by d::date) from jsonb_array_elements_text(coalesce(p->'eveningDates', '[]'::jsonb)) d), '{}');
    if p ? 'massageDates' then
      v_mdates := coalesce((select array_agg(distinct d::date order by d::date) from jsonb_array_elements_text(coalesce(nullif(p->'massageDates', 'null'::jsonb), '[]'::jsonb)) d), '{}');
    end if;
  exception when others then
    raise exception 'Nie ma takiej daty — sprawdź dzień i miesiąc.';
  end;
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
  if v_mode = 'dates' and coalesce(array_length(v_dates, 1), 0) = 0 then raise exception 'Wybierz co najmniej jeden wieczór.'; end if;
  if coalesce(array_length(v_dates, 1), 0) > 180 then raise exception 'Najwyżej 180 wieczorów w jednej promocji.'; end if;
  if v_mode <> 'dates' then v_dates := '{}'; end if;
  if v_service is null then v_mdates := '{}'; end if;
  if cardinality(v_mdates) > 180 then raise exception 'Najwyżej 180 dni masażu w jednej promocji.'; end if;

  if v_id is null then
    insert into promotions (location_id, title, body, image, service_id, variant_id, evening_mode, evening_dates, evening_seats, price,
                            valid_from, valid_to, max_uses, dukaty, visible, sort, photos, massage_dates)
      values (current_location(), v_title, v_body, v_image, v_service, v_variant, v_mode, v_dates, v_seats, v_price,
              v_from, v_to, v_max, v_dukaty, v_visible, coalesce(v_sort, 0), coalesce(v_photos, '{}'), coalesce(v_mdates, '{}'))
      returning id into v_id;
    return v_id;
  end if;
  update promotions set title = v_title, body = v_body, image = v_image, service_id = v_service, variant_id = v_variant,
      evening_mode = v_mode, evening_dates = v_dates, evening_seats = v_seats, price = v_price, valid_from = v_from, valid_to = v_to,
      max_uses = v_max, dukaty = v_dukaty, visible = v_visible, sort = coalesce(v_sort, sort),
      photos = coalesce(v_photos, photos), massage_dates = coalesce(v_mdates, massage_dates), updated_at = now()
    where id = v_id and location_id = current_location() and archived_at is null;
  if not found then raise exception 'Nie ma takiej promocji.'; end if;
  return v_id;
end;
$$;

create or replace function admin_duplicate_promotion(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_new uuid;
begin
  perform assert_owner();
  insert into promotions (location_id, title, body, image, photos, service_id, variant_id, evening_mode, evening_dates, evening_seats, price,
                          valid_from, valid_to, max_uses, dukaty, visible, sort, massage_dates)
    select location_id, left(title || ' (kopia)', 80), body, image, photos, service_id, variant_id, evening_mode, evening_dates, evening_seats, price,
           valid_from, valid_to, max_uses, dukaty, false, sort, massage_dates
    from promotions where id = p_id and location_id = current_location() and archived_at is null
    returning id into v_new;
  if v_new is null then raise exception 'Nie ma takiej promocji.'; end if;
  return v_new;
end;
$$;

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
  v_mday date := (p_start at time zone push_tz())::date; -- dzień masażu w Polsce
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  select * into pr from promotions where id = p_promo and location_id = current_location() and archived_at is null for update;
  if not found or not pr.visible then raise exception 'Ta promocja nie jest już dostępna.'; end if;
  if pr.valid_from is not null and pr.valid_from > v_today then raise exception 'Ta promocja jeszcze się nie zaczęła.'; end if;
  if pr.valid_to is not null and pr.valid_to < v_today then raise exception 'Ta promocja już się skończyła.'; end if;
  select count(*) into v_used from bookings b where b.promotion_id = pr.id and b.promotion_main and b.status <> 'cancelled';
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
  if pr.service_id is not null and (case when cardinality(pr.massage_dates) > 0 then not (v_mday = any (pr.massage_dates))
       else coalesce(v_mday < pr.valid_from, false) or coalesce(v_mday > pr.valid_to, false) end) then
    raise exception 'W tej promocji nie ma masażu w tym dniu — wybierz dzień z kalendarza.';
  end if;

  if pr.service_id is not null then
    v_main := book_appointment(pr.service_id, p_resource, p_provider, p_start, '{}'::uuid[], p_for_name, pr.variant_id);
    update booking_items set unit_price = pr.price where booking_id = v_main and service_id is not null and addon_id is null;
  end if;
  if pr.evening_mode <> 'none' then
    v_ev := book_sauna_evening(p_evening, pr.evening_seats, p_for_name);
    update booking_items set unit_price = case when v_main is not null then 0 else round(pr.price / pr.evening_seats, 2) end
      where booking_id = v_ev and session_id is not null;
    -- cena za osobę jest w groszach: np. 100 zł / 3 os. = 33,33 — brakujący grosz dopisany, żeby razem było dokładnie 100 zł
    if v_main is null and round(pr.price / pr.evening_seats, 2) * pr.evening_seats <> pr.price then
      insert into booking_items (booking_id, seats, unit_price)
        values (v_ev, 1, pr.price - round(pr.price / pr.evening_seats, 2) * pr.evening_seats);
    end if;
  end if;
  update bookings set promotion_id = pr.id, promotion_main = (id = coalesce(v_main, v_ev)),
      promotion_group = case when v_main is not null and v_ev is not null then v_main end where id in (v_main, v_ev);
  return jsonb_build_object('bookingId', coalesce(v_main, v_ev), 'eveningBookingId', v_ev, 'price', pr.price);
end;
$$;
