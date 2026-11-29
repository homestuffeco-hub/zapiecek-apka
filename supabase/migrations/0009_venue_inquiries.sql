-- 0009: zapytania o wynajem całego obiektu (firma, urodziny, grupa).
-- Klient wysyła formularz (także bez logowania) → właściciel widzi je w panelu, odpowiada, a po zgodzie
-- „przyjmuje” termin: baza blokuje cały obiekt (gabinety, strefę saun) — wieczór w saunie staje się prywatny,
-- masaży w tym czasie nie da się zarezerwować. Odwołanie wynajmu zwalnia wszystko z powrotem.

alter table venue_inquiries
  add column client_id uuid references profiles(id) on delete set null,
  add column wanted_text text,
  add column owner_note text,
  add column price numeric(10,2) check (price is null or price >= 0),
  add column updated_at timestamptz not null default now(),
  add constraint venue_inquiries_status check (status in ('new', 'offer_sent', 'accepted', 'rejected', 'cancelled'));
create index venue_inquiries_new on venue_inquiries (location_id, status, created_at desc);

-- Wpisy tylko przez funkcję z walidacją (bez bezpośredniego zapisu do tabeli z internetu).
drop policy if exists inquiry_insert on venue_inquiries;

-- Wspólna blokada całego obiektu (bez sprawdzania uprawnień — wołają ją funkcje, które same je sprawdzają).
create or replace function venue_block(p_location uuid, p_during tstzrange, p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_root uuid := (select id from resources where location_id = p_location and kind = 'venue' and parent_id is null and active
                  order by id limit 1);
begin
  if v_root is null then raise exception 'Brak zasobu „cały obiekt”.'; end if;
  if exists (
    select 1 from sessions s
    where s.resource_id in (select rid from resource_tree(v_root) as rid)
      and not s.cancelled and tstzrange(s.starts_at, s.ends_at, '[)') && p_during and session_taken(s.id) > 0) then
    raise exception 'W tym czasie są już goście w saunie albo na wydarzeniu — najpierw przenieś ich rezerwacje.';
  end if;
  insert into resource_reservations (booking_id, resource_id, during)
    select p_booking, rid, p_during from resource_tree(v_root) as rid;
exception when exclusion_violation then
  raise exception 'W tym czasie są już rezerwacje masaży albo inny wynajem — najpierw je przenieś.';
end;
$$;

-- =========================================================
-- KLIENT: formularz
-- =========================================================
-- {name, company, phone, email, people, when, message}
create or replace function submit_venue_inquiry(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_name text := btrim(coalesce(p->>'name', ''));
  v_company text := nullif(btrim(coalesce(p->>'company', '')), '');
  v_phone text := nullif(btrim(coalesce(p->>'phone', '')), '');
  v_email text := nullif(lower(btrim(coalesce(p->>'email', ''))), '');
  v_when text := nullif(btrim(coalesce(p->>'when', '')), '');
  v_msg text := nullif(btrim(coalesce(p->>'message', '')), '');
  v_people int;
  v_id uuid;
begin
  if length(v_name) < 2 then raise exception 'Wpisz imię i nazwisko.'; end if;
  if length(v_name) > 80 or length(v_company) > 120 or length(v_when) > 200 then raise exception 'Za długi tekst — skróć, proszę.'; end if;
  if length(v_msg) > 2000 then raise exception 'Wiadomość może mieć najwyżej 2000 znaków.'; end if;
  if v_phone is null and v_email is null then raise exception 'Podaj telefon albo e-mail — inaczej nie odpowiemy.'; end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9 ()-]{7,20}$' then raise exception 'Sprawdź numer telefonu.'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Sprawdź adres e-mail.'; end if;
  begin
    v_people := nullif(btrim(coalesce(p->>'people', '')), '')::int;
  exception when others then
    raise exception 'Liczbę osób wpisz cyframi, np. 20.';
  end;
  if v_people is not null and (v_people < 1 or v_people > 1000) then raise exception 'Liczba osób: od 1 do 1000.'; end if;
  -- ochrona przed zalewem formularza
  if (select count(*) from venue_inquiries where created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Za dużo zapytań w krótkim czasie. Zadzwoń do nas albo spróbuj za godzinę.';
  end if;
  insert into venue_inquiries (location_id, client_id, contact_name, company, phone, email, people, wanted_text, message)
    values (current_location(), auth.uid(), v_name, v_company, v_phone, v_email, v_people, v_when, v_msg)
    returning id into v_id;
  return v_id;
end;
$$;

-- =========================================================
-- WŁAŚCICIEL
-- =========================================================
-- Zapytania z ostatnich 180 dni: najpierw nowe, potem najświeższe.
create or replace function admin_inquiries() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', q.id, 'status', q.status, 'name', q.contact_name, 'company', q.company, 'phone', q.phone, 'email', q.email,
      'people', q.people, 'when', q.wanted_text, 'message', q.message, 'ownerNote', q.owner_note, 'price', q.price,
      'start', lower(q.wanted), 'end', upper(q.wanted), 'bookingId', q.booking_id, 'createdAt', q.created_at
    ) order by (q.status = 'new') desc, q.created_at desc)
    from venue_inquiries q
    where q.location_id = current_location() and q.created_at > now() - interval '180 days'), '[]'::jsonb);
end;
$$;

-- Status (new | offer_sent | rejected), notatka i cena oferty. „Przyjęte” i „odwołane” mają osobne funkcje (blokują/zwalniają termin).
create or replace function admin_update_inquiry(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  q venue_inquiries;
  v_status text := coalesce(p->>'status', '');
  v_note text := nullif(btrim(coalesce(p->>'ownerNote', '')), '');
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
end;
$$;

-- Przyjęcie: rezerwacja + blokada całego obiektu w podanym czasie.
create or replace function admin_accept_inquiry(p_id uuid, p_start timestamptz, p_end timestamptz, p_price numeric default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  q venue_inquiries;
  b_id uuid;
  v_during tstzrange;
begin
  perform assert_owner();
  select * into q from venue_inquiries where id = p_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiego zapytania.'; end if;
  if q.status = 'accepted' then raise exception 'To zapytanie jest już przyjęte.'; end if;
  if p_start is null or p_end is null or p_end <= p_start then raise exception 'Koniec wynajmu musi być później niż początek.'; end if;
  if p_end - p_start > interval '3 days' then raise exception 'Wynajem może trwać najwyżej 3 dni.'; end if;
  if p_start < now() then raise exception 'Termin wynajmu musi być w przyszłości.'; end if;
  if p_price is not null and p_price < 0 then raise exception 'Cena nie może być ujemna.'; end if;
  v_during := tstzrange(p_start, p_end, '[)');

  -- rezerwacja bez konta klienta: wynajmem zajmuje się właściciel (telefon / e-mail)
  insert into bookings (location_id, client_id, booked_for_name, notes, source, status)
    values (q.location_id, null, coalesce(q.company, q.contact_name),
            concat_ws(' · ', case when q.company is not null then q.contact_name end, q.phone, q.email,
                      case when q.people is not null then q.people || ' os.' end),
            'admin', 'confirmed')
    returning id into b_id;
  insert into booking_items (booking_id, unit_price) values (b_id, coalesce(p_price, q.price));
  perform venue_block(q.location_id, v_during, b_id);
  update venue_inquiries set status = 'accepted', booking_id = b_id, wanted = v_during,
                             price = coalesce(p_price, price), updated_at = now()
    where id = p_id;
  return b_id;
end;
$$;

-- Odwołanie przyjętego wynajmu: termin wraca do puli (sauna i gabinety znowu dostępne).
create or replace function admin_cancel_rental(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  q venue_inquiries;
begin
  perform assert_owner();
  select * into q from venue_inquiries where id = p_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiego zapytania.'; end if;
  if q.status <> 'accepted' or q.booking_id is null then raise exception 'To zapytanie nie ma zablokowanego terminu.'; end if;
  update bookings set status = 'cancelled', cancelled_at = now() where id = q.booking_id;
  update resource_reservations set active = false where booking_id = q.booking_id;
  update venue_inquiries set status = 'cancelled', updated_at = now() where id = p_id;
end;
$$;

-- =========================================================
-- UPRAWNIENIA
-- =========================================================
revoke execute on function venue_block(uuid, tstzrange, uuid) from public, anon, authenticated;
revoke execute on function submit_venue_inquiry(jsonb) from public, anon, authenticated;
grant execute on function submit_venue_inquiry(jsonb) to anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['admin_inquiries()', 'admin_update_inquiry(uuid, jsonb)',
    'admin_accept_inquiry(uuid, timestamptz, timestamptz, numeric)', 'admin_cancel_rental(uuid)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
