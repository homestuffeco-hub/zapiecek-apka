-- 0032_google_calendar.sql — kalendarz Google w obie strony (10.12.2026)
--
-- Jak to działa:
-- • Konto usługi Google (robot) ma dostęp do kalendarzy, które Paweł i masażyści mu UDOSTĘPNILI
--   („Udostępnij określonym osobom” → e-mail robota → „Wprowadzanie zmian w wydarzeniach”).
--   Bez logowania OAuth i bez weryfikacji Google.
-- • Baza zapisuje, co trzeba zmienić (calendar_jobs), a co minutę calendar_tick() wysyła paczkę zmian
--   do funkcji serwerowej `calendar-sync` (Supabase Edge Function), która trzyma klucz Google i rozmawia z Google.
--   Odpowiedź odbiera kolejne calendar_tick() (jak powiadomienia push — pg_net, bez kluczy w bazie).
-- • Do kalendarza Pawła: masaże, wieczory w saunie (gdy są goście), wydarzenia, wynajmy — każdy rodzaj do wyłączenia.
--   Do kalendarza masażysty: jego masaże.
-- • Z kalendarza masażysty: zajęte terminy (bez treści — tylko godziny) → availability_exceptions (source = 'google')
--   → blokują jego godziny w aplikacji (app_availability i book_appointment już uwzględniają te wyjątki).
-- • W kalendarzu NIE ma uwag klienta ani informacji o zdrowiu — zostają w aplikacji.

-- =====================================================================
-- TABELE
-- =====================================================================
alter table availability_exceptions add column if not exists source text;
create index if not exists availability_exceptions_provider_source on availability_exceptions (provider_id, source);

create table if not exists calendar_targets (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id) on delete cascade,
  kind text not null check (kind in ('owner', 'provider')),
  provider_id uuid unique references providers(id) on delete cascade,
  calendar_id text not null check (length(calendar_id) between 3 and 254),
  send jsonb not null default '{"massage": true, "sauna": true, "event": true, "rental": true}',
  status text not null default 'pending' check (status in ('pending', 'ok', 'no_access', 'error')),
  last_error text,
  last_ok_at timestamptz,
  last_pull_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'provider') = (provider_id is not null))
);
create unique index if not exists calendar_targets_one_owner on calendar_targets (location_id) where kind = 'owner';

-- Co już zapisaliśmy w Google (żeby nie wysyłać tego samego i wiedzieć, co usunąć).
create table if not exists calendar_events (
  calendar_id text not null,
  event_id text not null,
  kind text not null check (kind in ('booking', 'session', 'rental')),
  ref uuid not null,
  hash text not null,
  synced_at timestamptz not null default now(),
  primary key (calendar_id, event_id)
);
create index if not exists calendar_events_ref on calendar_events (kind, ref);

-- Kolejka zmian: jeden wiersz na rezerwację / sesję / wynajem; version rośnie przy każdej zmianie.
create table if not exists calendar_jobs (
  kind text not null check (kind in ('booking', 'session', 'rental')),
  ref uuid not null,
  version int not null default 1,
  run_after timestamptz not null default now(),
  attempts int not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  primary key (kind, ref)
);
create index if not exists calendar_jobs_due on calendar_jobs (run_after);

-- Wysłane paczki (pg_net) — odpowiedź odbiera calendar_process_responses().
create table if not exists calendar_requests (
  request_id bigint primary key,
  jobs jsonb not null default '[]',
  pulls jsonb not null default '[]',
  sent_at timestamptz not null default now(),
  processed_at timestamptz
);

alter table calendar_targets enable row level security;
alter table calendar_events enable row level security;
alter table calendar_jobs enable row level security;
alter table calendar_requests enable row level security;
-- brak zasad = brak dostępu z API; wszystko przez funkcje
revoke all on calendar_targets, calendar_events, calendar_jobs, calendar_requests from anon, authenticated;

-- =====================================================================
-- POMOCNICZE (wewnętrzne)
-- =====================================================================
create or replace function calendar_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select settings->'calendar' from locations where id = current_location()), '{}'::jsonb);
$$;

create or replace function calendar_function_url() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(calendar_settings()->>'functionUrl',
                  'https://giqiqimtvrnkifsvnvrv.supabase.co/functions/v1/calendar-sync');
$$;

-- Wspólny sekret bazy i funkcji serwerowej (Supabase Vault: nazwa 'calendar_sync_secret').
create or replace function calendar_secret() returns text
language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  if to_regclass('vault.decrypted_secrets') is null then return null; end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into v using 'calendar_sync_secret';
  return v;
exception when others then
  return null;
end;
$$;

-- Funkcja serwerowa pyta, czy nagłówek od bazy jest prawdziwy (sam sekret zna tylko baza).
create or replace function calendar_check_secret(p_secret text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v text := calendar_secret();
begin
  return v is not null and length(coalesce(p_secret, '')) >= 32 and p_secret = v;
end;
$$;

create or replace function calendar_normalize_id(p text) returns text
language plpgsql immutable set search_path = public as $$
declare v text := lower(btrim(coalesce(p, '')));
begin
  if v = '' then return null; end if;
  if length(v) > 254 or v !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Podaj adres kalendarza Google — zwykle Twój Gmail, np. jan.kowalski@gmail.com';
  end if;
  return v;
end;
$$;

create or replace function calendar_hex(p uuid) returns text
language sql immutable set search_path = public as $$ select replace(p::text, '-', '') $$;

-- Identyfikator wydarzenia w Google: tylko znaki 0-9 a-v (base32hex), 5–1024 znaków.
create or replace function calendar_event_id(p_kind text, p_ref uuid) returns text
language sql immutable set search_path = public as $$
  select 'k' || case p_kind when 'booking' then 'b' when 'session' then 'c' else 'd' end || calendar_hex(p_ref);
$$;

create or replace function calendar_time(p timestamptz) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('dateTime', to_char(p at time zone 'Europe/Warsaw', 'YYYY-MM-DD"T"HH24:MI:SS'),
                            'timeZone', 'Europe/Warsaw');
$$;

create or replace function calendar_event_json(p_summary text, p_description text, p_start timestamptz, p_end timestamptz,
                                               p_kind text, p_ref uuid) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'summary', left(p_summary, 250),
    'description', left(p_description, 4000),
    'location', 'Sauna Zapiecek, ul. Podgórna 11, 16-010 Studzianki',
    'start', calendar_time(p_start),
    'end', calendar_time(p_end),
    'status', 'confirmed',
    'transparency', 'opaque',
    'extendedProperties', jsonb_build_object('private', jsonb_build_object('zapiecek', '1', 'kind', p_kind, 'ref', p_ref::text)));
$$;

-- Krótki podpis klienta: „Jan K.”
create or replace function calendar_short_name(p_name text) returns text
language sql immutable set search_path = public as $$
  select case
    when coalesce(btrim(p_name), '') = '' then 'Gość'
    when position(' ' in btrim(p_name)) = 0 then btrim(p_name)
    else split_part(btrim(p_name), ' ', 1) || ' ' || upper(left(split_part(btrim(p_name), ' ', 2), 1)) || '.'
  end;
$$;

-- Docelowy stan w Google dla jednej rezerwacji / sesji / wynajmu: [{calendarId, eventId, event}]
create or replace function calendar_desired(p_kind text, p_ref uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  t_owner calendar_targets;
  t_prov calendar_targets;
  b record;
  se record;
  vi record;
  v_out jsonb := '[]'::jsonb;
  v_title text;
  v_client text;
  v_phone text;
  v_prov uuid;
  v_prov_name text;
  v_start timestamptz;
  v_end timestamptz;
  v_seats int;
  v_desc text;
  v_eid text := calendar_event_id(p_kind, p_ref);
  v_foot text := E'\n\nWpis z aplikacji Sauna Zapiecek — zmiany rób w aplikacji, nie tutaj.';
begin
  select * into t_owner from calendar_targets where kind = 'owner' limit 1;

  if p_kind = 'booking' then
    select bk.*, coalesce(nullif(btrim(bk.booked_for_name), ''), nullif(btrim(p.full_name), ''), 'Gość') as client_name, p.phone as client_phone
      into b
    from bookings bk left join profiles p on p.id = bk.client_id where bk.id = p_ref;
    if b.id is null or b.status = 'cancelled' or booking_kind(p_ref) <> 'masaz' then return v_out; end if;
    v_start := booking_start(p_ref); v_end := booking_end(p_ref);
    if v_start is null or v_end is null then return v_out; end if;
    v_prov := booking_provider(p_ref);
    select display_name into v_prov_name from providers where id = v_prov;
    v_title := coalesce(booking_title(p_ref), 'Masaż');
    v_client := calendar_short_name(b.client_name);
    v_phone := nullif(btrim(coalesce(b.client_phone, '')), '');
    v_desc := 'Klient: ' || b.client_name || coalesce(E'\nTelefon: ' || v_phone, '')
              || coalesce(E'\nMasażysta: ' || v_prov_name, '')
              || E'\nUwagi do wizyty: w aplikacji (Plan dnia).' || v_foot;
    select * into t_prov from calendar_targets where kind = 'provider' and provider_id = v_prov;
    if t_prov.id is not null then
      v_out := v_out || jsonb_build_array(jsonb_build_object('calendarId', t_prov.calendar_id, 'eventId', v_eid,
        'event', calendar_event_json('💆 ' || v_title || ' — ' || v_client, v_desc, v_start, v_end, p_kind, p_ref)));
    end if;
    if t_owner.id is not null and coalesce((t_owner.send->>'massage')::boolean, true)
       and t_owner.calendar_id is distinct from t_prov.calendar_id then
      v_out := v_out || jsonb_build_array(jsonb_build_object('calendarId', t_owner.calendar_id, 'eventId', v_eid,
        'event', calendar_event_json('💆 ' || v_title || coalesce(' (' || v_prov_name || ')', '') || ' — ' || v_client,
                                     v_desc, v_start, v_end, p_kind, p_ref)));
    end if;
    return v_out;
  end if;

  if p_kind = 'session' then
    if t_owner.id is null then return v_out; end if;
    select * into se from sessions where id = p_ref;
    if se.id is null or se.cancelled then return v_out; end if;
    select coalesce(sum(bi.seats), 0) into v_seats
    from booking_items bi join bookings bk on bk.id = bi.booking_id
    where bi.session_id = p_ref and bk.status not in ('cancelled');
    if se.kind = 'sauna_evening' then
      if v_seats = 0 or not coalesce((t_owner.send->>'sauna')::boolean, true) then return v_out; end if;
      v_title := '🔥 Wieczór w saunie · ' || v_seats || ' os.';
      v_desc := 'Zapisanych osób: ' || v_seats || ' z ' || se.capacity || '. Lista gości: Panel → Sauna.' || v_foot;
    else
      if not coalesce((t_owner.send->>'event')::boolean, true) then return v_out; end if;
      v_title := '✨ ' || coalesce(se.title, 'Wydarzenie') || ' · ' || v_seats || '/' || se.capacity || ' miejsc';
      v_desc := 'Sprzedane miejsca: ' || v_seats || ' z ' || se.capacity || '. Lista gości: Panel → Wydarzenia.' || v_foot;
    end if;
    return jsonb_build_array(jsonb_build_object('calendarId', t_owner.calendar_id, 'eventId', v_eid,
      'event', calendar_event_json(v_title, v_desc, se.starts_at, se.ends_at, p_kind, p_ref)));
  end if;

  if p_kind = 'rental' then
    if t_owner.id is null or not coalesce((t_owner.send->>'rental')::boolean, true) then return v_out; end if;
    select * into vi from venue_inquiries where id = p_ref;
    if vi.id is null or vi.status <> 'accepted' or vi.wanted is null then return v_out; end if;
    if vi.booking_id is not null and exists (select 1 from bookings where id = vi.booking_id and status = 'cancelled') then
      return v_out;
    end if;
    v_title := case when vi.kind = 'sauna' then '🧖 Sauna na wyłączność' else '🏡 Wynajem obiektu' end
               || ' — ' || calendar_short_name(vi.contact_name) || coalesce(' · ' || vi.people || ' os.', '');
    v_desc := 'Kontakt: ' || vi.contact_name || coalesce(E'\nTelefon: ' || nullif(btrim(coalesce(vi.phone, '')), ''), '')
              || coalesce(E'\nCena: ' || coalesce(vi.price, vi.quote)::text || ' zł', '')
              || E'\nSzczegóły: Panel → Zapytania.' || v_foot;
    return jsonb_build_array(jsonb_build_object('calendarId', t_owner.calendar_id, 'eventId', v_eid,
      'event', calendar_event_json(v_title, v_desc, lower(vi.wanted), upper(vi.wanted), p_kind, p_ref)));
  end if;

  return v_out;
end;
$$;

-- =====================================================================
-- KOLEJKA ZMIAN
-- =====================================================================
create or replace function calendar_enqueue(p_kind text, p_ref uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_ref is null or not exists (select 1 from calendar_targets) then return; end if;
  insert into calendar_jobs (kind, ref) values (p_kind, p_ref)
  on conflict (kind, ref) do update
    set version = calendar_jobs.version + 1, run_after = least(calendar_jobs.run_after, now()), attempts = 0, last_error = null;
end;
$$;

-- Wszystko od wczoraj do pół roku naprzód (po dodaniu albo zmianie kalendarza).
create or replace function calendar_resync_all() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; c int;
begin
  if not exists (select 1 from calendar_targets) then return 0; end if;
  insert into calendar_jobs (kind, ref)
  select distinct 'booking', rr.booking_id from resource_reservations rr join bookings bk on bk.id = rr.booking_id
  where rr.provider_id is not null and rr.active and upper(rr.during) > now() - interval '1 day' and bk.status <> 'cancelled'
  on conflict (kind, ref) do update set version = calendar_jobs.version + 1, run_after = now(), attempts = 0, last_error = null;
  get diagnostics c = row_count; n := n + c;
  insert into calendar_jobs (kind, ref)
  select 'session', se.id from sessions se
  where not se.cancelled and se.ends_at > now() - interval '1 day' and se.starts_at < now() + interval '184 days'
  on conflict (kind, ref) do update set version = calendar_jobs.version + 1, run_after = now(), attempts = 0, last_error = null;
  get diagnostics c = row_count; n := n + c;
  insert into calendar_jobs (kind, ref)
  select 'rental', vi.id from venue_inquiries vi
  where vi.status = 'accepted' and vi.wanted is not null and upper(vi.wanted) > now() - interval '1 day'
  on conflict (kind, ref) do update set version = calendar_jobs.version + 1, run_after = now(), attempts = 0, last_error = null;
  get diagnostics c = row_count; n := n + c;
  return n;
end;
$$;

-- Wyzwalacze: każda zmiana → do kolejki. Błąd NIGDY nie blokuje rezerwacji.
create or replace function calendar_on_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare s uuid;
begin
  begin
    perform calendar_enqueue('booking', new.id);
    for s in select distinct bi.session_id from booking_items bi where bi.booking_id = new.id and bi.session_id is not null loop
      perform calendar_enqueue('session', s);
    end loop;
  exception when others then null;
  end;
  return new;
end;
$$;

create or replace function calendar_on_booking_item() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform calendar_enqueue('booking', new.booking_id);
    if new.session_id is not null then perform calendar_enqueue('session', new.session_id); end if;
  exception when others then null;
  end;
  return new;
end;
$$;

create or replace function calendar_on_reservation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if new.provider_id is not null then perform calendar_enqueue('booking', new.booking_id); end if;
  exception when others then null;
  end;
  return new;
end;
$$;

create or replace function calendar_on_session() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform calendar_enqueue('session', new.id);
  exception when others then null;
  end;
  return new;
end;
$$;

create or replace function calendar_on_inquiry() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if new.status = 'accepted' or (tg_op = 'UPDATE' and old.status = 'accepted') then
      perform calendar_enqueue('rental', new.id);
    end if;
  exception when others then null;
  end;
  return new;
end;
$$;

create or replace function calendar_on_target() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform calendar_resync_all();
  return null;
end;
$$;

drop trigger if exists calendar_booking on bookings;
create trigger calendar_booking after insert or update of status on bookings
  for each row execute function calendar_on_booking();
drop trigger if exists calendar_booking_item on booking_items;
create trigger calendar_booking_item after insert on booking_items
  for each row execute function calendar_on_booking_item();
drop trigger if exists calendar_reservation on resource_reservations;
create trigger calendar_reservation after insert or update of during, active, provider_id on resource_reservations
  for each row execute function calendar_on_reservation();
drop trigger if exists calendar_session on sessions;
create trigger calendar_session after insert or update on sessions
  for each row execute function calendar_on_session();
drop trigger if exists calendar_inquiry on venue_inquiries;
create trigger calendar_inquiry after insert or update of status, wanted, booking_id, contact_name, people, phone, price on venue_inquiries
  for each row execute function calendar_on_inquiry();
drop trigger if exists calendar_target_changed on calendar_targets;
create trigger calendar_target_changed after insert or update of calendar_id, send on calendar_targets
  for each statement execute function calendar_on_target();

-- =====================================================================
-- PACZKA ZMIAN DO WYSŁANIA
-- =====================================================================
-- Zwraca {ops: [{op, calendarId, eventId, event?, hash?, kind, ref}], jobs: [{kind, ref, version}]}
create or replace function calendar_claim(p_limit int default 25) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  j record;
  d jsonb;
  e record;
  v_ops jsonb := '[]'::jsonb;
  v_jobs jsonb := '[]'::jsonb;
  v_hash text;
  v_have boolean;
  v_n int;
begin
  for j in select * from calendar_jobs where run_after <= now() order by run_after, created_at limit p_limit for update skip locked loop
    v_n := 0;
    d := calendar_desired(j.kind, j.ref);
    -- do zapisania (nowe albo zmienione)
    for e in select x from jsonb_array_elements(d) as x loop
      v_hash := md5((e.x->'event')::text);
      select true into v_have from calendar_events ce
      where ce.calendar_id = e.x->>'calendarId' and ce.event_id = e.x->>'eventId' and ce.hash = v_hash;
      if v_have is null then
        v_ops := v_ops || jsonb_build_array(jsonb_build_object('op', 'upsert', 'calendarId', e.x->>'calendarId',
          'eventId', e.x->>'eventId', 'event', e.x->'event', 'hash', v_hash, 'kind', j.kind, 'ref', j.ref));
        v_n := v_n + 1;
      end if;
      v_have := null;
    end loop;
    -- do usunięcia (było w Google, a już nie powinno)
    for e in select ce.* from calendar_events ce
             where ce.kind = j.kind and ce.ref = j.ref
               and not exists (select 1 from jsonb_array_elements(d) x
                               where x->>'calendarId' = ce.calendar_id and x->>'eventId' = ce.event_id) loop
      v_ops := v_ops || jsonb_build_array(jsonb_build_object('op', 'delete', 'calendarId', e.calendar_id,
        'eventId', e.event_id, 'kind', j.kind, 'ref', j.ref));
      v_n := v_n + 1;
    end loop;
    if v_n = 0 then
      delete from calendar_jobs where kind = j.kind and ref = j.ref and version = j.version;
    else
      update calendar_jobs set run_after = now() + interval '5 minutes' where kind = j.kind and ref = j.ref;
      v_jobs := v_jobs || jsonb_build_array(jsonb_build_object('kind', j.kind, 'ref', j.ref, 'version', j.version));
    end if;
  end loop;
  -- sprzątanie: wpisy w kalendarzach, których już nie podłączamy (zmiana albo odłączenie kalendarza)
  for e in select ce.* from calendar_events ce
           where not exists (select 1 from calendar_targets t where t.calendar_id = ce.calendar_id)
           order by ce.synced_at limit 20 loop
    v_ops := v_ops || jsonb_build_array(jsonb_build_object('op', 'delete', 'calendarId', e.calendar_id,
      'eventId', e.event_id, 'kind', e.kind, 'ref', e.ref));
  end loop;
  return jsonb_build_object('ops', v_ops, 'jobs', v_jobs);
end;
$$;

-- =====================================================================
-- ZAJĘTE TERMINY Z KALENDARZA MASAŻYSTY
-- =====================================================================
-- p_busy: [{start, end} (dateTime) albo {startDate, endDate} (całodniowe, 'YYYY-MM-DD')]
create or replace function calendar_set_busy(p_target uuid, p_from timestamptz, p_to timestamptz, p_busy jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  t calendar_targets;
  win tstzrange := tstzrange(p_from, p_to, '[)');
  n int;
begin
  select * into t from calendar_targets where id = p_target and kind = 'provider';
  if t.id is null or p_to <= p_from then return 0; end if;
  delete from availability_exceptions
  where provider_id = t.provider_id and source = 'google' and (during && win or upper(during) < now() - interval '7 days');
  insert into availability_exceptions (provider_id, during, reason, source)
  select t.provider_id, m.r, 'Kalendarz Google', 'google'
  from (
    select unnest(range_agg(r * win)) as r from (
      select case
               when x ? 'start' and x ? 'end' then tstzrange((x->>'start')::timestamptz, (x->>'end')::timestamptz, '[)')
               when x ? 'startDate' and x ? 'endDate' then
                 tstzrange(((x->>'startDate')::date::timestamp at time zone 'Europe/Warsaw'),
                           ((x->>'endDate')::date::timestamp at time zone 'Europe/Warsaw'), '[)')
             end as r
      from jsonb_array_elements(coalesce(p_busy, '[]'::jsonb)) x
    ) q where q.r is not null and not isempty(q.r) and q.r && win
  ) m where not isempty(m.r);
  get diagnostics n = row_count;
  return n;
exception when others then
  return -1;
end;
$$;

-- =====================================================================
-- ODPOWIEDZI Z FUNKCJI SERWEROWEJ
-- =====================================================================
create or replace function calendar_mark_target(p_calendar text, p_ok boolean, p_code int, p_error text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_ok then
    update calendar_targets set status = 'ok', last_error = null, last_ok_at = now() where calendar_id = p_calendar;
  else
    update calendar_targets
    set status = case when p_code in (403, 404) then 'no_access' else 'error' end,
        last_error = left(coalesce(p_error, 'Błąd ' || coalesce(p_code::text, '')), 300)
    where calendar_id = p_calendar;
  end if;
end;
$$;

create or replace function calendar_apply_response(p_request calendar_requests, p_code int, p_body jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_r jsonb;
  v_p jsonb;
  v_j jsonb;
  v_failed boolean;
  v_err text;
begin
  if p_code is distinct from 200 or p_body is null then
    v_err := left(coalesce(p_body->>'error', 'Funkcja kalendarza odpowiedziała kodem ' || coalesce(p_code::text, '?')), 300);
    update calendar_jobs cj set attempts = attempts + 1, last_error = v_err,
      run_after = now() + make_interval(mins => least(60, (2 ^ least(attempts, 6))::int))
    from jsonb_array_elements(p_request.jobs) x where cj.kind = x->>'kind' and cj.ref = (x->>'ref')::uuid;
    if p_body->>'error' = 'not-configured' then
      update calendar_targets set status = 'error', last_error = 'Brak klucza Google w funkcji serwerowej (calendar-sync).';
    end if;
    return;
  end if;

  if coalesce(p_body->>'serviceEmail', '') <> '' then
    update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{calendar}',
      coalesce(settings->'calendar', '{}'::jsonb) || jsonb_build_object('serviceEmail', p_body->>'serviceEmail'))
    where id = current_location() and coalesce(settings->'calendar'->>'serviceEmail', '') is distinct from p_body->>'serviceEmail';
  end if;

  for v_r in select x from jsonb_array_elements(coalesce(p_body->'results', '[]'::jsonb)) x loop
    if (v_r->>'ok')::boolean then
      if v_r->>'op' = 'upsert' then
        insert into calendar_events (calendar_id, event_id, kind, ref, hash)
        values (v_r->>'calendarId', v_r->>'eventId', v_r->>'kind', (v_r->>'ref')::uuid, v_r->>'hash')
        on conflict (calendar_id, event_id) do update set hash = excluded.hash, kind = excluded.kind, ref = excluded.ref, synced_at = now();
      else
        delete from calendar_events where calendar_id = v_r->>'calendarId' and event_id = v_r->>'eventId';
      end if;
      perform calendar_mark_target(v_r->>'calendarId', true, null, null);
    else
      perform calendar_mark_target(v_r->>'calendarId', false, (v_r->>'code')::int, v_r->>'error');
      update calendar_jobs set attempts = attempts + 1, last_error = left(coalesce(v_r->>'error', 'błąd'), 300),
        run_after = now() + make_interval(mins => least(60, (2 ^ least(attempts, 6))::int))
      where kind = v_r->>'kind' and ref = (v_r->>'ref')::uuid;
    end if;
  end loop;

  -- zadania, które przeszły w całości, znikają (o ile nie było w międzyczasie nowej zmiany)
  for v_j in select x from jsonb_array_elements(p_request.jobs) x loop
    select exists (select 1 from jsonb_array_elements(coalesce(p_body->'results', '[]'::jsonb)) rx
                   where rx->>'kind' = v_j->>'kind' and rx->>'ref' = v_j->>'ref' and not (rx->>'ok')::boolean) into v_failed;
    if not v_failed then
      delete from calendar_jobs where kind = v_j->>'kind' and ref = (v_j->>'ref')::uuid and version = (v_j->>'version')::int;
      update calendar_jobs set run_after = now() where kind = v_j->>'kind' and ref = (v_j->>'ref')::uuid and attempts = 0;
    end if;
  end loop;

  for v_p in select x from jsonb_array_elements(coalesce(p_body->'pulls', '[]'::jsonb)) x loop
    if (v_p->>'ok')::boolean then
      perform calendar_set_busy((v_p->>'targetId')::uuid, (v_p->>'from')::timestamptz, (v_p->>'to')::timestamptz, v_p->'busy');
      update calendar_targets set status = 'ok', last_error = null, last_ok_at = now() where id = (v_p->>'targetId')::uuid;
    else
      update calendar_targets
      set status = case when (v_p->>'code')::int in (403, 404) then 'no_access' else 'error' end,
          last_error = left(coalesce(v_p->>'error', 'błąd'), 300)
      where id = (v_p->>'targetId')::uuid;
    end if;
  end loop;
end;
$$;

create or replace function calendar_process_responses() returns int
language plpgsql security definer set search_path = public as $$
declare
  q calendar_requests;
  v_resp record;
  v_body jsonb;
  n int := 0;
begin
  if to_regclass('net._http_response') is null then return 0; end if;
  for q in select * from calendar_requests where processed_at is null order by sent_at loop
    execute 'select status_code, content from net._http_response where id = $1' into v_resp using q.request_id;
    if v_resp is null then
      if q.sent_at < now() - interval '10 minutes' then
        perform calendar_apply_response(q, null, jsonb_build_object('error', 'Brak odpowiedzi funkcji kalendarza'));
        update calendar_requests set processed_at = now() where request_id = q.request_id;
      end if;
      continue;
    end if;
    begin
      v_body := v_resp.content::jsonb;
    exception when others then
      v_body := jsonb_build_object('error', left(coalesce(v_resp.content, ''), 200));
    end;
    perform calendar_apply_response(q, v_resp.status_code, v_body);
    update calendar_requests set processed_at = now() where request_id = q.request_id;
    n := n + 1;
  end loop;
  delete from calendar_requests where processed_at < now() - interval '2 days';
  return n;
end;
$$;

-- =====================================================================
-- CO MINUTĘ (pg_cron)
-- =====================================================================
create or replace function calendar_tick() returns text
language plpgsql security definer set search_path = public as $$
declare
  v_secret text;
  v_claim jsonb;
  v_pulls jsonb;
  v_req bigint;
begin
  perform calendar_process_responses();
  if not exists (select 1 from calendar_targets) then return 'no-targets'; end if;
  v_secret := calendar_secret();
  if v_secret is null then return 'no-secret'; end if;
  if exists (select 1 from calendar_requests where processed_at is null and sent_at > now() - interval '3 minutes') then
    return 'waiting';
  end if;
  v_claim := calendar_claim(25);
  with due as (
    select t.id from calendar_targets t
    where t.kind = 'provider' and (t.last_pull_at is null or t.last_pull_at < now() - interval '4 minutes')
    order by t.last_pull_at nulls first limit 10
  ), upd as (
    update calendar_targets t set last_pull_at = now() from due where t.id = due.id
    returning t.id, t.calendar_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('targetId', upd.id, 'calendarId', upd.calendar_id,
                                               'from', now(), 'to', now() + interval '184 days')), '[]'::jsonb)
    into v_pulls from upd;
  if jsonb_array_length(v_claim->'ops') = 0 and jsonb_array_length(v_pulls) = 0 then return 'idle'; end if;
  v_req := net.http_post(
    url := calendar_function_url(),
    body := jsonb_build_object('ops', v_claim->'ops', 'pulls', v_pulls),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-secret', v_secret),
    timeout_milliseconds := 60000);
  insert into calendar_requests (request_id, jobs, pulls) values (v_req, v_claim->'jobs', v_pulls);
  return 'sent ' || jsonb_array_length(v_claim->'ops') || ' ops, ' || jsonb_array_length(v_pulls) || ' pulls';
end;
$$;

-- =====================================================================
-- API: WŁAŚCICIEL I MASAŻYSTA
-- =====================================================================
create or replace function calendar_target_json(t calendar_targets) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when t.id is null then null else jsonb_build_object(
    'calendarId', t.calendar_id, 'send', t.send, 'status', t.status, 'lastError', t.last_error,
    'lastOkAt', t.last_ok_at, 'lastPullAt', t.last_pull_at) end;
$$;

create or replace function admin_calendar() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t calendar_targets;
begin
  perform assert_owner();
  select * into t from calendar_targets where kind = 'owner' limit 1;
  return jsonb_build_object(
    'serviceEmail', calendar_settings()->>'serviceEmail',
    'owner', calendar_target_json(t),
    'pending', (select count(*) from calendar_jobs),
    'therapists', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'active', p.active,
               'target', calendar_target_json(ct),
               'busyNext7', (select count(*) from availability_exceptions e
                             where e.provider_id = p.id and e.source = 'google'
                               and e.during && tstzrange(now(), now() + interval '7 days')))
             order by p.display_name)
      from providers p left join calendar_targets ct on ct.provider_id = p.id
      where p.active or ct.id is not null), '[]'::jsonb));
end;
$$;

create or replace function admin_save_calendar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_cal text := calendar_normalize_id(p->>'calendarId');
  v_send jsonb := jsonb_build_object(
    'massage', coalesce((p->'send'->>'massage')::boolean, true),
    'sauna', coalesce((p->'send'->>'sauna')::boolean, true),
    'event', coalesce((p->'send'->>'event')::boolean, true),
    'rental', coalesce((p->'send'->>'rental')::boolean, true));
begin
  perform assert_owner();
  if v_cal is null then
    delete from calendar_targets where kind = 'owner';
  else
    insert into calendar_targets (location_id, kind, calendar_id, send)
    values (current_location(), 'owner', v_cal, v_send)
    on conflict (location_id) where kind = 'owner' do update
      set calendar_id = excluded.calendar_id, send = excluded.send, updated_at = now(),
          status = case when calendar_targets.calendar_id = excluded.calendar_id then calendar_targets.status else 'pending' end,
          last_error = case when calendar_targets.calendar_id = excluded.calendar_id then calendar_targets.last_error end;
  end if;
  return admin_calendar();
end;
$$;

create or replace function calendar_set_provider(p_provider uuid, p_calendar text) returns void
language plpgsql security definer set search_path = public as $$
declare v_cal text := calendar_normalize_id(p_calendar);
begin
  if not exists (select 1 from providers where id = p_provider) then raise exception 'Nie ma takiego masażysty'; end if;
  if v_cal is null then
    delete from calendar_targets where provider_id = p_provider;
    delete from availability_exceptions where provider_id = p_provider and source = 'google';
  else
    insert into calendar_targets (location_id, kind, provider_id, calendar_id)
    values (current_location(), 'provider', p_provider, v_cal)
    on conflict (provider_id) do update
      set calendar_id = excluded.calendar_id, updated_at = now(), last_pull_at = null,
          status = case when calendar_targets.calendar_id = excluded.calendar_id then calendar_targets.status else 'pending' end,
          last_error = case when calendar_targets.calendar_id = excluded.calendar_id then calendar_targets.last_error end;
  end if;
end;
$$;

create or replace function admin_set_therapist_calendar(p_provider uuid, p_calendar text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  perform calendar_set_provider(p_provider, p_calendar);
  return admin_calendar();
end;
$$;

create or replace function admin_calendar_resync() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  perform calendar_resync_all();
  update calendar_targets set last_pull_at = null where kind = 'provider';
  return admin_calendar();
end;
$$;

create or replace function therapist_calendar() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_p uuid := my_provider_id();
  t calendar_targets;
begin
  if v_p is null then raise exception 'To jest ekran dla masażystów'; end if;
  select * into t from calendar_targets where provider_id = v_p;
  return jsonb_build_object(
    'serviceEmail', calendar_settings()->>'serviceEmail',
    'target', calendar_target_json(t),
    'busyNext7', (select count(*) from availability_exceptions e where e.provider_id = v_p and e.source = 'google'
                    and e.during && tstzrange(now(), now() + interval '7 days')));
end;
$$;

create or replace function therapist_save_calendar(p_calendar text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_p uuid := my_provider_id();
begin
  if v_p is null then raise exception 'To jest ekran dla masażystów'; end if;
  perform calendar_set_provider(v_p, p_calendar);
  return therapist_calendar();
end;
$$;

-- =====================================================================
-- UPRAWNIENIA
-- =====================================================================
revoke execute on function calendar_settings(), calendar_function_url(), calendar_secret(), calendar_normalize_id(text),
  calendar_hex(uuid), calendar_event_id(text, uuid), calendar_time(timestamptz),
  calendar_event_json(text, text, timestamptz, timestamptz, text, uuid), calendar_short_name(text),
  calendar_desired(text, uuid), calendar_enqueue(text, uuid), calendar_resync_all(),
  calendar_on_booking(), calendar_on_booking_item(), calendar_on_reservation(), calendar_on_session(),
  calendar_on_inquiry(), calendar_on_target(), calendar_claim(int),
  calendar_set_busy(uuid, timestamptz, timestamptz, jsonb), calendar_mark_target(text, boolean, int, text),
  calendar_apply_response(calendar_requests, int, jsonb), calendar_process_responses(), calendar_tick(),
  calendar_target_json(calendar_targets), calendar_set_provider(uuid, text)
  from public, anon, authenticated;

revoke execute on function calendar_check_secret(text) from public, authenticated;
grant execute on function calendar_check_secret(text) to anon;

revoke execute on function admin_calendar(), admin_save_calendar(jsonb), admin_set_therapist_calendar(uuid, text),
  admin_calendar_resync(), therapist_calendar(), therapist_save_calendar(text) from public, anon;
grant execute on function admin_calendar(), admin_save_calendar(jsonb), admin_set_therapist_calendar(uuid, text),
  admin_calendar_resync(), therapist_calendar(), therapist_save_calendar(text) to authenticated;

-- Co minutę (tylko tam, gdzie jest pg_cron — na serwerze; lokalne testy wołają calendar_tick() same).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('zapiecek-calendar') where exists (select 1 from cron.job where jobname = 'zapiecek-calendar');
    perform cron.schedule('zapiecek-calendar', '* * * * *', 'select public.calendar_tick()');
  end if;
end $$;
