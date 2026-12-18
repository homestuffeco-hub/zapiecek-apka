-- Feedback no. 22, stage 2 (18.12.2026): the therapist runs their own visits and promotions.
--   1. changes the term, room, massage and price of their own client's visit, cancels it, adds a client from the phone,
--   2. makes promotions for their own massages (price, days, dates, limit).
-- Limits: only their own visits and massages; the sauna part of a package and the prices of the owner's promotions stay with the owner.
-- Everything respects providers.self_manage. The owner can use the same functions for every therapist (id) and is told about changes.

alter table bookings add column if not exists contact_phone text check (contact_phone is null or length(contact_phone) <= 20); -- client without an account
alter table promotions add column if not exists provider_id uuid references providers(id) on delete set null; -- null = Zapiecek
create index if not exists promotions_provider on promotions (provider_id) where provider_id is not null;

-- ===== 1. Visits
-- A visit that the caller may change: the owner any massage, the therapist only their own.
create or replace function visit_for_edit(p_booking uuid) returns bookings
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  v_prov uuid := booking_provider(p_booking);
begin
  if not is_owner() and (my_provider_id() is null or v_prov is distinct from my_provider_id()) then
    raise exception 'To nie jest Twoja wizyta.' using errcode = '42501';
  end if;
  select * into b from bookings where id = p_booking and location_id = current_location() for update;
  if not found or b.status not in ('pending', 'confirmed') then raise exception 'Nie ma takiej wizyty albo jest już odwołana.'; end if;
  if v_prov is null then raise exception 'To nie jest wizyta masażu.'; end if;
  perform provider_can_manage(jsonb_build_object('id', v_prov));
  if b.settled_at is not null then raise exception 'Ta wizyta jest rozliczona — najpierw cofnij rozliczenie.'; end if;
  return b;
end;
$$;

-- Tells the client (with an account, unless p_send = false) and the other side of the salon about a change.
create or replace function visit_tell(p_booking uuid, p_title text, p_what text, p_note text, p_send boolean, p_staff boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  v_prov uuid := booking_provider(p_booking);
  v_name text := (select display_name from providers where id = booking_provider(p_booking));
  v_key text := ':' || p_booking || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_when text := to_char(booking_start(p_booking) at time zone 'Europe/Warsaw', 'DD.MM, HH24:MI');
  v_body text;
begin
  if booking_end(p_booking) < push_clock() then return; end if;
  select * into b from bookings where id = p_booking;
  v_body := coalesce(booking_title(p_booking), 'Masaż') || ', ' || v_when || ', ' || v_name || coalesce('. ' || p_what, '') || '.';
  if b.client_id is not null and coalesce(p_send, true) then
    perform push_personal(b.client_id, 'info', p_title, v_body || coalesce(' Wiadomość: ' || p_note, ''), '/konto', 'visit' || v_key);
  end if;
  if not p_staff then return; end if;
  if is_owner() then
    perform staff_change_notice(v_prov, p_booking, 'Zmiana wizyty', v_body);
  elsif push_automation_on('staff_massage') then
    perform notify_owners('Zmiana wizyty: ' || v_name, v_body || coalesce(' Klient: ' || b.booked_for_name || '.', ''), '/plan', 'visitown' || v_key);
  end if;
end;
$$;
create or replace function visit_phone(p text) returns text
language plpgsql immutable set search_path = public as $$
declare v text := nullif(btrim(coalesce(p, '')), '');
begin
  if v !~ '^\+?[0-9 ()-]{7,20}$' then raise exception 'Sprawdź numer telefonu.'; end if;
  return v;
end;
$$;

-- Keys (missing = no change): start, resourceId, serviceId, variantId, price, forName, phone (client without an account), note,
-- clientNote, notify, allowOutside (true = also outside the open schedule; without it error ZV001 and the app asks).
create or replace function therapist_edit_visit(p_booking uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  b bookings := visit_for_edit(p_booking);
  v_prov uuid := booking_provider(p_booking);
  v_item booking_items;
  m resource_reservations;
  f resource_reservations;
  svc services;
  var service_variants;
  v_start timestamptz;
  v_end timestamptz;
  v_buf interval;
  v_extra int;
  v_price numeric(10,2);
  v_rooms uuid[];
  v_room uuid;
  v_ok boolean := false;
  v_new_service boolean;
  v_changes text[] := '{}';
  v_note text := nullif(btrim(coalesce(p->>'clientNote', '')), '');
  k text;
begin
  for k in select jsonb_object_keys(p) loop
    if k not in ('start', 'resourceId', 'serviceId', 'variantId', 'price', 'forName', 'phone', 'note', 'clientNote', 'notify', 'allowOutside') then raise exception 'Nieznane pole: %', k; end if;
  end loop;
  if length(v_note) > 300 then raise exception 'Wiadomość do klienta może mieć najwyżej 300 znaków.'; end if;
  if not is_owner() and p ?| array['start', 'resourceId', 'serviceId', 'variantId', 'price'] then
    if b.promotion_group is not null then raise exception 'Ta wizyta jest w pakiecie z sauną — termin, masaż i cenę zmienia właściciel Zapiecka.'; end if;
    if p ? 'price' and exists (select 1 from promotions pr where pr.id = b.promotion_id and pr.provider_id is distinct from v_prov) then
      raise exception 'To promocja Zapiecka — jej cenę zmienia właściciel.';
    end if;
  end if;

  if p ? 'forName' then
    if length(btrim(coalesce(p->>'forName', ''))) > 80 then raise exception 'Imię i nazwisko: najwyżej 80 znaków.'; end if;
    update bookings set booked_for_name = nullif(btrim(coalesce(p->>'forName', '')), '') where id = b.id;
  end if;
  if p ? 'phone' then
    if b.client_id is not null then raise exception 'Ten klient ma konto — telefon zmienia sam u siebie.'; end if;
    update bookings set contact_phone = visit_phone(p->>'phone') where id = b.id;
  end if;
  if p ? 'note' then
    if length(btrim(coalesce(p->>'note', ''))) > 500 then raise exception 'Notatka: najwyżej 500 znaków.'; end if;
    update bookings set notes = nullif(btrim(coalesce(p->>'note', '')), '') where id = b.id;
  end if;

  select * into v_item from booking_items where booking_id = b.id and service_id is not null and session_id is null and addon_id is null limit 1;
  if not found then raise exception 'To nie jest wizyta masażu.'; end if;
  v_price := v_item.unit_price;

  if p ?| array['start', 'resourceId', 'serviceId', 'variantId'] then
    select * into m from resource_reservations where booking_id = b.id and active and provider_id is not null order by lower(during) limit 1;
    if not found then raise exception 'Ta wizyta nie ma zarezerwowanego gabinetu.'; end if;
    select * into f from resource_reservations where booking_id = b.id and active and id <> m.id order by lower(during) limit 1;
    v_buf := case when f.id is not null then upper(f.during) - lower(f.during) else interval '0' end;
    begin
      v_start := coalesce(nullif(p->>'start', '')::timestamptz, lower(m.during));
    exception when others then raise exception 'Wybierz dzień i godzinę.';
    end;
    v_end := v_start + (upper(m.during) - lower(m.during));
    if v_start <> lower(m.during) and v_start < now() then raise exception 'Termin w przeszłości.'; end if;

    select * into svc from services where id = coalesce(try_uuid(p->>'serviceId'), v_item.service_id);
    select * into var from service_variants where id = coalesce(try_uuid(p->>'variantId'), case when svc.id = v_item.service_id then v_item.variant_id end) and service_id = svc.id;
    v_new_service := svc.id is distinct from v_item.service_id or var.id is distinct from v_item.variant_id;
    if v_new_service then
      if exists (select 1 from pass_uses u where u.booking_id = b.id and u.undone_at is null) then
        raise exception 'Ta wizyta jest opłacona karnetem — odwołaj ją i zarezerwuj od nowa (karnet wróci).';
      end if;
      if svc.id is null or not svc.active or svc.archived_at is not null or svc.model <> 'appointment' or not provider_does_service(v_prov, svc.id) then raise exception 'Wybierz masaż ze swojej oferty.'; end if;
      if var.id is null or not var.active or not provider_offers_variant(v_prov, var.id) then raise exception 'Wybierz czas masażu.'; end if;
      select coalesce(sum(a.extra_minutes), 0) into v_extra from booking_items bi join addons a on a.id = bi.addon_id where bi.booking_id = b.id and bi.addon_id is not null;
      v_end := v_start + make_interval(mins => var.duration_minutes + v_extra);
      if b.promotion_id is null then v_price := provider_price(v_prov, var.id); end if; -- promocja: zostaje jej cena
    end if;
    if (v_start <> lower(m.during) or v_end > upper(m.during)) and not coalesce((p->>'allowOutside')::boolean, false)
       and not provider_available(v_prov, tstzrange(v_start, v_end, '[)')) then
      raise exception 'W tym czasie grafik jest zamknięty (%–%).', to_char(v_start at time zone 'Europe/Warsaw', 'DD.MM HH24:MI'), to_char(v_end at time zone 'Europe/Warsaw', 'HH24:MI') using errcode = 'ZV001';
    end if;
    -- gabinet: wskazany albo dotychczasowy, a gdy zajęty — drugi wolny
    if p ? 'resourceId' then v_rooms := array[try_uuid(p->>'resourceId')];
    else select array[m.resource_id] || coalesce(array_agg(r.id order by r.name), '{}') into v_rooms from resources r where r.kind = 'massage_room' and r.active and r.id <> m.resource_id;
    end if;
    foreach v_room in array v_rooms loop
      if not exists (select 1 from resources r where r.id = v_room and r.active and r.kind = 'massage_room') then raise exception 'Wybierz gabinet masażu.'; end if;
      begin
        update resource_reservations set active = false where id in (m.id, f.id);
        update resource_reservations set resource_id = v_room, during = tstzrange(v_start, v_end, '[)'), active = true where id = m.id;
        if f.id is not null then
          update resource_reservations set resource_id = v_room, during = tstzrange(v_end, v_end + v_buf, '[)'), active = true where id = f.id;
        end if;
        v_ok := true;
        exit;
      exception when exclusion_violation then null; -- następny gabinet
      end;
    end loop;
    if not v_ok then raise exception 'Ten termin jest już zajęty (masażysta albo gabinet). Wybierz inny.'; end if;
    if v_new_service then
      update booking_items set service_id = svc.id, variant_id = var.id, unit_price = v_price where id = v_item.id;
      v_changes := v_changes || 'masaż'::text;
    end if;
    if v_start <> lower(m.during) then
      v_changes := v_changes || 'termin'::text;
      perform reset_booking_reminders(b.id);
    end if;
    if v_room <> m.resource_id then v_changes := v_changes || 'gabinet'::text; end if;
  end if;

  if p ? 'price' then
    begin v_price := nullif(p->>'price', '')::numeric; exception when others then v_price := null; end;
    if v_price is null or v_price < 0 or v_price > 10000 then raise exception 'Cena: od 0 do 10 000 zł.'; end if;
    update booking_items set unit_price = v_price where id = v_item.id;
  end if;
  if v_price is distinct from v_item.unit_price then v_changes := v_changes || 'cena'::text; end if;

  if cardinality(v_changes) > 0 then
    perform visit_tell(b.id, 'Zmiana w Twojej wizycie', 'Zmienione: ' || array_to_string(v_changes, ', ')
      || case when 'cena' = any (v_changes) and v_price is not null then ' (teraz ' || replace(trim_scale(v_price)::text, '.', ',') || ' zł)' else '' end,
      v_note, (p->>'notify')::boolean, true);
  end if;
end;
$$;

-- A client from the phone or from the door (no account). Keys: id (owner: whose visit), serviceId, variantId, start, resourceId, name, phone, note, price, allowOutside.
create or replace function therapist_add_visit(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_prov uuid := provider_can_manage(p);
  svc services;
  var service_variants;
  r resources;
  v_name text := btrim(coalesce(p->>'name', ''));
  v_note text := nullif(btrim(coalesce(p->>'note', '')), '');
  v_phone text := visit_phone(p->>'phone');
  v_start timestamptz;
  v_end timestamptz;
  v_price numeric(10,2);
  b_id uuid;
begin
  if length(v_name) not between 2 and 80 then raise exception 'Wpisz imię klienta (od 2 do 80 znaków).'; end if;
  if length(v_note) > 500 then raise exception 'Notatka: najwyżej 500 znaków.'; end if;
  begin v_start := (p->>'start')::timestamptz; exception when others then v_start := null; end;
  if v_start is null then raise exception 'Wybierz dzień i godzinę.'; end if;
  -- klient „z drzwi” mógł już zacząć: cofamy się najdalej do dzisiejszego rana
  if v_start < date_trunc('day', now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw' then raise exception 'Termin w przeszłości.'; end if;
  if v_start > now() + interval '365 days' then raise exception 'Wizyty zapisujemy najwyżej rok do przodu.'; end if;
  select * into svc from services where id = try_uuid(p->>'serviceId') and active and archived_at is null and model = 'appointment';
  if not found or not provider_does_service(v_prov, svc.id) then raise exception 'Wybierz masaż ze swojej oferty.'; end if;
  select * into var from service_variants where id = try_uuid(p->>'variantId') and service_id = svc.id and active;
  if not found or not provider_offers_variant(v_prov, var.id) then raise exception 'Wybierz czas masażu.'; end if;
  v_price := provider_price(v_prov, var.id);
  if nullif(p->>'price', '') is not null then
    begin v_price := (p->>'price')::numeric; exception when others then v_price := -1; end;
    if v_price < 0 or v_price > 10000 then raise exception 'Cena: od 0 do 10 000 zł.'; end if;
  end if;
  v_end := v_start + make_interval(mins => var.duration_minutes);
  if not coalesce((p->>'allowOutside')::boolean, false) and not provider_available(v_prov, tstzrange(v_start, v_end, '[)')) then
    raise exception 'W tym czasie grafik jest zamknięty (%–%).', to_char(v_start at time zone 'Europe/Warsaw', 'DD.MM HH24:MI'), to_char(v_end at time zone 'Europe/Warsaw', 'HH24:MI') using errcode = 'ZV001';
  end if;
  perform 1 from provider_shifts s where s.provider_id = v_prov and s.during && tstzrange(v_start, v_end, '[)') for share;

  insert into bookings (location_id, client_id, booked_for_name, contact_phone, notes, source, status)
    values (current_location(), null, v_name, v_phone, v_note, 'admin', 'confirmed') returning id into b_id;
  insert into booking_items (booking_id, service_id, variant_id, unit_price) values (b_id, svc.id, var.id, v_price);
  for r in select * from resources x where x.kind = 'massage_room' and x.active and (not p ? 'resourceId' or p->>'resourceId' is null or x.id = try_uuid(p->>'resourceId')) order by x.name loop
    begin
      insert into resource_reservations (booking_id, resource_id, provider_id, during) values (b_id, r.id, v_prov, tstzrange(v_start, v_end, '[)'));
      if r.buffer_minutes > 0 then
        insert into resource_reservations (booking_id, resource_id, during) values (b_id, r.id, tstzrange(v_end, v_end + make_interval(mins => r.buffer_minutes), '[)'));
      end if;
      return b_id;
    exception when exclusion_violation then null; -- następny gabinet
    end;
  end loop;
  raise exception 'Ten termin jest już zajęty (masażysta albo gabinet). Wybierz inny.';
end;
$$;

create or replace function therapist_cancel_visit(p_booking uuid, p_client_note text default null, p_notify boolean default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  b bookings := visit_for_edit(p_booking);
  v_note text := nullif(btrim(coalesce(p_client_note, '')), '');
begin
  if length(v_note) > 300 then raise exception 'Wiadomość do klienta może mieć najwyżej 300 znaków.'; end if;
  if b.promotion_group is not null and not is_owner() then raise exception 'Ta wizyta jest w pakiecie z sauną — odwołuje ją właściciel Zapiecka.'; end if;
  perform visit_tell(b.id, 'Wizyta odwołana', null, v_note, p_notify, false); -- obsługę zawiadamia wyzwalacz (0022)
  update bookings set status = 'cancelled', cancelled_at = now() where id = b.id;
  update resource_reservations set active = false where booking_id = b.id;
end;
$$;

-- ===== 2. Promotions of a therapist (massage only). p.promotion: id, title, body, serviceId, variantId, price, options, massageDates, validFrom, validTo, maxUses, dukaty, visible, photos
create or replace function therapist_save_promotion(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_prov uuid := provider_can_manage(p);
  v jsonb := p->'promotion';
  cur promotions;
  v_id uuid;
  v_title text;
  v_body text;
  v_service uuid;
  v_variant uuid;
  v_options jsonb;
  v_price numeric;
  v_people int := 1;
  v_from date;
  v_to date;
  v_dates date[];
  v_max int;
  v_photos text[];
begin
  if jsonb_typeof(v) is distinct from 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  v_id := try_uuid(v->>'id');
  v_title := btrim(coalesce(v->>'title', ''));
  v_body := nullif(btrim(coalesce(v->>'body', '')), '');
  v_service := try_uuid(v->>'serviceId');
  v_variant := try_uuid(v->>'variantId');
  v_options := promotion_options(v->'options');
  v_photos := case when v ? 'photos' then service_photo_paths(v->'photos', v_prov) end; -- brak = bez zmian
  if v_id is not null then
    select * into cur from promotions where id = v_id and provider_id = v_prov and archived_at is null for update;
    if not found then raise exception 'Nie ma takiej promocji.'; end if;
    if not is_owner() and (cur.evening_mode <> 'none' or cur.event_mode <> 'none') then raise exception 'Właściciel dodał do tej promocji saunę, więc teraz zmienia ją on.'; end if;
  elsif (select count(*) from promotions where provider_id = v_prov and archived_at is null) >= 50 then
    raise exception 'Masz już 50 promocji. Usuń te, których nie używasz.';
  end if;
  if length(v_title) not between 1 and 80 then raise exception 'Tytuł promocji: od 1 do 80 znaków.'; end if;
  if length(v_body) > 1000 then raise exception 'Opis może mieć najwyżej 1000 znaków.'; end if;
  if not exists (select 1 from services s where s.id = v_service and s.model = 'appointment' and s.category = 'masaz' and s.archived_at is null)
     or not provider_does_service(v_prov, v_service) then raise exception 'Wybierz masaż ze swojej oferty.'; end if;
  if not exists (select 1 from service_variants x where x.id = v_variant and x.service_id = v_service and x.active) or not provider_offers_variant(v_prov, v_variant) then
    raise exception 'Wybierz czas masażu.';
  end if;
  begin v_price := (v->>'price')::numeric; exception when others then v_price := null; end;
  if jsonb_array_length(v_options) > 0 then
    select (o->>'price')::numeric, (o->>'people')::int into v_price, v_people from jsonb_array_elements(v_options) o order by 1, 2 limit 1;
  end if;
  if v_price is null or v_price < 0 or v_price > 10000 then raise exception 'Cena: od 0 do 10 000 zł.'; end if;
  begin
    v_from := nullif(v->>'validFrom', '')::date;
    v_to := nullif(v->>'validTo', '')::date;
    v_dates := coalesce((select array_agg(distinct d::date order by d::date) from jsonb_array_elements_text(coalesce(nullif(v->'massageDates', 'null'::jsonb), '[]'::jsonb)) d), '{}');
  exception when others then raise exception 'Nie ma takiej daty — sprawdź dzień i miesiąc.';
  end;
  if v_from > v_to then raise exception 'Data „od” nie może być po dacie „do”.'; end if;
  if cardinality(v_dates) > 180 then raise exception 'Najwyżej 180 dni masażu w jednej promocji.'; end if;
  begin v_max := nullif(v->>'maxUses', '')::int; exception when others then v_max := 0; end;
  if v_max < 1 then raise exception 'Limit: co najmniej 1 albo puste (bez limitu).'; end if;

  if v_id is null then
    insert into promotions (location_id, provider_id, title, body, service_id, variant_id, evening_mode, evening_seats, price, options, massage_dates,
                            valid_from, valid_to, max_uses, dukaty, visible, photos)
      values (current_location(), v_prov, v_title, v_body, v_service, v_variant, 'none', v_people, v_price, v_options, v_dates,
              v_from, v_to, v_max, coalesce((v->>'dukaty')::boolean, true), coalesce((v->>'visible')::boolean, true), coalesce(v_photos, '{}'))
      returning id into v_id;
  else
    update promotions set title = v_title, body = v_body, service_id = v_service, variant_id = v_variant, price = v_price, options = v_options, evening_seats = v_people,
      massage_dates = v_dates, valid_from = v_from, valid_to = v_to, max_uses = v_max, dukaty = coalesce((v->>'dukaty')::boolean, dukaty),
      visible = coalesce((v->>'visible')::boolean, visible), photos = coalesce(v_photos, photos), updated_at = now() where id = v_id;
  end if;
  return v_id;
end;
$$;
create or replace function therapist_promotions(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_prov uuid := provider_target(p);
begin
  return coalesce((select jsonb_agg(promotion_json(pr) order by pr.created_at desc) from promotions pr where pr.provider_id = v_prov and pr.archived_at is null), '[]'::jsonb);
end;
$$;
-- action: show | hide | duplicate | delete
create or replace function therapist_promotion_action(p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_prov uuid := provider_can_manage(p);
  a text := p->>'action';
  pr promotions;
begin
  select * into pr from promotions where id = try_uuid(p->>'promotionId') and provider_id = v_prov and archived_at is null for update;
  if not found then raise exception 'Nie ma takiej promocji.'; end if;
  if a in ('show', 'hide') then
    update promotions set visible = (a = 'show'), updated_at = now() where id = pr.id;
  elsif a = 'duplicate' then
    pr.id := gen_random_uuid();
    pr.title := left(pr.title, 72) || ' (kopia)';
    pr.visible := false;
    pr.created_at := now();
    pr.updated_at := now();
    insert into promotions select pr.*;
    return pr.id::text;
  elsif a = 'delete' then
    if exists (select 1 from bookings where promotion_id = pr.id) then
      update promotions set archived_at = now(), visible = false, updated_at = now() where id = pr.id;
      return 'archived';
    end if;
    delete from promotions where id = pr.id;
    return 'deleted';
  else
    raise exception 'Nieznana operacja.';
  end if;
  return 'ok';
end;
$$;

-- ===== 3. One-line changes in long functions, made on their latest definition. Each text must occur exactly once, otherwise the migration stops.
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception 'patch %: text not found exactly once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $f$;
-- day plan: phone of a client without an account, package and promotion flags
select pg_temp.patch('app_day_agenda(date)', $x$'phone', cl.phone,$x$,
  $x$'phone', coalesce(cl.phone, b.contact_phone), 'walkIn', b.client_id is null, 'package', b.promotion_group is not null, 'promoLocked', exists (select 1 from promotions pm where pm.id = b.promotion_id and pm.provider_id is distinct from pr.id),$x$);
-- promotion: whose it is; unavailable when that person no longer does this massage
select pg_temp.patch('promotion_json(promotions)', $x$'serviceId', pr.service_id,$x$,
  $x$'providerId', pr.provider_id, 'providerName', (select t.display_name from providers t where t.id = pr.provider_id), 'serviceId', pr.service_id,$x$);
select pg_temp.patch('promotion_json(promotions)', $x$when pr.service_id is not null and not exists (select 1 from services s$x$,
  $x$when pr.provider_id is not null and pr.service_id is not null and not (provider_does_service(pr.provider_id, pr.service_id) and (pr.variant_id is null or provider_offers_variant(pr.provider_id, pr.variant_id))) then 'unavailable'
                  when pr.service_id is not null and not exists (select 1 from services s$x$);
select pg_temp.patch('book_promotion(uuid,uuid,uuid,timestamptz,date,text,uuid,integer,numeric)', $x$if pr.valid_from is not null and pr.valid_from > v_today then$x$,
  $x$if pr.provider_id is not null and pr.service_id is not null and p_provider is distinct from pr.provider_id then
    raise exception 'Ta promocja jest tylko u: %. Wybierz tę osobę.', (select display_name from providers where id = pr.provider_id);
  end if;
  if pr.valid_from is not null and pr.valid_from > v_today then$x$);
-- the owner's copy of a therapist's promotion stays with the therapist; the owner may save a promotion that has the therapist's photos
select pg_temp.patch('admin_duplicate_promotion(uuid)', $x$(location_id, title,$x$, $x$(provider_id, location_id, title,$x$);
select pg_temp.patch('admin_duplicate_promotion(uuid)', $x$select location_id, left(title$x$, $x$select provider_id, location_id, left(title$x$);
select pg_temp.patch('admin_save_promotion(jsonb)', $x$clean_photo_paths(p->'photos')$x$, $x$service_photo_paths(p->'photos', (select pm.provider_id from promotions pm where pm.id = v_id))$x$);
-- cleaning the therapist's folder must not delete photos of their promotions; a removed therapist takes their promotions along
select pg_temp.patch('therapist_unused_photos()', $x$and not exists (select 1 from services s where o.name = any (s.photos))$x$,
  $x$and not exists (select 1 from services s where o.name = any (s.photos)) and not exists (select 1 from promotions pm where o.name = any (pm.photos))$x$);
select pg_temp.patch('providers_archive_own()', $x$return old;$x$, $x$update promotions set archived_at = coalesce(archived_at, now()), visible = false where provider_id = old.id;
  return old;$x$);

-- ===== Grants
revoke all on function visit_for_edit(uuid), visit_tell(uuid, text, text, text, boolean, boolean), visit_phone(text) from public, anon, authenticated;
revoke all on function therapist_edit_visit(uuid, jsonb), therapist_add_visit(jsonb), therapist_cancel_visit(uuid, text, boolean),
  therapist_save_promotion(jsonb), therapist_promotions(jsonb), therapist_promotion_action(jsonb) from public, anon;
grant execute on function therapist_edit_visit(uuid, jsonb), therapist_add_visit(jsonb), therapist_cancel_visit(uuid, text, boolean),
  therapist_save_promotion(jsonb), therapist_promotions(jsonb), therapist_promotion_action(jsonb) to authenticated;
