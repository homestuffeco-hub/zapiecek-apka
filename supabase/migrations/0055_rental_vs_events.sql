-- 0055_rental_vs_events.sql — client feedback (Paweł, 16.12.2026): "kalendarz nadal nie jest dobrze zsynchronizowany,
-- w godzinach wydarzenia nie można zarezerwować żadnej sauny ani jacuzzi".
--   * app_rental: "busy" lists events too, so the app hides those hours (older apps as well — same JSON shape);
--   * the 0039 rule (a request only on a day whose sauna evening was closed) is removed, agreed 18.12.2026: single evenings
--     are no longer sold (0052) and the rule refused every request. Events and confirmed rentals are what blocks now;
--   * the owner cannot accept a rental during an event, nor save an event over a confirmed rental.
-- submit_private_sauna keeps the 0038 trigger (event in those hours → refused).

drop trigger if exists venue_inquiries_evening_block on venue_inquiries;
drop function if exists block_rental_on_open_evening();

create or replace function app_rental() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb := rental_settings();
  v_zone uuid := (select zone_id from sauna_config());
begin
  return jsonb_build_object(
    'enabled', coalesce((s->>'enabled')::boolean, true), 'intro', s->>'intro',
    'openFrom', s->>'openFrom', 'openTo', s->>'openTo', 'minHoursAhead', (s->>'minHoursAhead')::int, 'maxDaysAhead', (s->>'maxDaysAhead')::int,
    'packages', coalesce((select jsonb_agg(e) from jsonb_array_elements(s->'packages') e where coalesce((e->>'visible')::boolean, true)), '[]'::jsonb),
    -- potwierdzone wynajmy i wydarzenia (0055); same godziny, bez nazw i nazwisk
    'busy', coalesce((select jsonb_agg(jsonb_build_object('start', lower(b.during), 'end', upper(b.during)) order by lower(b.during))
                      from (select rr.during from resource_reservations rr where rr.resource_id = v_zone and rr.active
                            union all
                            select tstzrange(e.starts_at, e.ends_at, '[)') from sessions e where e.kind = 'event' and not e.cancelled) b
                      where b.during && tstzrange(now(), now() + make_interval(days => (s->>'maxDaysAhead')::int + 1), '[)')), '[]'::jsonb));
end;
$$;

create or replace function admin_accept_inquiry(p_id uuid, p_start timestamptz, p_end timestamptz, p_price numeric default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  q venue_inquiries;
  b_id uuid;
  v_during tstzrange;
  v_tz text := coalesce((select timezone from locations where id = current_location()), 'Europe/Warsaw');
  v_event sessions;
begin
  perform assert_owner();
  select * into q from venue_inquiries where id = p_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiego zapytania.'; end if;
  if q.status = 'accepted' then raise exception 'To zapytanie jest już przyjęte.'; end if;
  if q.status = 'cancelled' and q.kind = 'sauna' then raise exception 'Klient wycofał tę prośbę.'; end if;
  if p_start is null or p_end is null or p_end <= p_start then raise exception 'Koniec wynajmu musi być później niż początek.'; end if;
  if p_end - p_start > interval '3 days' then raise exception 'Wynajem może trwać najwyżej 3 dni.'; end if;
  if p_start < now() then raise exception 'Termin wynajmu musi być w przyszłości.'; end if;
  if p_price is not null and p_price < 0 then raise exception 'Cena nie może być ujemna.'; end if;
  v_during := tstzrange(p_start, p_end, '[)');

  insert into bookings (location_id, client_id, booked_for_name, notes, source, status)
    values (q.location_id, null, coalesce(q.company, q.contact_name),
            concat_ws(' · ', case when q.company is not null then q.contact_name end, q.phone, q.email,
                      case when q.people is not null then q.people || ' os.' end,
                      case when q.kind = 'sauna' then (select string_agg(e->>'name', ' + ') from jsonb_array_elements(q.packages) e) end,
                      case when q.whisks > 0 then q.whisks || ' witek' end),
            'admin', 'confirmed')
    returning id into b_id;
  insert into booking_items (booking_id, unit_price) values (b_id, coalesce(p_price, q.price, q.quote));
  if q.kind = 'sauna' then
    perform resource_block((select zone_id from sauna_config()), v_during, b_id);
  else
    perform venue_block(q.location_id, v_during, b_id);
  end if;
  -- wydarzenie zajmuje saunę także bez gości (0055); po blokadzie zasobów, żeby nie minąć się z nowym wydarzeniem
  select * into v_event from sessions e
    where e.kind = 'event' and not e.cancelled and tstzrange(e.starts_at, e.ends_at, '[)') && v_during order by e.starts_at limit 1;
  if found then
    raise exception 'W tym czasie jest wydarzenie „%” (%–%) — wybierz inny termin albo najpierw przenieś wydarzenie.', coalesce(v_event.title, 'wydarzenie'),
      to_char(v_event.starts_at at time zone v_tz, 'DD.MM HH24:MI'), to_char(v_event.ends_at at time zone v_tz, 'HH24:MI');
  end if;
  update venue_inquiries set status = 'accepted', booking_id = b_id, wanted = v_during,
                             price = coalesce(p_price, price, case when kind = 'sauna' then quote end), updated_at = now()
    where id = p_id;
  if q.kind = 'sauna' and q.client_id is not null then
    perform push_personal(q.client_id, 'info', 'Sauna na wyłączność potwierdzona 🔥',
      to_char(p_start at time zone v_tz, 'DD.MM.YYYY, HH24:MI') || '–' || to_char(p_end at time zone v_tz, 'HH24:MI')
        || coalesce(' · ' || coalesce(p_price, q.price, q.quote) || ' zł', '') || '. Do zobaczenia w Zapiecku!',
      '/wynajem', 'rentok:' || q.id);
  end if;
  return b_id;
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
  v_hide boolean := case when jsonb_typeof(p->'hideSeats') = 'boolean' then (p->>'hideSeats')::boolean end; -- brak = bez zmian (nowe: ukryte)
  v_zone uuid; v_rent tstzrange; v_tz text;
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
  -- potwierdzony wynajem zajmuje saunę (0055); zmiana nazwy czy ceny bez zmiany terminu przechodzi
  if v_id is null or v_start <> s.starts_at or v_end <> s.ends_at then
    select c.zone_id, c.tz into v_zone, v_tz from sauna_config() c;
    perform 1 from resources where id in (v_res, v_zone) order by id for update;
    select rr.during into v_rent from resource_reservations rr
      where rr.resource_id in (v_res, v_zone) and rr.active and rr.during && tstzrange(v_start, v_end, '[)') order by lower(rr.during) limit 1;
    if v_rent is not null then
      raise exception 'W tym czasie sauna jest wynajęta (%–%) — wybierz inny termin albo najpierw odwołaj wynajem.',
        to_char(lower(v_rent) at time zone coalesce(v_tz, 'Europe/Warsaw'), 'DD.MM HH24:MI'), to_char(upper(v_rent) at time zone coalesce(v_tz, 'Europe/Warsaw'), 'HH24:MI');
    end if;
  end if;

  if v_id is null then
    if v_start <= now() then raise exception 'Wydarzenie musi być w przyszłości.'; end if;
    insert into sessions (service_id, resource_id, title, description, starts_at, ends_at, capacity, price, kind, photos, hide_seats)
      values (v_type, v_res, v_title, v_desc, v_start, v_end, v_cap, v_price, 'event', coalesce(v_photos, '{}'), coalesce(v_hide, true))
      returning id into v_id;
    return v_id;
  end if;

  if v_start <> s.starts_at and v_start <= now() then raise exception 'Nowy termin musi być w przyszłości.'; end if;
  v_taken := session_taken(v_id);
  if v_cap < v_taken then raise exception 'Zapisanych jest już % os. — limit nie może być mniejszy.', v_taken; end if;
  update sessions set service_id = v_type, resource_id = v_res, title = v_title, description = v_desc,
                      starts_at = v_start, ends_at = v_end, capacity = v_cap, price = v_price,
                      photos = coalesce(v_photos, photos), hide_seats = coalesce(v_hide, hide_seats)
    where id = v_id;
  return v_id;
end;
$$;
