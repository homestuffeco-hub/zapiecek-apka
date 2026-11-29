-- 0007: wieczory w saunie i wydarzenia na prawdziwej bazie.
--
-- SAUNA = jedno wejście na cały wieczór (np. 17:00–23:00) z dostępem do wszystkiego, z limitem osób.
--  * Właściciel ustawia cenę, limit osób i dni/godziny otwarcia w tygodniu (godziny strefy saun: availability_rules).
--  * Każdy wieczór może osobno zamknąć (np. impreza prywatna), otworzyć dodatkowo albo zmienić mu limit.
--  * Wieczór zapisuje się w bazie (sessions, kind = 'sauna_evening') dopiero przy pierwszej rezerwacji
--    albo zmianie właściciela; do tego czasu wynika z godzin tygodniowych.
-- WYDARZENIA (noce saunowe, ceremonie, warsztaty) = sessions z kind = 'event', dodawane w panelu.
-- Limitu miejsc pilnuje baza (blokada wiersza wieczoru/wydarzenia) — także przy gościach dopisanych z telefonu.

alter table sessions
  add column kind text not null default 'event' check (kind in ('sauna_evening', 'event')),
  add column evening_date date,
  add column price numeric(10,2) check (price is null or price >= 0),
  add column description text check (description is null or length(description) <= 2000),
  add column owner_override boolean not null default false, -- właściciel ustawił ten wieczór ręcznie
  add column created_at timestamptz not null default now(),
  add constraint sessions_evening_date check ((kind = 'sauna_evening') = (evening_date is not null));
create unique index sessions_one_evening on sessions (service_id, evening_date) where kind = 'sauna_evening';
create index sessions_kind_start on sessions (kind, starts_at);

-- Lista oczekujących: jedna pozycja na osobę i termin.
create unique index waitlist_one_per_session on waitlist (client_id, session_id) where session_id is not null;

-- =========================================================
-- FUNKCJE WEWNĘTRZNE (niedostępne z aplikacji)
-- =========================================================
-- Konfiguracja sauny: usługa „wieczór w saunie” + jej strefa (limit osób = pojemność strefy) + strefa czasowa obiektu.
create or replace function sauna_config(out service_id uuid, out zone_id uuid, out capacity int, out price numeric,
                                        out tz text, out location_id uuid)
language sql stable security definer set search_path = public as $$
  select s.id, r.id, r.capacity, s.price, l.timezone, l.id
  from services s
  join locations l on l.id = s.location_id
  join lateral (select r.* from service_resources sr join resources r on r.id = sr.resource_id
                where sr.service_id = s.id and r.active order by (r.kind = 'zone') desc, r.id limit 1) r on true
  where s.location_id = current_location() and s.category = 'sauna' and s.model = 'capacity_session'
    and s.active and s.archived_at is null
  order by s.sort, s.id
  limit 1;
$$;

-- Godziny wieczoru z grafiku tygodniowego (brak wiersza = tego dnia zamknięte). Czas lokalny obiektu → UTC.
create or replace function sauna_rule_window(p_zone uuid, p_date date, p_tz text,
                                             out starts_at timestamptz, out ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  select (p_date + r.start_time) at time zone p_tz, (p_date + r.end_time) at time zone p_tz
  from availability_rules r
  where r.resource_id = p_zone and r.weekday = extract(isodow from p_date)::int
  order by r.start_time
  limit 1;
$$;

-- Zajęte miejsca (rezerwacje oczekujące i potwierdzone).
create or replace function session_taken(p_session uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(bi.seats), 0)::int
  from booking_items bi join bookings b on b.id = bi.booking_id
  where bi.session_id = p_session and b.status in ('pending', 'confirmed');
$$;

-- Czy strefa jest w tym czasie wynajęta (np. cały obiekt na imprezę prywatną).
create or replace function zone_rented(p_resource uuid, p_start timestamptz, p_end timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select p_start is not null and exists (
    select 1 from resource_reservations rr
    where rr.resource_id = p_resource and rr.active and rr.during && tstzrange(p_start, p_end, '[)'));
$$;

-- Wieczór w bazie dla danej daty: istniejący albo nowy wg grafiku tygodniowego.
create or replace function ensure_sauna_evening(p_date date) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_service uuid; v_zone uuid; v_cap int; v_tz text;
  v_start timestamptz; v_end timestamptz;
  v_id uuid;
begin
  select c.service_id, c.zone_id, c.capacity, c.tz into v_service, v_zone, v_cap, v_tz from sauna_config() c;
  if v_service is null then raise exception 'Sauna nie jest jeszcze skonfigurowana.'; end if;
  select id into v_id from sessions where service_id = v_service and kind = 'sauna_evening' and evening_date = p_date;
  if v_id is not null then return v_id; end if;
  select w.starts_at, w.ends_at into v_start, v_end from sauna_rule_window(v_zone, p_date, v_tz) w;
  if v_start is null then raise exception 'Tego dnia sauna jest nieczynna.'; end if;
  insert into sessions (service_id, resource_id, starts_at, ends_at, capacity, kind, evening_date)
    values (v_service, v_zone, v_start, v_end, v_cap, 'sauna_evening', p_date)
    on conflict (service_id, evening_date) where kind = 'sauna_evening' do nothing
    returning id into v_id;
  if v_id is null then -- równoległa rezerwacja założyła go przed chwilą
    select id into v_id from sessions where service_id = v_service and kind = 'sauna_evening' and evening_date = p_date;
  end if;
  return v_id;
end;
$$;

-- Rezerwacja miejsc: wspólne zasady dla klienta (aplikacja) i właściciela (gość z telefonu).
create or replace function session_book(p_session uuid, p_seats int, p_client uuid, p_for_name text,
                                        p_note text, p_source text, p_by_owner boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s sessions;
  v_evening boolean;
  v_left int;
  v_price numeric(10,2);
  b_id uuid;
begin
  -- blokada wiersza: równoległe rezerwacje ustawiają się w kolejce → brak nadsprzedaży
  select * into s from sessions where id = p_session for update;
  if not found then raise exception 'Nie ma takiego terminu.'; end if;
  v_evening := s.kind = 'sauna_evening';
  if s.cancelled then
    raise exception '%', case when v_evening then 'Tego dnia sauna jest nieczynna.' else 'To wydarzenie zostało odwołane.' end;
  end if;
  if s.is_private or zone_rented(s.resource_id, s.starts_at, s.ends_at) then
    raise exception 'W tym czasie obiekt jest wynajęty na wydarzenie prywatne.';
  end if;
  if p_by_owner then
    if now() >= s.ends_at then raise exception 'Ten termin już się skończył.'; end if;
  elsif v_evening then
    -- na wieczór można się zapisać jeszcze w trakcie — do 2 godzin przed końcem
    if now() >= s.ends_at - interval '2 hours' then raise exception 'Zapisy na ten wieczór są już zamknięte.'; end if;
  elsif now() >= s.starts_at then
    raise exception 'To wydarzenie już się rozpoczęło.';
  end if;
  if p_seats is null or p_seats < 1 or (not p_by_owner and p_seats > 20) then
    raise exception 'Jedna rezerwacja to od 1 do 20 osób. Większa grupa? Napisz do nas.';
  end if;
  v_left := s.capacity - session_taken(p_session);
  if v_left <= 0 then raise exception 'Brak wolnych miejsc.'; end if;
  if p_seats > v_left then raise exception 'Wolnych miejsc: %.', v_left; end if;
  v_price := coalesce(s.price, (select price from services where id = s.service_id));

  insert into bookings (location_id, client_id, booked_for_name, notes, source)
    select r.location_id, p_client, nullif(btrim(coalesce(p_for_name, '')), ''), nullif(btrim(coalesce(p_note, '')), ''), p_source
    from resources r where r.id = s.resource_id
    returning id into b_id;
  insert into booking_items (booking_id, service_id, session_id, seats, unit_price)
    values (b_id, s.service_id, p_session, p_seats, v_price);
  -- kto zarezerwował, schodzi z listy oczekujących
  if p_client is not null then
    delete from waitlist where client_id = p_client and session_id = p_session;
  end if;
  return b_id;
end;
$$;

-- =========================================================
-- REZERWACJE (klient)
-- =========================================================
-- book_session zostaje (wydarzenia i wieczory po identyfikatorze); te same zasady co wyżej + cena zapisana w rezerwacji.
create or replace function book_session(p_session uuid, p_seats int, p_for_name text default null) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  return session_book(p_session, p_seats, auth.uid(), p_for_name, null, 'app', false);
end;
$$;

-- Wieczór w saunie po dacie (wieczór zakłada się sam przy pierwszej rezerwacji).
create or replace function book_sauna_evening(p_date date, p_seats int, p_for_name text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone coalesce((select c.tz from sauna_config() c), 'Europe/Warsaw'))::date;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  if p_date is null or p_date < v_today then raise exception 'Ten wieczór już minął.'; end if;
  if p_date > v_today + 180 then raise exception 'Zapisy są otwarte na pół roku do przodu.'; end if;
  return session_book(ensure_sauna_evening(p_date), p_seats, auth.uid(), p_for_name, null, 'app', false);
end;
$$;

-- Odwołanie: klient swoją rezerwację, właściciel każdą (także w podglądzie przez connector).
create or replace function cancel_booking(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update bookings set status = 'cancelled', cancelled_at = now()
    where id = p_booking and status in ('pending', 'confirmed') and (client_id = auth.uid() or is_owner());
  if not found then raise exception 'Nie ma takiej rezerwacji albo jest już odwołana.'; end if;
  update resource_reservations set active = false where booking_id = p_booking;
end;
$$;

-- Lista oczekujących (gdy brak miejsc). Powiadomienie o zwolnionym miejscu — w kolejnym etapie (push).
create or replace function join_waitlist(p_session uuid, p_seats int default 1) returns void
language plpgsql security definer set search_path = public as $$
declare
  s sessions;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  select * into s from sessions where id = p_session;
  if not found or s.cancelled then raise exception 'Ten termin jest niedostępny.'; end if;
  if (s.kind = 'sauna_evening' and now() >= s.ends_at - interval '2 hours') or (s.kind = 'event' and now() >= s.starts_at) then
    raise exception 'Zapisy na ten termin są już zamknięte.';
  end if;
  if p_seats is null or p_seats < 1 or p_seats > 20 then raise exception 'Podaj od 1 do 20 osób.'; end if;
  if s.capacity - session_taken(p_session) >= p_seats then
    raise exception 'Są jeszcze wolne miejsca — zarezerwuj.';
  end if;
  insert into waitlist (client_id, session_id, service_id, seats)
    values (auth.uid(), p_session, s.service_id, p_seats)
    on conflict (client_id, session_id) where session_id is not null do update set seats = excluded.seats;
end;
$$;

create or replace function leave_waitlist(p_session uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  delete from waitlist where client_id = auth.uid() and session_id = p_session;
end;
$$;

-- =========================================================
-- ODCZYT (bez danych osobowych)
-- =========================================================
-- Wieczory od p_from (domyślnie dziś) na p_days dni. status: open | full | closed | private | past.
-- hours: klucz dnia jak w JavaScript (0 = niedziela … 6 = sobota), jak w app_catalog.
create or replace function app_sauna_evenings(p_from date default null, p_days int default 14) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_service uuid; v_zone uuid; v_cap int; v_price numeric; v_tz text;
  v_from date;
  svc services;
begin
  select c.service_id, c.zone_id, c.capacity, c.price, c.tz into v_service, v_zone, v_cap, v_price, v_tz from sauna_config() c;
  if v_service is null then return null; end if;
  if p_days is null or p_days < 1 or p_days > 62 then raise exception 'Zakres: od 1 do 62 dni.'; end if;
  v_from := coalesce(p_from, (now() at time zone v_tz)::date);
  select * into svc from services where id = v_service;
  return jsonb_build_object(
    'serviceId', v_service,
    'name', svc.name,
    'short', coalesce(svc.short_description, ''),
    'description', coalesce(svc.description, ''),
    'price', v_price,
    'capacity', v_cap,
    'closesBeforeEndMin', 120,
    'hours', coalesce((select jsonb_object_agg((r.weekday % 7)::text,
                          jsonb_build_array(to_char(r.start_time, 'HH24:MI'), to_char(r.end_time, 'HH24:MI')))
                       from availability_rules r where r.resource_id = v_zone), '{}'::jsonb),
    'evenings', (
      select jsonb_agg(jsonb_build_object(
        'date', q.d, 'sessionId', q.sid, 'start', q.st, 'end', q.en,
        'capacity', q.cap, 'taken', q.taken, 'left', greatest(q.cap - q.taken, 0),
        'price', q.price, 'override', q.override, 'mine', q.mine, 'waiting', q.waiting, 'meWaiting', q.me_waiting,
        'status', case
          when not q.open then 'closed'
          when q.private then 'private'
          when now() >= q.en - interval '2 hours' then 'past'
          when q.taken >= q.cap then 'full'
          else 'open' end
      ) order by q.d)
      from (
        select x.d, s.id as sid,
               coalesce(s.starts_at, w.starts_at) as st, coalesce(s.ends_at, w.ends_at) as en,
               coalesce(s.capacity, v_cap) as cap,
               case when s.id is null then 0 else session_taken(s.id) end as taken,
               coalesce(s.price, v_price) as price,
               coalesce(s.owner_override, false) as override,
               case when s.id is null then not (w.starts_at is null) else not s.cancelled end as open,
               coalesce(s.is_private, false) or zone_rented(v_zone, coalesce(s.starts_at, w.starts_at), coalesce(s.ends_at, w.ends_at)) as private,
               coalesce((select sum(bi.seats) from booking_items bi join bookings b on b.id = bi.booking_id
                         where bi.session_id = s.id and b.client_id = auth.uid() and b.status in ('pending', 'confirmed')), 0)::int as mine,
               (select count(*) from waitlist wl where wl.session_id = s.id)::int as waiting,
               exists (select 1 from waitlist wl where wl.session_id = s.id and wl.client_id = auth.uid()) as me_waiting
        from (select v_from + i as d from generate_series(0, p_days - 1) i) x
        left join sessions s on s.service_id = v_service and s.kind = 'sauna_evening' and s.evening_date = x.d
        left join lateral sauna_rule_window(v_zone, x.d, v_tz) w on true
      ) q)
  );
end;
$$;

-- Wydarzenia: nadchodzące (klient) albo wszystkie z ostatnich 30 dni, także odwołane (właściciel, p_all).
-- status: open | full | started | past | cancelled | private.
create or replace function app_events(p_all boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_all boolean := coalesce(p_all, false) and is_owner();
begin
  return jsonb_build_object(
    'types', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.sort, t.name)
      from services t
      where t.location_id = current_location() and t.category = 'wydarzenie' and t.active and t.archived_at is null), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'typeId', q.service_id, 'type', q.type_name, 'title', q.title, 'description', q.description,
        'start', q.starts_at, 'end', q.ends_at, 'capacity', q.capacity, 'taken', q.taken,
        'left', greatest(q.capacity - q.taken, 0), 'price', q.price, 'cancelled', q.cancelled,
        'mine', q.mine, 'waiting', q.waiting, 'meWaiting', q.me_waiting,
        'status', case
          when q.cancelled then 'cancelled'
          when now() >= q.ends_at then 'past'
          when q.private then 'private'
          when now() >= q.starts_at then 'started'
          when q.taken >= q.capacity then 'full'
          else 'open' end
      ) order by q.starts_at)
      from (
        select e.id, e.service_id, t.name as type_name, coalesce(e.title, t.name) as title,
               coalesce(e.description, '') as description, e.starts_at, e.ends_at, e.capacity,
               session_taken(e.id) as taken, coalesce(e.price, t.price) as price, e.cancelled,
               e.is_private or zone_rented(e.resource_id, e.starts_at, e.ends_at) as private,
               coalesce((select sum(bi.seats) from booking_items bi join bookings b on b.id = bi.booking_id
                         where bi.session_id = e.id and b.client_id = auth.uid() and b.status in ('pending', 'confirmed')), 0)::int as mine,
               (select count(*) from waitlist wl where wl.session_id = e.id)::int as waiting,
               exists (select 1 from waitlist wl where wl.session_id = e.id and wl.client_id = auth.uid()) as me_waiting
        from sessions e join services t on t.id = e.service_id
        where e.kind = 'event' and t.location_id = current_location()
          and case when v_all then e.ends_at > now() - interval '30 days'
                   else not e.cancelled and e.ends_at > now() end
      ) q), '[]'::jsonb)
  );
end;
$$;

-- Moje rezerwacje: masaże, wieczory w saunie i wydarzenia (klient widzi tylko swoje).
-- kind: masaz | sauna | wydarzenie; price = cena za osobę (seats = liczba osób) albo cena masażu.
create or replace function app_my_bookings() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'start'), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', b.id, 'status', b.status,
      'kind', case when se.id is null then 'masaz' when se.kind = 'sauna_evening' then 'sauna' else 'wydarzenie' end,
      'service', coalesce(se.title, s.name),
      'minutes', v.duration_minutes,
      'seats', case when se.id is not null then it.seats end,
      'price', it.unit_price,
      'therapist', rr.therapist,
      'room', rr.room,
      'start', coalesce(rr.st, se.starts_at),
      'end', coalesce(rr.en, se.ends_at)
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

-- =========================================================
-- PANEL WŁAŚCICIELA: SAUNA
-- =========================================================
-- Ustawienia: {price, capacity, description, hours: {"0".."6": ["17:00","23:00"] | null}}. Brak dnia w hours = zamknięte.
-- Wieczory już założone (z rezerwacjami), których właściciel nie ustawiał ręcznie, idą za nowymi ustawieniami;
-- wieczór z zapisanymi gośćmi nigdy nie zamyka się sam (zwracamy, ile takich zostało otwartych).
create or replace function admin_save_sauna_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_service uuid; v_zone uuid; v_tz text;
  v_price numeric(10,2); v_cap int; v_desc text;
  k text; v jsonb; t1 time; t2 time;
  v_kept int := 0;
begin
  perform assert_owner();
  select c.service_id, c.zone_id, c.tz into v_service, v_zone, v_tz from sauna_config() c;
  if v_service is null then raise exception 'Sauna nie jest jeszcze skonfigurowana.'; end if;
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Brak ustawień.'; end if;

  if p ? 'price' then
    if jsonb_typeof(p->'price') = 'null' or btrim(p->>'price') = '' then
      v_price := null;
    else
      begin
        v_price := (p->>'price')::numeric(10,2);
      exception when others then
        raise exception 'Cena musi być liczbą.';
      end;
      if v_price < 0 or v_price > 10000 then raise exception 'Cena: od 0 do 10 000 zł.'; end if;
    end if;
    update services set price = v_price where id = v_service;
  end if;

  if p ? 'description' then
    v_desc := nullif(btrim(coalesce(p->>'description', '')), '');
    if length(v_desc) > 2000 then raise exception 'Opis może mieć najwyżej 2000 znaków.'; end if;
    update services set description = v_desc where id = v_service;
  end if;

  if p ? 'capacity' then
    begin
      v_cap := (p->>'capacity')::int;
    exception when others then
      raise exception 'Limit osób musi być liczbą.';
    end;
    if v_cap is null or v_cap < 1 or v_cap > 500 then raise exception 'Limit osób: od 1 do 500.'; end if;
    update resources set capacity = v_cap where id = v_zone;
  end if;

  if p ? 'hours' then
    if jsonb_typeof(p->'hours') <> 'object' then raise exception 'Nieprawidłowe godziny otwarcia.'; end if;
    delete from availability_rules where resource_id = v_zone;
    for k, v in select e.key, e.value from jsonb_each(p->'hours') e loop
      if k !~ '^[0-6]$' then raise exception 'Nieprawidłowy dzień tygodnia.'; end if;
      continue when jsonb_typeof(v) = 'null';
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) <> 2 then raise exception 'Nieprawidłowe godziny otwarcia.'; end if;
      begin
        t1 := (v->>0)::time; t2 := (v->>1)::time;
      exception when others then
        raise exception 'Godzinę wpisz jako GG:MM, np. 17:00.';
      end;
      if t1 is null or t2 is null or t2 <= t1 then
        raise exception 'Koniec wieczoru musi być później niż początek (w tym samym dniu).';
      end if;
      insert into availability_rules (resource_id, weekday, start_time, end_time)
        values (v_zone, case when k = '0' then 7 else k::int end, t1, t2);
    end loop;
  end if;

  -- wieczory założone przez rezerwacje (nie ręcznie), jeszcze przed rozpoczęciem: nowy limit i godziny
  with ev as (
    select s.id, session_taken(s.id) as taken, w.starts_at as ws, w.ends_at as we
    from sessions s
    left join lateral sauna_rule_window(v_zone, s.evening_date, v_tz) w on true
    where s.service_id = v_service and s.kind = 'sauna_evening' and not s.owner_override and s.starts_at > now()
  ), upd as (
    update sessions s set
      capacity = greatest((select capacity from resources where id = v_zone), ev.taken),
      starts_at = coalesce(ev.ws, s.starts_at),
      ends_at = coalesce(ev.we, s.ends_at),
      cancelled = (ev.ws is null and ev.taken = 0)
    from ev where s.id = ev.id
    returning ev.ws, ev.taken
  )
  select count(*) into v_kept from upd where ws is null and taken > 0;

  return jsonb_build_object('keptWithGuests', v_kept);
end;
$$;

-- Jeden wieczór: otwórz / zamknij / zmień limit (p_capacity null = bez zmiany limitu).
create or replace function admin_set_sauna_evening(p_date date, p_open boolean, p_capacity int default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_service uuid; v_zone uuid; v_cap int; v_tz text;
  v_start timestamptz; v_end timestamptz;
  s sessions;
  v_id uuid;
  v_taken int;
begin
  perform assert_owner();
  select c.service_id, c.zone_id, c.capacity, c.tz into v_service, v_zone, v_cap, v_tz from sauna_config() c;
  if v_service is null then raise exception 'Sauna nie jest jeszcze skonfigurowana.'; end if;
  if p_date is null or p_open is null then raise exception 'Wybierz wieczór.'; end if;
  if p_date < (now() at time zone v_tz)::date then raise exception 'Minionych wieczorów nie można już zmieniać.'; end if;
  if p_capacity is not null and (p_capacity < 1 or p_capacity > 500) then raise exception 'Limit osób: od 1 do 500.'; end if;

  -- nowy wieczór (dzień zamknięty w grafiku → domyślnie 17:00–23:00)
  select w.starts_at, w.ends_at into v_start, v_end from sauna_rule_window(v_zone, p_date, v_tz) w;
  if v_start is null then
    v_start := (p_date + time '17:00') at time zone v_tz;
    v_end := (p_date + time '23:00') at time zone v_tz;
  end if;
  insert into sessions (service_id, resource_id, starts_at, ends_at, capacity, kind, evening_date, cancelled, owner_override)
    values (v_service, v_zone, v_start, v_end, coalesce(p_capacity, v_cap), 'sauna_evening', p_date, not p_open, true)
    on conflict (service_id, evening_date) where kind = 'sauna_evening' do nothing
    returning id into v_id;
  if v_id is not null then return v_id; end if;

  -- wieczór już jest (np. z rezerwacjami)
  select * into s from sessions where service_id = v_service and kind = 'sauna_evening' and evening_date = p_date for update;
  v_taken := session_taken(s.id);
  if not p_open and v_taken > 0 then
    raise exception 'Na ten wieczór zapisało się % os. — najpierw odwołaj ich rezerwacje.', v_taken;
  end if;
  if p_capacity is not null and p_capacity < v_taken then
    raise exception 'Zapisanych jest już % os. — limit nie może być mniejszy.', v_taken;
  end if;
  update sessions set cancelled = not p_open, owner_override = true, capacity = coalesce(p_capacity, capacity)
    where id = s.id;
  return s.id;
end;
$$;

-- =========================================================
-- PANEL WŁAŚCICIELA: WYDARZENIA
-- =========================================================
-- {id?, typeId, title, description, start, end, capacity, price}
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
begin
  perform assert_owner();
  if v_type is null or not exists (select 1 from services where id = v_type and category = 'wydarzenie'
                                     and location_id = current_location() and archived_at is null) then
    raise exception 'Wybierz rodzaj wydarzenia.';
  end if;
  if length(v_title) < 1 then raise exception 'Wpisz nazwę wydarzenia.'; end if;
  if length(v_title) > 80 then raise exception 'Nazwa może mieć najwyżej 80 znaków.'; end if;
  if length(v_desc) > 2000 then raise exception 'Opis może mieć najwyżej 2000 znaków.'; end if;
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
  -- miejsce wydarzenia: strefa przypisana do rodzaju → strefa saun → cały obiekt
  v_res := coalesce(
    (select sr.resource_id from service_resources sr join resources r on r.id = sr.resource_id
     where sr.service_id = v_type and r.active order by (r.kind = 'zone') desc, r.id limit 1),
    (select c.zone_id from sauna_config() c),
    (select id from resources where location_id = current_location() and kind = 'venue' and active order by id limit 1));
  if v_res is null then raise exception 'Najpierw dodaj strefę obiektu.'; end if;

  if v_id is null then
    if v_start <= now() then raise exception 'Wydarzenie musi być w przyszłości.'; end if;
    insert into sessions (service_id, resource_id, title, description, starts_at, ends_at, capacity, price, kind)
      values (v_type, v_res, v_title, v_desc, v_start, v_end, v_cap, v_price, 'event')
      returning id into v_id;
    return v_id;
  end if;

  select * into s from sessions where id = v_id and kind = 'event' for update;
  if not found then raise exception 'Nie ma takiego wydarzenia.'; end if;
  if s.cancelled then raise exception 'To wydarzenie jest odwołane.'; end if;
  if s.ends_at <= now() then raise exception 'To wydarzenie już się odbyło.'; end if;
  if v_start <> s.starts_at and v_start <= now() then raise exception 'Nowy termin musi być w przyszłości.'; end if;
  v_taken := session_taken(v_id);
  if v_cap < v_taken then raise exception 'Zapisanych jest już % os. — limit nie może być mniejszy.', v_taken; end if;
  update sessions set service_id = v_type, resource_id = v_res, title = v_title, description = v_desc,
                      starts_at = v_start, ends_at = v_end, capacity = v_cap, price = v_price
    where id = v_id;
  return v_id;
end;
$$;

-- Usuń wydarzenie: bez rezerwacji — znika; z rezerwacjami — zostaje jako odwołane, a bilety są anulowane.
create or replace function admin_remove_event(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  perform assert_owner();
  perform 1 from sessions where id = p_id and kind = 'event' for update;
  if not found then raise exception 'Nie ma takiego wydarzenia.'; end if;
  if not exists (select 1 from booking_items where session_id = p_id) then
    delete from sessions where id = p_id; -- lista oczekujących znika razem z nim
    return jsonb_build_object('deleted', true, 'cancelledBookings', 0);
  end if;
  with c as (
    update bookings b set status = 'cancelled', cancelled_at = now()
    where b.status in ('pending', 'confirmed')
      and exists (select 1 from booking_items bi where bi.booking_id = b.id and bi.session_id = p_id)
    returning b.id)
  select count(*) into n from c;
  update sessions set cancelled = true where id = p_id;
  delete from waitlist where session_id = p_id;
  return jsonb_build_object('deleted', false, 'cancelledBookings', n);
end;
$$;

-- =========================================================
-- PANEL WŁAŚCICIELA: GOŚCIE (lista na wieczór / wydarzenie, dopisanie gościa z telefonu)
-- =========================================================
-- p_session = wydarzenie albo wieczór; dla wieczoru można podać samą datę (p_date).
create or replace function admin_add_guest(p_session uuid, p_date date, p_seats int, p_name text, p_phone text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_session uuid := p_session;
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
begin
  perform assert_owner();
  if length(v_name) < 1 then raise exception 'Wpisz imię i nazwisko gościa.'; end if;
  if length(v_name) > 80 then raise exception 'Imię i nazwisko: najwyżej 80 znaków.'; end if;
  if length(v_phone) > 30 then raise exception 'Numer telefonu jest za długi.'; end if;
  if v_session is null then
    if p_date is null then raise exception 'Wybierz wieczór albo wydarzenie.'; end if;
    v_session := ensure_sauna_evening(p_date);
  end if;
  return session_book(v_session, p_seats, null, v_name, case when v_phone is not null then 'tel. ' || v_phone end, 'admin', true);
end;
$$;

-- {guests: [...], waiting: [...]} — dane gości widzi tylko właściciel.
create or replace function admin_session_guests(p_session uuid, p_date date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_session uuid := p_session;
begin
  perform assert_owner();
  if v_session is null and p_date is not null then
    select s.id into v_session from sessions s
    where s.kind = 'sauna_evening' and s.evening_date = p_date and s.service_id = (select c.service_id from sauna_config() c);
  end if;
  if v_session is null then
    return jsonb_build_object('guests', '[]'::jsonb, 'waiting', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'guests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'bookingId', b.id,
        'name', coalesce(b.booked_for_name, pr.full_name, pr.email, 'Gość'),
        'bookedBy', case when pr.id is not null and b.booked_for_name is not null then coalesce(pr.full_name, pr.email) end,
        'email', pr.email, 'phone', pr.phone, 'note', b.notes,
        'seats', bi.seats, 'source', b.source, 'createdAt', b.created_at
      ) order by b.created_at)
      from booking_items bi join bookings b on b.id = bi.booking_id
      left join profiles pr on pr.id = b.client_id
      where bi.session_id = v_session and b.status in ('pending', 'confirmed')), '[]'::jsonb),
    'waiting', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', coalesce(pr.full_name, pr.email, 'Gość'), 'email', pr.email, 'phone', pr.phone,
        'seats', w.seats, 'createdAt', w.created_at
      ) order by w.created_at)
      from waitlist w left join profiles pr on pr.id = w.client_id
      where w.session_id = v_session), '[]'::jsonb)
  );
end;
$$;

-- =========================================================
-- UPRAWNIENIA DO FUNKCJI
-- =========================================================
do $$
declare f text;
begin
  foreach f in array array[
    'sauna_config()', 'sauna_rule_window(uuid, date, text)', 'session_taken(uuid)',
    'zone_rented(uuid, timestamptz, timestamptz)', 'ensure_sauna_evening(date)',
    'session_book(uuid, int, uuid, text, text, text, boolean)',
    'app_sauna_evenings(date, int)', 'app_events(boolean)', 'book_sauna_evening(date, int, text)',
    'join_waitlist(uuid, int)', 'leave_waitlist(uuid)',
    'admin_save_sauna_settings(jsonb)', 'admin_set_sauna_evening(date, boolean, int)',
    'admin_save_event(jsonb)', 'admin_remove_event(uuid)',
    'admin_add_guest(uuid, date, int, text, text)', 'admin_session_guests(uuid, date)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

grant execute on function app_sauna_evenings(date, int) to anon, authenticated;
grant execute on function app_events(boolean) to anon, authenticated;
grant execute on function book_sauna_evening(date, int, text) to authenticated;
grant execute on function join_waitlist(uuid, int) to authenticated;
grant execute on function leave_waitlist(uuid) to authenticated;
grant execute on function admin_save_sauna_settings(jsonb) to authenticated;
grant execute on function admin_set_sauna_evening(date, boolean, int) to authenticated;
grant execute on function admin_save_event(jsonb) to authenticated;
grant execute on function admin_remove_event(uuid) to authenticated;
grant execute on function admin_add_guest(uuid, date, int, text, text) to authenticated;
grant execute on function admin_session_guests(uuid, date) to authenticated;
-- book_session, cancel_booking, app_my_bookings: create or replace zachowuje dotychczasowe uprawnienia (tylko zalogowani).
