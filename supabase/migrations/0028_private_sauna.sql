-- 0028: SAUNA NA WYŁĄCZNOŚĆ (feedback klienta 08.12.2026, kartka 3 — cennik).
--   * Cennik pakietów edytuje właściciel (locations.settings->'rental'): duża sauna sucha, mała sauna mokra, jacuzzi
--     — cena bazowa, godziny, ile osób w cenie, dopłata za osobę, co która osoba gratis, limit osób, witki, „komplet”.
--   * Kalkulator ceny liczy baza (rental_quote) — ten sam wynik w aplikacji i w zapisanej prośbie.
--   * Klient wysyła prośbę o termin (także bez logowania) → właściciel dostaje powiadomienie → „Zablokuj termin”
--     blokuje TYLKO strefę saun (gabinety masażu zostają wolne); klient dostaje „Termin potwierdzony”.
--   * Klient widzi swoje prośby i ich status; może wycofać prośbę przed potwierdzeniem.
--   * Plan dnia pokazuje wynajmy z zapytań (cały obiekt i sauna na wyłączność).

-- =====================================================================
alter table venue_inquiries
  add column if not exists kind text not null default 'venue',
  add column if not exists packages jsonb,
  add column if not exists quote numeric(10,2),
  add column if not exists whisks int;
alter table venue_inquiries drop constraint if exists venue_inquiries_kind_chk;
alter table venue_inquiries add constraint venue_inquiries_kind_chk check (kind in ('venue', 'sauna'));
alter table venue_inquiries drop constraint if exists venue_inquiries_whisks_chk;
alter table venue_inquiries add constraint venue_inquiries_whisks_chk check (whisks is null or whisks between 0 and 100);
create index if not exists venue_inquiries_client on venue_inquiries (client_id, created_at desc);

-- Domyślny cennik = kartka właściciela (08.12.2026). Godziny jacuzzi i godziny wynajmu [DO POTWIERDZENIA].
create or replace function rental_defaults() returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object(
    'enabled', true,
    'intro', 'Sauna tylko dla Twojej grupy — urodziny, wieczór panieński, spotkanie z przyjaciółmi. Wybierz, co chcesz wynająć, policz cenę i wyślij prośbę o termin. Potwierdzimy go telefonicznie albo w aplikacji.',
    'openFrom', '10:00', 'openTo', '23:00', 'minHoursAhead', 24, 'maxDaysAhead', 180,
    'packages', jsonb_build_array(
      jsonb_build_object('key', 'dry', 'name', 'Duża sauna sucha', 'visible', true,
        'description', 'Rozpalona specjalnie dla Was. Witki zawsze gratis.',
        'price', 240, 'hours', 3, 'includedPeople', 4, 'extraPerson', 60, 'freeEvery', 11, 'maxPeople', 15,
        'whisks', 'free', 'whiskSetPrice', 0, 'whiskSetCount', 2, 'whiskExtra', 0, 'fullPeople', null, 'fullHours', null),
      jsonb_build_object('key', 'wet', 'name', 'Mała sauna mokra', 'visible', true,
        'description', 'Parowa sauna do 6 osób. W komplecie (6 osób) macie 4 godziny i witki bez limitu gratis.',
        'price', 250, 'hours', 3, 'includedPeople', 6, 'extraPerson', 0, 'freeEvery', null, 'maxPeople', 6,
        'whisks', 'paid', 'whiskSetPrice', 50, 'whiskSetCount', 2, 'whiskExtra', 10, 'fullPeople', 6, 'fullHours', 4),
      jsonb_build_object('key', 'jacuzzi', 'name', 'Jacuzzi', 'visible', true,
        'description', 'Gorąca kąpiel pod gołym niebem — jedna cena bez względu na liczbę osób.',
        'price', 300, 'hours', 3, 'includedPeople', null, 'extraPerson', 0, 'freeEvery', null, 'maxPeople', null,
        'whisks', 'none', 'whiskSetPrice', 0, 'whiskSetCount', 2, 'whiskExtra', 0, 'fullPeople', null, 'fullHours', null)));
$$;

create or replace function rental_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select rental_defaults() || coalesce((select settings->'rental' from locations where id = current_location()), '{}'::jsonb);
$$;

-- Liczba całkowita z JSON (null, gdy brak) albo błąd z nazwą pola.
create or replace function rental_int(p jsonb, k text, p_label text, p_min int, p_max int, p_null boolean default true) returns int
language plpgsql immutable set search_path = public as $$
declare v int;
begin
  if p->k is null or jsonb_typeof(p->k) = 'null' or btrim(p->>k) = '' then
    if p_null then return null; end if;
    raise exception '%: wpisz liczbę.', p_label;
  end if;
  begin
    v := (p->>k)::numeric::int;
  exception when others then
    raise exception '%: wpisz liczbę.', p_label;
  end;
  if v < p_min or v > p_max then raise exception '%: od % do %.', p_label, p_min, p_max; end if;
  return v;
end;
$$;

-- =====================================================================
-- KALKULATOR: wybrane pakiety, liczba osób, witki → pozycje, cena, czas.
-- Dopłata za osobę ponad „w cenie”; co N-ta osoba gratis (11. osoba gratis); „komplet” (np. 6 osób w mokrej)
-- = dłuższy czas i witki gratis; witki płatne: zestaw (2 szt. za 50 zł) + każda kolejna.
create or replace function rental_quote(p_keys text[], p_people int, p_whisks int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb := rental_settings();
  k text;
  pk jsonb;
  v_items jsonb := '[]'::jsonb;
  v_total numeric := 0;
  v_hours int := 0;
  v_inc int; v_extra int; v_free int; v_n int; v_full boolean; v_h int;
  v_base numeric; v_ext numeric; v_wh numeric; v_price numeric;
  v_whisks int := greatest(coalesce(p_whisks, 0), 0);
  v_whisk_used boolean := false;
begin
  if p_keys is null or cardinality(p_keys) = 0 then raise exception 'Wybierz, co chcesz wynająć.'; end if;
  if p_people is null or p_people < 1 then raise exception 'Podaj liczbę osób.'; end if;
  if p_people > 100 then raise exception 'Tak dużą grupę ustalimy telefonicznie — napisz w zapytaniu o cały obiekt.'; end if;
  if v_whisks > 100 then raise exception 'Witek: najwyżej 100.'; end if;
  if (select count(distinct x) from unnest(p_keys) x) <> cardinality(p_keys) then raise exception 'Każdą rzecz wybierz raz.'; end if;
  foreach k in array p_keys loop
    select e into pk from jsonb_array_elements(s->'packages') e where e->>'key' = k and coalesce((e->>'visible')::boolean, true);
    if pk is null then raise exception 'Tej oferty już nie ma — odśwież ekran.'; end if;
    v_n := nullif(pk->>'maxPeople', '')::int;
    if v_n is not null and p_people > v_n then
      raise exception '% — najwyżej % %.', pk->>'name', v_n, pl_plural(v_n, 'osoba', 'osoby', 'osób');
    end if;
    v_inc := nullif(pk->>'includedPeople', '')::int;
    v_extra := case when v_inc is null then 0 else greatest(p_people - v_inc, 0) end;
    v_free := case when v_inc is not null and nullif(pk->>'freeEvery', '')::int > 0
                   then least(v_extra, p_people / (pk->>'freeEvery')::int) else 0 end;
    v_full := nullif(pk->>'fullPeople', '')::int is not null and p_people >= (pk->>'fullPeople')::int;
    v_h := case when v_full and nullif(pk->>'fullHours', '') is not null then (pk->>'fullHours')::int else (pk->>'hours')::int end;
    v_base := (pk->>'price')::numeric;
    v_ext := (v_extra - v_free) * coalesce(nullif(pk->>'extraPerson', '')::numeric, 0);
    v_wh := 0;
    if pk->>'whisks' = 'paid' and not v_full and v_whisks > 0 and not v_whisk_used then
      v_wh := coalesce(nullif(pk->>'whiskSetPrice', '')::numeric, 0)
            + greatest(v_whisks - coalesce(nullif(pk->>'whiskSetCount', '')::int, 2), 0) * coalesce(nullif(pk->>'whiskExtra', '')::numeric, 0);
      v_whisk_used := true;
    end if;
    v_price := v_base + v_ext + v_wh;
    v_items := v_items || jsonb_build_object('key', k, 'name', pk->>'name', 'base', v_base, 'hours', v_h,
      'extraPeople', v_extra - v_free, 'freePeople', v_free, 'extraPrice', v_ext, 'whiskPrice', v_wh,
      'whisksFree', pk->>'whisks' = 'free' or (pk->>'whisks' = 'paid' and v_full), 'full', v_full, 'price', v_price);
    v_total := v_total + v_price;
    v_hours := greatest(v_hours, v_h);
  end loop;
  return jsonb_build_object('items', v_items, 'total', v_total, 'hours', v_hours, 'people', p_people,
                            'whisks', case when v_whisk_used then v_whisks else 0 end);
end;
$$;

-- =====================================================================
-- KLIENT
-- Cennik + zajęte terminy strefy saun (bez danych innych klientów).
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
    'busy', coalesce((select jsonb_agg(jsonb_build_object('start', lower(rr.during), 'end', upper(rr.during)) order by lower(rr.during))
                      from resource_reservations rr
                      where rr.resource_id = v_zone and rr.active
                        and rr.during && tstzrange(now(), now() + make_interval(days => (s->>'maxDaysAhead')::int + 1), '[)')), '[]'::jsonb));
end;
$$;

-- Prośba o termin: {packages:[keys], people, whisks, date:'YYYY-MM-DD', time:'HH:MM', name, phone, email, message}
create or replace function submit_private_sauna(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := rental_settings();
  v_name text := btrim(coalesce(p->>'name', ''));
  v_phone text := nullif(btrim(coalesce(p->>'phone', '')), '');
  v_email text := nullif(lower(btrim(coalesce(p->>'email', ''))), '');
  v_msg text := nullif(btrim(coalesce(p->>'message', '')), '');
  v_source text := request_source_key();
  v_keys text[];
  v_people int := rental_int(p, 'people', 'Liczba osób', 1, 100, false);
  v_whisks int := coalesce(rental_int(p, 'whisks', 'Witki', 0, 100), 0);
  v_date date;
  v_time time;
  v_tz text := coalesce((select tz from sauna_config()), 'Europe/Warsaw');
  v_zone uuid := (select zone_id from sauna_config());
  q jsonb;
  v_start timestamptz;
  v_end timestamptz;
  v_id uuid;
begin
  if not coalesce((s->>'enabled')::boolean, true) then raise exception 'Wynajem sauny na wyłączność jest teraz wyłączony — zadzwoń do nas.'; end if;
  if length(v_name) < 2 then raise exception 'Wpisz imię i nazwisko.'; end if;
  if length(v_name) > 80 then raise exception 'Za długie imię — skróć, proszę.'; end if;
  if length(v_msg) > 1000 then raise exception 'Wiadomość może mieć najwyżej 1000 znaków.'; end if;
  if v_phone is null then raise exception 'Podaj numer telefonu — potwierdzimy termin.'; end if;
  if v_phone !~ '^\+?[0-9 ()-]{7,20}$' then raise exception 'Sprawdź numer telefonu.'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Sprawdź adres e-mail.'; end if;
  if jsonb_typeof(p->'packages') <> 'array' then raise exception 'Wybierz, co chcesz wynająć.'; end if;
  select array_agg(x) into v_keys from jsonb_array_elements_text(p->'packages') x;
  begin
    v_date := (p->>'date')::date;
    v_time := (p->>'time')::time;
  exception when others then
    raise exception 'Wybierz dzień i godzinę.';
  end;
  if v_date is null or v_time is null then raise exception 'Wybierz dzień i godzinę.'; end if;
  q := rental_quote(v_keys, v_people, v_whisks);
  v_start := (v_date + v_time) at time zone v_tz;
  v_end := v_start + make_interval(hours => (q->>'hours')::int);
  if v_time < (s->>'openFrom')::time or (v_date + v_time + make_interval(hours => (q->>'hours')::int)) > (v_date + (s->>'openTo')::time) then
    raise exception 'Wynajem jest możliwy w godzinach %–% — przy % h zacznij najpóźniej o %.', s->>'openFrom', s->>'openTo', q->>'hours',
      to_char((s->>'openTo')::time - make_interval(hours => (q->>'hours')::int), 'HH24:MI');
  end if;
  if v_start < push_clock() + make_interval(hours => (s->>'minHoursAhead')::int) then
    raise exception 'Prośbę o termin wyślij najpóźniej % h wcześniej — na dziś zadzwoń do nas.', s->>'minHoursAhead';
  end if;
  if v_start > push_clock() + make_interval(days => (s->>'maxDaysAhead')::int) then
    raise exception 'Przyjmujemy prośby najwyżej % dni do przodu.', s->>'maxDaysAhead';
  end if;
  if zone_rented(v_zone, v_start, v_end) then raise exception 'Ten termin jest już zajęty — wybierz inny dzień albo godzinę.'; end if;
  -- ochrona przed zalewem (jak formularz zapytań, 0019)
  if v_source is not null and (select count(*) from venue_inquiries
                               where source_key = v_source and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Za dużo próśb w krótkim czasie. Zadzwoń do nas albo spróbuj za godzinę.';
  end if;
  if (select count(*) from venue_inquiries where created_at > now() - interval '1 hour') >= 120 then
    raise exception 'Za dużo próśb w krótkim czasie. Zadzwoń do nas albo spróbuj za godzinę.';
  end if;
  insert into venue_inquiries (location_id, client_id, kind, contact_name, phone, email, people, whisks, wanted, wanted_text,
                               message, packages, quote, source_key)
    values (current_location(), auth.uid(), 'sauna', v_name, v_phone, v_email, v_people, nullif((q->>'whisks')::int, 0),
            tstzrange(v_start, v_end, '[)'),
            to_char(v_date, 'DD.MM.YYYY') || ', ' || to_char(v_time, 'HH24:MI') || '–' || to_char(v_time + make_interval(hours => (q->>'hours')::int), 'HH24:MI'),
            v_msg, q->'items', (q->>'total')::numeric, v_source)
    returning id into v_id;
  perform notify_owners('Sauna na wyłączność — nowa prośba 🔥',
    v_name || ' · ' || to_char(v_date, 'DD.MM') || ' ' || to_char(v_time, 'HH24:MI') || ' · ' || v_people || ' os. · '
      || (select string_agg(e->>'name', ' + ') from jsonb_array_elements(q->'items') e) || ' · ' || (q->>'total')::numeric || ' zł',
    '/admin/zapytania', 'rent:' || v_id);
  return jsonb_build_object('id', v_id, 'total', (q->>'total')::numeric, 'start', v_start, 'end', v_end);
end;
$$;

-- Moje prośby o saunę na wyłączność (ostatnie pół roku).
create or replace function app_my_rentals() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'status', q.status, 'packages', q.packages, 'quote', q.quote, 'price', q.price,
           'start', lower(q.wanted), 'end', upper(q.wanted), 'people', q.people, 'whisks', q.whisks, 'createdAt', q.created_at)
         order by q.created_at desc), '[]'::jsonb)
  from venue_inquiries q
  where auth.uid() is not null and q.client_id = auth.uid() and q.kind = 'sauna' and q.created_at > now() - interval '180 days';
$$;

create or replace function cancel_my_rental_request(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare q venue_inquiries;
begin
  if auth.uid() is null then raise exception 'Zaloguj się.'; end if;
  select * into q from venue_inquiries where id = p_id and client_id = auth.uid() for update;
  if not found then raise exception 'Nie ma takiej prośby.'; end if;
  if q.status = 'accepted' then raise exception 'Termin jest już potwierdzony — żeby go odwołać, zadzwoń do nas.'; end if;
  if q.status not in ('new', 'offer_sent') then raise exception 'Tej prośby nie można już wycofać.'; end if;
  update venue_inquiries set status = 'cancelled', updated_at = now() where id = p_id;
  perform notify_owners('Prośba wycofana', q.contact_name || ' wycofał(a) prośbę o saunę na wyłączność (' || coalesce(q.wanted_text, '') || ').',
    '/admin/zapytania', 'rentx:' || q.id);
end;
$$;

-- =====================================================================
-- WŁAŚCICIEL: cennik
create or replace function admin_rental_settings() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return rental_settings();
end;
$$;

-- Zapis całego cennika (lista pakietów + ustawienia ogólne). Sprawdza każde pole.
create or replace function admin_save_rental_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cur jsonb := rental_settings();
  e jsonb;
  v_pk jsonb := '[]'::jsonb;
  v_keys text[] := '{}';
  v_key text; v_name text; v_desc text; v_mode text;
  v_price int; v_hours int; v_full int; v_fullh int;
  v_from time; v_to time;
  v_intro text := btrim(coalesce(p->>'intro', cur->>'intro'));
  v jsonb;
begin
  perform assert_owner();
  if length(v_intro) > 600 then raise exception 'Opis może mieć najwyżej 600 znaków.'; end if;
  begin
    v_from := coalesce(p->>'openFrom', cur->>'openFrom')::time;
    v_to := coalesce(p->>'openTo', cur->>'openTo')::time;
  exception when others then
    raise exception 'Godziny wynajmu wpisz jak 10:00.';
  end;
  if v_to <= v_from then raise exception 'Koniec godzin wynajmu musi być później niż początek.'; end if;
  if p ? 'packages' then
    if jsonb_typeof(p->'packages') <> 'array' or jsonb_array_length(p->'packages') > 10 then raise exception 'Najwyżej 10 pozycji w cenniku.'; end if;
    for e in select x from jsonb_array_elements(p->'packages') x loop
      v_key := coalesce(nullif(btrim(e->>'key'), ''), 'p' || (cardinality(v_keys) + 1));
      if v_key !~ '^[a-z0-9-]{1,20}$' then raise exception 'Nieprawidłowy klucz pozycji.'; end if;
      if v_key = any(v_keys) then raise exception 'Dwie pozycje mają ten sam klucz.'; end if;
      v_keys := v_keys || v_key;
      v_name := btrim(coalesce(e->>'name', ''));
      if length(v_name) < 2 or length(v_name) > 60 then raise exception 'Nazwa pozycji: od 2 do 60 znaków.'; end if;
      v_desc := btrim(coalesce(e->>'description', ''));
      if length(v_desc) > 300 then raise exception '%: opis może mieć najwyżej 300 znaków.', v_name; end if;
      v_mode := coalesce(e->>'whisks', 'none');
      if v_mode not in ('none', 'free', 'paid') then raise exception '%: witki — brak, gratis albo płatne.', v_name; end if;
      v_price := rental_int(e, 'price', v_name || ' — cena', 0, 20000, false);
      v_hours := rental_int(e, 'hours', v_name || ' — godziny', 1, 12, false);
      v_full := rental_int(e, 'fullPeople', v_name || ' — komplet osób', 1, 100);
      v_fullh := rental_int(e, 'fullHours', v_name || ' — godziny w komplecie', 1, 12);
      v_pk := v_pk || jsonb_build_object('key', v_key, 'name', v_name, 'description', v_desc,
        'visible', coalesce((e->>'visible')::boolean, true), 'price', v_price, 'hours', v_hours,
        'includedPeople', rental_int(e, 'includedPeople', v_name || ' — osób w cenie', 1, 100),
        'extraPerson', coalesce(rental_int(e, 'extraPerson', v_name || ' — dopłata za osobę', 0, 2000), 0),
        'freeEvery', rental_int(e, 'freeEvery', v_name || ' — co która osoba gratis', 2, 100),
        'maxPeople', rental_int(e, 'maxPeople', v_name || ' — najwięcej osób', 1, 100),
        'whisks', v_mode,
        'whiskSetPrice', coalesce(rental_int(e, 'whiskSetPrice', v_name || ' — cena zestawu witek', 0, 1000), 0),
        'whiskSetCount', coalesce(rental_int(e, 'whiskSetCount', v_name || ' — witek w zestawie', 1, 20), 2),
        'whiskExtra', coalesce(rental_int(e, 'whiskExtra', v_name || ' — każda kolejna witka', 0, 200), 0),
        'fullPeople', v_full, 'fullHours', case when v_full is null then null else v_fullh end);
    end loop;
  else
    v_pk := cur->'packages';
  end if;
  v := jsonb_build_object(
    'enabled', coalesce((p->>'enabled')::boolean, (cur->>'enabled')::boolean, true),
    'intro', v_intro, 'openFrom', to_char(v_from, 'HH24:MI'), 'openTo', to_char(v_to, 'HH24:MI'),
    'minHoursAhead', coalesce(rental_int(p, 'minHoursAhead', 'Najpóźniej przed terminem (h)', 0, 168), (cur->>'minHoursAhead')::int),
    'maxDaysAhead', coalesce(rental_int(p, 'maxDaysAhead', 'Najdalej do przodu (dni)', 7, 365), (cur->>'maxDaysAhead')::int),
    'packages', v_pk);
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{rental}', v) where id = current_location();
  return v;
end;
$$;

-- =====================================================================
-- WŁAŚCICIEL: zapytania (cały obiekt + sauna na wyłączność)
create or replace function admin_inquiries() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', q.id, 'status', q.status, 'kind', q.kind, 'name', q.contact_name, 'company', q.company, 'phone', q.phone, 'email', q.email,
      'people', q.people, 'when', q.wanted_text, 'message', q.message, 'ownerNote', q.owner_note, 'price', q.price,
      'packages', q.packages, 'quote', q.quote, 'whisks', q.whisks,
      'start', lower(q.wanted), 'end', upper(q.wanted), 'bookingId', q.booking_id, 'createdAt', q.created_at
    ) order by (q.status = 'new') desc, q.created_at desc)
    from venue_inquiries q
    where q.location_id = current_location() and q.created_at > now() - interval '180 days'), '[]'::jsonb);
end;
$$;

-- Blokada drzewa zasobów od wskazanego (strefa saun) — jak venue_block, ale bez gabinetów.
create or replace function resource_block(p_root uuid, p_during tstzrange, p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_root is null then raise exception 'Brak strefy saun w ustawieniach obiektu.'; end if;
  perform 1 from resources where id in (select rid from resource_tree(p_root) as rid) order by id for update;
  if exists (
    select 1 from sessions s
    where s.resource_id in (select rid from resource_tree(p_root) as rid)
      and not s.cancelled and tstzrange(s.starts_at, s.ends_at, '[)') && p_during and session_taken(s.id) > 0) then
    raise exception 'W tym czasie są już goście w saunie albo na wydarzeniu — najpierw przenieś ich rezerwacje.';
  end if;
  insert into resource_reservations (booking_id, resource_id, during)
    select p_booking, rid, p_during from resource_tree(p_root) as rid;
exception when exclusion_violation then
  raise exception 'W tym czasie strefa saun jest już wynajęta — najpierw odwołaj tamten wynajem.';
end;
$$;

-- Przyjęcie: rezerwacja + blokada (cały obiekt albo — przy saunie na wyłączność — tylko strefa saun).
create or replace function admin_accept_inquiry(p_id uuid, p_start timestamptz, p_end timestamptz, p_price numeric default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  q venue_inquiries;
  b_id uuid;
  v_during tstzrange;
  v_tz text := coalesce((select timezone from locations where id = current_location()), 'Europe/Warsaw');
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
create or replace function app_day_agenda(p_date date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_owner boolean := is_owner();
  v_me uuid := my_provider_id();
  v_tz text := coalesce((select timezone from locations where id = current_location()), 'Europe/Warsaw');
  v_day tstzrange;
begin
  if not v_owner and v_me is null then
    raise exception 'Plan dnia widzą tylko właściciel i masażyści.' using errcode = '42501';
  end if;
  if p_date is null then raise exception 'Wybierz dzień.'; end if;
  v_day := tstzrange(p_date::timestamp at time zone v_tz, (p_date + 1)::timestamp at time zone v_tz, '[)');
  return jsonb_build_object(
    'date', p_date,
    'owner', v_owner,
    'massages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'bookingId', b.id, 'start', lower(rr.during), 'end', upper(rr.during),
        'service', s.name, 'minutes', v.duration_minutes, 'price', it.unit_price,
        'therapistId', pr.id, 'therapist', pr.display_name, 'color', coalesce(pr.color, '#8A7B6E'),
        'room', r.name, 'status', b.status,
        'client', coalesce(b.booked_for_name, cl.full_name, cl.email, 'Gość'),
        'phone', cl.phone, 'email', cl.email, 'note', b.notes,
        'pass', booking_pass(b.id),
        'clientId', case when v_owner then b.client_id end,
        -- masażysta też rozlicza swoje masaże (0026) — wiersze i tak są tylko jego
        'due', booking_due(b.id),
        'voucher', booking_voucher(b.id),
        'dukaty', booking_dukaty(b.id),
        'settled', booking_settled(b.id)
      ) order by lower(rr.during), pr.display_name)
      from resource_reservations rr
      join bookings b on b.id = rr.booking_id
      join providers pr on pr.id = rr.provider_id
      join resources r on r.id = rr.resource_id
      left join profiles cl on cl.id = b.client_id
      left join lateral (select bi.* from booking_items bi
                         where bi.booking_id = b.id and bi.service_id is not null order by bi.id limit 1) it on true
      left join services s on s.id = it.service_id
      left join service_variants v on v.id = it.variant_id
      where rr.active and rr.provider_id is not null and rr.during && v_day
        and b.status in ('pending', 'confirmed')
        and (v_owner or rr.provider_id = v_me)), '[]'::jsonb),
    'shifts', coalesce((
      select jsonb_agg(jsonb_build_object('therapistId', ps.provider_id, 'therapist', pr.display_name,
                                          'start', lower(ps.during), 'end', upper(ps.during)) order by lower(ps.during))
      from provider_shifts ps join providers pr on pr.id = ps.provider_id
      where ps.during && v_day and (v_owner or ps.provider_id = v_me)), '[]'::jsonb),
    'sauna', case when v_owner then app_sauna_evenings(p_date, 1)->'evenings'->0 end,
    'events', case when v_owner then coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'title', coalesce(e.title, t.name), 'type', t.name,
                                          'start', e.starts_at, 'end', e.ends_at, 'taken', session_taken(e.id), 'capacity', e.capacity)
                       order by e.starts_at)
      from sessions e join services t on t.id = e.service_id
      where e.kind = 'event' and not e.cancelled and tstzrange(e.starts_at, e.ends_at, '[)') && v_day), '[]'::jsonb) end,
    -- 0028: wynajem całego obiektu i sauna na wyłączność (blokuje tylko strefę saun)
    'rentals', case when v_owner then coalesce((
      select jsonb_agg(jsonb_build_object('bookingId', b.id,
                                          'name', case when q.kind = 'sauna' then 'Sauna na wyłączność: ' else '' end || coalesce(b.booked_for_name, 'Wynajem'),
                                          'kind', q.kind, 'start', lower(q.wanted), 'end', upper(q.wanted), 'note', b.notes)
                       order by lower(q.wanted))
      from venue_inquiries q
      join bookings b on b.id = q.booking_id
      where q.location_id = current_location() and q.status = 'accepted' and q.wanted && v_day
        and b.status in ('pending', 'confirmed')), '[]'::jsonb) end,
    'tasks', case when v_owner then coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'dueDate', t.due_date, 'important', t.important)
                       order by t.due_date, t.important desc, t.created_at)
      from tasks t
      where not t.done and t.due_date <= p_date and (t.location_id = current_location() or t.location_id is null)), '[]'::jsonb) end,
    'revenue', (
      select jsonb_build_object('total', coalesce(sum(b.paid_amount), 0), 'count', count(*),
                                'cash', coalesce(sum(b.paid_amount) filter (where b.paid_with = 'cash'), 0),
                                'card', coalesce(sum(b.paid_amount) filter (where b.paid_with in ('card', 'blik')), 0))
      from bookings b where b.location_id = current_location() and b.settled_at is not null and b.status <> 'cancelled'
        and b.settled_at <@ v_day and (v_owner or booking_provider(b.id) = v_me))
  );
end;
$$;
-- =====================================================================
revoke execute on function rental_defaults() from public, anon, authenticated;
revoke execute on function rental_settings() from public, anon, authenticated;
revoke execute on function rental_int(jsonb, text, text, int, int, boolean) from public, anon, authenticated;
revoke execute on function resource_block(uuid, tstzrange, uuid) from public, anon, authenticated;
revoke execute on function rental_quote(text[], int, int) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['app_rental()', 'submit_private_sauna(jsonb)'] loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
  foreach f in array array['app_my_rentals()', 'cancel_my_rental_request(uuid)', 'admin_rental_settings()', 'admin_save_rental_settings(jsonb)',
                           'admin_inquiries()', 'admin_accept_inquiry(uuid, timestamptz, timestamptz, numeric)', 'app_day_agenda(date)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
