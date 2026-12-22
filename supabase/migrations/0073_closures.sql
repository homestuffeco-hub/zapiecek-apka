-- 0073_closures.sql - "edycja na maxa", batch 5 (22.12.2026): closures / holidays with a message for clients,
-- and private-rental hours per weekday. Rule of the builder: the owner sets everything himself, every number is a field.
--   * closures: the owner closes the whole venue ('all'), the massage rooms ('massage') or the sauna ('sauna') for a time range,
--     with a short message the client sees instead of a booking (e.g. "Wesołych Świąt!") and a private note for himself.
--     Inside a closure a client cannot book a massage (resource_reservations trigger), buy a ticket for an evening / event
--     (booking_items trigger) or send a private-rental request (block_rental_on_event). The owner still can: phone bookings
--     during a closure are his decision. app_availability and app_rental list closures as busy time, so the app hides those
--     hours also in older versions; app_closures gives the list with messages for a banner; admin_* functions manage them.
--     Saving a closure over existing client bookings is refused with errcode ZC001 and the counts (the app asks);
--     force: true saves anyway, the owner moves or cancels those bookings himself.
--   * rental hours per weekday: rental_settings()->'hoursByDay' = {"1": ["12:00", "20:00"], "7": null, ...}
--     (ISO weekday as the key, 1 = Monday ... 7 = Sunday). A missing day = the general openFrom/openTo, null = no rental that day.
--     Checked on every client request (block_rental_on_event), echoed by app_rental, validated by admin_save_rental_settings
--     (each day must fit inside the general hours). Old apps send no such key: the saved hours are kept, trimmed to the
--     general hours being saved (a day left with no time inside them drops back to the general hours).
-- Older apps keep working: new JSON keys are optional, existing keys keep their shape.

-- =====================================================================
-- Closures
create table if not exists closures (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id),
  scope text not null check (scope in ('all', 'massage', 'sauna')),
  during tstzrange not null check (not isempty(during)),
  message text not null default '' check (char_length(message) <= 200), -- shown to clients
  note text not null default '' check (char_length(note) <= 200),       -- owner's private note
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table closures is 'Closures / holidays set by the owner (0073): scope all | massage | sauna, message for clients, private note. Access only through functions.';
alter table closures enable row level security;
revoke all on closures from anon, authenticated;
create index if not exists closures_location_idx on closures (location_id);
create index if not exists closures_during_idx on closures using gist (during);

-- First closure of the given kind ('massage' | 'sauna'; 'all' always counts) overlapping the range; a null row when none.
create or replace function closure_hit(p_kind text, p_during tstzrange) returns closures
language sql stable security definer set search_path = public as $$
  select * from closures c
  where c.scope in ('all', p_kind) and c.during && p_during
  order by lower(c.during), c.id limit 1;
$$;
revoke all on function closure_hit(text, tstzrange) from public, anon, authenticated;

-- What the client reads when a closure refuses the booking.
create or replace function closure_text(c closures) returns text
language sql immutable set search_path = public as $$
  select case when c.message <> '' then 'W tym terminie nie przyjmujemy rezerwacji. ' || c.message
              when c.scope = 'massage' then 'W tym terminie gabinety masażu są nieczynne — wybierz inny dzień.'
              else 'W tym terminie sauna jest nieczynna — wybierz inny dzień.' end;
$$;
revoke all on function closure_text(closures) from public, anon, authenticated;

-- One closure as the Panel sees it (app_closures drops the note).
create or replace function closure_json(c closures) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('id', c.id, 'scope', c.scope, 'start', lower(c.during), 'end', upper(c.during),
                            'message', c.message, 'note', c.note);
$$;
revoke all on function closure_json(closures) from public, anon, authenticated;

-- =====================================================================
-- Rental hours per weekday
-- ["HH:MM", "HH:MM"] for the day (the general hours when the day has no entry) or JSON null = no rental that day.
create or replace function rental_day_hours(p_date date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb := rental_settings();
  hb jsonb := coalesce(s->'hoursByDay', '{}'::jsonb);
  k text := to_char(p_date, 'ID');
begin
  if jsonb_typeof(hb) <> 'object' or not (hb ? k) then
    return jsonb_build_array(s->>'openFrom', s->>'openTo');
  end if;
  if jsonb_typeof(hb->k) = 'null' then return 'null'::jsonb; end if;
  return hb->k;
end;
$$;
revoke all on function rental_day_hours(date) from public, anon, authenticated;

-- Refuses a rental outside the hours of its day (day counted in Poland).
create or replace function rental_check_day_hours(p_during tstzrange) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  v_date date := (lower(p_during) at time zone 'Europe/Warsaw')::date;
  h jsonb := rental_day_hours(v_date);
begin
  if jsonb_typeof(h) = 'null' then
    raise exception 'W tym dniu nie wynajmujemy sauny — wybierz inny dzień.';
  end if;
  if lower(p_during) < (v_date + (h->>0)::time) at time zone 'Europe/Warsaw'
     or upper(p_during) > (v_date + (h->>1)::time) at time zone 'Europe/Warsaw' then
    raise exception 'W tym dniu wynajem jest możliwy w godzinach %–% — wybierz inną godzinę.', h->>0, h->>1;
  end if;
end;
$$;
revoke all on function rental_check_day_hours(tstzrange) from public, anon, authenticated;

-- =====================================================================
-- Triggers: clients are stopped, the owner (and system work without a user) passes.
create or replace function closure_block_reservation() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c closures;
begin
  if auth.uid() is null or is_owner() or not new.active then return new; end if;
  if (select r.kind from resources r where r.id = new.resource_id) = 'massage_room' then
    c := closure_hit('massage', new.during);
    if c.id is not null then raise exception '%', closure_text(c); end if;
  end if;
  return new;
end;
$$;
revoke all on function closure_block_reservation() from public, anon, authenticated;
create or replace trigger resource_reservations_closure_block
  before insert or update of resource_id, during on resource_reservations
  for each row execute function closure_block_reservation();

create or replace function closure_block_ticket() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c closures;
  s sessions;
begin
  if auth.uid() is null or is_owner() then return new; end if;
  select * into s from sessions where id = new.session_id;
  if found then
    c := closure_hit('sauna', tstzrange(s.starts_at, s.ends_at, '[)'));
    if c.id is not null then raise exception '%', closure_text(c); end if;
  end if;
  return new;
end;
$$;
revoke all on function closure_block_ticket() from public, anon, authenticated;
create or replace trigger booking_items_closure_block before insert on booking_items
  for each row when (new.session_id is not null) execute function closure_block_ticket();

-- Last definition: 0067. The event and closed-day checks stay for everyone (the owner too). New: closures and the hours
-- of the weekday, for clients only (also without an account - the request form works without login; the owner's own
-- entries, admin_add_rental, pass). The trigger venue_inquiries_event_block (0038) stays as it is.
create or replace function block_rental_on_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c closures;
begin
  if event_overlaps(lower(new.wanted), upper(new.wanted)) then
    raise exception 'W tym terminie jest wydarzenie — wybierz inny dzień albo godzinę.';
  end if;
  if exists (select 1 from rental_closed_days() d where d && new.wanted) then
    raise exception 'Tego dnia sauna jest zamknięta — wybierz inny dzień.';
  end if;
  if not is_owner() then
    c := closure_hit('sauna', new.wanted);
    if c.id is not null then raise exception '%', closure_text(c); end if;
    perform rental_check_day_hours(new.wanted);
  end if;
  return new;
end;
$$;
revoke all on function block_rental_on_event() from public, anon, authenticated;

-- =====================================================================
-- Client: upcoming closures (a year ahead) with the message, without the owner's note.
create or replace function app_closures() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(closure_json(c) - 'note' order by lower(c.during), c.id), '[]'::jsonb)
  from closures c
  where upper(c.during) > now() and lower(c.during) < now() + interval '1 year';
$$;
revoke all on function app_closures() from public;
grant execute on function app_closures() to anon, authenticated;

-- Owner: closures from the last 30 days on, with notes.
create or replace function admin_closures() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((select jsonb_agg(closure_json(c) order by lower(c.during), c.id)
                   from closures c where upper(c.during) > now() - interval '30 days'), '[]'::jsonb);
end;
$$;
revoke all on function admin_closures() from public, anon;
grant execute on function admin_closures() to authenticated;

-- Owner. p = {id?, scope, start, end (exclusive), message, note, force?}. Returns the closure as admin_closures shows it.
-- Without force a range that already holds client bookings is refused with errcode ZC001 and the counts.
create or replace function admin_save_closure(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_scope text := coalesce(p->>'scope', '');
  v_start timestamptz;
  v_end timestamptz;
  v_message text := btrim(coalesce(p->>'message', ''));
  v_note text := btrim(coalesce(p->>'note', ''));
  v_force boolean := coalesce((p->>'force')::boolean, false);
  v_during tstzrange;
  v_massages int := 0;
  v_tickets int := 0;
  v_rentals int := 0;
  v_parts text[] := '{}';
  c closures;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  if v_scope not in ('all', 'massage', 'sauna') then
    raise exception 'Wybierz, czego dotyczy zamknięcie: cały obiekt, gabinety albo sauna.';
  end if;
  begin
    v_start := nullif(btrim(coalesce(p->>'start', '')), '')::timestamptz;
    v_end := nullif(btrim(coalesce(p->>'end', '')), '')::timestamptz;
  exception when others then
    raise exception 'Podaj początek i koniec zamknięcia.';
  end;
  if v_start is null or v_end is null then raise exception 'Podaj początek i koniec zamknięcia.'; end if;
  if v_end <= v_start then raise exception 'Koniec zamknięcia musi być po początku.'; end if;
  if v_end - v_start > interval '92 days' then raise exception 'Zamknięcie może trwać najwyżej 92 dni.'; end if;
  if v_end <= now() then raise exception 'To zamknięcie już minęło.'; end if;
  if char_length(v_message) > 200 then raise exception 'Komunikat dla klientów może mieć najwyżej 200 znaków.'; end if;
  if char_length(v_note) > 200 then raise exception 'Notatka może mieć najwyżej 200 znaków.'; end if;
  if nullif(btrim(coalesce(p->>'id', '')), '') is not null and (v_id is null or not exists (select 1 from closures where id = v_id)) then
    raise exception 'Nie ma takiego zamknięcia.';
  end if;
  v_during := tstzrange(v_start, v_end, '[)');

  if not v_force then
    if v_scope in ('all', 'massage') then
      -- massages: bookings with a service that hold a massage room in the range (buffer rows share the booking; venue rentals have no service)
      select count(distinct rr.booking_id) into v_massages
        from resource_reservations rr
        join bookings b on b.id = rr.booking_id
        join resources r on r.id = rr.resource_id
        where rr.active and r.kind = 'massage_room' and b.status in ('pending', 'confirmed') and rr.during && v_during
          and exists (select 1 from booking_items bi where bi.booking_id = b.id and bi.service_id is not null and bi.session_id is null);
    end if;
    if v_scope in ('all', 'sauna') then
      select count(*) into v_tickets
        from booking_items bi
        join bookings b on b.id = bi.booking_id
        join sessions s on s.id = bi.session_id
        where b.status <> 'cancelled' and not s.cancelled and tstzrange(s.starts_at, s.ends_at, '[)') && v_during;
      select count(*) into v_rentals
        from venue_inquiries q
        where q.kind = 'sauna' and q.status in ('new', 'offer_sent', 'accepted') and q.wanted && v_during;
    end if;
    if v_massages > 0 then v_parts := v_parts || (v_massages || ' ' || pl_plural(v_massages, 'masaż', 'masaże', 'masaży')); end if;
    if v_tickets > 0 then v_parts := v_parts || (v_tickets || ' ' || pl_plural(v_tickets, 'bilet', 'bilety', 'biletów')); end if;
    if v_rentals > 0 then v_parts := v_parts || (v_rentals || ' ' || pl_plural(v_rentals, 'wynajem', 'wynajmy', 'wynajmów')); end if;
    if cardinality(v_parts) > 0 then
      raise exception 'W tym terminie są już rezerwacje: %. Zapisz mimo to, jeśli sam je przeniesiesz albo odwołasz.', array_to_string(v_parts, ', ')
        using errcode = 'ZC001';
    end if;
  end if;

  if v_id is null then
    insert into closures (location_id, scope, during, message, note)
      values (current_location(), v_scope, v_during, v_message, v_note)
      returning * into c;
  else
    update closures set scope = v_scope, during = v_during, message = v_message, note = v_note, updated_at = now()
      where id = v_id
      returning * into c;
  end if;
  return closure_json(c);
end;
$$;
revoke all on function admin_save_closure(jsonb) from public, anon;
grant execute on function admin_save_closure(jsonb) to authenticated;

create or replace function admin_delete_closure(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  delete from closures where id = p_id;
  if not found then raise exception 'Nie ma takiego zamknięcia.'; end if;
end;
$$;
revoke all on function admin_delete_closure(uuid) from public, anon;
grant execute on function admin_delete_closure(uuid) to authenticated;

-- =====================================================================
-- Last definition: 0072. Only change: a closure of the rooms ('all' / 'massage') is one busy entry per active massage room
-- (therapistId null, no breakMin), so the app hides those hours like a blocked room.
create or replace function app_availability(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  win tstzrange;
begin
  if p_to <= p_from or p_to - p_from > interval '62 days' then
    raise exception 'Zakres dat musi mieć od 1 minuty do 62 dni';
  end if;
  win := tstzrange(p_from, p_to, '[)');
  return jsonb_build_object(
    'busy', coalesce((
      select jsonb_agg(x order by x->>'start') from (
        select jsonb_build_object('roomId', rr.resource_id, 'therapistId', rr.provider_id,
                                  'start', lower(rr.during), 'end', upper(rr.during))
               || case when rr.provider_id is null then '{}'::jsonb
                       else jsonb_build_object('breakMin', massage_break(rr.provider_id, booking_variant(rr.booking_id))) end as x
        from resource_reservations rr where rr.active and rr.during && win
        union all
        select jsonb_build_object('roomId', null, 'therapistId', e.provider_id,
                                  'start', lower(e.during), 'end', upper(e.during))
        from availability_exceptions e where e.provider_id is not null and e.during && win
        union all
        -- 0073: closures of the rooms
        select jsonb_build_object('roomId', r.id, 'therapistId', null,
                                  'start', lower(c.during), 'end', upper(c.during))
        from closures c join resources r on r.kind = 'massage_room' and r.active
        where c.scope in ('all', 'massage') and c.during && win
      ) q), '[]'::jsonb),
    'shifts', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'therapistId', s.provider_id,
                                          'start', lower(s.during), 'end', upper(s.during)) order by lower(s.during))
      from provider_shifts s where s.during && win), '[]'::jsonb),
    'rules', massage_rules() || jsonb_build_object('breaks', coalesce((
      select jsonb_agg(jsonb_build_object('therapistId', b.provider_id, 'variantId', b.variant_id, 'minutes', b.minutes)) from massage_breaks b), '[]'::jsonb))
      || jsonb_build_object('therapists', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'leadMin', p.rules->'leadMin', 'maxPerDay', p.rules->'maxPerDay'))
      from providers p where p.rules <> '{}'::jsonb), '[]'::jsonb))
  );
end;
$$;
revoke all on function app_availability(timestamptz, timestamptz) from public;
grant execute on function app_availability(timestamptz, timestamptz) to anon, authenticated;

-- Last definition: 0028. Only change: hoursByDay (empty = every day the general hours).
create or replace function rental_defaults() returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object(
    'enabled', true,
    'intro', 'Sauna tylko dla Twojej grupy — urodziny, wieczór panieński, spotkanie z przyjaciółmi. Wybierz, co chcesz wynająć, policz cenę i wyślij prośbę o termin. Potwierdzimy go telefonicznie albo w aplikacji.',
    'openFrom', '10:00', 'openTo', '23:00', 'minHoursAhead', 24, 'maxDaysAhead', 180,
    'hoursByDay', '{}'::jsonb,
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
revoke all on function rental_defaults() from public, anon, authenticated;

-- Last definition: 0067. Changes: hoursByDay for the app, closures of the sauna ('all' / 'sauna') among the busy hours
-- (same shape as the other busy items, so older apps hide them too).
create or replace function app_rental() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb := rental_settings();
  v_zone uuid := (select zone_id from sauna_config());
begin
  return jsonb_build_object(
    'enabled', coalesce((s->>'enabled')::boolean, true), 'intro', s->>'intro',
    'openFrom', s->>'openFrom', 'openTo', s->>'openTo', 'minHoursAhead', (s->>'minHoursAhead')::int, 'maxDaysAhead', (s->>'maxDaysAhead')::int,
    'hoursByDay', coalesce(s->'hoursByDay', '{}'::jsonb),
    'packages', coalesce((select jsonb_agg(e) from jsonb_array_elements(s->'packages') e where coalesce((e->>'visible')::boolean, true)), '[]'::jsonb),
    -- potwierdzone wynajmy, wydarzenia (0055), dni zamknięte ręcznie (0067) i zamknięcia sauny (0073); same godziny, bez nazw i nazwisk
    'busy', coalesce((select jsonb_agg(jsonb_build_object('start', lower(b.during), 'end', upper(b.during)) order by lower(b.during))
                      from (select rr.during from resource_reservations rr where rr.resource_id = v_zone and rr.active
                            union all
                            select tstzrange(e.starts_at, e.ends_at, '[)') from sessions e where e.kind = 'event' and not e.cancelled
                            union all
                            select d from rental_closed_days() d
                            union all
                            select c.during from closures c where c.scope in ('all', 'sauna')) b
                      where b.during && tstzrange(now(), now() + make_interval(days => (s->>'maxDaysAhead')::int + 1), '[)')), '[]'::jsonb));
end;
$$;
revoke all on function app_rental() from public;
grant execute on function app_rental() to anon, authenticated;

-- Last definition: 0028. Only change: hoursByDay - an object keyed '1'..'7' (ISO weekday), each value null (no rental)
-- or ["HH:MM", "HH:MM"] inside the general hours being saved. A missing key keeps the saved hours, trimmed to the new
-- general hours (old apps send none).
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
  v_hb jsonb;
  v_day text; v_val jsonb; v_f time; v_t time;
  v_days text[] := array['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'];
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
  -- 0073: hours per weekday
  if p ? 'hoursByDay' then
    if jsonb_typeof(p->'hoursByDay') <> 'object' then raise exception 'Godziny na dni tygodnia mają zły format.'; end if;
    v_hb := '{}'::jsonb;
    for v_day, v_val in select key, value from jsonb_each(p->'hoursByDay') loop
      if v_day !~ '^[1-7]$' then raise exception 'Godziny na dni tygodnia mają zły format.'; end if;
      if jsonb_typeof(v_val) = 'null' then
        v_hb := v_hb || jsonb_build_object(v_day, 'null'::jsonb);
        continue;
      end if;
      if jsonb_typeof(v_val) <> 'array' or jsonb_array_length(v_val) <> 2
         or jsonb_typeof(v_val->0) <> 'string' or jsonb_typeof(v_val->1) <> 'string' then
        raise exception 'Godziny dla dnia „%” są nieprawidłowe.', v_days[v_day::int];
      end if;
      begin
        v_f := (v_val->>0)::time;
        v_t := (v_val->>1)::time;
      exception when others then
        raise exception 'Godziny dla dnia „%” są nieprawidłowe.', v_days[v_day::int];
      end;
      if v_f >= v_t then raise exception 'Godziny dla dnia „%” są nieprawidłowe.', v_days[v_day::int]; end if;
      if v_f < v_from or v_t > v_to then
        raise exception 'Godziny dla dnia „%” muszą mieścić się w ogólnych godzinach wynajmu %–%.',
          v_days[v_day::int], to_char(v_from, 'HH24:MI'), to_char(v_to, 'HH24:MI');
      end if;
      v_hb := v_hb || jsonb_build_object(v_day, jsonb_build_array(to_char(v_f, 'HH24:MI'), to_char(v_t, 'HH24:MI')));
    end loop;
  else
    -- No key (an older app, or only the general hours changed): the saved days stay, trimmed to the general hours being
    -- saved, so app_rental never advertises hours that submit_private_sauna refuses. A day left with no time inside them
    -- drops back to the general hours; null (no rental that day) stays.
    v_hb := '{}'::jsonb;
    for v_day, v_val in select key, value from jsonb_each(case when jsonb_typeof(cur->'hoursByDay') = 'object' then cur->'hoursByDay' else '{}'::jsonb end) loop
      if jsonb_typeof(v_val) <> 'array' then
        v_hb := v_hb || jsonb_build_object(v_day, v_val);
        continue;
      end if;
      v_f := greatest((v_val->>0)::time, v_from);
      v_t := least((v_val->>1)::time, v_to);
      if v_f < v_t then
        v_hb := v_hb || jsonb_build_object(v_day, jsonb_build_array(to_char(v_f, 'HH24:MI'), to_char(v_t, 'HH24:MI')));
      end if;
    end loop;
  end if;
  v := jsonb_build_object(
    'enabled', coalesce((p->>'enabled')::boolean, (cur->>'enabled')::boolean, true),
    'intro', v_intro, 'openFrom', to_char(v_from, 'HH24:MI'), 'openTo', to_char(v_to, 'HH24:MI'),
    'minHoursAhead', coalesce(rental_int(p, 'minHoursAhead', 'Najpóźniej przed terminem (h)', 0, 168), (cur->>'minHoursAhead')::int),
    'maxDaysAhead', coalesce(rental_int(p, 'maxDaysAhead', 'Najdalej do przodu (dni)', 7, 365), (cur->>'maxDaysAhead')::int),
    'hoursByDay', v_hb,
    'packages', v_pk);
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{rental}', v) where id = current_location();
  return v;
end;
$$;
revoke all on function admin_save_rental_settings(jsonb) from public, anon;
grant execute on function admin_save_rental_settings(jsonb) to authenticated;
