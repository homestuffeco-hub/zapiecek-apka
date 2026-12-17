-- 0049_audit_fixes.sql — audit of tasks 1-4 (docs/AUDYT-ZADAN-1-4.md, report docs/AUDYT-WYNIKI-2026-12-17.md).
--   * promotions: both halves of a package are linked (promotion_group) and cancelled together; exact package price for groups;
--     a service voucher does not pay for a whole package; moving a promotion booking keeps the promotion price;
--     new state "unavailable" (massage hidden, archived or its length removed); chosen evenings all in the past = expired;
--     deleting a massage length used by a promotion no longer fails.
--   * photos are saved in the same transaction as the event / event type / promotion (key "photos");
--     admin_unused_photos lists files no longer used anywhere.
--   * past and cancelled events of an archived type can be edited.
--   * booking edits: the therapist is told, reminders are sent again for the new date, an event blocks moving an evening there.
--   * loyalty: technical bounds only (values that made settling a visit fail), long reward names.
--   * the forum is called "Forum" in messages from the database too.

-- =====================================================================
-- PROMOCJE
alter table bookings add column if not exists promotion_group uuid;
create index if not exists bookings_promotion_group on bookings (promotion_group) where promotion_group is not null;
-- pakiety zarezerwowane przed tą migracją: obie rezerwacje powstały w jednej transakcji (ta sama chwila)
update bookings e set promotion_group = m.id from bookings m
  where e.promotion_id is not null and m.promotion_id = e.promotion_id and m.promotion_main and not e.promotion_main
    and m.created_at = e.created_at and m.client_id is not distinct from e.client_id and e.promotion_group is null;
update bookings m set promotion_group = m.id where m.promotion_main and m.promotion_group is null
  and exists (select 1 from bookings e where e.promotion_group = m.id);

-- usunięcie czasu masażu w ofercie nie może się wywracać na promocji (promocja dostaje stan „masaż niedostępny”)
alter table promotions drop constraint if exists promotions_variant_id_fkey;
alter table promotions add constraint promotions_variant_id_fkey foreign key (variant_id) references service_variants(id) on delete set null;

-- Druga, jeszcze nieodwołana rezerwacja tego samego pakietu (wewnętrzna).
create or replace function booking_package_sibling(p_booking uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select s.id from bookings b join bookings s on s.promotion_group = b.promotion_group and s.id <> b.id
  where b.id = p_booking and s.status not in ('cancelled') limit 1;
$$;
revoke all on function booking_package_sibling(uuid) from public, anon, authenticated;

-- Do okienka „Odwołać?”: co jeszcze zniknie razem z tą rezerwacją (null = nic). Własna rezerwacja albo właściciel.
create or replace function booking_package_info(p_booking uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  b bookings;
  v_sib uuid;
begin
  select * into b from bookings where id = p_booking;
  if not found or not (is_owner() or coalesce(b.client_id = auth.uid(), false)) then return null; end if;
  v_sib := booking_package_sibling(b.id);
  if v_sib is null or coalesce(booking_start(v_sib) <= now(), false) then return null; end if;
  return jsonb_build_object('promotion', (select title from promotions where id = b.promotion_id),
                            'other', booking_title(v_sib), 'start', booking_start(v_sib));
end;
$$;
revoke all on function booking_package_info(uuid) from public, anon;
grant execute on function booking_package_info(uuid) to authenticated;

-- Odwołanie jednej części pakietu odwołuje drugą (jedna cena za całość). Gdy druga część już się zaczęła (może ją wtedy
-- odwołać tylko właściciel): zostaje, a wieczór bez masażu dostaje zwykłą cenę zamiast 0 zł.
create or replace function bookings_cancel_package() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  s bookings;
begin
  for s in select * from bookings where promotion_group = new.promotion_group and id <> new.id
             and status in ('pending', 'confirmed') and settled_at is null loop
    if coalesce(booking_start(s.id) > now(), true) then
      update bookings set status = 'cancelled', cancelled_at = now() where id = s.id and status in ('pending', 'confirmed');
      update resource_reservations set active = false where booking_id = s.id;
    elsif not s.promotion_main then
      update booking_items bi
        set unit_price = coalesce(se.price, (select price from services where id = se.service_id),
                                  (select round(pr.price / pr.evening_seats, 2) from promotions pr where pr.id = s.promotion_id))
        from sessions se where se.id = bi.session_id and bi.booking_id = s.id;
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function bookings_cancel_package() from public, anon, authenticated;
drop trigger if exists bookings_cancel_package on bookings;
create trigger bookings_cancel_package after update of status on bookings for each row
  when (new.status = 'cancelled' and old.status is distinct from 'cancelled' and new.promotion_group is not null)
  execute function bookings_cancel_package();

-- Bon na konkretny masaż nie opłaca całego pakietu (masaż + wieczór).
create or replace function voucher_not_for_package() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if booking_package_sibling(new.booking_id) is not null then
    raise exception 'To pakiet promocyjny — bon na usługę go nie obejmuje. Użyj bonu kwotowego albo zapłać na miejscu.';
  end if;
  return new;
end;
$$;
revoke all on function voucher_not_for_package() from public, anon, authenticated;
drop trigger if exists voucher_redemptions_package on voucher_redemptions;
create trigger voucher_redemptions_package before insert on voucher_redemptions for each row
  when (new.amount is null and new.booking_id is not null) execute function voucher_not_for_package();

-- Stan: + unavailable (masażu nie da się teraz zarezerwować), + expired, gdy wszystkie wybrane wieczory minęły.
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
    'eveningMode', pr.evening_mode, 'eveningDates', to_jsonb(pr.evening_dates), 'eveningSeats', pr.evening_seats,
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

  if v_id is null then
    insert into promotions (location_id, title, body, image, service_id, variant_id, evening_mode, evening_dates, evening_seats, price,
                            valid_from, valid_to, max_uses, dukaty, visible, sort, photos)
      values (current_location(), v_title, v_body, v_image, v_service, v_variant, v_mode, v_dates, v_seats, v_price,
              v_from, v_to, v_max, v_dukaty, v_visible, coalesce(v_sort, 0), coalesce(v_photos, '{}'))
      returning id into v_id;
    return v_id;
  end if;
  update promotions set title = v_title, body = v_body, image = v_image, service_id = v_service, variant_id = v_variant,
      evening_mode = v_mode, evening_dates = v_dates, evening_seats = v_seats, price = v_price, valid_from = v_from, valid_to = v_to,
      max_uses = v_max, dukaty = v_dukaty, visible = v_visible, sort = coalesce(v_sort, sort),
      photos = coalesce(v_photos, photos), updated_at = now()
    where id = v_id and location_id = current_location() and archived_at is null;
  if not found then raise exception 'Nie ma takiej promocji.'; end if;
  return v_id;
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

-- Klient nie odwoła w aplikacji części pakietu, gdy druga część już się zaczęła (inaczej pierwsza byłaby za darmo).
create or replace function cancel_booking(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_owner boolean := is_owner();
  v_client uuid;
  v_status booking_status;
  v_start timestamptz;
begin
  select client_id, status into v_client, v_status from bookings where id = p_booking;
  if not found or v_status not in ('pending', 'confirmed') or not (v_owner or coalesce(v_client = auth.uid(), false)) then
    raise exception 'Nie ma takiej rezerwacji albo jest już odwołana.';
  end if;
  if not v_owner then
    select least(
      (select min(lower(rr.during)) from resource_reservations rr where rr.booking_id = p_booking and rr.provider_id is not null),
      (select min(case when s.kind = 'sauna_evening' then s.ends_at - interval '2 hours' else s.starts_at end)
         from booking_items bi join sessions s on s.id = bi.session_id where bi.booking_id = p_booking)
    ) into v_start;
    if v_start is not null and now() >= v_start then
      raise exception 'Tej rezerwacji nie można już odwołać w aplikacji — zadzwoń do nas.';
    end if;
    if coalesce(booking_start(booking_package_sibling(p_booking)) <= now(), false) then
      raise exception 'Część tego pakietu już się odbyła — zmianę załatwisz telefonicznie.';
    end if;
  end if;
  update bookings set status = 'cancelled', cancelled_at = now()
    where id = p_booking and status in ('pending', 'confirmed');
  update resource_reservations set active = false where booking_id = p_booking;
end;
$$;

-- Moje wizyty: + promotion (tytuł), package (druga część pakietu nadal aktualna).
create or replace function app_my_bookings() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'start'), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', b.id, 'status', b.status,
      'kind', case when se.id is null then 'masaz' when se.kind = 'sauna_evening' then 'sauna' else 'wydarzenie' end,
      'service', coalesce(se.title, s.name),
      'serviceId', it.service_id,
      'variantId', it.variant_id,
      'minutes', v.duration_minutes,
      'seats', case when se.id is not null then it.seats end,
      'price', it.unit_price,
      'therapist', rr.therapist,
      'therapistId', booking_provider(b.id),
      'room', rr.room,
      'start', coalesce(rr.st, se.starts_at),
      'end', coalesce(rr.en, se.ends_at),
      'pass', booking_pass(b.id),
      'voucher', booking_voucher(b.id),
      'dukaty', booking_dukaty(b.id),
      'due', booking_due(b.id),
      'settled', b.settled_at is not null,
      'promotion', (select pr.title from promotions pr where pr.id = b.promotion_id),
      'package', booking_package_sibling(b.id) is not null,
      'packageMain', b.promotion_main
    ) as x
    from bookings b
    left join lateral (select bi.* from booking_items bi
                       where bi.booking_id = b.id and bi.service_id is not null order by bi.id limit 1) it on true
    left join services s on s.id = it.service_id
    left join service_variants v on v.id = it.variant_id
    left join sessions se on se.id = it.session_id
    left join lateral (
      select min(lower(r.during)) as st, max(upper(r.during)) filter (where r.provider_id is not null) as en,
             (select pr.display_name from resource_reservations r2 join providers pr on pr.id = r2.provider_id
              where r2.booking_id = b.id limit 1) as therapist,
             (select rs.name from resource_reservations r2 join resources rs on rs.id = r2.resource_id
              where r2.booking_id = b.id and r2.provider_id is not null limit 1) as room
      from resource_reservations r where r.booking_id = b.id) rr on true
    where b.client_id = auth.uid() and b.status in ('pending', 'confirmed')
  ) q where (x->>'start') is null or (x->>'start')::timestamptz > now() - interval '1 day';
$$;

-- =====================================================================
-- ZMIANA REZERWACJI PRZEZ WŁAŚCICIELA
-- Masażysta dowiaduje się o zmianie (wewnętrzna; nie dostaje ten, kto sam zmienił).
create or replace function staff_change_notice(p_provider uuid, p_booking uuid, p_title text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_prof uuid := (select profile_id from providers where id = p_provider);
begin
  if v_prof is null or v_prof is not distinct from auth.uid() or not push_automation_on('staff_therapist') then return; end if;
  perform push_personal(v_prof, 'info', p_title, p_body, '/plan', 'staffch:' || p_booking || ':' || v_prof || ':' || extract(epoch from clock_timestamp())::text);
end;
$$;
revoke all on function staff_change_notice(uuid, uuid, text, text) from public, anon, authenticated;

-- Nowy termin = przypomnienia od nowa (wcześniej wysłane przypomnienie blokowało kolejne).
create or replace function reset_booking_reminders(p_booking uuid) returns void
language sql security definer set search_path = public as $$
  update push_messages set dedupe_key = dedupe_key || ':' || id
    where dedupe_key in ('r24:' || p_booking, 'r2:' || p_booking);
$$;
revoke all on function reset_booking_reminders(uuid) from public, anon, authenticated;

create or replace function admin_edit_booking(p_booking uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  m resource_reservations;
  f resource_reservations;
  v_dur interval;
  v_buf interval;
  v_start timestamptz;
  v_end timestamptz;
  v_prov uuid;
  v_room uuid;
  v_service uuid;
  v_item booking_items;
  s sessions;
  v_seats int;
  v_new_session uuid;
  v_left int;
  v_changes text[] := '{}';
  v_when text;
begin
  perform assert_owner();
  select * into b from bookings where id = p_booking and location_id = current_location() for update;
  if not found or b.status not in ('pending', 'confirmed') then
    raise exception 'Nie ma takiej rezerwacji albo jest już odwołana.';
  end if;

  -- imię gościa i notatka (każda rezerwacja)
  if p ? 'forName' then
    if length(btrim(coalesce(p->>'forName', ''))) > 80 then raise exception 'Imię i nazwisko: najwyżej 80 znaków.'; end if;
    update bookings set booked_for_name = nullif(btrim(coalesce(p->>'forName', '')), '') where id = b.id;
  end if;
  if p ? 'note' then
    if length(btrim(coalesce(p->>'note', ''))) > 500 then raise exception 'Notatka: najwyżej 500 znaków.'; end if;
    update bookings set notes = nullif(btrim(coalesce(p->>'note', '')), '') where id = b.id;
  end if;

  -- masaż: termin, masażysta, gabinet
  if p ?| array['start', 'providerId', 'resourceId'] then
    if b.settled_at is not null then raise exception 'Ta wizyta jest rozliczona — najpierw cofnij rozliczenie.'; end if;
    select * into m from resource_reservations where booking_id = b.id and active order by lower(during) limit 1;
    if not found then raise exception 'To nie jest wizyta w gabinecie masażu.'; end if;
    select * into f from resource_reservations where booking_id = b.id and active and id <> m.id order by lower(during) limit 1;
    v_dur := upper(m.during) - lower(m.during);
    v_buf := case when f.id is not null then upper(f.during) - lower(f.during) else interval '0' end;
    v_start := coalesce(nullif(p->>'start', '')::timestamptz, lower(m.during));
    v_end := v_start + v_dur;
    v_prov := case when p ? 'providerId' then nullif(p->>'providerId', '')::uuid else m.provider_id end;
    v_room := coalesce(nullif(p->>'resourceId', '')::uuid, m.resource_id);
    if v_start <> lower(m.during) and v_start < now() then raise exception 'Termin w przeszłości.'; end if;
    if not exists (select 1 from resources r where r.id = v_room and r.active and r.kind = 'massage_room') then
      raise exception 'Wybierz gabinet masażu.';
    end if;
    select service_id into v_service from booking_items where booking_id = b.id and service_id is not null limit 1;
    if v_prov is not null then
      if not exists (select 1 from providers pr where pr.id = v_prov and pr.active) then raise exception 'Ten masażysta jest nieaktywny.'; end if;
      if v_service is not null and not provider_does_service(v_prov, v_service) then
        raise exception 'Ten masażysta nie wykonuje tego masażu.';
      end if;
      if (v_prov is distinct from m.provider_id or v_start <> lower(m.during))
         and not provider_available(v_prov, tstzrange(v_start, v_end, '[)')) then
        raise exception 'Masażysta nie pracuje w tym czasie. Wybierz inną godzinę albo osobę.';
      end if;
    end if;
    -- najpierw zwalniamy stare miejsca, potem zajmujemy nowe (baza pilnuje nakładania)
    update resource_reservations set active = false where id in (m.id, f.id);
    update resource_reservations set resource_id = v_room, provider_id = v_prov, during = tstzrange(v_start, v_end, '[)'), active = true where id = m.id;
    if f.id is not null then
      update resource_reservations set resource_id = v_room, during = tstzrange(v_end, v_end + v_buf, '[)'), active = true where id = f.id;
    end if;
    if v_start <> lower(m.during) then
      v_changes := array_append(v_changes, 'termin');
      perform reset_booking_reminders(b.id);
    end if;
    if v_prov is distinct from m.provider_id then v_changes := array_append(v_changes, 'masażystę'); end if;
    if v_room <> m.resource_id then v_changes := array_append(v_changes, 'gabinet'); end if;
    v_when := to_char(v_start at time zone 'Europe/Warsaw', 'DD.MM, HH24:MI');
    if v_prov is distinct from m.provider_id then
      perform staff_change_notice(m.provider_id, b.id, 'Wizyta przeszła do innej osoby',
        coalesce(booking_title(b.id), 'Masaż') || ' · ' || to_char(lower(m.during) at time zone 'Europe/Warsaw', 'DD.MM, HH24:MI') || ' — tej wizyty już nie masz.');
      perform staff_change_notice(v_prov, b.id, 'Nowa wizyta 💆', coalesce(booking_title(b.id), 'Masaż') || ' · ' || v_when);
    elsif array_length(v_changes, 1) > 0 then
      perform staff_change_notice(v_prov, b.id, 'Zmiana wizyty', coalesce(booking_title(b.id), 'Masaż') || ' · teraz: ' || v_when);
    end if;
  end if;

  -- wieczór / wydarzenie: liczba osób albo inny termin
  if p ?| array['seats', 'sessionId'] then
    if b.settled_at is not null then raise exception 'Ta rezerwacja jest rozliczona — najpierw cofnij rozliczenie.'; end if;
    select * into v_item from booking_items where booking_id = b.id and session_id is not null limit 1;
    if not found then raise exception 'To nie jest rezerwacja na wieczór ani wydarzenie.'; end if;
    if exists (select 1 from pass_uses u where u.booking_id = b.id and u.undone_at is null) then
      raise exception 'Ta rezerwacja jest opłacona karnetem — odwołaj ją i zarezerwuj od nowa (karnet wróci).';
    end if;
    v_new_session := coalesce(nullif(p->>'sessionId', '')::uuid, v_item.session_id);
    v_seats := coalesce(nullif(p->>'seats', '')::int, v_item.seats);
    if v_seats < 1 or v_seats > 200 then raise exception 'Liczba osób: od 1 do 200.'; end if;
    select * into s from sessions where id = v_new_session for update;
    if not found then raise exception 'Nie ma takiego terminu.'; end if;
    if s.cancelled then raise exception 'Ten termin jest odwołany.'; end if;
    if v_new_session <> v_item.session_id then
      if now() >= s.ends_at then raise exception 'Ten termin już się skończył.'; end if;
      if s.is_private or zone_rented(s.resource_id, s.starts_at, s.ends_at) then
        raise exception 'W tym czasie obiekt jest wynajęty na wydarzenie prywatne.';
      end if;
      if s.kind = 'sauna_evening' and event_overlaps(s.starts_at, s.ends_at) then
        raise exception 'Tego wieczoru jest wydarzenie — wybierz inny wieczór.';
      end if;
      if (select kind from sessions where id = v_item.session_id) <> s.kind then
        raise exception 'Można przenieść tylko na ten sam rodzaj terminu (wieczór na wieczór, wydarzenie na wydarzenie).';
      end if;
      v_left := s.capacity - session_taken(v_new_session);
    else
      v_left := s.capacity - session_taken(v_new_session) + v_item.seats;
    end if;
    if v_seats > v_left then raise exception 'Wolnych miejsc: %.', greatest(v_left, 0); end if;
    update booking_items set session_id = v_new_session, seats = v_seats,
      service_id = s.service_id,
      unit_price = case when v_new_session <> v_item.session_id and b.promotion_id is null -- promocja: cena zostaje
                        then coalesce(s.price, (select price from services where id = s.service_id)) else unit_price end
      where id = v_item.id;
    if v_new_session <> v_item.session_id then
      v_changes := array_append(v_changes, 'termin');
      perform reset_booking_reminders(b.id);
    end if;
    if v_seats <> v_item.seats then v_changes := array_append(v_changes, 'liczba osób'); end if;
    v_when := to_char(s.starts_at at time zone 'Europe/Warsaw', 'DD.MM, HH24:MI');
  end if;

  if array_length(v_changes, 1) > 0 and b.client_id is not null then
    perform push_personal(b.client_id, 'info', 'Zmiana w Twojej rezerwacji',
      'Zapiecek zmienił: ' || array_to_string(v_changes, ', ') || coalesce(' (' || v_when || ')', '') || '. Szczegóły w zakładce Konto.',
      '/konto', 'bk:' || b.id || ':' || floor(extract(epoch from now()))::text);
  end if;
exception when exclusion_violation then
  raise exception 'Ten termin jest już zajęty (masażysta albo gabinet). Wybierz inny.';
end;
$$;

create or replace function admin_edit_massage(p_booking uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  v_item booking_items;
  m resource_reservations;
  f resource_reservations;
  svc services;
  var service_variants;
  v_service uuid;
  v_dur int;
  v_extra int;
  v_price numeric(10,2);
  v_buf interval;
  v_end timestamptz;
  v_changed boolean := false;
begin
  perform assert_owner();
  select * into b from bookings where id = p_booking and location_id = current_location() for update;
  if not found or b.status not in ('pending', 'confirmed') then
    raise exception 'Nie ma takiej rezerwacji albo jest już odwołana.';
  end if;
  if b.settled_at is not null then raise exception 'Ta wizyta jest rozliczona — najpierw cofnij rozliczenie.'; end if;
  select * into v_item from booking_items where booking_id = b.id and service_id is not null and session_id is null and addon_id is null limit 1;
  if not found then raise exception 'To nie jest wizyta masażu.'; end if;
  v_price := v_item.unit_price;

  if p ?| array['serviceId', 'variantId'] then
    if exists (select 1 from pass_uses u where u.booking_id = b.id and u.undone_at is null) then
      raise exception 'Ta wizyta jest opłacona karnetem — odwołaj ją i zarezerwuj od nowa (karnet wróci).';
    end if;
    v_service := coalesce(nullif(p->>'serviceId', '')::uuid, v_item.service_id);
    select * into svc from services where id = v_service and active and archived_at is null and model = 'appointment';
    if not found then raise exception 'Wybierz masaż z oferty.'; end if;
    if nullif(p->>'variantId', '') is not null then
      select * into var from service_variants where id = (p->>'variantId')::uuid and service_id = v_service and active;
      if not found then raise exception 'Wybrany czas masażu jest niedostępny.'; end if;
    elsif v_service <> v_item.service_id and exists (select 1 from service_variants where service_id = v_service and active) then
      raise exception 'Wybierz czas masażu.';
    elsif v_service = v_item.service_id and v_item.variant_id is not null then
      select * into var from service_variants where id = v_item.variant_id;
    end if;
    v_dur := coalesce(var.duration_minutes, svc.duration_minutes);
    v_price := coalesce(var.price, svc.price);
    select coalesce(sum(a.extra_minutes), 0) into v_extra from booking_items bi join addons a on a.id = bi.addon_id
      where bi.booking_id = b.id and bi.addon_id is not null;

    select * into m from resource_reservations where booking_id = b.id and active order by lower(during) limit 1;
    if not found then raise exception 'Ta wizyta nie ma zarezerwowanego gabinetu.'; end if;
    select * into f from resource_reservations where booking_id = b.id and active and id <> m.id order by lower(during) limit 1;
    v_buf := case when f.id is not null then upper(f.during) - lower(f.during) else interval '0' end;
    v_end := lower(m.during) + make_interval(mins => v_dur + v_extra);
    if m.provider_id is not null then
      if not provider_does_service(m.provider_id, v_service) then raise exception 'Ten masażysta nie wykonuje tego masażu.'; end if;
      if var.id is not null then
        if not provider_offers_variant(m.provider_id, var.id) then
          raise exception 'Ten masażysta nie robi masażu % min.', var.duration_minutes;
        end if;
        v_price := provider_price(m.provider_id, var.id);
      end if;
      if v_end > upper(m.during) and not provider_available(m.provider_id, tstzrange(lower(m.during), v_end, '[)')) then
        raise exception 'Masażysta nie pracuje tak długo. Wybierz krótszy masaż albo inną godzinę.';
      end if;
    end if;
    update resource_reservations set active = false where id in (m.id, f.id);
    update resource_reservations set during = tstzrange(lower(m.during), v_end, '[)'), active = true where id = m.id;
    if f.id is not null then
      update resource_reservations set during = tstzrange(v_end, v_end + v_buf, '[)'), active = true where id = f.id;
    end if;
    if b.promotion_id is not null then v_price := v_item.unit_price; end if; -- promocja: zostaje cena pakietu
    update booking_items set service_id = v_service, variant_id = var.id, unit_price = v_price where id = v_item.id;
    v_changed := true;
    perform staff_change_notice(m.provider_id, b.id, 'Zmiana wizyty', svc.name || ' ' || v_dur || ' min · '
      || to_char(lower(m.during) at time zone 'Europe/Warsaw', 'DD.MM, HH24:MI'));
  end if;

  if p ? 'price' then
    v_price := nullif(p->>'price', '')::numeric;
    if v_price is null or v_price < 0 or v_price > 10000 then raise exception 'Cena: od 0 do 10 000 zł.'; end if;
    update booking_items set unit_price = v_price where id = v_item.id;
  end if;

  if v_changed and b.client_id is not null then
    perform push_personal(b.client_id, 'info', 'Zmiana w Twojej rezerwacji',
      'Zapiecek zmienił masaż w Twojej wizycie. Szczegóły w zakładce Konto.',
      '/konto', 'bm:' || b.id || ':' || floor(extract(epoch from now()))::text);
  end if;
exception when exclusion_violation then
  raise exception 'Ten masaż jest dłuższy i nachodzi na inną rezerwację. Wybierz krótszy albo przenieś wizytę.';
end;
$$;

-- =====================================================================
-- WYDARZENIA, RODZAJE, ZDJĘCIA (klucz "photos": brak = bez zmian)
create or replace function admin_save_event_type(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_name text := btrim(coalesce(p->>'name', ''));
  v_short text := nullif(btrim(coalesce(p->>'short', '')), '');
  v_desc text := nullif(btrim(coalesce(p->>'description', '')), '');
  v_min int;
  v_price numeric(10,2);
  v_health boolean := coalesce((p->>'health')::boolean, true);
  v_visible boolean := coalesce((p->>'visible')::boolean, true);
  v_photos text[] := case when p ? 'photos' then clean_photo_paths(p->'photos') end;
begin
  perform assert_owner();
  if length(v_name) < 2 then raise exception 'Nazwa rodzaju: co najmniej 2 znaki.'; end if;
  if length(v_name) > 60 then raise exception 'Nazwa rodzaju: najwyżej 60 znaków.'; end if;
  if length(v_short) > 120 then raise exception 'Krótki opis: najwyżej 120 znaków.'; end if;
  if length(v_desc) > 2000 then raise exception 'Opis: najwyżej 2000 znaków.'; end if;
  begin v_min := coalesce(nullif(p->>'minutes', '')::int, 120); exception when others then v_min := null; end;
  if v_min is null or v_min < 15 or v_min > 1440 then raise exception 'Domyślny czas: od 15 minut do 24 godzin.'; end if;
  if nullif(btrim(coalesce(p->>'price', '')), '') is null then
    v_price := null;
  else
    begin v_price := (p->>'price')::numeric; exception when others then raise exception 'Cena musi być liczbą.'; end;
    if v_price < 0 or v_price > 100000 then raise exception 'Cena: od 0 do 100 000 zł.'; end if;
  end if;
  if exists (select 1 from services s where s.location_id = current_location() and s.category = 'wydarzenie' and s.archived_at is null
             and lower(s.name) = lower(v_name) and s.id is distinct from v_id) then
    raise exception 'Rodzaj o takiej nazwie już istnieje.';
  end if;

  if v_id is null then
    insert into services (location_id, name, short_description, description, category, model, duration_minutes, price, active, sort, requires_health_statement, photos)
      values (current_location(), v_name, v_short, v_desc, 'wydarzenie', 'event', v_min, v_price, v_visible,
              coalesce((select max(s.sort) from services s where s.location_id = current_location() and s.category = 'wydarzenie'), 199) + 1, v_health, coalesce(v_photos, '{}'))
      returning id into v_id;
    insert into service_resources (service_id, resource_id)
      select v_id, c.zone_id from sauna_config() c where c.zone_id is not null
      on conflict do nothing;
    return v_id;
  end if;
  update services set name = v_name, short_description = v_short, description = v_desc, duration_minutes = v_min, price = v_price,
                      requires_health_statement = v_health, active = v_visible, photos = coalesce(v_photos, photos)
    where id = v_id and location_id = current_location() and category = 'wydarzenie' and archived_at is null;
  if not found then raise exception 'Nie ma takiego rodzaju.'; end if;
  return v_id;
end;
$$;

create or replace function admin_save_event(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_type uuid := try_uuid(p->>'typeId');
  v_title text := btrim(coalesce(p->>'title', ''));
  v_desc text := nullif(btrim(coalesce(p->>'description', '')), '');
  v_start timestamptz; v_end timestamptz;
  v_cap int; v_price numeric(10,2);
  v_res uuid;
  s sessions;
  v_taken int;
  v_photos text[] := case when p ? 'photos' then clean_photo_paths(p->'photos') end;
  v_closed boolean := false; -- minione albo odwołane: tylko nazwa, opis, cena i zdjęcia
begin
  perform assert_owner();
  if v_id is not null then
    select * into s from sessions where id = v_id and kind = 'event' for update;
    if not found then raise exception 'Nie ma takiego wydarzenia.'; end if;
    v_closed := s.cancelled or s.ends_at <= now();
  end if;
  -- minione wydarzenie może mieć rodzaj, który jest już w archiwum
  if not v_closed and (v_type is null or not exists (select 1 from services where id = v_type and category = 'wydarzenie'
                                     and location_id = current_location() and archived_at is null)) then
    raise exception 'Wybierz rodzaj wydarzenia.';
  end if;
  if length(v_title) < 1 then raise exception 'Wpisz nazwę wydarzenia.'; end if;
  if length(v_title) > 80 then raise exception 'Nazwa może mieć najwyżej 80 znaków.'; end if;
  if length(v_desc) > 2000 then raise exception 'Opis może mieć najwyżej 2000 znaków.'; end if;
  if not v_closed then
  begin
    v_start := (p->>'start')::timestamptz;
    v_end := (p->>'end')::timestamptz;
  exception when others then
    raise exception 'Podaj datę i godzinę wydarzenia.';
  end;
  if v_start is null or v_end is null then raise exception 'Podaj datę i godzinę wydarzenia.'; end if;
  if v_end <= v_start then raise exception 'Koniec musi być później niż początek.'; end if;
  if v_end - v_start > interval '24 hours' then raise exception 'Wydarzenie może trwać najwyżej 24 godziny.'; end if;
  begin
    v_cap := (p->>'capacity')::int;
  exception when others then
    raise exception 'Limit miejsc musi być liczbą.';
  end;
  if v_cap is null or v_cap < 1 or v_cap > 500 then raise exception 'Limit miejsc: od 1 do 500.'; end if;
  end if;
  if jsonb_typeof(p->'price') is null or jsonb_typeof(p->'price') = 'null' or btrim(p->>'price') = '' then
    v_price := null;
  else
    begin
      v_price := (p->>'price')::numeric(10,2);
    exception when others then
      raise exception 'Cena musi być liczbą.';
    end;
    if v_price < 0 or v_price > 100000 then raise exception 'Cena: od 0 do 100 000 zł.'; end if;
  end if;
  if v_closed then
    update sessions set title = v_title, description = v_desc, price = v_price, photos = coalesce(v_photos, photos) where id = v_id;
    return v_id;
  end if;
  -- miejsce wydarzenia: strefa przypisana do rodzaju → strefa saun → cały obiekt
  v_res := coalesce(
    (select sr.resource_id from service_resources sr join resources r on r.id = sr.resource_id
     where sr.service_id = v_type and r.active order by (r.kind = 'zone') desc, r.id limit 1),
    (select c.zone_id from sauna_config() c),
    (select id from resources where location_id = current_location() and kind = 'venue' and active order by id limit 1));
  if v_res is null then raise exception 'Najpierw dodaj strefę obiektu.'; end if;

  if v_id is null then
    if v_start <= now() then raise exception 'Wydarzenie musi być w przyszłości.'; end if;
    insert into sessions (service_id, resource_id, title, description, starts_at, ends_at, capacity, price, kind, photos)
      values (v_type, v_res, v_title, v_desc, v_start, v_end, v_cap, v_price, 'event', coalesce(v_photos, '{}'))
      returning id into v_id;
    return v_id;
  end if;

  if v_start <> s.starts_at and v_start <= now() then raise exception 'Nowy termin musi być w przyszłości.'; end if;
  v_taken := session_taken(v_id);
  if v_cap < v_taken then raise exception 'Zapisanych jest już % os. — limit nie może być mniejszy.', v_taken; end if;
  update sessions set service_id = v_type, resource_id = v_res, title = v_title, description = v_desc,
                      starts_at = v_start, ends_at = v_end, capacity = v_cap, price = v_price,
                      photos = coalesce(v_photos, photos)
    where id = v_id;
  return v_id;
end;
$$;

create or replace function admin_duplicate_event(p_id uuid, p_days int default 7) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s sessions;
  v_new uuid;
  v_tz text := coalesce((select timezone from locations where id = current_location()), 'Europe/Warsaw');
begin
  perform assert_owner();
  if p_days is null or p_days < 1 or p_days > 366 then raise exception 'Przesunięcie: od 1 do 366 dni.'; end if;
  select * into s from sessions where id = p_id and kind = 'event';
  if not found then raise exception 'Nie ma takiego wydarzenia.'; end if;
  if exists (select 1 from services where id = s.service_id and archived_at is not null) then
    raise exception 'Rodzaj tego wydarzenia jest w archiwum — dodaj nowe wydarzenie i wybierz inny rodzaj.';
  end if;
  v_new := admin_save_event(jsonb_build_object('typeId', s.service_id, 'title', s.title, 'description', s.description,
    'start', ((s.starts_at at time zone v_tz) + make_interval(days => p_days)) at time zone v_tz,
    'end', ((s.ends_at at time zone v_tz) + make_interval(days => p_days)) at time zone v_tz,
    'capacity', s.capacity, 'price', s.price));
  update sessions set photos = s.photos where id = v_new;
  return v_new;
end;
$$;

-- Zdjęcia wydarzeń, rodzajów i promocji, których nic już nie używa (starsze niż doba — nie ruszamy formularzy w trakcie).
-- Aplikacja właściciela kasuje je przez Storage po zapisie / usunięciu.
create or replace function admin_unused_photos() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((select jsonb_agg(x.name) from (
    select o.name from storage.objects o
    where o.bucket_id = 'media' and o.name ~ '^site/(wydarzenia|rodzaje|promocje)/' and o.created_at < now() - interval '1 day'
      and not exists (select 1 from sessions s where o.name = any (s.photos))
      and not exists (select 1 from services s where o.name = any (s.photos))
      and not exists (select 1 from promotions pr where o.name = any (pr.photos) or pr.image = o.name)
    order by o.created_at limit 100) x), '[]'::jsonb);
end;
$$;
revoke all on function admin_unused_photos() from public, anon;
grant execute on function admin_unused_photos() to authenticated;

-- =====================================================================
-- DUKATY: granice techniczne. Bez nich np. ważność 2 000 000 000 miesięcy zapisywała się, a potem KAŻDE rozliczenie wizyty
-- kończyło się błędem (data poza zakresem); tak samo nagroda ponad limit bonu przy komplecie pieczątek.
alter table vouchers drop constraint if exists vouchers_valid_months_check;
alter table vouchers add constraint vouchers_valid_months_check check (valid_months between 1 and 120);
create or replace function loyalty_check_bounds(v jsonb) returns void
language plpgsql immutable set search_path = public as $$
begin
  if (v->>'earnPerZloty')::numeric > 1000 then raise exception 'Dukaty za 1 zł: najwyżej 1000.'; end if;
  if (v->>'valuePer100')::numeric < 0.01 then raise exception 'Wartość 100 dukatów: co najmniej 1 grosz.'; end if;
  if (v->>'minRedeem')::int > 10000000 then raise exception 'Najmniej do wymiany: najwyżej 10 000 000 dukatów.'; end if;
  if (v->>'validMonths')::int > 1200 then raise exception 'Ważność dukatów: najwyżej 1200 miesięcy (100 lat).'; end if;
  if (v->>'stampsVisits')::int > 1000 then raise exception 'Karta wizyt: najwyżej 1000 wizyt.'; end if;
  if (v->>'rewardValue')::numeric > 10000 then raise exception 'Wartość nagrody: najwyżej 10 000 zł (tyle mieści jeden bon).'; end if;
  if (v->>'rewardValidMonths')::int > 120 then raise exception 'Ważność nagrody: najwyżej 120 miesięcy.'; end if;
  if greatest(coalesce((v->>'welcomePoints')::int, 0), coalesce((v->>'birthdayPoints')::int, 0),
              coalesce((v->>'referralPoints')::int, 0), coalesce((v->>'referralFriendPoints')::int, 0)) > 1000000 then
    raise exception 'Nagrody w dukatach: najwyżej 1 000 000.';
  end if;
end;
$$;
revoke all on function loyalty_check_bounds(jsonb) from public, anon, authenticated;

create or replace function admin_save_loyalty_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
  k text;
  v_kinds jsonb;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe ustawienia.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('enabled', 'earnPerZloty', 'valuePer100', 'minRedeem', 'maxRedeemPercent', 'validMonths', 'stampsEnabled', 'stampsVisits',
                 'stampKinds', 'rewardTitle', 'rewardValue', 'rewardValidMonths', 'welcomeEnabled', 'welcomePoints', 'birthdayEnabled',
                 'birthdayPoints', 'referralEnabled', 'referralPoints', 'referralFriendPoints') then
      raise exception 'Nieznane ustawienie: %', k;
    end if;
  end loop;
  v := loyalty_settings() || p;
  begin
    if (v->>'enabled')::boolean is null or (v->>'stampsEnabled')::boolean is null or (v->>'welcomeEnabled')::boolean is null
       or (v->>'birthdayEnabled')::boolean is null or (v->>'referralEnabled')::boolean is null then
      raise exception 'bad';
    end if;
    if (v->>'earnPerZloty')::numeric <= 0 or (v->>'earnPerZloty')::numeric > 100000 then raise exception 'Dukaty za 1 zł: liczba większa od zera.'; end if;
    if (v->>'valuePer100')::numeric <= 0 or (v->>'valuePer100')::numeric > 1000000 then raise exception 'Wartość 100 dukatów: liczba większa od zera.'; end if;
    if (v->>'minRedeem')::int < 1 then raise exception 'Najmniej do wymiany: co najmniej 1 dukat.'; end if;
    if (v->>'maxRedeemPercent')::int not between 1 and 100 then raise exception 'Część ceny płatna dukatami: od 1 do 100%% (nie więcej niż cała cena).'; end if;
    if (v->>'validMonths')::int < 1 then raise exception 'Ważność dukatów: co najmniej 1 miesiąc.'; end if;
    if (v->>'stampsVisits')::int < 2 then raise exception 'Karta wizyt: co najmniej 2 wizyty.'; end if;
    if (v->>'rewardValue')::numeric <= 0 then raise exception 'Wartość nagrody: liczba większa od zera.'; end if;
    if (v->>'rewardValidMonths')::int < 1 then raise exception 'Ważność nagrody: co najmniej 1 miesiąc.'; end if;
    if length(btrim(coalesce(v->>'rewardTitle', ''))) not between 1 and 60 then raise exception 'Nazwa nagrody: od 1 do 60 znaków.'; end if;
    perform loyalty_check_bounds(v);
    if (v->>'welcomePoints')::int < 0 or (v->>'birthdayPoints')::int < 0
       or (v->>'referralPoints')::int < 0 or (v->>'referralFriendPoints')::int < 0 then
      raise exception 'Nagrody w dukatach: 0 albo więcej.';
    end if;
  exception
    when raise_exception then
      if sqlerrm = 'bad' then raise exception 'Nieprawidłowe ustawienia.'; end if;
      raise;
    when others then raise exception 'Nieprawidłowe ustawienia — sprawdź liczby.';
  end;
  v_kinds := coalesce(v->'stampKinds', '[]'::jsonb);
  if jsonb_typeof(v_kinds) <> 'array' or exists (select 1 from jsonb_array_elements_text(v_kinds) x where x not in ('masaz', 'sauna', 'wydarzenie')) then
    raise exception 'Karta wizyt: wybierz masaże, saunę i/lub wydarzenia.';
  end if;
  if (v->>'stampsEnabled')::boolean and jsonb_array_length(v_kinds) = 0 then
    raise exception 'Karta wizyt: zaznacz, co się liczy (masaże, sauna, wydarzenia).';
  end if;
  v := jsonb_set(v, '{rewardTitle}', to_jsonb(btrim(v->>'rewardTitle')));
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{loyalty}', v) where id = current_location();
  -- mniejsza karta od dziś: kto ma komplet — dostaje nagrodę od razu
  perform loyalty_check_card(c.client_id) from (select distinct client_id from loyalty_stamps
                                                where location_id = current_location() and undone_at is null and rewarded_at is null) c;
  return loyalty_settings();
end;
$$;

create or replace function therapist_save_loyalty(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_target(p);
  q jsonb := p - 'id';
  v jsonb;
  k text;
begin
  if q is null or jsonb_typeof(q) <> 'object' then raise exception 'Nieprawidłowe ustawienia.'; end if;
  for k in select jsonb_object_keys(q) loop
    if k not in ('enabled', 'earnPerZloty', 'valuePer100', 'minRedeem', 'maxRedeemPercent', 'validMonths', 'stampsEnabled', 'stampsVisits',
                 'rewardTitle', 'rewardValue', 'rewardValidMonths') then
      raise exception 'Nieznane ustawienie: %', k;
    end if;
  end loop;
  v := (loyalty_settings_for(v_id) - 'stampKinds' - 'welcomeEnabled' - 'birthdayEnabled' - 'referralEnabled') || q;
  begin
    if (v->>'enabled')::boolean is null or (v->>'stampsEnabled')::boolean is null then raise exception 'bad'; end if;
    if (v->>'earnPerZloty')::numeric <= 0 or (v->>'earnPerZloty')::numeric > 100000 then raise exception 'Dukaty za 1 zł: liczba większa od zera.'; end if;
    if (v->>'valuePer100')::numeric <= 0 or (v->>'valuePer100')::numeric > 1000000 then raise exception 'Wartość 100 dukatów: liczba większa od zera.'; end if;
    if (v->>'minRedeem')::int < 1 then raise exception 'Najmniej do wymiany: co najmniej 1 dukat.'; end if;
    if (v->>'maxRedeemPercent')::int not between 1 and 100 then raise exception 'Część ceny płatna dukatami: od 1 do 100%% (nie więcej niż cała cena).'; end if;
    if (v->>'validMonths')::int < 1 then raise exception 'Ważność dukatów: co najmniej 1 miesiąc.'; end if;
    if (v->>'stampsVisits')::int < 2 then raise exception 'Karta wizyt: co najmniej 2 wizyty.'; end if;
    if (v->>'rewardValue')::numeric <= 0 then raise exception 'Wartość nagrody: liczba większa od zera.'; end if;
    if (v->>'rewardValidMonths')::int < 1 then raise exception 'Ważność nagrody: co najmniej 1 miesiąc.'; end if;
    if length(btrim(coalesce(v->>'rewardTitle', ''))) not between 1 and 60 then raise exception 'Nazwa nagrody: od 1 do 60 znaków.'; end if;
    perform loyalty_check_bounds(v);
  exception
    when raise_exception then
      if sqlerrm = 'bad' then raise exception 'Nieprawidłowe ustawienia.'; end if;
      raise;
    when others then raise exception 'Nieprawidłowe ustawienia — sprawdź liczby.';
  end;
  v := jsonb_set(v, '{rewardTitle}', to_jsonb(btrim(v->>'rewardTitle')));
  update providers set loyalty = v where id = v_id;
  -- mniejsza karta od dziś: kto ma komplet u tego masażysty — dostaje nagrodę od razu
  perform loyalty_check_card(c.client_id, v_id) from (select distinct client_id from loyalty_stamps
                                                      where provider_id = v_id and undone_at is null and rewarded_at is null) c;
  return therapist_loyalty(case when is_owner() and p ? 'id' then v_id end);
end;
$$;

-- Tytuł bonu ma najwyżej 60 znaków (długa nazwa nagrody + imię masażysty przerywały rozliczenie).
create or replace function loyalty_check_card(p_client uuid, p_provider uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := loyalty_settings_for(p_provider);
  v_size int := loyalty_card_size(voucher_today(), p_provider);
  v_value numeric := (s->>'rewardValue')::numeric;
  v_months int := (s->>'rewardValidMonths')::int;
  v_title text := s->>'rewardTitle';
  v_who text := case when p_provider is not null then ' u: ' || wallet_name(p_provider) else '' end;
  v_vid uuid;
  v_until date;
  n int := 0;
begin
  if p_client is null or not (s->>'enabled')::boolean or not (s->>'stampsEnabled')::boolean then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('card:' || p_client || ':' || coalesce(p_provider::text, 'z')));
  while loyalty_card_count(p_client, p_provider) >= v_size loop
    v_until := (voucher_today() + make_interval(months => v_months))::date;
    insert into vouchers (location_id, kind, title, description, value, balance, people, code, status, source, paid_with, paid_at,
                          valid_months, valid_until, holder_id, note, provider_id)
      values (current_location(), 'amount', left(v_title || v_who, 60),
              'Nagroda z karty wizyt' || v_who || ': komplet ' || v_size || ' pieczątek. Opłaca wizytę do ' || pl_money(v_value)
                || case when p_provider is not null then ' — tylko u tej osoby.' else '.' end,
              v_value, v_value, 1, voucher_code(), 'active', 'reward', 'other', now(), v_months, v_until, p_client,
              'Nagroda: karta wizyt' || v_who, p_provider)
      returning id into v_vid;
    update loyalty_stamps set rewarded_at = now(), reward_voucher_id = v_vid
      where id in (select id from loyalty_stamps where client_id = p_client and provider_id is not distinct from p_provider
                     and undone_at is null and rewarded_at is null order by created_at, id limit v_size);
    perform push_personal(p_client, 'info', '🎉 ' || v_title || v_who || '!',
      'Masz komplet ' || v_size || ' pieczątek. W Moich bonach czeka „' || v_title || '” do ' || pl_money(v_value)
        || ', ważny do ' || to_char(v_until, 'DD.MM.YYYY') || '. Zarezerwuj termin i zapłać bonem w aplikacji!', '/bony', 'card:' || v_vid);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- =====================================================================
-- FORUM: jedna nazwa także w tekstach z bazy
create or replace function forum_defaults() returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object(
    'enabled', true,
    'rules', E'Forum to miejsce dla gości Zapiecka. Piszemy życzliwie i po imieniu.\n'
      || E'• Bez wulgaryzmów, obrażania i reklam — takie wpisy znikają.\n'
      || E'• Nie podawaj tu telefonu ani adresu — swoich ani cudzych.\n'
      || E'• Pytania o zdrowie: dzielimy się doświadczeniem, ale to nie porada lekarska.\n'
      || E'• Coś nie tak? Dotknij „Zgłoś” — sprawdzimy.\n'
      || 'Rezerwacje i sprawy pilne: telefon albo wiadomość do Zapiecka.',
    'sections', jsonb_build_array(
      jsonb_build_object('key', 'pierwszy-raz', 'name', 'Pierwszy raz w saunie', 'description', 'Pytania początkujących — nie ma głupich pytań'),
      jsonb_build_object('key', 'ceremonie', 'name', 'Ceremonie i zapachy', 'description', 'Aufguss, olejki, ulubione zapachy'),
      jsonb_build_object('key', 'masaze', 'name', 'Masaże', 'description', 'Jaki masaż wybrać, wrażenia po wizycie'),
      jsonb_build_object('key', 'zdrowie', 'name', 'Saunowanie a zdrowie', 'description', 'Odporność, regeneracja, przeciwwskazania'),
      jsonb_build_object('key', 'wydarzenia', 'name', 'Wydarzenia', 'description', 'Noce saunowe, ceremonie — przed i po'),
      jsonb_build_object('key', 'domowe-spa', 'name', 'Domowe SPA', 'description', 'Sposoby na relaks między wizytami'),
      jsonb_build_object('key', 'pomysly', 'name', 'Pomysły dla Zapiecka', 'description', 'Czego chcecie więcej? Czytamy wszystko'),
      jsonb_build_object('key', 'luzne', 'name', 'Luźne rozmowy', 'description', 'Wszystko inne — przy ognisku')),
    'bannedWords', '[]'::jsonb);
$$;

create or replace function forum_check_text(p_text text, p_staff boolean) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  t text := lower(coalesce(p_text, ''));
  w text;
begin
  if t ~ '(kurw|chuj|huj[aeiouy]|pierdol|pierdal|jeba|jebi|jebn|jebie|pizd|cipa|cipe|cipy|fiut|dziwk|cwel|skurwi|szmat[ao])' then
    raise exception 'Wpis zawiera słowa, których nie publikujemy na forum. Popraw go, proszę.';
  end if;
  for w in select lower(btrim(x)) from jsonb_array_elements_text(forum_settings()->'bannedWords') x loop
    if w <> '' and position(w in t) > 0 then
      raise exception 'Wpis zawiera słowa, których nie publikujemy na forum. Popraw go, proszę.';
    end if;
  end loop;
  if not p_staff and t ~ '(https?://|www\.|\.(pl|com|eu|net|org)(/|\s|$))' then
    raise exception 'Linki na forum może dodawać tylko Zapiecek — opisz to słowami.';
  end if;
end;
$$;

create or replace function forum_writer(p_as_staff boolean, out v_user uuid, out v_staff boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  b forum_bans;
begin
  v_user := auth.uid();
  v_staff := is_owner() and (coalesce(p_as_staff, false) or v_user is null);
  if not coalesce((forum_settings()->>'enabled')::boolean, true) and not is_owner() then
    raise exception 'Forum jest chwilowo zamknięte.';
  end if;
  if v_user is null and not v_staff then raise exception 'Zaloguj się, żeby pisać na forum.'; end if;
  if v_user is not null and not v_staff then
    select * into b from forum_bans where user_id = v_user and (until is null or until > now());
    if found then
      raise exception '%', case when b.until is null then 'Twoje konto ma blokadę pisania na forum.'
        else 'Twoje konto ma blokadę pisania na forum do ' || to_char(b.until at time zone 'Europe/Warsaw', 'DD.MM.YYYY HH24:MI') || '.' end;
    end if;
  end if;
end;
$$;

create or replace function forum_reply(p_topic uuid, p_body text, p_as_staff boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  w record;
  t forum_topics;
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
  v_nick text;
  r record;
begin
  select * into w from forum_writer(p_as_staff);
  select * into t from forum_topics where id = p_topic and location_id = current_location() for update;
  if not found or t.hidden_at is not null then raise exception 'Tego tematu już nie ma.'; end if;
  if t.locked and not w.v_staff then raise exception 'Ten temat jest zamknięty — można go tylko czytać.'; end if;
  if length(v_body) < 2 then raise exception 'Napisz coś w odpowiedzi.'; end if;
  if length(v_body) > 4000 then raise exception 'Odpowiedź może mieć najwyżej 4000 znaków.'; end if;
  perform forum_check_text(v_body, w.v_staff);
  if not w.v_staff and (select count(*) from forum_posts where author_id = w.v_user and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Dużo piszesz! Odpocznij chwilę — najwyżej 20 odpowiedzi na godzinę.';
  end if;
  insert into forum_posts (topic_id, author_id, as_staff, body) values (t.id, w.v_user, w.v_staff, v_body) returning id into v_id;
  update forum_topics set last_post_at = now() where id = t.id;
  -- powiadomienie: autor tematu + osoby, które w nim pisały (bez piszącego i bez tych, którzy go wyciszyli)
  v_nick := forum_nick(w.v_user, w.v_staff);
  for r in
    select distinct u from (
      select t.author_id u where not t.as_staff
      union select author_id from forum_posts where topic_id = t.id and not as_staff and hidden_at is null) x
    where u is not null and u is distinct from w.v_user
      and not exists (select 1 from forum_mutes m where m.user_id = x.u and m.muted_id = w.v_user)
    limit 50
  loop
    perform push_personal(r.u, 'info', 'Nowa odpowiedź na forum 💬',
      v_nick || ' w „' || left(t.title, 40) || '”: ' || left(regexp_replace(v_body, '\s+', ' ', 'g'), 80),
      '/lawka-temat?id=' || t.id, 'fr:' || v_id || ':' || r.u);
  end loop;
  return v_id;
end;
$$;

create or replace function forum_report(p_kind text, p_id uuid, p_reason text default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_author uuid;
  v_n int;
  v_text text;
begin
  if v_uid is null then raise exception 'Zaloguj się, żeby zgłosić wpis.'; end if;
  if length(p_reason) > 300 then raise exception 'Powód: najwyżej 300 znaków.'; end if;
  if p_kind = 'topic' then
    select author_id, title into v_author, v_text from forum_topics where id = p_id and location_id = current_location();
  elsif p_kind = 'post' then
    select p.author_id, left(p.body, 60) into v_author, v_text from forum_posts p join forum_topics t on t.id = p.topic_id
      where p.id = p_id and t.location_id = current_location();
  else
    raise exception 'Nieznany rodzaj wpisu.';
  end if;
  if v_text is null then raise exception 'Tego wpisu już nie ma.'; end if;
  if v_author = v_uid then raise exception 'To Twój wpis — możesz go usunąć.'; end if;
  insert into forum_reports (topic_id, post_id, reporter_id, reason)
    values (case when p_kind = 'topic' then p_id end, case when p_kind = 'post' then p_id end, v_uid, nullif(btrim(coalesce(p_reason, '')), ''))
    on conflict do nothing;
  select count(distinct reporter_id) into v_n from forum_reports
    where coalesce(topic_id, post_id) = p_id and resolved_at is null;
  if v_n >= 3 then
    if p_kind = 'topic' then
      update forum_topics set hidden_at = now(), hidden_reason = 'Ukryte po zgłoszeniach — czeka na decyzję Zapiecka' where id = p_id and hidden_at is null;
    else
      update forum_posts set hidden_at = now(), hidden_reason = 'Ukryte po zgłoszeniach — czeka na decyzję Zapiecka' where id = p_id and hidden_at is null;
    end if;
  end if;
  perform notify_owners('Zgłoszenie na forum ⚠️', '„' || v_text || '” — ' || v_n || ' ' || pl_plural(v_n, 'zgłoszenie', 'zgłoszenia', 'zgłoszeń')
      || case when v_n >= 3 then ' (wpis ukryty)' else '' end, '/admin/lawka', 'frep:' || p_id || ':' || v_n);
  return case when v_n >= 3 then 'hidden' else 'reported' end;
end;
$$;

update forum_topics set title = replace(title, 'Witamy na Ławce!', 'Witamy na forum!'), body = replace(body, 'Ławka to miejsce', 'Forum to miejsce')
  where as_staff and title like 'Witamy na Ławce!%';
