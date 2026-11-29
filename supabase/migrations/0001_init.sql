-- Sauna Zapiecek — schemat bazy v0.1 (szkic)
-- Supabase / PostgreSQL 15+. Region UE.
-- Zasady: czas w UTC (timestamptz), brak podwójnych rezerwacji pilnuje baza, RLS na każdej tabeli.

create extension if not exists btree_gist;

-- =========================================================
-- TYPY
-- =========================================================
create type user_role as enum ('client', 'staff', 'external_therapist', 'sauna_master', 'admin');
create type resource_kind as enum ('venue', 'zone', 'massage_room', 'sauna', 'other');
create type booking_model as enum ('appointment', 'capacity_session', 'event', 'room_rental', 'venue_rental');
create type booking_status as enum ('pending', 'confirmed', 'cancelled', 'no_show', 'completed');
create type payment_status as enum ('unpaid', 'paid_onsite', 'paid_online', 'refunded');
create type consent_kind as enum ('terms', 'privacy', 'marketing_push', 'marketing_sms', 'marketing_email', 'health_statement');

-- =========================================================
-- LOKALIZACJE (od początku, pod przyszłe oddziały)
-- =========================================================
create table locations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  timezone text not null default 'Europe/Warsaw',
  address text,
  created_at timestamptz not null default now()
);

-- =========================================================
-- UŻYTKOWNICY
-- =========================================================
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  email text,
  role user_role not null default 'client',
  birth_date date,
  referral_code text unique default substr(md5(gen_random_uuid()::text), 1, 8),
  referred_by uuid references profiles(id),
  created_at timestamptz not null default now()
);

-- Log zgód RODO: każda zmiana to nowy wiersz (historia).
create table consents (
  id bigserial primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  kind consent_kind not null,
  granted boolean not null,
  document_version text not null,
  created_at timestamptz not null default now()
);

-- Dane wrażliwe (zdrowie) osobno: alergie, przeciwwskazania. Dostęp: klient, admin, terapeuta prowadzący.
create table client_health_notes (
  user_id uuid primary key references profiles(id) on delete cascade,
  allergies text,
  contraindications text,
  preferences text, -- np. siła masażu, ulubiony olejek
  updated_at timestamptz not null default now()
);

-- =========================================================
-- ZASOBY (hierarchia: obiekt → strefa → sauna/pokój)
-- =========================================================
create table resources (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id),
  parent_id uuid references resources(id),
  kind resource_kind not null,
  name text not null,
  capacity int not null default 1 check (capacity > 0),
  buffer_minutes int not null default 0 check (buffer_minutes >= 0), -- sprzątanie/przygotowanie po usłudze
  active boolean not null default true
);

-- Osoby wykonujące usługi (własny zespół, zewnętrzni terapeuci, saunamistrzowie)
create table providers (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references profiles(id) on delete set null,
  location_id uuid not null references locations(id),
  display_name text not null,
  bio text,
  photo_url text,
  is_external boolean not null default false,
  room_rate_per_hour numeric(10,2), -- stawka najmu gabinetu dla zewnętrznych
  active boolean not null default true
);

-- =========================================================
-- OFERTA
-- =========================================================
create table services (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id),
  name text not null,
  description text,
  category text not null, -- 'masaz', 'sauna', 'wydarzenie', 'najem', 'wynajem'
  model booking_model not null,
  duration_minutes int not null check (duration_minutes > 0),
  price numeric(10,2),
  requires_approval boolean not null default false,
  requires_health_statement boolean not null default false,
  active boolean not null default true,
  sort int not null default 0
);

create table service_providers (
  service_id uuid references services(id) on delete cascade,
  provider_id uuid references providers(id) on delete cascade,
  primary key (service_id, provider_id)
);

create table service_resources (
  service_id uuid references services(id) on delete cascade,
  resource_id uuid references resources(id) on delete cascade,
  primary key (service_id, resource_id)
);

-- Dodatki (upsell) proponowane przy usłudze
create table addons (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id),
  name text not null,
  price numeric(10,2),
  extra_minutes int not null default 0,
  active boolean not null default true
);

create table service_addons (
  service_id uuid references services(id) on delete cascade,
  addon_id uuid references addons(id) on delete cascade,
  primary key (service_id, addon_id)
);

-- =========================================================
-- DOSTĘPNOŚĆ
-- =========================================================
-- Godziny otwarcia / grafiki (powtarzalne tygodniowo)
create table availability_rules (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid references resources(id) on delete cascade,
  provider_id uuid references providers(id) on delete cascade,
  weekday int not null check (weekday between 1 and 7), -- 1 = poniedziałek
  start_time time not null,
  end_time time not null check (end_time > start_time),
  check (resource_id is not null or provider_id is not null)
);

-- Wyjątki: święta, urlopy, zamknięcia
create table availability_exceptions (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid references resources(id) on delete cascade,
  provider_id uuid references providers(id) on delete cascade,
  during tstzrange not null,
  reason text
);

-- Konkretne tury z limitem miejsc (sauna, wydarzenia)
create table sessions (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references services(id),
  resource_id uuid not null references resources(id),
  host_provider_id uuid references providers(id), -- saunamistrz
  title text,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  capacity int not null check (capacity > 0),
  is_private boolean not null default false, -- cała tura wykupiona przez grupę
  cancelled boolean not null default false
);
create index on sessions (starts_at);

-- =========================================================
-- REZERWACJE
-- =========================================================
create table bookings (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id),
  client_id uuid references profiles(id),
  booked_for_name text, -- rezerwacja dla innej osoby (para, prezent)
  status booking_status not null default 'confirmed',
  payment payment_status not null default 'unpaid',
  source text not null default 'app', -- app | phone | express_link | admin
  notes text,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz
);

create table booking_items (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings(id) on delete cascade,
  service_id uuid references services(id),
  addon_id uuid references addons(id),
  session_id uuid references sessions(id),
  seats int not null default 1 check (seats > 0),
  unit_price numeric(10,2)
);

-- Faktyczna blokada zasobu/osoby w czasie. TU baza pilnuje braku nakładania.
create table resource_reservations (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings(id) on delete cascade,
  resource_id uuid not null references resources(id),
  provider_id uuid references providers(id),
  during tstzrange not null,
  active boolean not null default true,
  constraint no_overlap_resource exclude using gist (resource_id with =, during with &&) where (active),
  constraint no_overlap_provider exclude using gist (provider_id with =, during with &&) where (active and provider_id is not null)
);

create table waitlist (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references profiles(id) on delete cascade,
  session_id uuid references sessions(id) on delete cascade,
  service_id uuid references services(id),
  wanted_from timestamptz,
  wanted_to timestamptz,
  seats int not null default 1,
  notified_at timestamptz,
  created_at timestamptz not null default now()
);

-- Zapytania o wynajem całego obiektu / strefy (B2B)
create table venue_inquiries (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id),
  contact_name text not null,
  company text,
  phone text,
  email text,
  people int,
  wanted tstzrange,
  message text,
  status text not null default 'new', -- new | offer_sent | accepted | rejected
  booking_id uuid references bookings(id),
  created_at timestamptz not null default now()
);

-- =========================================================
-- KARNETY, VOUCHERY, LOJALNOŚĆ
-- =========================================================
create table passes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references profiles(id) on delete cascade,
  name text not null,
  entries_total int,
  entries_used int not null default 0,
  valid_until date,
  created_at timestamptz not null default now()
);

create table vouchers (
  id uuid primary key default gen_random_uuid(),
  code text unique not null default upper(substr(md5(gen_random_uuid()::text), 1, 10)),
  buyer_id uuid references profiles(id),
  recipient_name text,
  description text not null,
  value numeric(10,2),
  valid_until date,
  redeemed_booking_id uuid references bookings(id),
  created_at timestamptz not null default now()
);

create table loyalty_events (
  id bigserial primary key,
  client_id uuid not null references profiles(id) on delete cascade,
  kind text not null, -- visit | referral | birthday | bonus
  points int not null default 1,
  booking_id uuid references bookings(id),
  created_at timestamptz not null default now()
);

-- =========================================================
-- KOMUNIKACJA I TREŚCI
-- =========================================================
create table posts ( -- aktualności i promocje na ekranie Start
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id),
  kind text not null default 'news', -- news | promo | event
  title text not null,
  body text,
  image_url text,
  cta_label text,
  cta_target text,
  published_at timestamptz,
  expires_at timestamptz
);

create table education_articles (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  topic text, -- saunowanie | ceremonie | masaze | przeciwwskazania
  image_url text,
  published boolean not null default false
);

create table push_tokens (
  token text primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  platform text,
  created_at timestamptz not null default now()
);

create table notification_preferences (
  user_id uuid primary key references profiles(id) on delete cascade,
  events boolean not null default true,
  promotions boolean not null default false,
  reminders boolean not null default true
);

create table notifications (
  id bigserial primary key,
  user_id uuid references profiles(id) on delete cascade, -- null = wysyłka masowa
  segment text,
  channel text not null, -- push | sms | email
  title text,
  body text not null,
  scheduled_for timestamptz,
  sent_at timestamptz
);

create table feedback (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references bookings(id) on delete cascade,
  client_id uuid references profiles(id) on delete cascade,
  rating int check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);

-- =========================================================
-- NARZĘDZIA WŁAŚCICIELA
-- =========================================================
create table tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references profiles(id),
  title text not null,
  due_date date,
  related_session_id uuid references sessions(id),
  done boolean not null default false,
  created_at timestamptz not null default now()
);

-- Google Calendar: tokeny OAuth trzymane zaszyfrowane (Supabase Vault), tu tylko odnośniki
create table calendar_connections (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid references providers(id) on delete cascade,
  resource_id uuid references resources(id) on delete cascade,
  google_calendar_id text not null,
  vault_secret_id uuid, -- odnośnik do tokenu w Vault
  sync_token text,
  watch_channel_id text,
  watch_expires_at timestamptz
);

create table calendar_event_links (
  reservation_id uuid references resource_reservations(id) on delete cascade,
  connection_id uuid references calendar_connections(id) on delete cascade,
  google_event_id text not null,
  primary key (reservation_id, connection_id)
);

-- =========================================================
-- FUNKCJE POMOCNICZE
-- =========================================================
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function my_provider_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from providers where profile_id = auth.uid();
$$;

-- Wszystkie zasoby podrzędne (wynajem całego obiektu blokuje dzieci)
create or replace function resource_tree(root uuid) returns setof uuid
language sql stable as $$
  with recursive t(id) as (
    select root
    union all
    select r.id from resources r join t on r.parent_id = t.id
  ) select id from t;
$$;

-- Wolne miejsca w turze
create or replace function session_seats_left(p_session uuid) returns int
language sql stable security definer set search_path = public as $$
  select s.capacity - coalesce((
    select sum(bi.seats) from booking_items bi
    join bookings b on b.id = bi.booking_id
    where bi.session_id = s.id and b.status in ('pending', 'confirmed')), 0)::int
  from sessions s where s.id = p_session;
$$;

-- Rezerwacja miejsc w turze (sauna / wydarzenie). Blokada wiersza = brak nadsprzedaży.
create or replace function book_session(p_session uuid, p_seats int, p_for_name text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s sessions;
  left_seats int;
  b_id uuid;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  select * into s from sessions where id = p_session for update;
  if not found or s.cancelled then raise exception 'Tura niedostępna'; end if;
  if s.is_private then raise exception 'Tura wynajęta prywatnie'; end if;
  if s.starts_at < now() then raise exception 'Tura już się rozpoczęła'; end if;
  -- Zasób zablokowany w tym czasie (np. wynajem całego obiektu) → tura niedostępna.
  if exists (select 1 from resource_reservations rr
             where rr.resource_id = s.resource_id and rr.active
               and rr.during && tstzrange(s.starts_at, s.ends_at, '[)')) then
    raise exception 'Tura niedostępna — obiekt jest w tym czasie wynajęty';
  end if;
  left_seats := coalesce(session_seats_left(p_session), s.capacity);
  if p_seats < 1 or p_seats > left_seats then
    raise exception 'Brak wystarczającej liczby miejsc (zostało %)', left_seats;
  end if;
  insert into bookings (location_id, client_id, booked_for_name)
    select r.location_id, auth.uid(), p_for_name from resources r where r.id = s.resource_id
    returning id into b_id;
  insert into booking_items (booking_id, service_id, session_id, seats)
    values (b_id, s.service_id, p_session, p_seats);
  return b_id;
end;
$$;

-- Rezerwacja wizyty (masaż): zasób + osoba + czas + bufor sprzątania.
create or replace function book_appointment(
  p_service uuid, p_resource uuid, p_provider uuid, p_start timestamptz,
  p_addons uuid[] default '{}', p_for_name text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  svc services;
  res resources;
  extra int;
  b_id uuid;
  a uuid;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  select * into svc from services where id = p_service and active;
  select * into res from resources where id = p_resource and active;
  if svc.id is null or res.id is null then raise exception 'Usługa lub gabinet niedostępne'; end if;
  if p_start < now() then raise exception 'Termin w przeszłości'; end if;
  select coalesce(sum(extra_minutes), 0) into extra from addons where id = any(p_addons);
  insert into bookings (location_id, client_id, booked_for_name, status)
    values (res.location_id, auth.uid(), p_for_name,
            case when svc.requires_approval then 'pending'::booking_status else 'confirmed' end)
    returning id into b_id;
  insert into booking_items (booking_id, service_id, unit_price) values (b_id, p_service, svc.price);
  foreach a in array p_addons loop
    insert into booking_items (booking_id, addon_id, unit_price)
      select b_id, id, price from addons where id = a;
  end loop;
  -- Bufor blokuje gabinet, ale nie osobę. Konflikt = wyjątek exclusion_violation.
  insert into resource_reservations (booking_id, resource_id, provider_id, during)
    values (b_id, p_resource, p_provider,
            tstzrange(p_start, p_start + make_interval(mins => svc.duration_minutes + extra), '[)'));
  if res.buffer_minutes > 0 then
    insert into resource_reservations (booking_id, resource_id, during)
      values (b_id, p_resource,
              tstzrange(p_start + make_interval(mins => svc.duration_minutes + extra),
                        p_start + make_interval(mins => svc.duration_minutes + extra + res.buffer_minutes), '[)'));
  end if;
  return b_id;
exception when exclusion_violation then
  raise exception 'Ten termin właśnie się zajął. Wybierz inny.';
end;
$$;

-- Blokada całego obiektu/strefy (wynajem B2B, najem przez admina): wszystkie zasoby w drzewie.
create or replace function block_resource_tree(p_root uuid, p_during tstzrange, p_booking uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Tylko właściciel'; end if;
  -- Tury sauny/wydarzeń w tym czasie: jeśli ktoś już kupił miejsca → stop; puste → zamknij dla klientów.
  if exists (
    select 1 from sessions s
    where s.resource_id in (select rid from resource_tree(p_root) as rid)
      and not s.cancelled
      and tstzrange(s.starts_at, s.ends_at, '[)') && p_during
      and coalesce(session_seats_left(s.id), s.capacity) < s.capacity) then
    raise exception 'W tym czasie są już rezerwacje w obiekcie — najpierw je przenieś.';
  end if;
  update sessions set is_private = true
    where resource_id in (select rid from resource_tree(p_root) as rid)
      and not cancelled
      and tstzrange(starts_at, ends_at, '[)') && p_during;
  insert into resource_reservations (booking_id, resource_id, during)
    select p_booking, rid, p_during from resource_tree(p_root) as rid;
exception when exclusion_violation then
  raise exception 'W tym czasie są już rezerwacje w obiekcie — najpierw je przenieś.';
end;
$$;

-- Odwołanie przez klienta: zwalnia blokady.
create or replace function cancel_booking(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update bookings set status = 'cancelled', cancelled_at = now()
    where id = p_booking and (client_id = auth.uid() or is_admin());
  if not found then raise exception 'Brak rezerwacji'; end if;
  update resource_reservations set active = false where booking_id = p_booking;
end;
$$;

-- =========================================================
-- RLS
-- =========================================================
alter table locations enable row level security;
alter table profiles enable row level security;
alter table consents enable row level security;
alter table client_health_notes enable row level security;
alter table resources enable row level security;
alter table providers enable row level security;
alter table services enable row level security;
alter table service_providers enable row level security;
alter table service_resources enable row level security;
alter table addons enable row level security;
alter table service_addons enable row level security;
alter table availability_rules enable row level security;
alter table availability_exceptions enable row level security;
alter table sessions enable row level security;
alter table bookings enable row level security;
alter table booking_items enable row level security;
alter table resource_reservations enable row level security;
alter table waitlist enable row level security;
alter table venue_inquiries enable row level security;
alter table passes enable row level security;
alter table vouchers enable row level security;
alter table loyalty_events enable row level security;
alter table posts enable row level security;
alter table education_articles enable row level security;
alter table push_tokens enable row level security;
alter table notification_preferences enable row level security;
alter table notifications enable row level security;
alter table feedback enable row level security;
alter table tasks enable row level security;
alter table calendar_connections enable row level security;
alter table calendar_event_links enable row level security;

-- Publiczna oferta (bez danych osobowych): każdy może czytać
create policy public_read on locations for select using (true);
create policy public_read on resources for select using (active);
create policy public_read on providers for select using (active);
create policy public_read on services for select using (active);
create policy public_read on service_providers for select using (true);
create policy public_read on service_resources for select using (true);
create policy public_read on addons for select using (active);
create policy public_read on service_addons for select using (true);
create policy public_read on availability_rules for select using (true);
create policy public_read on sessions for select using (not cancelled);
create policy public_read on posts for select using (published_at <= now() and (expires_at is null or expires_at > now()));
create policy public_read on education_articles for select using (published);
-- Zajętość terminów (bez danych klientów) — aplikacja liczy wolne sloty
create policy public_busy on resource_reservations for select using (active);

-- Admin: pełny dostęp wszędzie
do $$
declare t text;
begin
  foreach t in array array['locations','profiles','consents','client_health_notes','resources','providers','services',
    'service_providers','service_resources','addons','service_addons','availability_rules','availability_exceptions',
    'sessions','bookings','booking_items','resource_reservations','waitlist','venue_inquiries','passes','vouchers',
    'loyalty_events','posts','education_articles','push_tokens','notification_preferences','notifications','feedback',
    'tasks','calendar_connections','calendar_event_links'] loop
    execute format('create policy admin_all on %I for all using (is_admin()) with check (is_admin())', t);
  end loop;
end $$;

-- Klient: swoje dane
create policy own_profile on profiles for select using (id = auth.uid());
create policy own_profile_upd on profiles for update using (id = auth.uid()) with check (id = auth.uid() and role = 'client');
create policy own_consents on consents for select using (user_id = auth.uid());
create policy own_consents_ins on consents for insert with check (user_id = auth.uid());
create policy own_health on client_health_notes for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_bookings on bookings for select using (client_id = auth.uid());
create policy own_items on booking_items for select using (exists (select 1 from bookings b where b.id = booking_id and b.client_id = auth.uid()));
create policy own_waitlist on waitlist for all using (client_id = auth.uid()) with check (client_id = auth.uid());
create policy own_passes on passes for select using (client_id = auth.uid());
create policy own_vouchers on vouchers for select using (buyer_id = auth.uid());
create policy own_loyalty on loyalty_events for select using (client_id = auth.uid());
create policy own_push on push_tokens for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_prefs on notification_preferences for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_notifications on notifications for select using (user_id = auth.uid());
create policy own_feedback on feedback for all using (client_id = auth.uid()) with check (client_id = auth.uid());
create policy inquiry_insert on venue_inquiries for insert with check (true); -- formularz publiczny

-- Terapeuta (w tym zewnętrzny): tylko rezerwacje, w których prowadzi wizytę
create policy provider_bookings on bookings for select using (
  exists (select 1 from resource_reservations rr where rr.booking_id = bookings.id and rr.provider_id = my_provider_id()));
create policy provider_items on booking_items for select using (
  exists (select 1 from resource_reservations rr where rr.booking_id = booking_items.booking_id and rr.provider_id = my_provider_id()));
create policy provider_client_profile on profiles for select using (
  exists (select 1 from bookings b join resource_reservations rr on rr.booking_id = b.id
          where b.client_id = profiles.id and rr.provider_id = my_provider_id()));
create policy provider_client_health on client_health_notes for select using (
  exists (select 1 from bookings b join resource_reservations rr on rr.booking_id = b.id
          where b.client_id = client_health_notes.user_id and rr.provider_id = my_provider_id()
            and upper(rr.during) > now() - interval '30 days'));

-- Rezerwacje tylko przez funkcje (book_session, book_appointment) — brak bezpośredniego insertu dla klientów.
grant execute on function book_session(uuid, int, text) to authenticated;
grant execute on function book_appointment(uuid, uuid, uuid, timestamptz, uuid[], text) to authenticated;
grant execute on function cancel_booking(uuid) to authenticated;
grant execute on function session_seats_left(uuid) to anon, authenticated;
