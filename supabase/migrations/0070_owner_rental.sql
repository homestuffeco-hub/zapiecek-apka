-- 0070_owner_rental.sql - client feedback (Paweł, note no. 37, 21.12.2026, Panel -> Sauna na wyłączność):
-- "Add a way to block the sauna for a client who called and booked it".
-- Until now a rental started only from a request a client sent in the app. Now the owner enters it from the phone,
-- like a massage client from the phone (0061): admin_add_rental creates an accepted sauna rental in one step,
-- the same way admin_accept_inquiry does (0060): a venue_inquiries row (kind 'sauna', status 'accepted', no client account,
-- source_key 'owner'), a confirmed booking with the price, the sauna zone blocked by rental_take_term (it refuses an event
-- or another rental at that time) and the day plan note from rental_booking_sync.
-- No message to the client: the client has no account, the owner calls them.
-- Afterwards it is an ordinary accepted rental: change (admin_edit_rental), cancel, day plan, Google calendar.
-- admin_inquiries gets one more key, byOwner, so the Panel can show "wpisane przez Zapiecek".

-- Keys: start, end (timestamptz), name, phone, people, packages (keys from the price list), whisks,
-- price (optional; missing or empty = the price list, rental_quote), note (owner's note). Returns the id of the rental (venue_inquiries).
create or replace function admin_add_rental(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_name text := btrim(coalesce(p->>'name', ''));
  v_note text := nullif(btrim(coalesce(p->>'note', '')), '');
  v_phone text;
  v_people int;
  v_whisks int;
  v_keys text[];
  v_quote jsonb;
  v_price numeric(10,2);
  v_start timestamptz;
  v_end timestamptz;
  v_during tstzrange;
  v_id uuid;
  b_id uuid;
  k text;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('start', 'end', 'name', 'phone', 'people', 'packages', 'whisks', 'price', 'note') then raise exception 'Nieznane pole: %', k; end if;
  end loop;
  if length(v_name) not between 2 and 80 then raise exception 'Imię i nazwisko: od 2 do 80 znaków.'; end if;
  -- klient bez konta: telefon to jedyny kontakt (sprawdzany jak przy kliencie z telefonu na masaż, 0061)
  if nullif(btrim(coalesce(p->>'phone', '')), '') is null then raise exception 'Wpisz telefon klienta — to jedyny kontakt z nim.'; end if;
  v_phone := visit_phone(p->>'phone');
  if length(v_note) > 2000 then raise exception 'Notatka może mieć najwyżej 2000 znaków.'; end if;
  begin
    v_start := (p->>'start')::timestamptz;
    v_end := (p->>'end')::timestamptz;
  exception when others then
    raise exception 'Wybierz dzień i godzinę.';
  end;
  if v_start is null or v_end is null then raise exception 'Wybierz dzień i godzinę.'; end if;
  -- jak admin_accept_inquiry (0060)
  if v_end <= v_start then raise exception 'Koniec wynajmu musi być później niż początek.'; end if;
  if v_end - v_start > interval '3 days' then raise exception 'Wynajem może trwać najwyżej 3 dni.'; end if;
  if v_start < now() then raise exception 'Termin wynajmu musi być w przyszłości.'; end if;
  v_people := rental_int(p, 'people', 'Liczba osób', 1, 100, false);
  v_whisks := coalesce(rental_int(p, 'whisks', 'Witki', 0, 100), 0);
  if jsonb_typeof(p->'packages') is distinct from 'array' then raise exception 'Wybierz, co jest wynajęte.'; end if;
  select array_agg(x) into v_keys from jsonb_array_elements_text(p->'packages') x;
  v_quote := rental_quote(v_keys, v_people, v_whisks);
  if nullif(btrim(coalesce(p->>'price', '')), '') is not null then
    begin
      v_price := btrim(p->>'price')::numeric(10,2);
    exception when others then
      raise exception 'Cena musi być liczbą.';
    end;
    if v_price < 0 then raise exception 'Cena nie może być ujemna.'; end if;
  end if;
  v_price := coalesce(v_price, (v_quote->>'total')::numeric);
  v_during := tstzrange(v_start, v_end, '[)');

  insert into bookings (location_id, client_id, source, status) values (current_location(), null, 'admin', 'confirmed') returning id into b_id;
  insert into booking_items (booking_id, unit_price) values (b_id, v_price);
  perform rental_take_term('sauna', current_location(), v_during, b_id);
  insert into venue_inquiries (location_id, client_id, kind, status, contact_name, phone, people, whisks, wanted,
                               owner_note, packages, quote, price, booking_id, source_key)
    values (current_location(), null, 'sauna', 'accepted', v_name, v_phone, v_people, nullif((v_quote->>'whisks')::int, 0), v_during,
            v_note, v_quote->'items', (v_quote->>'total')::numeric, v_price, b_id, 'owner')
    returning id into v_id;
  perform rental_booking_sync(v_id);
  return v_id;
end;
$$;
revoke all on function admin_add_rental(jsonb) from public, anon;
grant execute on function admin_add_rental(jsonb) to authenticated;

-- Last definition: 0068. Only change: byOwner (the owner entered this rental, no request from a client).
create or replace function admin_inquiries() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', q.id, 'status', q.status, 'kind', q.kind, 'name', q.contact_name, 'company', q.company, 'phone', q.phone, 'email', q.email,
      'people', q.people, 'when', q.wanted_text, 'message', q.message, 'ownerNote', q.owner_note, 'price', q.price,
      'packages', q.packages, 'quote', q.quote, 'whisks', q.whisks, 'hasAccount', q.client_id is not null,
      'byOwner', coalesce(q.source_key = 'owner', false),
      'start', lower(q.wanted), 'end', upper(q.wanted), 'bookingId', q.booking_id, 'createdAt', q.created_at
    ) order by (q.status = 'new') desc, q.created_at desc)
    from venue_inquiries q
    where q.location_id = current_location() and q.created_at > now() - interval '180 days' and q.hidden_at is null), '[]'::jsonb);
end;
$$;
revoke all on function admin_inquiries() from public, anon;
grant execute on function admin_inquiries() to authenticated;
