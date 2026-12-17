-- 0043_edit_massage.sql — the owner changes an existing massage booking: kind of massage, length and price.
-- p keys (all optional): serviceId, variantId, price. A new length moves the cleaning buffer after the visit;
-- the therapist must do that massage and be at work. Without "price" the price follows the price list
-- (the therapist's own price when he has one). Settled bookings and bookings paid with a pass are not changed.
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
    update booking_items set service_id = v_service, variant_id = var.id, unit_price = v_price where id = v_item.id;
    v_changed := true;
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
revoke all on function admin_edit_massage(uuid, jsonb) from public, anon;
grant execute on function admin_edit_massage(uuid, jsonb) to authenticated;
