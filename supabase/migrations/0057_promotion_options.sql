-- 0057_promotion_options.sql — client feedback 16–18.12.2026 (Paweł): a massage before an event, a price for one person and for a couple.
-- Rule agreed with the builder on 18.12.2026: give the owner as many settings as possible and let him choose.
--   * event_mode: a package may include a ticket for an event — none | any (every upcoming one in the period) | types (chosen kinds) | events (chosen ones);
--   * massage_timing: any day | same_day (the day of the event or evening) | before (same day, the massage ends before it starts);
--   * options: several prices in one promotion, [{label, people, price}]; empty = one price as before. price / evening_seats then hold the cheapest one.
-- Older apps: missing keys change nothing; booking such a promotion from an old app is refused with a hint to reopen the app.

alter table promotions add column if not exists event_mode text not null default 'none' check (event_mode in ('none', 'any', 'types', 'events'));
alter table promotions add column if not exists event_types uuid[] not null default '{}';
alter table promotions add column if not exists event_ids uuid[] not null default '{}';
alter table promotions add column if not exists massage_timing text not null default 'any' check (massage_timing in ('any', 'same_day', 'before'));
alter table promotions add column if not exists options jsonb not null default '[]';

-- 0044 wymagało masażu albo wieczoru; teraz wystarczy też wydarzenie
do $do$
declare c text;
begin
  select conname into c from pg_constraint
    where conrelid = 'promotions'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%service_id IS NOT NULL%' and pg_get_constraintdef(oid) like '%evening_mode%';
  if c is not null then execute format('alter table promotions drop constraint %I', c); end if;
end
$do$;
alter table promotions add constraint promotions_content_check check (service_id is not null or evening_mode <> 'none' or event_mode <> 'none');
alter table promotions add constraint promotions_one_sauna_check check (evening_mode = 'none' or event_mode = 'none');

-- Warianty cen po sprawdzeniu (wewnętrzna).
create or replace function promotion_options(p jsonb) returns jsonb
language plpgsql stable set search_path = public as $$
declare
  o jsonb;
  v_label text; v_people int; v_price numeric(10,2);
  v jsonb := '[]'::jsonb;
begin
  if p is null or jsonb_typeof(p) = 'null' then return v; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'Nieprawidłowe warianty cen.'; end if;
  if jsonb_array_length(p) > 10 then raise exception 'Najwyżej 10 wariantów ceny.'; end if;
  for o in select * from jsonb_array_elements(p) loop
    v_label := btrim(coalesce(o->>'label', ''));
    if length(v_label) not between 1 and 40 then raise exception 'Nazwa wariantu: od 1 do 40 znaków, np. „Para”.'; end if;
    begin
      v_people := (o->>'people')::int;
      v_price := (o->>'price')::numeric;
    exception when others then
      raise exception 'Wariant „%” — cena i liczba osób muszą być liczbami.', v_label;
    end;
    if v_people is null or v_people not between 1 and 20 then raise exception 'Wariant „%” — liczba osób: od 1 do 20.', v_label; end if;
    if v_price is null or v_price < 0 or v_price > 10000 then raise exception 'Wariant „%” — cena: od 0 do 10 000 zł.', v_label; end if;
    if exists (select 1 from jsonb_array_elements(v) x where lower(x->>'label') = lower(v_label)) then raise exception 'Wariant „%” jest dwa razy.', v_label; end if;
    v := v || jsonb_build_object('label', v_label, 'people', v_people, 'price', v_price);
  end loop;
  return v;
end;
$$;
revoke all on function promotion_options(jsonb) from public, anon, authenticated;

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
                  when pr.event_mode = 'events' and not exists (select 1 from sessions e where e.id = any (pr.event_ids) and not e.cancelled and e.starts_at > now()) then 'expired'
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
    'eventMode', pr.event_mode, 'eventTypes', to_jsonb(pr.event_types), 'eventIds', to_jsonb(pr.event_ids),
    'massageTiming', pr.massage_timing, 'options', pr.options,
    'price', pr.price, 'validFrom', pr.valid_from, 'validTo', pr.valid_to, 'maxUses', pr.max_uses,
    'used', v_used, 'left', case when pr.max_uses is not null then greatest(pr.max_uses - v_used, 0) end,
    'dukaty', pr.dukaty, 'visible', pr.visible, 'sort', pr.sort, 'state', v_state);
end;
$$;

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
  cur promotions; -- nowe klucze (0057): brak w zapisie ze starszej aplikacji = bez zmian
  v_emode text;
  v_etypes uuid[] := '{}';
  v_eids uuid[] := '{}';
  v_timing text;
  v_options jsonb;
begin
  perform assert_owner();
  if v_id is not null then
    select * into cur from promotions where id = v_id and location_id = current_location() and archived_at is null for update;
  end if;
  v_emode := case when p ? 'eventMode' then coalesce(nullif(p->>'eventMode', ''), 'none')
                  when v_mode <> 'none' then 'none' else coalesce(cur.event_mode, 'none') end;
  v_options := promotion_options(case when p ? 'options' then p->'options' else cur.options end);
  if length(v_title) < 1 then raise exception 'Wpisz tytuł promocji.'; end if;
  if length(v_title) > 80 then raise exception 'Tytuł może mieć najwyżej 80 znaków.'; end if;
  if length(v_body) > 1000 then raise exception 'Opis może mieć najwyżej 1000 znaków.'; end if;
  if v_image is not null and v_image !~ '^site/[A-Za-z0-9._/-]{1,120}$' then raise exception 'Nieprawidłowe zdjęcie.'; end if;
  if v_mode not in ('none', 'any', 'dates') then raise exception 'Nieprawidłowy rodzaj wieczoru.'; end if;
  if v_emode not in ('none', 'any', 'types', 'events') then raise exception 'Nieprawidłowy wybór wydarzeń.'; end if;
  if v_mode <> 'none' and v_emode <> 'none' then raise exception 'Wybierz wieczór w saunie albo wydarzenie — nie oba naraz.'; end if;
  if v_service is null and v_mode = 'none' and v_emode = 'none' then raise exception 'Promocja musi mieć masaż albo wieczór w saunie, albo wydarzenie.'; end if;
  if v_emode = 'types' then
    select coalesce(array_agg(t.id), '{}') into v_etypes from services t
      where t.category = 'wydarzenie' and t.location_id = current_location()
        and t.id in (select try_uuid(x) from jsonb_array_elements_text(case when p ? 'eventTypes' then coalesce(nullif(p->'eventTypes', 'null'::jsonb), '[]'::jsonb) else to_jsonb(cur.event_types) end) x);
    if cardinality(v_etypes) = 0 then raise exception 'Wybierz co najmniej jeden rodzaj wydarzenia.'; end if;
  elsif v_emode = 'events' then
    select coalesce(array_agg(e.id order by e.starts_at), '{}') into v_eids from sessions e
      where e.kind = 'event'
        and e.id in (select try_uuid(x) from jsonb_array_elements_text(case when p ? 'eventIds' then coalesce(nullif(p->'eventIds', 'null'::jsonb), '[]'::jsonb) else to_jsonb(cur.event_ids) end) x);
    if cardinality(v_eids) = 0 then raise exception 'Wybierz co najmniej jedno wydarzenie.'; end if;
    if cardinality(v_eids) > 200 then raise exception 'Najwyżej 200 wydarzeń w jednej promocji.'; end if;
  end if;
  v_timing := case when v_service is null or (v_mode = 'none' and v_emode = 'none') then 'any'
                   when p ? 'massageTiming' then coalesce(nullif(p->>'massageTiming', ''), 'any') else coalesce(cur.massage_timing, 'any') end;
  if v_timing not in ('any', 'same_day', 'before') then raise exception 'Nieprawidłowa pora masażu.'; end if;
  if v_seats not between 1 and 20 then raise exception 'Liczba osób na wieczór: od 1 do 20.'; end if;
  begin v_price := (p->>'price')::numeric; exception when others then v_price := null; end;
  if jsonb_array_length(v_options) > 0 then -- kilka cen: „price” i osoby = najtańszy wariant (karta pokazuje „od …”)
    select (o->>'price')::numeric, (o->>'people')::int into v_price, v_seats from jsonb_array_elements(v_options) o order by 1, 2 limit 1;
  end if;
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
                            valid_from, valid_to, max_uses, dukaty, visible, sort, photos, massage_dates,
                            event_mode, event_types, event_ids, massage_timing, options)
      values (current_location(), v_title, v_body, v_image, v_service, v_variant, v_mode, v_dates, v_seats, v_price,
              v_from, v_to, v_max, v_dukaty, v_visible, coalesce(v_sort, 0), coalesce(v_photos, '{}'), coalesce(v_mdates, '{}'),
              v_emode, v_etypes, v_eids, v_timing, v_options)
      returning id into v_id;
    return v_id;
  end if;
  update promotions set title = v_title, body = v_body, image = v_image, service_id = v_service, variant_id = v_variant,
      evening_mode = v_mode, evening_dates = v_dates, evening_seats = v_seats, price = v_price, valid_from = v_from, valid_to = v_to,
      max_uses = v_max, dukaty = v_dukaty, visible = v_visible, sort = coalesce(v_sort, sort),
      photos = coalesce(v_photos, photos), massage_dates = coalesce(v_mdates, massage_dates),
      event_mode = v_emode, event_types = v_etypes, event_ids = v_eids, massage_timing = v_timing, options = v_options, updated_at = now()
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
                          valid_from, valid_to, max_uses, dukaty, visible, sort, massage_dates,
                          event_mode, event_types, event_ids, massage_timing, options)
    select location_id, left(title || ' (kopia)', 80), body, image, photos, service_id, variant_id, evening_mode, evening_dates, evening_seats, price,
           valid_from, valid_to, max_uses, dukaty, false, sort, massage_dates,
           event_mode, event_types, event_ids, massage_timing, options
    from promotions where id = p_id and location_id = current_location() and archived_at is null
    returning id into v_new;
  if v_new is null then raise exception 'Nie ma takiej promocji.'; end if;
  return v_new;
end;
$$;

-- nowe argumenty = nowa sygnatura, więc stara znika; wywołania z dotychczasowymi argumentami działają dalej
drop function if exists book_promotion(uuid, uuid, uuid, timestamptz, date, text);
create or replace function book_promotion(p_promo uuid, p_resource uuid default null, p_provider uuid default null,
                                          p_start timestamptz default null, p_evening date default null, p_for_name text default null,
                                          p_event uuid default null, p_option int default null, p_price numeric default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pr promotions;
  v_today date := voucher_today();
  v_used int;
  v_main uuid;
  v_ev uuid;
  v_mday date := (p_start at time zone push_tz())::date; -- dzień masażu w Polsce
  v_price numeric(10,2);
  v_seats int;
  v_label text;
  s sessions; -- wydarzenie albo wieczór z pakietu
  v_day date;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  select * into pr from promotions where id = p_promo and location_id = current_location() and archived_at is null for update;
  if not found or not pr.visible then raise exception 'Ta promocja nie jest już dostępna.'; end if;
  if pr.valid_from is not null and pr.valid_from > v_today then raise exception 'Ta promocja jeszcze się nie zaczęła.'; end if;
  if pr.valid_to is not null and pr.valid_to < v_today then raise exception 'Ta promocja już się skończyła.'; end if;
  select count(*) into v_used from bookings b where b.promotion_id = pr.id and b.promotion_main and b.status <> 'cancelled';
  if pr.max_uses is not null and v_used >= pr.max_uses then raise exception 'Ta promocja jest już wyprzedana.'; end if;

  -- wariant ceny (0057): numer z listy; p_price = cena, którą klient widział — zmiana w międzyczasie nie może go zaskoczyć
  v_price := pr.price;
  v_seats := pr.evening_seats;
  if jsonb_array_length(pr.options) > 0 then
    if p_option is null or p_option < 0 or p_option >= jsonb_array_length(pr.options) then
      raise exception 'Wybierz wariant promocji. Nie widzisz wyboru? Zamknij aplikację i otwórz ją ponownie.';
    end if;
    v_price := (pr.options->p_option->>'price')::numeric;
    v_seats := (pr.options->p_option->>'people')::int;
    v_label := pr.options->p_option->>'label';
  end if;
  if p_price is not null and p_price <> v_price then raise exception 'Cena tej promocji właśnie się zmieniła — sprawdź ją i zarezerwuj jeszcze raz.'; end if;

  if pr.event_mode <> 'none' then
    if p_event is null then raise exception 'Wybierz wydarzenie. Nie widzisz wyboru? Zamknij aplikację i otwórz ją ponownie.'; end if;
    select * into s from sessions where id = p_event and kind = 'event' and not cancelled;
    if not found then raise exception 'Tego wydarzenia już nie ma — wybierz inne.'; end if;
    v_day := (s.starts_at at time zone push_tz())::date;
    if not (case pr.event_mode when 'events' then s.id = any (pr.event_ids)
              else (pr.event_mode = 'any' or s.service_id = any (pr.event_types))
                   and coalesce(v_day >= pr.valid_from, true) and coalesce(v_day <= pr.valid_to, true) end) then
      raise exception 'Ta promocja nie obejmuje tego wydarzenia.';
    end if;
  end if;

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

  if pr.evening_mode <> 'none' then
    select * into s from sessions where id = ensure_sauna_evening(p_evening);
    v_day := p_evening;
  end if;
  if pr.service_id is not null and pr.massage_timing <> 'any' and v_mday <> v_day then
    raise exception 'Masaż w tej promocji jest w dniu % — wybierz godzinę tego dnia.', to_char(v_day, 'DD.MM');
  end if;

  if pr.service_id is not null then
    v_main := book_appointment(pr.service_id, p_resource, p_provider, p_start, '{}'::uuid[], p_for_name, pr.variant_id);
    update booking_items set unit_price = v_price where booking_id = v_main and service_id is not null and addon_id is null;
    -- „przed wydarzeniem”: liczy się koniec masażu (bez sprzątania gabinetu)
    if pr.massage_timing = 'before' and (select upper(rr.during) from resource_reservations rr where rr.booking_id = v_main order by lower(rr.during) limit 1) > s.starts_at then
      raise exception 'Masaż musi się skończyć przed % — wybierz wcześniejszą godzinę.', to_char(s.starts_at at time zone push_tz(), 'HH24:MI');
    end if;
  end if;
  if pr.evening_mode <> 'none' or pr.event_mode <> 'none' then
    v_ev := case when pr.event_mode <> 'none' then book_session(p_event, v_seats, p_for_name) else book_sauna_evening(p_evening, v_seats, p_for_name) end;
    update booking_items set unit_price = case when v_main is not null then 0 else round(v_price / v_seats, 2) end
      where booking_id = v_ev and session_id is not null;
    -- cena za osobę jest w groszach: np. 100 zł / 3 os. = 33,33 — brakujący grosz dopisany, żeby razem było dokładnie 100 zł
    if v_main is null and round(v_price / v_seats, 2) * v_seats <> v_price then
      insert into booking_items (booking_id, seats, unit_price)
        values (v_ev, 1, v_price - round(v_price / v_seats, 2) * v_seats);
    end if;
  end if;
  update bookings set promotion_id = pr.id, promotion_main = (id = coalesce(v_main, v_ev)),
      promotion_group = case when v_main is not null and v_ev is not null then v_main end,
      notes = case when v_label is not null then concat_ws(' · ', notes, 'Promocja: ' || v_label) else notes end where id in (v_main, v_ev);
  return jsonb_build_object('bookingId', coalesce(v_main, v_ev), 'eveningBookingId', v_ev, 'price', v_price);
end;
$$;
revoke all on function book_promotion(uuid, uuid, uuid, timestamptz, date, text, uuid, int, numeric) from public, anon;
grant execute on function book_promotion(uuid, uuid, uuid, timestamptz, date, text, uuid, int, numeric) to authenticated;
