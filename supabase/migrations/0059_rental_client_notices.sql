-- Follow-up to feedback no. 24/25 (18.12.2026): the client heard only about an ACCEPTED private rental.
-- Now the client also gets a message when the owner rejects the request or cancels a confirmed rental,
-- with an optional note from the owner. A rental cancelled by the owner is marked for "My visits".
-- Older apps keep working: the new argument and the new JSON keys are optional.

-- Message to the client about a private sauna rental; only with an account and only before the rental ends.
create or replace function rental_notify_client(q venue_inquiries, p_title text, p_text text, p_note text, p_key text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_tz text := coalesce((select timezone from locations where id = q.location_id), 'Europe/Warsaw');
begin
  if q.kind <> 'sauna' or q.client_id is null or q.wanted is null or upper(q.wanted) <= push_clock() then return; end if;
  perform push_personal(q.client_id, 'info', p_title,
    'Sauna na wyłączność, ' || to_char(lower(q.wanted) at time zone v_tz, 'DD.MM.YYYY, HH24:MI') || '–' || to_char(upper(q.wanted) at time zone v_tz, 'HH24:MI')
      || ': ' || p_text || coalesce(' Wiadomość od Zapiecka: ' || p_note, ' Zadzwoń do nas, poszukamy innego terminu.'),
    '/konto', p_key || ':' || q.id || ':' || extract(epoch from clock_timestamp())::bigint);
end;
$$;
revoke all on function rental_notify_client(venue_inquiries, text, text, text, text) from public, anon, authenticated;

-- Last definition: 0009. New optional key: clientNote (used only when the request is being rejected).
create or replace function admin_update_inquiry(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  q venue_inquiries;
  v_status text := coalesce(p->>'status', '');
  v_note text := nullif(btrim(coalesce(p->>'ownerNote', '')), '');
  v_client_note text := nullif(btrim(coalesce(p->>'clientNote', '')), '');
  v_price numeric(10,2);
begin
  perform assert_owner();
  select * into q from venue_inquiries where id = p_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiego zapytania.'; end if;
  if v_status <> '' and v_status not in ('new', 'offer_sent', 'rejected') then raise exception 'Nieprawidłowy status.'; end if;
  if v_status <> '' and q.status = 'accepted' then raise exception 'Termin jest zablokowany — najpierw odwołaj wynajem.'; end if;
  if length(v_note) > 2000 then raise exception 'Notatka może mieć najwyżej 2000 znaków.'; end if;
  if length(v_client_note) > 300 then raise exception 'Wiadomość do klienta może mieć najwyżej 300 znaków.'; end if;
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
    perform rental_notify_client(q, 'Termin wynajmu niedostępny', 'nie możemy potwierdzić tego terminu.', v_client_note, 'rentno');
  end if;
end;
$$;

-- Last definition: 0009. The signature gets an optional note, so the old one has to go (no overload for the API).
drop function admin_cancel_rental(uuid);
create function admin_cancel_rental(p_id uuid, p_client_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  q venue_inquiries;
  v_client_note text := nullif(btrim(coalesce(p_client_note, '')), '');
begin
  perform assert_owner();
  select * into q from venue_inquiries where id = p_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiego zapytania.'; end if;
  if q.status <> 'accepted' or q.booking_id is null then raise exception 'To zapytanie nie ma zablokowanego terminu.'; end if;
  if length(v_client_note) > 300 then raise exception 'Wiadomość do klienta może mieć najwyżej 300 znaków.'; end if;
  update bookings set status = 'cancelled', cancelled_at = now() where id = q.booking_id;
  update resource_reservations set active = false where booking_id = q.booking_id;
  update venue_inquiries set status = 'cancelled', updated_at = now() where id = p_id;
  perform rental_notify_client(q, 'Wynajem sauny odwołany', 'musieliśmy odwołać ten wynajem.', v_client_note, 'rentoff');
end;
$$;
revoke all on function admin_cancel_rental(uuid, text) from public, anon;
grant execute on function admin_cancel_rental(uuid, text) to authenticated;

-- Last definition: 0028. New key: cancelledByOwner (the client can withdraw only before confirmation, so a booking means the owner cancelled).
create or replace function app_my_rentals() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'status', q.status, 'packages', q.packages, 'quote', q.quote, 'price', q.price,
           'start', lower(q.wanted), 'end', upper(q.wanted), 'people', q.people, 'whisks', q.whisks, 'createdAt', q.created_at,
           'cancelledByOwner', q.status = 'cancelled' and q.booking_id is not null)
         order by q.created_at desc), '[]'::jsonb)
  from venue_inquiries q
  where auth.uid() is not null and q.client_id = auth.uid() and q.kind = 'sauna' and q.created_at > now() - interval '180 days';
$$;

-- Last definition: 0028. New key: hasAccount (the owner sees whether the client will get a message or needs a phone call).
create or replace function admin_inquiries() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', q.id, 'status', q.status, 'kind', q.kind, 'name', q.contact_name, 'company', q.company, 'phone', q.phone, 'email', q.email,
      'people', q.people, 'when', q.wanted_text, 'message', q.message, 'ownerNote', q.owner_note, 'price', q.price,
      'packages', q.packages, 'quote', q.quote, 'whisks', q.whisks, 'hasAccount', q.client_id is not null,
      'start', lower(q.wanted), 'end', upper(q.wanted), 'bookingId', q.booking_id, 'createdAt', q.created_at
    ) order by (q.status = 'new') desc, q.created_at desc)
    from venue_inquiries q
    where q.location_id = current_location() and q.created_at > now() - interval '180 days'), '[]'::jsonb);
end;
$$;
