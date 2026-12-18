-- Owner options for private rentals (18.12.2026, "give the owner as many options as possible"):
--   1. the owner edits the title and text of every rental message and turns each one on or off,
--   2. for a single request the owner can add a note and decide whether to send the message at all,
--   3. a confirmed rental can be changed (term, what, people, whisks, price, contact) without cancelling it.
-- Older apps keep working: new arguments and JSON keys are optional; without them the saved settings decide.

-- ===== 1. Messages (locations.settings->'rentalMessages'; kept apart from 'rental', which admin_save_rental_settings rebuilds)
create or replace function rental_message_defaults() returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object(
    'accepted', jsonb_build_object('on', true, 'title', 'Sauna na wyłączność potwierdzona 🔥', 'text', '{termin} · {cena}. Do zobaczenia w Zapiecku!'),
    'changed', jsonb_build_object('on', true, 'title', 'Zmiana wynajmu sauny', 'text', 'Aktualny termin: {termin}. {co}, {osoby}, {cena}. Jeśli coś się nie zgadza, zadzwoń do nas.'),
    'rejected', jsonb_build_object('on', true, 'title', 'Termin wynajmu niedostępny', 'text', 'Sauna na wyłączność, {termin}: nie możemy potwierdzić tego terminu. Zadzwoń do nas, poszukamy innego.'),
    'cancelled', jsonb_build_object('on', true, 'title', 'Wynajem sauny odwołany', 'text', 'Sauna na wyłączność, {termin}: musieliśmy odwołać ten wynajem. Zadzwoń do nas, poszukamy innego terminu.'));
$$;
create or replace function rental_messages() returns jsonb
language sql stable security definer set search_path = public as $$
  select rental_message_defaults() || coalesce((select settings->'rentalMessages' from locations where id = current_location()), '{}'::jsonb);
$$;
create or replace function admin_rental_messages() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return jsonb_build_object('messages', rental_messages(), 'defaults', rental_message_defaults());
end;
$$;
-- A missing message or key means "no change".
create or replace function admin_save_rental_messages(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cur jsonb := rental_messages();
  k text;
  e jsonb;
  v_title text;
  v_text text;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe ustawienia.'; end if;
  for k in select jsonb_object_keys(p) loop
    if not cur ? k then raise exception 'Nieznana wiadomość: %', k; end if;
    e := p->k;
    if jsonb_typeof(e) <> 'object' or (e ? 'on' and jsonb_typeof(e->'on') <> 'boolean') then raise exception 'Nieprawidłowe ustawienia.'; end if;
    v_title := btrim(coalesce(e->>'title', cur->k->>'title'));
    v_text := btrim(coalesce(e->>'text', cur->k->>'text'));
    if length(v_title) not between 3 and 80 then raise exception 'Tytuł wiadomości: od 3 do 80 znaków.'; end if;
    if length(v_text) not between 3 and 400 then raise exception 'Treść wiadomości: od 3 do 400 znaków.'; end if;
    cur := jsonb_set(cur, array[k], jsonb_build_object('on', coalesce((e->>'on')::boolean, (cur->k->>'on')::boolean), 'title', v_title, 'text', v_text));
  end loop;
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{rentalMessages}', cur) where id = current_location();
  return admin_rental_messages();
end;
$$;

-- Sends one message about a rental. p_send: null = as in the settings, true / false = the owner's choice for this one case.
drop function rental_notify_client(venue_inquiries, text, text, text, text);
create function rental_notify_client(p_id uuid, p_kind text, p_note text, p_send boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  q venue_inquiries;
  m jsonb := rental_messages()->p_kind;
  v_tz text;
  v_price numeric;
  v_body text;
begin
  select * into q from venue_inquiries where id = p_id;
  if q.kind <> 'sauna' or q.client_id is null or q.wanted is null or upper(q.wanted) <= push_clock() then return; end if;
  if not coalesce(p_send, (m->>'on')::boolean, true) then return; end if;
  v_tz := coalesce((select timezone from locations where id = q.location_id), 'Europe/Warsaw');
  v_price := coalesce(q.price, q.quote);
  v_body := m->>'text';
  v_body := replace(v_body, '{termin}', to_char(lower(q.wanted) at time zone v_tz, 'DD.MM.YYYY, HH24:MI') || '–' || to_char(upper(q.wanted) at time zone v_tz, 'HH24:MI'));
  v_body := replace(v_body, '{cena}', case when v_price is null then 'cena do ustalenia' when v_price = trunc(v_price) then to_char(v_price, 'FM9999990') || ' zł'
                                           else replace(to_char(v_price, 'FM9999990.00'), '.', ',') || ' zł' end);
  v_body := replace(v_body, '{osoby}', case when q.people is null then 'liczba osób do ustalenia' else q.people || ' ' || pl_plural(q.people, 'osoba', 'osoby', 'osób') end);
  v_body := replace(v_body, '{co}', coalesce((select string_agg(e->>'name', ' + ') from jsonb_array_elements(q.packages) e), 'Sauna na wyłączność'));
  perform push_personal(q.client_id, 'info', m->>'title', v_body || coalesce(' Wiadomość od Zapiecka: ' || p_note, ''),
    '/konto', case p_kind when 'accepted' then 'rentok' when 'changed' then 'rentchg' when 'rejected' then 'rentno' else 'rentoff' end
      || ':' || q.id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint);
end;
$$;
create or replace function rental_client_note(p_note text) returns text
language plpgsql immutable set search_path = public as $$
declare
  v text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if length(v) > 300 then raise exception 'Wiadomość do klienta może mieć najwyżej 300 znaków.'; end if;
  return v;
end;
$$;

-- ===== 2. Reject / cancel / accept with the owner's choice for a single case
-- Last definition: 0059. New optional key: notify.
create or replace function admin_update_inquiry(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  q venue_inquiries;
  v_status text := coalesce(p->>'status', '');
  v_note text := nullif(btrim(coalesce(p->>'ownerNote', '')), '');
  v_client_note text := rental_client_note(p->>'clientNote');
  v_price numeric(10,2);
begin
  perform assert_owner();
  select * into q from venue_inquiries where id = p_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiego zapytania.'; end if;
  if v_status <> '' and v_status not in ('new', 'offer_sent', 'rejected') then raise exception 'Nieprawidłowy status.'; end if;
  if v_status <> '' and q.status = 'accepted' then raise exception 'Termin jest zablokowany — najpierw odwołaj wynajem.'; end if;
  if length(v_note) > 2000 then raise exception 'Notatka może mieć najwyżej 2000 znaków.'; end if;
  if p ? 'price' then
    begin
      v_price := nullif(btrim(coalesce(p->>'price', '')), '')::numeric(10,2);
    exception when others then
      raise exception 'Cena musi być liczbą.';
    end;
    if v_price < 0 then raise exception 'Cena nie może być ujemna.'; end if;
  else
    v_price := q.price;
  end if;
  update venue_inquiries set
    status = case when v_status = '' then status else v_status end,
    owner_note = case when p ? 'ownerNote' then v_note else owner_note end,
    price = v_price, updated_at = now()
  where id = p_id;
  -- tylko prawdziwa odmowa: ponowne kliknięcie „Odrzucone” ani prośba wycofana przez klienta nie wysyłają wiadomości
  if v_status = 'rejected' and q.status in ('new', 'offer_sent') then
    perform rental_notify_client(p_id, 'rejected', v_client_note, (p->>'notify')::boolean);
  end if;
end;
$$;

-- Last definition: 0059. New optional argument: p_notify.
drop function admin_cancel_rental(uuid, text);
create function admin_cancel_rental(p_id uuid, p_client_note text default null, p_notify boolean default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  q venue_inquiries;
  v_client_note text := rental_client_note(p_client_note);
begin
  perform assert_owner();
  select * into q from venue_inquiries where id = p_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiego zapytania.'; end if;
  if q.status <> 'accepted' or q.booking_id is null then raise exception 'To zapytanie nie ma zablokowanego terminu.'; end if;
  update bookings set status = 'cancelled', cancelled_at = now() where id = q.booking_id;
  update resource_reservations set active = false where booking_id = q.booking_id;
  update venue_inquiries set status = 'cancelled', updated_at = now() where id = p_id;
  perform rental_notify_client(p_id, 'cancelled', v_client_note, p_notify);
end;
$$;

-- What the booking of a rental looks like in the day plan (shared by accept and edit).
create or replace function rental_booking_sync(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update bookings b set booked_for_name = coalesce(q.company, q.contact_name),
    notes = concat_ws(' · ', case when q.company is not null then q.contact_name end, q.phone, q.email,
                      case when q.people is not null then q.people || ' os.' end,
                      case when q.kind = 'sauna' then (select string_agg(e->>'name', ' + ') from jsonb_array_elements(q.packages) e) end,
                      case when q.whisks > 0 then q.whisks || ' witek' end)
  from venue_inquiries q where q.id = p_id and b.id = q.booking_id;
$$;
-- Blocks the term of a rental; an event occupies the sauna also without guests (0055).
create or replace function rental_take_term(p_kind text, p_location uuid, p_during tstzrange, p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_tz text := coalesce((select timezone from locations where id = p_location), 'Europe/Warsaw');
  v_event sessions;
begin
  if p_kind = 'sauna' then
    perform resource_block((select zone_id from sauna_config()), p_during, p_booking);
  else
    perform venue_block(p_location, p_during, p_booking);
  end if;
  -- po blokadzie zasobów, żeby nie minąć się z nowym wydarzeniem
  select * into v_event from sessions e
    where e.kind = 'event' and not e.cancelled and tstzrange(e.starts_at, e.ends_at, '[)') && p_during order by e.starts_at limit 1;
  if found then
    raise exception 'W tym czasie jest wydarzenie „%” (%–%) — wybierz inny termin albo najpierw przenieś wydarzenie.', coalesce(v_event.title, 'wydarzenie'),
      to_char(v_event.starts_at at time zone v_tz, 'DD.MM HH24:MI'), to_char(v_event.ends_at at time zone v_tz, 'HH24:MI');
  end if;
end;
$$;

-- Last definition: 0055. New optional arguments: p_client_note, p_notify.
drop function admin_accept_inquiry(uuid, timestamptz, timestamptz, numeric);
create function admin_accept_inquiry(p_id uuid, p_start timestamptz, p_end timestamptz, p_price numeric default null,
                                     p_client_note text default null, p_notify boolean default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  q venue_inquiries;
  b_id uuid;
  v_during tstzrange;
  v_client_note text := rental_client_note(p_client_note);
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

  insert into bookings (location_id, client_id, source, status) values (q.location_id, null, 'admin', 'confirmed') returning id into b_id;
  insert into booking_items (booking_id, unit_price) values (b_id, coalesce(p_price, q.price, q.quote));
  perform rental_take_term(q.kind, q.location_id, v_during, b_id);
  update venue_inquiries set status = 'accepted', booking_id = b_id, wanted = v_during,
                             price = coalesce(p_price, price, case when kind = 'sauna' then quote end), updated_at = now()
    where id = p_id;
  perform rental_booking_sync(p_id);
  perform rental_notify_client(p_id, 'accepted', v_client_note, p_notify);
  return b_id;
end;
$$;

-- ===== 3. Change a confirmed rental. Keys (missing = no change): start, end, price, people, name, phone, packages (keys), whisks, clientNote, notify
create or replace function admin_edit_rental(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  q venue_inquiries;
  n venue_inquiries;
  v_start timestamptz;
  v_end timestamptz;
  v_client_note text := rental_client_note(p->>'clientNote');
  v_quote jsonb;
  k text;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('start', 'end', 'price', 'people', 'name', 'phone', 'packages', 'whisks', 'clientNote', 'notify') then raise exception 'Nieznane pole: %', k; end if;
  end loop;
  select * into q from venue_inquiries where id = p_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiego zapytania.'; end if;
  if q.status <> 'accepted' or q.booking_id is null then raise exception 'Zmieniać można tylko przyjęty wynajem.'; end if;
  n := q;

  if p ? 'name' then
    n.contact_name := btrim(coalesce(p->>'name', ''));
    if length(n.contact_name) not between 2 and 80 then raise exception 'Imię i nazwisko: od 2 do 80 znaków.'; end if;
  end if;
  if p ? 'phone' then
    n.phone := nullif(btrim(coalesce(p->>'phone', '')), '');
    if n.phone !~ '^\+?[0-9 ()-]{7,20}$' then raise exception 'Sprawdź numer telefonu.'; end if;
    if n.phone is null and n.email is null then raise exception 'Zostaw telefon albo e-mail, żeby mieć kontakt z klientem.'; end if;
  end if;
  if p ? 'people' then n.people := rental_int(p, 'people', 'Liczba osób', 1, 500, q.kind <> 'sauna'); end if;
  if p ? 'whisks' then n.whisks := nullif(rental_int(p, 'whisks', 'Witki', 0, 100), 0); end if;
  if p ? 'price' then
    begin
      n.price := nullif(btrim(coalesce(p->>'price', '')), '')::numeric(10,2);
    exception when others then
      raise exception 'Cena musi być liczbą.';
    end;
    if n.price < 0 then raise exception 'Cena nie może być ujemna.'; end if;
  end if;
  if p ? 'packages' then
    if q.kind <> 'sauna' then raise exception 'Pozycje cennika są tylko przy saunie na wyłączność.'; end if;
    if jsonb_typeof(p->'packages') <> 'array' then raise exception 'Wybierz, co jest wynajęte.'; end if;
    v_quote := rental_quote((select array_agg(x) from jsonb_array_elements_text(p->'packages') x), n.people, n.whisks);
    n.packages := v_quote->'items';
    n.quote := (v_quote->>'total')::numeric;
  end if;
  begin
    v_start := coalesce((p->>'start')::timestamptz, lower(q.wanted));
    v_end := coalesce((p->>'end')::timestamptz, upper(q.wanted));
  exception when others then
    raise exception 'Wybierz dzień i godzinę.';
  end;
  if v_end <= v_start then raise exception 'Koniec wynajmu musi być później niż początek.'; end if;
  n.wanted := tstzrange(v_start, v_end, '[)');

  if n.price is distinct from q.price and exists (select 1 from bookings where id = q.booking_id and settled_at is not null) then
    raise exception 'Ten wynajem jest już rozliczony — najpierw cofnij rozliczenie.';
  end if;
  if n.wanted <> q.wanted then
    if v_end - v_start > interval '3 days' then raise exception 'Wynajem może trwać najwyżej 3 dni.'; end if;
    -- trwający wynajem można przedłużyć albo skrócić, ale nie przenieść w przeszłość
    if v_end <= now() or (v_start <> lower(q.wanted) and v_start < now()) then raise exception 'Termin wynajmu musi być w przyszłości.'; end if;
    delete from resource_reservations where booking_id = q.booking_id;
    perform rental_take_term(q.kind, q.location_id, n.wanted, q.booking_id);
  end if;

  update venue_inquiries set contact_name = n.contact_name, phone = n.phone, people = n.people, whisks = n.whisks, price = n.price,
    packages = n.packages, quote = n.quote, wanted = n.wanted, updated_at = now() where id = p_id;
  update booking_items set unit_price = coalesce(n.price, n.quote) where booking_id = q.booking_id;
  perform rental_booking_sync(p_id);
  -- poprawka samego imienia lub telefonu to sprawa Panelu, klienta nie zawiadamiamy
  if (n.wanted, n.price, n.people, n.whisks, n.packages) is distinct from (q.wanted, q.price, q.people, q.whisks, q.packages) then
    perform rental_notify_client(p_id, 'changed', v_client_note, (p->>'notify')::boolean);
  end if;
end;
$$;

-- ===== Grants
revoke all on function rental_message_defaults(), rental_messages(), rental_client_note(text), rental_booking_sync(uuid),
  rental_notify_client(uuid, text, text, boolean), rental_take_term(text, uuid, tstzrange, uuid) from public, anon, authenticated;
revoke all on function admin_rental_messages(), admin_save_rental_messages(jsonb), admin_edit_rental(uuid, jsonb), admin_cancel_rental(uuid, text, boolean),
  admin_accept_inquiry(uuid, timestamptz, timestamptz, numeric, text, boolean) from public, anon;
grant execute on function admin_rental_messages(), admin_save_rental_messages(jsonb), admin_edit_rental(uuid, jsonb), admin_cancel_rental(uuid, text, boolean),
  admin_accept_inquiry(uuid, timestamptz, timestamptz, numeric, text, boolean) to authenticated;
