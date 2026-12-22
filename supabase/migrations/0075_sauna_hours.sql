-- 0075_sauna_hours.sql - client feedback (Paweł, notes no. 39-42, 22.12.2026):
--   39 "Add a delete button to cancelled terms" (Konto -> Moje wizyty): the client hides his own rejected / cancelled rental.
--      Hidden only for the client (client_hidden_at); the owner keeps his list, calendar and history (his own hiding is 0068).
--   40-42 "We change this panel to the sauna working hours", "different working hours on every day of the month":
--      a single day may have its own hours (sessions.own_hours), set with admin_set_sauna_hours and given back to the week.
-- The working hours (weekly and own, decision of 22.12.2026) limit private rental: a client can rent the sauna only while it is
-- open (app_rental busy time + a refusal on submit), inside the separate rental hours of 0073. They never limit events, and the
-- owner's own entries pass, like the other hour rules in 0073. Rentals already confirmed stay as they are.
-- Own hours are separate from owner_override (day switched / limit set by hand): saving the weekly hours never changes
-- a day with its own hours, and now it does move the hours of days that were only switched or limited by hand
-- (until now such a day silently kept the old hours).
-- Older apps keep working: one new optional JSON key (ownHours), nothing else changes its shape.

-- =====================================================================
-- Client: remove a closed rental from "My visits"
alter table venue_inquiries add column if not exists client_hidden_at timestamptz;
comment on column venue_inquiries.client_hidden_at is 'The client removed this closed rental from "My visits" (0075); the owner still sees it';

create or replace function hide_my_rental(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  q venue_inquiries;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  select * into q from venue_inquiries where id = p_id and client_id = auth.uid() and kind = 'sauna' for update;
  if not found then raise exception 'Nie ma takiego wynajmu.'; end if;
  if q.status = 'accepted' then raise exception 'Ten wynajem jest potwierdzony. Żeby go odwołać, zadzwoń do nas.'; end if;
  if q.status not in ('rejected', 'cancelled') then raise exception 'Najpierw wycofaj tę prośbę.'; end if;
  update venue_inquiries set client_hidden_at = coalesce(client_hidden_at, now()) where id = p_id;
end;
$$;
revoke all on function hide_my_rental(uuid) from public, anon;
grant execute on function hide_my_rental(uuid) to authenticated;

-- A request the owner opens again (rejected -> new / offer / accepted) comes back to the client for good: a later cancellation
-- by the owner must be visible. Closed -> closed (cancelled -> rejected) keeps it removed.
create or replace function client_rental_reopened() returns trigger
language plpgsql set search_path = public as $$
begin
  new.client_hidden_at := null;
  return new;
end;
$$;
revoke all on function client_rental_reopened() from public, anon, authenticated;
drop trigger if exists venue_inquiries_client_reopened on venue_inquiries;
create trigger venue_inquiries_client_reopened before update of status on venue_inquiries
  for each row when (old.client_hidden_at is not null and new.status not in ('rejected', 'cancelled'))
  execute function client_rental_reopened();

-- Last definition: 0059. Only change: closed rentals removed by the client are left out.
create or replace function app_my_rentals() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'status', q.status, 'packages', q.packages, 'quote', q.quote, 'price', q.price,
           'start', lower(q.wanted), 'end', upper(q.wanted), 'people', q.people, 'whisks', q.whisks, 'createdAt', q.created_at,
           'cancelledByOwner', q.status = 'cancelled' and q.booking_id is not null)
         order by q.created_at desc), '[]'::jsonb)
  from venue_inquiries q
  where auth.uid() is not null and q.client_id = auth.uid() and q.kind = 'sauna' and q.created_at > now() - interval '180 days'
    and not (q.client_hidden_at is not null and q.status in ('rejected', 'cancelled'));
$$;
revoke all on function app_my_rentals() from public, anon;
grant execute on function app_my_rentals() to authenticated;

-- =====================================================================
-- Working hours of a single day
alter table sessions add column if not exists own_hours boolean not null default false;
comment on column sessions.own_hours is 'This sauna day has its own opening hours, different from the weekly ones (0075)';

-- p_from / p_to = "HH:MM" (24:00 = midnight at the end of the day) sets the hours of one day and opens it.
-- Both empty = the day follows the weekly hours again (a weekday closed in the week closes).
-- With guests on the list the new hours must not reach into a confirmed private rental (session_book / resource_block keep
-- them apart too). Lock order as in session_book: the day first, then the zone.
create or replace function admin_set_sauna_hours(p_date date, p_from text default null, p_to text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_service uuid; v_zone uuid; v_cap int; v_tz text;
  v_from text := nullif(btrim(coalesce(p_from, '')), '');
  v_to text := nullif(btrim(coalesce(p_to, '')), '');
  v_hm constant text := '^(([01]?[0-9]|2[0-3]):[0-5][0-9]|24:00)$';
  v_own boolean := v_from is not null or v_to is not null;
  v_start timestamptz; v_end timestamptz;
  v_taken int;
  v_rented tstzrange;
  v_id uuid;
  s sessions;
begin
  perform assert_owner();
  select c.service_id, c.zone_id, c.capacity, c.tz into v_service, v_zone, v_cap, v_tz from sauna_config() c;
  if v_service is null then raise exception 'Sauna nie jest jeszcze skonfigurowana.'; end if;
  if p_date is null then raise exception 'Wybierz dzień.'; end if;
  if p_date < (now() at time zone v_tz)::date then raise exception 'Minionych dni nie można już zmieniać.'; end if;

  select * into s from sessions where service_id = v_service and kind = 'sauna_evening' and evening_date = p_date for update;
  v_taken := case when s.id is null then 0 else session_taken(s.id) end;

  if not v_own then
    if s.id is null or not s.own_hours then return s.id; end if;
    select w.starts_at, w.ends_at into v_start, v_end from sauna_rule_window(v_zone, p_date, v_tz) w;
    if v_start is null then
      if v_taken > 0 then
        raise exception 'W zwykłym tygodniu ten dzień jest zamknięty, a zapisanych jest już % os. — najpierw odwołaj ich rezerwacje.', v_taken;
      end if;
      -- the default hours, so that the day switched on again does not bring back the old own hours
      update sessions set own_hours = false, owner_override = false, cancelled = true,
                          starts_at = (p_date + time '17:00') at time zone v_tz, ends_at = (p_date + time '23:00') at time zone v_tz
        where id = s.id;
      return s.id;
    end if;
  else
    if v_from is null or v_to is null then raise exception 'Wpisz obie godziny: od i do.'; end if;
    if v_from !~ v_hm or v_to !~ v_hm then raise exception 'Godzinę wpisz jako GG:MM, np. 17:00.'; end if;
    if v_to::time <= v_from::time then raise exception 'Koniec musi być później niż początek (tego samego dnia).'; end if;
    v_start := (p_date + v_from::time) at time zone v_tz;
    v_end := (p_date + v_to::time) at time zone v_tz;
    if v_end <= now() then raise exception 'Te godziny już dziś minęły — wpisz późniejszy koniec.'; end if;
  end if;

  if v_taken > 0 then
    perform 1 from resources where id = v_zone for share;
    select rr.during into v_rented from resource_reservations rr
      where rr.resource_id = v_zone and rr.active and rr.during && tstzrange(v_start, v_end, '[)')
        and not rr.during && tstzrange(s.starts_at, s.ends_at, '[)')
      order by lower(rr.during) limit 1;
    if found then
      raise exception 'W godzinach %–% sauna jest wynajęta na wyłączność, a na ten dzień zapisanych jest już % os. — goście i wynajem nie mogą być w tym samym czasie.',
        to_char(lower(v_rented) at time zone v_tz, 'HH24:MI'), to_char(upper(v_rented) at time zone v_tz, 'HH24:MI'), v_taken;
    end if;
  end if;

  if not v_own then
    update sessions set own_hours = false, starts_at = v_start, ends_at = v_end where id = s.id;
    return s.id;
  end if;
  insert into sessions (service_id, resource_id, starts_at, ends_at, capacity, kind, evening_date, own_hours)
    values (v_service, v_zone, v_start, v_end, v_cap, 'sauna_evening', p_date, true)
    on conflict (service_id, evening_date) where kind = 'sauna_evening'
      do update set starts_at = excluded.starts_at, ends_at = excluded.ends_at, own_hours = true, cancelled = false
    returning id into v_id;
  return v_id;
end;
$$;
revoke all on function admin_set_sauna_hours(date, text, text) from public, anon;
grant execute on function admin_set_sauna_hours(date, text, text) to authenticated;

-- Last definition: 0007. Only change: the messages speak about a day, not an evening (note no. 42).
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
  if p_date is null or p_open is null then raise exception 'Wybierz dzień.'; end if;
  if p_date < (now() at time zone v_tz)::date then raise exception 'Minionych dni nie można już zmieniać.'; end if;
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
    raise exception 'Na ten dzień zapisało się % os. — najpierw odwołaj ich rezerwacje.', v_taken;
  end if;
  if p_capacity is not null and p_capacity < v_taken then
    raise exception 'Zapisanych jest już % os. — limit nie może być mniejszy.', v_taken;
  end if;
  update sessions set cancelled = not p_open, owner_override = true, capacity = coalesce(p_capacity, capacity)
    where id = s.id;
  return s.id;
end;
$$;
revoke all on function admin_set_sauna_evening(date, boolean, int) from public, anon;
grant execute on function admin_set_sauna_evening(date, boolean, int) to authenticated;

-- Last definition: 0007. Only change: the key ownHours.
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
        'price', q.price, 'override', q.override, 'ownHours', q.own_hours, 'mine', q.mine, 'waiting', q.waiting, 'meWaiting', q.me_waiting,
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
               coalesce(s.own_hours, false) as own_hours,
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
revoke all on function app_sauna_evenings(date, int) from public;
grant execute on function app_sauna_evenings(date, int) to anon, authenticated;

-- Last definition: 0007. Changes: a day with its own hours keeps them and stays open (it takes only the new limit);
-- a day that was only switched or limited by hand (owner_override) takes the new hours of its weekday.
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
        raise exception 'Godziny otwarcia: koniec musi być później niż początek (tego samego dnia).';
      end if;
      insert into availability_rules (resource_id, weekday, start_time, end_time)
        values (v_zone, case when k = '0' then 7 else k::int end, t1, t2);
    end loop;
  end if;

  -- wieczory założone przez rezerwacje (nie ręcznie), jeszcze przed rozpoczęciem: nowy limit i godziny;
  -- dzień z własnymi godzinami (0075) zachowuje je i zostaje otwarty
  with ev as (
    select s.id, session_taken(s.id) as taken, w.starts_at as ws, w.ends_at as we
    from sessions s
    left join lateral sauna_rule_window(v_zone, s.evening_date, v_tz) w on true
    where s.service_id = v_service and s.kind = 'sauna_evening' and not s.owner_override and s.starts_at > now()
  ), upd as (
    update sessions s set
      capacity = greatest((select capacity from resources where id = v_zone), ev.taken),
      starts_at = case when s.own_hours then s.starts_at else coalesce(ev.ws, s.starts_at) end,
      ends_at = case when s.own_hours then s.ends_at else coalesce(ev.we, s.ends_at) end,
      cancelled = case when s.own_hours then s.cancelled else ev.ws is null and ev.taken = 0 end
    from ev where s.id = ev.id
    returning ev.ws, ev.taken, s.own_hours
  )
  select count(*) into v_kept from upd where ws is null and taken > 0 and not own_hours;

  -- dni otwarte, zamknięte albo z limitem ustawionym ręcznie, ale bez własnych godzin: tylko nowe godziny dnia tygodnia
  if p ? 'hours' then
    update sessions s set starts_at = w.starts_at, ends_at = w.ends_at
      from sessions x cross join lateral sauna_rule_window(v_zone, x.evening_date, v_tz) w
      where s.id = x.id and x.service_id = v_service and x.kind = 'sauna_evening' and x.owner_override and not x.own_hours
        and x.starts_at > now() and w.starts_at is not null;
  end if;

  return jsonb_build_object('keptWithGuests', v_kept);
end;
$$;
revoke all on function admin_save_sauna_settings(jsonb) from public, anon;
grant execute on function admin_save_sauna_settings(jsonb) to authenticated;

-- =====================================================================
-- Private rental only while the sauna is open
-- Working hours of p_days days from p_from: the day saved in sessions (own hours, switched or limited by hand, with guests),
-- otherwise the weekly hours. hours = null: the sauna is closed that day. No rows while the sauna is not configured.
create or replace function sauna_open_hours(p_from date, p_days int) returns table (day date, hours tstzrange)
language sql stable security definer set search_path = public as $$
  select x.d, case when s.id is null then case when w.starts_at is not null then tstzrange(w.starts_at, w.ends_at, '[)') end
                   when not s.cancelled then tstzrange(s.starts_at, s.ends_at, '[)') end
  from sauna_config() c
  cross join lateral (select p_from + i as d from generate_series(0, p_days - 1) i) x
  left join sessions s on s.service_id = c.service_id and s.kind = 'sauna_evening' and s.evening_date = x.d
  left join lateral sauna_rule_window(c.zone_id, x.d, c.tz) w on true
  where c.service_id is not null; -- sauna_config() gives a row of nulls when there is no sauna
$$;
revoke all on function sauna_open_hours(date, int) from public, anon, authenticated;

-- Last definition: 0073. Changes: the working hours of the sauna, for clients only; a day switched off by hand (0067) also stops
-- only clients - the owner often closes a day exactly because he has a private group.
create or replace function block_rental_on_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c closures;
  v_tz text := coalesce((select x.tz from sauna_config() x), 'Europe/Warsaw');
  v_date date := (lower(new.wanted) at time zone v_tz)::date;
  v_open tstzrange;
begin
  if event_overlaps(lower(new.wanted), upper(new.wanted)) then
    raise exception 'W tym terminie jest wydarzenie — wybierz inny dzień albo godzinę.';
  end if;
  if not is_owner() then
    if exists (select 1 from rental_closed_days() d where d && new.wanted) then
      raise exception 'Tego dnia sauna jest zamknięta — wybierz inny dzień.';
    end if;
    c := closure_hit('sauna', new.wanted);
    if c.id is not null then raise exception '%', closure_text(c); end if;
    perform rental_check_day_hours(new.wanted);
    select h.hours into v_open from sauna_open_hours(v_date, 1) h;
    if found and v_open is null then raise exception 'Tego dnia sauna jest nieczynna — wybierz inny dzień.'; end if;
    if found and not new.wanted <@ v_open then
      raise exception 'Tego dnia sauna jest czynna w godzinach %–% — wybierz inną godzinę.', to_char(lower(v_open) at time zone v_tz, 'HH24:MI'),
        case when (upper(v_open) at time zone v_tz)::date > v_date then '24:00' else to_char(upper(v_open) at time zone v_tz, 'HH24:MI') end;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function block_rental_on_event() from public, anon, authenticated;

-- Last definition: 0073. Only change: the time outside the working hours of the sauna is busy (nights merge into one range).
create or replace function app_rental() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb := rental_settings();
  v_zone uuid := (select zone_id from sauna_config());
  v_tz text := coalesce((select x.tz from sauna_config() x), 'Europe/Warsaw');
  v_from date := (now() at time zone v_tz)::date;
  v_days int := (s->>'maxDaysAhead')::int + 2; -- the whole calendar shown to the client
begin
  return jsonb_build_object(
    'enabled', coalesce((s->>'enabled')::boolean, true), 'intro', s->>'intro',
    'openFrom', s->>'openFrom', 'openTo', s->>'openTo', 'minHoursAhead', (s->>'minHoursAhead')::int, 'maxDaysAhead', (s->>'maxDaysAhead')::int,
    'hoursByDay', coalesce(s->'hoursByDay', '{}'::jsonb),
    'packages', coalesce((select jsonb_agg(e) from jsonb_array_elements(s->'packages') e where coalesce((e->>'visible')::boolean, true)), '[]'::jsonb),
    -- potwierdzone wynajmy, wydarzenia (0055), dni zamknięte ręcznie (0067), zamknięcia sauny (0073) i czas poza
    -- godzinami pracy sauny (0075); same godziny, bez nazw i nazwisk
    'busy', coalesce((select jsonb_agg(jsonb_build_object('start', lower(b.during), 'end', upper(b.during)) order by lower(b.during))
                      from (select rr.during from resource_reservations rr where rr.resource_id = v_zone and rr.active
                            union all
                            select tstzrange(e.starts_at, e.ends_at, '[)') from sessions e where e.kind = 'event' and not e.cancelled
                            union all
                            select d from rental_closed_days() d
                            union all
                            select unnest(o.off) from (
                              select tstzmultirange(tstzrange(v_from::timestamp at time zone v_tz, (v_from + v_days)::timestamp at time zone v_tz, '[)'))
                                     - coalesce(range_agg(h.hours), '{}'::tstzmultirange) as off
                              from sauna_open_hours(v_from, v_days) h having count(*) > 0) o
                            union all
                            select c.during from closures c where c.scope in ('all', 'sauna')) b
                      where b.during && tstzrange(now(), now() + make_interval(days => (s->>'maxDaysAhead')::int + 1), '[)')), '[]'::jsonb));
end;
$$;
revoke all on function app_rental() from public;
grant execute on function app_rental() to anon, authenticated;
