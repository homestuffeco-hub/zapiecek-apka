-- 0021: program lojalnościowy „Dukaty” (02.12.2026). Testy: tests/loyalty.sql. Opis: docs/10-program-lojalnosciowy-2026-12-02.md.
-- Niczego nie kasuje z danych.
--
--  • ROZLICZENIE WIZYTY (Plan dnia / lista gości → „Rozlicz”): kwota zapłacona na miejscu + sposób (gotówka, karta, BLIK…).
--    Dopiero wtedy klient dostaje dukaty i pieczątkę — nie przy samej rezerwacji (rezerwacja + odwołanie ≠ nagroda).
--  • DUKATY: 1 zł zapłacony = 1 dukat (× mnożnik kampanii). 100 dukatów = 10 zł rabatu. Ważne 12 miesięcy (najstarsze
--    wydawane najpierw), potem przepadają; przypomnienie 30 dni wcześniej. Płacenie dukatami przy rezerwacji: od 100,
--    najwyżej 50% ceny. Zakup bonu / karnetu w aplikacji też daje dukaty. Nigdy wymiana na gotówkę.
--  • KARTA WIZYT: wspólna dla masaży i sauny. Każda opłacona wizyta = pieczątka; komplet (7) = bon „Wizyta gratis”.
--  • KAMPANIE (np. „Lato w Zapiecku”): od–do, mnożnik dukatów (opcjonalnie tylko w wybrane dni i godziny),
--    inna liczba wizyt na karcie (np. 4 zamiast 7). Zmiana sezonu jest uczciwa: kto ma już komplet — dostaje nagrodę.
--  • POWITANIE, URODZINY, POLECENIA — kwoty i włączenie ustawia właściciel.
-- Wszystkie liczby ustawia właściciel: Panel → Program lojalnościowy (admin_save_loyalty_settings).

-- =========================================================
-- TABELE
-- =========================================================
alter table bookings
  add column if not exists paid_amount numeric(10,2) check (paid_amount is null or paid_amount between 0 and 100000),
  add column if not exists paid_with text check (paid_with is null or paid_with in ('cash', 'card', 'blik', 'transfer', 'other')),
  add column if not exists settled_at timestamptz,
  add column if not exists settled_by uuid references profiles(id) on delete set null;
create index if not exists bookings_settled on bookings (location_id, settled_at) where settled_at is not null;

-- bon-nagroda z karty wizyt
alter table vouchers drop constraint if exists vouchers_source_check;
alter table vouchers add constraint vouchers_source_check check (source in ('app', 'admin', 'reward'));

-- Portfel: każdy wpis to zdobyte (points > 0, „partia” z ważnością i resztą do wydania) albo wydane/przepadłe (points < 0).
create table dukat_entries (
  id bigserial primary key,
  location_id uuid not null references locations(id) on delete cascade,
  client_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('visit', 'purchase', 'welcome', 'birthday', 'referral', 'referral_friend', 'manual', 'refund',
                                     'redeem', 'expire', 'reversal')),
  points int not null check (points <> 0),
  remaining int not null default 0 check (remaining >= 0 and remaining <= greatest(points, 0)),
  expires_on date,
  booking_id uuid references bookings(id) on delete set null,
  ref text check (ref is null or length(ref) <= 80),
  note text check (note is null or length(note) <= 200),
  multiplier numeric(3,1),
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  -- cofnięta partia: ile z niej było już wydane i nie dało się zdjąć z innych partii (nie wraca przy zwrocie wydatku)
  shortfall int not null default 0 check (shortfall >= 0)
);
create index dukat_entries_client on dukat_entries (client_id, created_at desc);
create index dukat_entries_lots on dukat_entries (client_id, expires_on) where points > 0 and remaining > 0 and undone_at is null;
create index dukat_entries_booking on dukat_entries (booking_id) where booking_id is not null;
-- jedna nagroda za to samo zdarzenie (urodziny w danym roku, polecenie danej osoby, zakup danego bonu…)
create unique index dukat_entries_ref on dukat_entries (client_id, ref) where ref is not null and undone_at is null;

-- Z których partii zeszły wydane dukaty (do zwrotu przy odwołaniu wizyty).
create table dukat_spend_parts (
  spend_id bigint not null references dukat_entries(id) on delete cascade,
  earn_id bigint not null references dukat_entries(id) on delete cascade,
  points int not null check (points > 0)
);
create index dukat_spend_parts_spend on dukat_spend_parts (spend_id);

create table loyalty_stamps (
  id bigserial primary key,
  location_id uuid not null references locations(id) on delete cascade,
  client_id uuid not null references profiles(id) on delete cascade,
  booking_id uuid references bookings(id) on delete set null,
  note text check (note is null or length(note) <= 200),
  reward_voucher_id uuid references vouchers(id) on delete set null,
  rewarded_at timestamptz,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index loyalty_stamps_open on loyalty_stamps (client_id) where undone_at is null and rewarded_at is null;
create unique index loyalty_stamps_booking on loyalty_stamps (booking_id) where booking_id is not null and undone_at is null;

create table loyalty_campaigns (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 60),
  description text check (description is null or length(description) <= 300),
  starts_on date not null,
  ends_on date not null,
  multiplier numeric(3,1) not null default 1 check (multiplier between 1 and 5),
  weekdays int[] check (weekdays is null or (weekdays <@ array[1, 2, 3, 4, 5, 6, 7] and cardinality(weekdays) between 1 and 7)),
  hour_from int check (hour_from between 0 and 23),
  hour_to int check (hour_to between 1 and 24),
  stamps_visits int check (stamps_visits between 2 and 30),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  check ((hour_from is null) = (hour_to is null) and (hour_from is null or hour_from < hour_to))
);
create index loyalty_campaigns_loc on loyalty_campaigns (location_id, starts_on);

-- Dostęp wyłącznie przez funkcje bazy (brak reguł RLS = brak bezpośredniego dostępu z aplikacji).
alter table dukat_entries enable row level security;
alter table dukat_spend_parts enable row level security;
alter table loyalty_stamps enable row level security;
alter table loyalty_campaigns enable row level security;
revoke insert, update, delete, truncate, references, trigger on dukat_entries, dukat_spend_parts, loyalty_stamps, loyalty_campaigns
  from anon, authenticated;
revoke usage, update on sequence dukat_entries_id_seq, loyalty_stamps_id_seq from anon, authenticated;

-- =========================================================
-- USTAWIENIA I POMOCNICZE (wewnętrzne)
-- =========================================================
create or replace function loyalty_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
      'enabled', true, 'earnPerZloty', 1, 'valuePer100', 10, 'minRedeem', 100, 'maxRedeemPercent', 50, 'validMonths', 12,
      'stampsEnabled', true, 'stampsVisits', 7, 'stampKinds', jsonb_build_array('masaz', 'sauna'),
      'rewardTitle', 'Wizyta gratis', 'rewardValue', 100, 'rewardValidMonths', 3,
      'welcomeEnabled', true, 'welcomePoints', 50,
      'birthdayEnabled', true, 'birthdayPoints', 100,
      'referralEnabled', true, 'referralPoints', 100, 'referralFriendPoints', 100)
    || coalesce((select settings->'loyalty' from locations where id = current_location()), '{}'::jsonb);
$$;

-- Ile złotych są warte dukaty (100 dukatów = valuePer100 zł).
create or replace function dukat_value(p_points int) returns numeric
language sql stable security definer set search_path = public as $$
  select round(coalesce(p_points, 0) * (loyalty_settings()->>'valuePer100')::numeric / 100, 2);
$$;

-- „1 dukat / 2 dukaty / 5 dukatów”
create or replace function pl_dukaty(n int) returns text
language sql immutable set search_path = public as $$
  select n || ' ' || pl_plural(abs(n), 'dukat', 'dukaty', 'dukatów');
$$;

-- Saldo: niewydane i ważne dukaty ze wszystkich partii.
create or replace function dukat_balance(p_client uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(remaining), 0)::int from dukat_entries
  where client_id = p_client and points > 0 and undone_at is null and remaining > 0 and expires_on >= voucher_today();
$$;

-- Nowa partia dukatów. null, gdy nic nie przyznano (0 dukatów, program wyłączony, już przyznane za to samo zdarzenie).
create or replace function dukat_earn(p_client uuid, p_kind text, p_points int, p_booking uuid default null, p_ref text default null,
                                      p_note text default null, p_by uuid default null, p_mult numeric default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := loyalty_settings();
  v_id bigint;
begin
  if p_client is null or coalesce(p_points, 0) <= 0 or current_location() is null then return null; end if;
  if not (s->>'enabled')::boolean and p_kind not in ('manual', 'refund') then return null; end if;
  insert into dukat_entries (location_id, client_id, kind, points, remaining, expires_on, booking_id, ref, note, multiplier, created_by)
    values (current_location(), p_client, p_kind, p_points, p_points,
            (voucher_today() + make_interval(months => (s->>'validMonths')::int))::date,
            p_booking, p_ref, left(p_note, 200), p_mult, p_by)
    on conflict (client_id, ref) where ref is not null and undone_at is null do nothing
    returning id into v_id;
  return v_id;
end;
$$;

-- Zdejmuje dukaty z partii (najpierw najwcześniej tracące ważność). Zwraca, ile zdjęto.
create or replace function dukat_consume(p_client uuid, p_points int, p_entry bigint) returns int
language plpgsql security definer set search_path = public as $$
declare
  lot record;
  v_left int := p_points;
  v_take int;
begin
  for lot in
    select id, remaining from dukat_entries
    where client_id = p_client and points > 0 and undone_at is null and remaining > 0 and expires_on >= voucher_today()
    order by expires_on, id
    for update
  loop
    exit when v_left <= 0;
    continue when lot.remaining <= 0;
    v_take := least(v_left, lot.remaining);
    update dukat_entries set remaining = remaining - v_take where id = lot.id;
    insert into dukat_spend_parts (spend_id, earn_id, points) values (p_entry, lot.id, v_take);
    v_left := v_left - v_take;
  end loop;
  return p_points - v_left;
end;
$$;

-- Wydanie dukatów (rabat przy wizycie, korekta właściciela).
create or replace function dukat_spend(p_client uuid, p_points int, p_kind text, p_booking uuid default null,
                                       p_note text default null, p_by uuid default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_id bigint;
  v_got int;
  v_bal int;
begin
  if coalesce(p_points, 0) <= 0 then raise exception 'Podaj liczbę dukatów.'; end if;
  perform pg_advisory_xact_lock(hashtext('dukaty:' || p_client));
  v_bal := dukat_balance(p_client);
  if v_bal < p_points then raise exception 'Na koncie jest tylko %.', pl_dukaty(v_bal); end if;
  insert into dukat_entries (location_id, client_id, kind, points, booking_id, note, created_by)
    values (current_location(), p_client, p_kind, -p_points, p_booking, left(p_note, 200), p_by) returning id into v_id;
  v_got := dukat_consume(p_client, p_points, v_id);
  if v_got < p_points then raise exception 'Na koncie jest za mało dukatów.'; end if;
  return v_id;
end;
$$;

-- Zwrot wydanych dukatów (odwołana wizyta). Partia cofnięta w międzyczasie → zwrot jako nowa partia.
create or replace function dukat_unspend(p_entry bigint) returns int
language plpgsql security definer set search_path = public as $$
declare
  e dukat_entries;
  p record;
  n int := 0;
  v_lost int;
begin
  update dukat_entries set undone_at = now() where id = p_entry and points < 0 and undone_at is null returning * into e;
  if not found then return 0; end if;
  for p in select sp.earn_id, sp.points, x.undone_at, x.shortfall from dukat_spend_parts sp join dukat_entries x on x.id = sp.earn_id
           where sp.spend_id = p_entry for update of x loop
    if p.undone_at is null then
      update dukat_entries set remaining = remaining + p.points where id = p.earn_id;
      n := n + p.points;
    else
      -- partia cofnięta: część, której nie dało się wtedy zdjąć z innych partii, przepada; reszta wraca jako nowa partia
      v_lost := least(p.shortfall, p.points);
      update dukat_entries set shortfall = shortfall - v_lost where id = p.earn_id;
      if p.points - v_lost > 0 then
        perform dukat_earn(e.client_id, 'refund', p.points - v_lost, e.booking_id, null, 'Zwrot dukatów', null);
        n := n + p.points - v_lost;
      end if;
    end if;
  end loop;
  return n;
end;
$$;

-- Cofnięcie przyznanej partii (cofnięte rozliczenie, anulowany bon). Część już wydaną zdejmuje z innych partii, jeśli są.
create or replace function dukat_take_back(p_earn bigint, p_note text default null) returns int
language plpgsql security definer set search_path = public as $$
declare
  e dukat_entries;
  v_short int;
  v_rev bigint;
  v_got int := 0;
begin
  select * into e from dukat_entries where id = p_earn and points > 0 and undone_at is null for update;
  if not found then return 0; end if;
  v_short := e.points - e.remaining;
  update dukat_entries set remaining = 0, undone_at = now() where id = e.id;
  if v_short > 0 then
    insert into dukat_entries (location_id, client_id, kind, points, booking_id, note)
      values (e.location_id, e.client_id, 'reversal', -v_short, e.booking_id, left(coalesce(p_note, 'Korekta'), 200)) returning id into v_rev;
    v_got := dukat_consume(e.client_id, v_short, v_rev);
    if v_got = 0 then delete from dukat_entries where id = v_rev;
    elsif v_got < v_short then update dukat_entries set points = -v_got where id = v_rev;
    end if;
    if v_got < v_short then update dukat_entries set shortfall = v_short - v_got where id = e.id; end if;
  end if;
  return e.remaining + v_got;
end;
$$;

-- Rodzaj wizyty: masaz | sauna | wydarzenie | inne
create or replace function booking_kind(p_booking uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from resource_reservations r where r.booking_id = p_booking and r.provider_id is not null) then 'masaz'
              else coalesce((select case se.kind when 'sauna_evening' then 'sauna' when 'event' then 'wydarzenie' else 'inne' end
                             from booking_items bi join sessions se on se.id = bi.session_id
                             where bi.booking_id = p_booking order by bi.id limit 1), 'inne') end;
$$;

create or replace function booking_title(p_booking uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(se.title, s.name) from booking_items bi
  left join sessions se on se.id = bi.session_id left join services s on s.id = bi.service_id
  where bi.booking_id = p_booking and bi.service_id is not null order by bi.id limit 1;
$$;

-- Początek i koniec wizyty (masaż: czas w gabinecie; sauna / wydarzenie: sesja).
create or replace function booking_start(p_booking uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select coalesce((select min(lower(r.during)) from resource_reservations r where r.booking_id = p_booking and r.provider_id is not null),
                  (select se.starts_at from booking_items bi join sessions se on se.id = bi.session_id
                   where bi.booking_id = p_booking and bi.service_id is not null order by bi.id limit 1));
$$;

create or replace function booking_end(p_booking uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select coalesce((select max(upper(r.during)) from resource_reservations r where r.booking_id = p_booking and r.provider_id is not null),
                  (select se.ends_at from booking_items bi join sessions se on se.id = bi.session_id
                   where bi.booking_id = p_booking and bi.service_id is not null order by bi.id limit 1));
$$;

-- Rabat dukatami przy rezerwacji: {points, value} albo null.
create or replace function booking_dukaty(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('points', -sum(points), 'value', dukat_value(-sum(points)::int))
  from dukat_entries where booking_id = p_booking and kind = 'redeem' and undone_at is null
  having count(*) > 0;
$$;

-- Do zapłaty na miejscu: cena − bon − dukaty (karnet = 0). null = cena nieustalona.
create or replace function booking_due(p_booking uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case when booking_pass(p_booking) is not null then 0
              when booking_price(p_booking) is null then null
              else greatest(0, booking_price(p_booking)
                     - coalesce((select sum(coalesce(r.amount, booking_price(p_booking))) from voucher_redemptions r
                                 where r.booking_id = p_booking and r.undone_at is null), 0)
                     - coalesce((booking_dukaty(p_booking)->>'value')::numeric, 0)) end;
$$;

-- Rozliczenie: {amount, method, at} albo null.
create or replace function booking_settled(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('amount', b.paid_amount, 'method', b.paid_with, 'at', b.settled_at)
  from bookings b where b.id = p_booking and b.settled_at is not null;
$$;

-- Mnożnik dukatów dla wizyty o danej godzinie (najwyższy z pasujących kampanii).
create or replace function loyalty_multiplier(p_at timestamptz) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(max(c.multiplier), 1) from loyalty_campaigns c
  where c.location_id = current_location() and c.active
    and (p_at at time zone push_tz())::date between c.starts_on and c.ends_on
    and (c.weekdays is null or extract(isodow from p_at at time zone push_tz())::int = any (c.weekdays))
    and (c.hour_from is null or (extract(hour from p_at at time zone push_tz())::int >= c.hour_from
                                 and extract(hour from p_at at time zone push_tz())::int < c.hour_to));
$$;

-- Ile wizyt na karcie danego dnia (kampania może zmniejszyć — wygrywa najkorzystniejsza dla klienta).
create or replace function loyalty_card_size(p_day date) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select min(c.stamps_visits) from loyalty_campaigns c
                   where c.location_id = current_location() and c.active and c.stamps_visits is not null
                     and p_day between c.starts_on and c.ends_on),
                  (loyalty_settings()->>'stampsVisits')::int);
$$;

create or replace function loyalty_card_count(p_client uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from loyalty_stamps where client_id = p_client and undone_at is null and rewarded_at is null;
$$;

-- Komplet pieczątek → bon „Wizyta gratis” w Moich bonach. Zwraca liczbę wydanych nagród.
create or replace function loyalty_check_card(p_client uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := loyalty_settings();
  v_size int := loyalty_card_size(voucher_today());
  v_value numeric := (s->>'rewardValue')::numeric;
  v_months int := (s->>'rewardValidMonths')::int;
  v_title text := s->>'rewardTitle';
  v_vid uuid;
  v_until date;
  n int := 0;
begin
  if p_client is null or not (s->>'enabled')::boolean or not (s->>'stampsEnabled')::boolean then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('card:' || p_client));
  while loyalty_card_count(p_client) >= v_size loop
    v_until := (voucher_today() + make_interval(months => v_months))::date;
    insert into vouchers (location_id, kind, title, description, value, balance, people, code, status, source, paid_with, paid_at,
                          valid_months, valid_until, holder_id, note)
      values (current_location(), 'amount', v_title,
              'Nagroda z karty wizyt: komplet ' || v_size || ' pieczątek. Opłaca wizytę do ' || pl_money(v_value) || '.',
              v_value, v_value, 1, voucher_code(), 'active', 'reward', 'other', now(), v_months, v_until, p_client, 'Nagroda: karta wizyt')
      returning id into v_vid;
    update loyalty_stamps set rewarded_at = now(), reward_voucher_id = v_vid
      where id in (select id from loyalty_stamps where client_id = p_client and undone_at is null and rewarded_at is null
                   order by created_at, id limit v_size);
    perform push_personal(p_client, 'info', '🎉 ' || v_title || '!',
      'Masz komplet ' || v_size || ' pieczątek. W Moich bonach czeka „' || v_title || '” do ' || pl_money(v_value)
        || ', ważny do ' || to_char(v_until, 'DD.MM.YYYY') || '. Zarezerwuj termin i zapłać bonem w aplikacji!', '/bony', 'card:' || v_vid);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Cofa nagrody za wizytę (cofnięte rozliczenie / odwołanie). Zwraca ostrzeżenie dla właściciela albo null.
create or replace function loyalty_undo_booking(p_booking uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  e record;
begin
  for e in select id from dukat_entries
           where booking_id = p_booking and points > 0 and undone_at is null and kind in ('visit', 'referral', 'referral_friend') loop
    perform dukat_take_back(e.id, 'Cofnięte rozliczenie wizyty');
  end loop;
  update loyalty_stamps set undone_at = now() where booking_id = p_booking and undone_at is null and rewarded_at is null;
  if exists (select 1 from loyalty_stamps where booking_id = p_booking and undone_at is null and rewarded_at is not null) then
    return 'Pieczątka z tej wizyty weszła już do nagrody „wizyta gratis” — bon nagrody zostaje u klienta (w razie potrzeby anuluj go w Panelu → Bony).';
  end if;
  return null;
end;
$$;

-- =========================================================
-- ROZLICZENIE WIZYTY (właściciel)
-- =========================================================
create or replace function admin_settle_booking(p_booking uuid, p_amount numeric, p_method text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := loyalty_settings();
  b bookings;
  v_amount numeric := round(p_amount, 2);
  v_kind text;
  v_start timestamptz;
  v_mult numeric := 1;
  v_pts int := 0;
  v_stamp boolean := false;
  v_rewards int := 0;
  v_referrer uuid;
  v_size int;
  v_count int;
  v_body text;
begin
  perform assert_owner();
  select * into b from bookings where id = p_booking and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiej rezerwacji.'; end if;
  if b.status not in ('pending', 'confirmed') then raise exception 'Ta rezerwacja jest odwołana.'; end if;
  if b.settled_at is not null then raise exception 'Ta wizyta jest już rozliczona.'; end if;
  if v_amount is null or v_amount < 0 or v_amount > 100000 then raise exception 'Wpisz kwotę, którą klient zapłacił na miejscu (0 lub więcej).'; end if;
  if v_amount > 0 and coalesce(p_method, '') not in ('cash', 'card', 'blik', 'transfer', 'other') then
    raise exception 'Zaznacz, jak klient zapłacił.';
  end if;
  update bookings set paid_amount = v_amount, paid_with = case when v_amount > 0 then p_method end,
                      settled_at = now(), settled_by = auth.uid(), payment = 'paid_onsite'
    where id = b.id;

  if b.client_id is not null and (s->>'enabled')::boolean then
    v_kind := booking_kind(b.id);
    v_start := booking_start(b.id);
    v_mult := loyalty_multiplier(coalesce(v_start, push_clock()));
    v_pts := floor(v_amount * (s->>'earnPerZloty')::numeric * v_mult)::int;
    perform dukat_earn(b.client_id, 'visit', v_pts, b.id, 'visit:' || b.id, booking_title(b.id), auth.uid(),
                       case when v_mult > 1 then v_mult end);
    -- pieczątka: opłacona wizyta (gotówka, karta… albo bon podarunkowy) — masaż / sauna (wydarzenia, jeśli właściciel włączy).
    -- Bez pieczątki: wizyta z karnetu (karnet to już rabat) i wizyta opłacona nagrodą z karty.
    if (s->>'stampsEnabled')::boolean and coalesce(s->'stampKinds', '[]'::jsonb) ? v_kind and booking_pass(b.id) is null
       and not exists (select 1 from voucher_redemptions r join vouchers x on x.id = r.voucher_id
                       where r.booking_id = b.id and r.undone_at is null and x.source = 'reward')
       and (v_amount > 0 or exists (select 1 from voucher_redemptions r where r.booking_id = b.id and r.undone_at is null)) then
      insert into loyalty_stamps (location_id, client_id, booking_id) values (current_location(), b.client_id, b.id);
      v_stamp := true;
      v_rewards := loyalty_check_card(b.client_id);
    end if;
    -- polecenie: pierwsza opłacona wizyta osoby z kodem polecającym → nagroda dla obojga
    if (s->>'referralEnabled')::boolean and v_amount > 0 then
      select referred_by into v_referrer from profiles where id = b.client_id;
      if v_referrer is not null and not exists (select 1 from dukat_entries where client_id = b.client_id and kind = 'referral_friend'
                                                and undone_at is null) then
        perform dukat_earn(b.client_id, 'referral_friend', (s->>'referralFriendPoints')::int, b.id, 'referral_friend',
                           'Prezent za pierwszą wizytę z polecenia', auth.uid());
        if (select count(*) from dukat_entries where client_id = v_referrer and kind = 'referral' and undone_at is null
              and created_at > now() - interval '30 days') < 10
           and dukat_earn(v_referrer, 'referral', (s->>'referralPoints')::int, b.id, 'referral:' || b.client_id,
                          'Polecenie — dziękujemy!', auth.uid()) is not null then
          perform push_personal(v_referrer, 'info', 'Twoje polecenie zadziałało 🎁',
            'Osoba z Twoim kodem była u nas na pierwszej wizycie. Dostajesz ' || pl_dukaty((s->>'referralPoints')::int)
              || ' (' || pl_money(dukat_value((s->>'referralPoints')::int)) || '). Dziękujemy, że polecasz Zapiecek!',
            '/portfel', 'ref:' || b.client_id);
        end if;
      end if;
    end if;
    v_size := loyalty_card_size(voucher_today());
    v_count := loyalty_card_count(b.client_id);
    if v_pts > 0 or v_stamp then
      v_body := 'Dziękujemy za wizytę!'
        || case when v_pts > 0 then ' +' || pl_dukaty(v_pts) || case when v_mult > 1 then ' (×' || replace(v_mult::text, '.0', '') || ')' else '' end
                                    || ' — masz ' || pl_dukaty(dukat_balance(b.client_id)) || '.' else '' end
        || case when v_stamp and v_rewards = 0 then ' Karta wizyt: ' || v_count || '/' || v_size
                  || case when v_size - v_count = 1 then ' — następna opłacona wizyta da Ci nagrodę!' else '.' end else '' end;
      perform push_personal(b.client_id, 'info', 'Dukaty dodane 💰', v_body, '/portfel', 'settle:' || b.id || ':' || v_amount);
    end if;
  end if;

  return jsonb_build_object('points', v_pts, 'multiplier', v_mult, 'stamp', v_stamp, 'rewards', v_rewards,
    'card', case when b.client_id is not null then jsonb_build_object('count', loyalty_card_count(b.client_id), 'size', loyalty_card_size(voucher_today())) end,
    'balance', case when b.client_id is not null then dukat_balance(b.client_id) end,
    'client', b.client_id is not null);
end;
$$;

create or replace function admin_unsettle_booking(p_booking uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  v_warn text;
begin
  perform assert_owner();
  select * into b from bookings where id = p_booking and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiej rezerwacji.'; end if;
  if b.settled_at is null then raise exception 'Ta wizyta nie jest rozliczona.'; end if;
  v_warn := loyalty_undo_booking(b.id);
  update bookings set paid_amount = null, paid_with = null, settled_at = null, settled_by = null, payment = 'unpaid' where id = b.id;
  return jsonb_build_object('warning', v_warn);
end;
$$;

-- Utarg: rozliczone wizyty w dniach od–do (data rozliczenia) + sprzedane bony i karnety + nierozliczone wizyty.
create or replace function admin_revenue(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text := push_tz();
begin
  perform assert_owner();
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Wybierz zakres dat.'; end if;
  if p_to - p_from > 366 then raise exception 'Najwyżej rok naraz.'; end if;
  return (
    with x as (
      select b.id, b.paid_amount, b.paid_with, booking_kind(b.id) as k from bookings b
      where b.location_id = current_location() and b.settled_at is not null and b.status <> 'cancelled'
        and (b.settled_at at time zone v_tz)::date between p_from and p_to)
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'total', coalesce(sum(paid_amount), 0), 'count', count(*),
      'byMethod', jsonb_build_object(
        'cash', coalesce(sum(paid_amount) filter (where paid_with = 'cash'), 0),
        'card', coalesce(sum(paid_amount) filter (where paid_with = 'card'), 0),
        'blik', coalesce(sum(paid_amount) filter (where paid_with = 'blik'), 0),
        'transfer', coalesce(sum(paid_amount) filter (where paid_with = 'transfer'), 0),
        'other', coalesce(sum(paid_amount) filter (where paid_with = 'other'), 0)),
      'byKind', jsonb_build_object(
        'masaz', coalesce(sum(paid_amount) filter (where k = 'masaz'), 0),
        'sauna', coalesce(sum(paid_amount) filter (where k = 'sauna'), 0),
        'wydarzenie', coalesce(sum(paid_amount) filter (where k = 'wydarzenie'), 0),
        'inne', coalesce(sum(paid_amount) filter (where k = 'inne'), 0)),
      'vouchersSold', (select coalesce(sum(v.value), 0) from vouchers v
                       where v.location_id = current_location() and v.paid_at is not null and v.source <> 'reward' and v.status <> 'cancelled'
                         and (v.paid_at at time zone v_tz)::date between p_from and p_to),
      'passesSold', (select coalesce(sum(p.price), 0) from passes p
                     where p.location_id = current_location() and p.paid_at is not null and p.status <> 'cancelled'
                       and (p.paid_at at time zone v_tz)::date between p_from and p_to),
      'dukatyRedeemed', (select coalesce(dukat_value(-sum(e.points)::int), 0) from dukat_entries e
                         where e.location_id = current_location() and e.kind = 'redeem' and e.undone_at is null
                           and (e.created_at at time zone v_tz)::date between p_from and p_to),
      'unsettled', (select count(*) from bookings b
                    where b.location_id = current_location() and b.status in ('pending', 'confirmed') and b.settled_at is null
                      and b.created_at < (p_to + 1)::timestamp at time zone v_tz
                      and booking_end(b.id) < now() and (booking_end(b.id) at time zone v_tz)::date between p_from and p_to))
    from x);
end;
$$;

-- =========================================================
-- KLIENT: portfel, płacenie dukatami, polecenia, urodziny
-- =========================================================
create or replace function loyalty_campaigns_json(p_from date) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'title', c.title, 'description', c.description, 'startsOn', c.starts_on, 'endsOn', c.ends_on,
      'multiplier', c.multiplier, 'weekdays', c.weekdays, 'hourFrom', c.hour_from, 'hourTo', c.hour_to, 'stampsVisits', c.stamps_visits,
      'active', c.active, 'now', p_from between c.starts_on and c.ends_on) order by c.starts_on, c.created_at), '[]'::jsonb)
  from loyalty_campaigns c
  where c.location_id = current_location() and c.active and c.ends_on >= p_from and c.starts_on <= p_from + 30;
$$;

create or replace function app_my_wallet() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb := loyalty_settings();
  v_uid uuid := auth.uid();
  v_today date := voucher_today();
  v_rules jsonb;
  v_bal int;
  p profiles;
begin
  v_rules := jsonb_build_object(
    'enabled', (s->>'enabled')::boolean, 'earnPerZloty', (s->>'earnPerZloty')::numeric, 'valuePer100', (s->>'valuePer100')::numeric,
    'minRedeem', (s->>'minRedeem')::int, 'maxRedeemPercent', (s->>'maxRedeemPercent')::int, 'validMonths', (s->>'validMonths')::int,
    'stampsEnabled', (s->>'stampsEnabled')::boolean, 'cardSize', loyalty_card_size(v_today), 'stampKinds', s->'stampKinds',
    'rewardTitle', s->>'rewardTitle', 'rewardValue', (s->>'rewardValue')::numeric,
    'welcomeEnabled', (s->>'welcomeEnabled')::boolean, 'welcomePoints', (s->>'welcomePoints')::int,
    'birthdayEnabled', (s->>'birthdayEnabled')::boolean, 'birthdayPoints', (s->>'birthdayPoints')::int,
    'referralEnabled', (s->>'referralEnabled')::boolean, 'referralPoints', (s->>'referralPoints')::int,
    'referralFriendPoints', (s->>'referralFriendPoints')::int,
    'multiplierNow', loyalty_multiplier(push_clock()));
  if v_uid is null then
    return jsonb_build_object('loggedIn', false, 'rules', v_rules, 'campaigns', loyalty_campaigns_json(v_today));
  end if;
  select * into p from profiles where id = v_uid;
  v_bal := dukat_balance(v_uid);
  return jsonb_build_object(
    'loggedIn', true, 'rules', v_rules, 'campaigns', loyalty_campaigns_json(v_today),
    'balance', v_bal, 'value', dukat_value(v_bal),
    'expiring', (select jsonb_build_object('points', sum(remaining), 'date', min(expires_on)) from dukat_entries
                 where client_id = v_uid and points > 0 and undone_at is null and remaining > 0
                   and expires_on between v_today and v_today + 30 having sum(remaining) > 0),
    'card', jsonb_build_object('count', loyalty_card_count(v_uid), 'size', loyalty_card_size(v_today),
                               'rewards', (select count(distinct reward_voucher_id) from loyalty_stamps where client_id = v_uid and rewarded_at is not null)),
    'history', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'points', e.points, 'at', e.created_at,
                                                              'note', e.note, 'multiplier', e.multiplier, 'expiresOn', case when e.points > 0 then e.expires_on end,
                                                              'undone', e.undone_at is not null) order by e.created_at desc, e.id desc)
                         from (select * from dukat_entries where client_id = v_uid order by created_at desc, id desc limit 60) e), '[]'::jsonb),
    'referral', jsonb_build_object('code', upper(p.referral_code), 'referred', p.referred_by is not null,
                                   'canClaim', p.referred_by is null and p.created_at > now() - interval '30 days'
                                               and not exists (select 1 from bookings b where b.client_id = v_uid and b.settled_at is not null and b.paid_amount > 0),
                                   'friends', (select count(*) from profiles f where f.referred_by = v_uid),
                                   'rewarded', (select count(*) from dukat_entries x where x.client_id = v_uid and x.kind = 'referral' and x.undone_at is null)),
    'birthDate', p.birth_date);
end;
$$;

create or replace function pay_booking_with_dukaty(p_booking uuid, p_points int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := loyalty_settings();
  v_uid uuid := auth.uid();
  b bookings;
  v_min int := (s->>'minRedeem')::int;
  v_end timestamptz;
  v_price numeric;
  v_due numeric;
  v_max int;
  v_bal int;
  v_pts int;
begin
  if v_uid is null then raise exception 'Zaloguj się.'; end if;
  if not (s->>'enabled')::boolean then raise exception 'Program dukatów jest teraz wyłączony.'; end if;
  select * into b from bookings where id = p_booking for update;
  if not found or b.client_id is distinct from v_uid then raise exception 'Nie ma takiej rezerwacji.'; end if;
  if b.status not in ('pending', 'confirmed') then raise exception 'Ta rezerwacja jest odwołana.'; end if;
  if b.settled_at is not null then raise exception 'Ta wizyta jest już rozliczona.'; end if;
  if booking_pass(b.id) is not null then raise exception 'Ta wizyta jest już opłacona karnetem.'; end if;
  if booking_dukaty(b.id) is not null then raise exception 'Ta wizyta jest już częściowo opłacona dukatami.'; end if;
  v_end := booking_end(b.id);
  if v_end is not null and v_end <= now() then raise exception 'Ta wizyta już się odbyła.'; end if;
  v_price := booking_price(b.id);
  if v_price is null or v_price <= 0 then raise exception 'Cena tej wizyty nie jest jeszcze ustalona — dukaty wykorzystasz przy innej wizycie.'; end if;
  v_due := booking_due(b.id);
  if v_due <= 0 then raise exception 'Ta wizyta jest już opłacona.'; end if;
  v_max := floor(least(v_due, round(v_price * (s->>'maxRedeemPercent')::numeric / 100, 2)) * 100 / (s->>'valuePer100')::numeric)::int;
  v_bal := dukat_balance(v_uid);
  if v_bal < v_min then raise exception 'Do wymiany potrzebujesz co najmniej % — masz %.', pl_dukaty(v_min), pl_dukaty(v_bal); end if;
  if v_max < v_min then raise exception 'Tej wizyty nie opłacisz dukatami — do zapłaty zostało tylko %.', pl_money(v_due); end if;
  v_pts := coalesce(p_points, least(v_bal, v_max));
  if v_pts < v_min then raise exception 'Najmniej %.', pl_dukaty(v_min); end if;
  if v_pts > v_max then
    raise exception 'Za tę wizytę zapłacisz dukatami najwyżej % (do % ceny).', pl_dukaty(v_max), (s->>'maxRedeemPercent') || '%';
  end if;
  if v_pts > v_bal then raise exception 'Masz tylko %.', pl_dukaty(v_bal); end if;
  perform dukat_spend(v_uid, v_pts, 'redeem', b.id, booking_title(b.id), v_uid);
  return jsonb_build_object('points', v_pts, 'value', dukat_value(v_pts), 'toPay', booking_due(b.id), 'balance', dukat_balance(v_uid));
end;
$$;

create or replace function unpay_booking_dukaty(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  e record;
begin
  if auth.uid() is null then raise exception 'Zaloguj się.'; end if;
  if not exists (select 1 from bookings b where b.id = p_booking and b.client_id = auth.uid() and b.status in ('pending', 'confirmed')
                 and b.settled_at is null) then
    raise exception 'Nie ma takiej rezerwacji.';
  end if;
  if booking_start(p_booking) <= now() then
    raise exception 'Wizyta już się zaczęła — zmianę płatności załatwisz w recepcji.';
  end if;
  for e in select id from dukat_entries where booking_id = p_booking and kind = 'redeem' and undone_at is null loop
    perform dukat_unspend(e.id);
  end loop;
end;
$$;

-- Kod polecający (w ciągu 30 dni od założenia konta, przed pierwszą opłaconą wizytą). {ok, error?}
create or replace function claim_referral(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := loyalty_settings();
  v_uid uuid := auth.uid();
  me profiles;
  v_ref profiles;
begin
  if v_uid is null then raise exception 'Zaloguj się.'; end if;
  if not (s->>'enabled')::boolean or not (s->>'referralEnabled')::boolean then
    return jsonb_build_object('ok', false, 'error', 'Program poleceń jest teraz wyłączony.');
  end if;
  if (select count(*) from voucher_claim_attempts where user_id = v_uid and created_at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'Za dużo prób. Spróbuj ponownie za godzinę.');
  end if;
  select * into me from profiles where id = v_uid;
  if me.referred_by is not null then return jsonb_build_object('ok', false, 'error', 'Masz już wpisany kod polecający.'); end if;
  if me.created_at < now() - interval '30 days' then
    return jsonb_build_object('ok', false, 'error', 'Kod polecający można wpisać w ciągu 30 dni od założenia konta.');
  end if;
  if exists (select 1 from bookings b where b.client_id = v_uid and b.settled_at is not null and b.paid_amount > 0) then
    return jsonb_build_object('ok', false, 'error', 'Kod polecający działa tylko przed pierwszą wizytą.');
  end if;
  select * into v_ref from profiles where referral_code = lower(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  if not found then
    insert into voucher_claim_attempts (user_id) values (v_uid);
    return jsonb_build_object('ok', false, 'error', 'Nie znaleźliśmy takiego kodu. Sprawdź, czy jest przepisany dokładnie.');
  end if;
  if v_ref.id = v_uid then return jsonb_build_object('ok', false, 'error', 'To Twój własny kod 🙂 Podaj go znajomym!'); end if;
  if v_ref.referred_by = v_uid then return jsonb_build_object('ok', false, 'error', 'Ta osoba ma już Twój kod — polecenia nie działają w obie strony.'); end if;
  update profiles set referred_by = v_ref.id where id = v_uid;
  return jsonb_build_object('ok', true, 'friendPoints', (s->>'referralFriendPoints')::int);
end;
$$;

create or replace function set_my_birth_date(p_date date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Zaloguj się.'; end if;
  if p_date is null then raise exception 'Wybierz datę urodzenia.'; end if;
  if p_date > voucher_today() - interval '10 years' or p_date < voucher_today() - interval '110 years' then
    raise exception 'Sprawdź datę urodzenia.';
  end if;
  update profiles set birth_date = p_date where id = auth.uid() and birth_date is null;
  if not found then raise exception 'Datę urodzin można wpisać tylko raz. Pomyłka? Napisz albo zadzwoń do nas.'; end if;
end;
$$;

-- =========================================================
-- WŁAŚCICIEL: ustawienia, kampanie, portfel klienta, korekty
-- =========================================================
create or replace function admin_loyalty() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := voucher_today();
  v_month timestamptz := date_trunc('month', push_clock() at time zone push_tz()) at time zone push_tz();
  v_out int;
begin
  perform assert_owner();
  select coalesce(sum(remaining), 0) into v_out from dukat_entries
    where location_id = current_location() and points > 0 and undone_at is null and remaining > 0 and expires_on >= v_today;
  return jsonb_build_object(
    'settings', loyalty_settings(),
    'cardSizeToday', loyalty_card_size(v_today),
    'multiplierNow', loyalty_multiplier(push_clock()),
    'stats', jsonb_build_object(
      'outstanding', v_out, 'outstandingValue', dukat_value(v_out),
      'members', (select count(distinct client_id) from dukat_entries where location_id = current_location() and undone_at is null),
      'earnedMonth', (select coalesce(sum(points), 0) from dukat_entries where location_id = current_location() and points > 0
                        and undone_at is null and created_at >= v_month),
      'redeemedMonth', (select coalesce(-sum(points), 0) from dukat_entries where location_id = current_location() and kind = 'redeem'
                          and undone_at is null and created_at >= v_month),
      'expiredMonth', (select coalesce(-sum(points), 0) from dukat_entries where location_id = current_location() and kind = 'expire'
                         and created_at >= v_month),
      'rewardsMonth', (select count(*) from vouchers where location_id = current_location() and source = 'reward' and created_at >= v_month),
      'openCards', (select count(distinct client_id) from loyalty_stamps where location_id = current_location() and undone_at is null and rewarded_at is null)),
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'title', c.title, 'description', c.description, 'startsOn', c.starts_on, 'endsOn', c.ends_on,
        'multiplier', c.multiplier, 'weekdays', c.weekdays, 'hourFrom', c.hour_from, 'hourTo', c.hour_to,
        'stampsVisits', c.stamps_visits, 'active', c.active,
        'status', case when not c.active then 'off' when c.ends_on < v_today then 'past' when c.starts_on > v_today then 'upcoming' else 'now' end)
        order by (c.ends_on < v_today), c.starts_on desc)
      from loyalty_campaigns c where c.location_id = current_location()), '[]'::jsonb));
end;
$$;

create or replace function admin_save_loyalty_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
  k text;
  v_kinds jsonb;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe ustawienia.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('enabled', 'earnPerZloty', 'valuePer100', 'minRedeem', 'maxRedeemPercent', 'validMonths', 'stampsEnabled', 'stampsVisits',
                 'stampKinds', 'rewardTitle', 'rewardValue', 'rewardValidMonths', 'welcomeEnabled', 'welcomePoints', 'birthdayEnabled',
                 'birthdayPoints', 'referralEnabled', 'referralPoints', 'referralFriendPoints') then
      raise exception 'Nieznane ustawienie: %', k;
    end if;
  end loop;
  v := loyalty_settings() || p;
  begin
    if (v->>'enabled')::boolean is null or (v->>'stampsEnabled')::boolean is null or (v->>'welcomeEnabled')::boolean is null
       or (v->>'birthdayEnabled')::boolean is null or (v->>'referralEnabled')::boolean is null then
      raise exception 'bad';
    end if;
    if (v->>'earnPerZloty')::numeric not between 0.1 and 10 then raise exception 'Dukaty za 1 zł: od 0,1 do 10.'; end if;
    if (v->>'valuePer100')::numeric not between 1 and 100 then raise exception 'Wartość 100 dukatów: od 1 do 100 zł.'; end if;
    if (v->>'minRedeem')::int not between 1 and 10000 then raise exception 'Najmniej do wymiany: od 1 do 10 000 dukatów.'; end if;
    if (v->>'maxRedeemPercent')::int not between 1 and 100 then raise exception 'Część ceny płatna dukatami: od 1 do 100%%.'; end if;
    if (v->>'validMonths')::int not between 1 and 60 then raise exception 'Ważność dukatów: od 1 do 60 miesięcy.'; end if;
    if (v->>'stampsVisits')::int not between 2 and 30 then raise exception 'Karta wizyt: od 2 do 30 wizyt.'; end if;
    if (v->>'rewardValue')::numeric not between 1 and 10000 then raise exception 'Wartość nagrody: od 1 do 10 000 zł.'; end if;
    if (v->>'rewardValidMonths')::int not between 1 and 24 then raise exception 'Ważność nagrody: od 1 do 24 miesięcy.'; end if;
    if length(btrim(coalesce(v->>'rewardTitle', ''))) not between 1 and 60 then raise exception 'Nazwa nagrody: od 1 do 60 znaków.'; end if;
    if (v->>'welcomePoints')::int not between 0 and 10000 or (v->>'birthdayPoints')::int not between 0 and 10000
       or (v->>'referralPoints')::int not between 0 and 10000 or (v->>'referralFriendPoints')::int not between 0 and 10000 then
      raise exception 'Nagrody w dukatach: od 0 do 10 000.';
    end if;
  exception
    when raise_exception then
      if sqlerrm = 'bad' then raise exception 'Nieprawidłowe ustawienia.'; end if;
      raise;
    when others then raise exception 'Nieprawidłowe ustawienia — sprawdź liczby.';
  end;
  v_kinds := coalesce(v->'stampKinds', '[]'::jsonb);
  if jsonb_typeof(v_kinds) <> 'array' or exists (select 1 from jsonb_array_elements_text(v_kinds) x where x not in ('masaz', 'sauna', 'wydarzenie')) then
    raise exception 'Karta wizyt: wybierz masaże, saunę i/lub wydarzenia.';
  end if;
  if (v->>'stampsEnabled')::boolean and jsonb_array_length(v_kinds) = 0 then
    raise exception 'Karta wizyt: zaznacz, co się liczy (masaże, sauna, wydarzenia).';
  end if;
  v := jsonb_set(v, '{rewardTitle}', to_jsonb(btrim(v->>'rewardTitle')));
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{loyalty}', v) where id = current_location();
  -- mniejsza karta od dziś: kto ma komplet — dostaje nagrodę od razu
  perform loyalty_check_card(c.client_id) from (select distinct client_id from loyalty_stamps
                                                where location_id = current_location() and undone_at is null and rewarded_at is null) c;
  return loyalty_settings();
end;
$$;

create or replace function admin_save_campaign(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_title text := btrim(coalesce(p->>'title', ''));
  v_desc text := nullif(btrim(coalesce(p->>'description', '')), '');
  v_from date;
  v_to date;
  v_mult numeric;
  v_days int[];
  v_hf int;
  v_ht int;
  v_stamps int;
  v_active boolean;
begin
  perform assert_owner();
  if length(v_title) not between 1 and 60 then raise exception 'Nazwa kampanii: od 1 do 60 znaków.'; end if;
  if length(v_desc) > 300 then raise exception 'Opis: najwyżej 300 znaków.'; end if;
  begin
    v_from := (p->>'startsOn')::date;
    v_to := (p->>'endsOn')::date;
    v_mult := coalesce((p->>'multiplier')::numeric, 1);
    v_hf := (p->>'hourFrom')::int;
    v_ht := (p->>'hourTo')::int;
    v_stamps := (p->>'stampsVisits')::int;
    v_active := coalesce((p->>'active')::boolean, true);
    if jsonb_typeof(p->'weekdays') = 'array' and jsonb_array_length(p->'weekdays') > 0 then
      select array_agg(distinct x::int order by x::int) into v_days from jsonb_array_elements_text(p->'weekdays') x;
    end if;
  exception when others then raise exception 'Sprawdź daty i liczby w kampanii.';
  end;
  if v_from is null or v_to is null then raise exception 'Wybierz, od kiedy do kiedy trwa kampania.'; end if;
  if v_to < v_from then raise exception 'Koniec kampanii nie może być przed początkiem.'; end if;
  if v_to - v_from > 366 then raise exception 'Kampania może trwać najwyżej rok.'; end if;
  if v_mult not between 1 and 5 or v_mult * 2 <> trunc(v_mult * 2) then raise exception 'Mnożnik dukatów: od ×1 do ×5 (co 0,5).'; end if;
  if v_stamps is not null and v_stamps not between 2 and 30 then raise exception 'Karta wizyt w kampanii: od 2 do 30 wizyt.'; end if;
  if v_mult = 1 and v_stamps is null then
    raise exception 'Kampania musi coś zmieniać: mnożnik dukatów albo liczbę wizyt na karcie.';
  end if;
  if v_days is not null and not (v_days <@ array[1, 2, 3, 4, 5, 6, 7]) then raise exception 'Nieprawidłowe dni tygodnia.'; end if;
  if (v_hf is null) <> (v_ht is null) or (v_hf is not null and (v_hf not between 0 and 23 or v_ht not between 1 and 24 or v_hf >= v_ht)) then
    raise exception 'Godziny: od–do, np. 10–17.';
  end if;
  if v_id is null then
    insert into loyalty_campaigns (location_id, title, description, starts_on, ends_on, multiplier, weekdays, hour_from, hour_to, stamps_visits, active)
      values (current_location(), v_title, v_desc, v_from, v_to, v_mult, v_days, v_hf, v_ht, v_stamps, v_active) returning id into v_id;
  else
    update loyalty_campaigns set title = v_title, description = v_desc, starts_on = v_from, ends_on = v_to, multiplier = v_mult,
           weekdays = v_days, hour_from = v_hf, hour_to = v_ht, stamps_visits = v_stamps, active = v_active, updated_at = now()
      where id = v_id and location_id = current_location();
    if not found then raise exception 'Nie ma takiej kampanii.'; end if;
  end if;
  -- karta mniejsza od dziś → nagrody dla tych, którzy mają już komplet
  perform loyalty_check_card(c.client_id) from (select distinct client_id from loyalty_stamps
                                                where location_id = current_location() and undone_at is null and rewarded_at is null) c;
  return v_id;
end;
$$;

create or replace function admin_delete_campaign(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  delete from loyalty_campaigns where id = p_id and location_id = current_location();
  if not found then raise exception 'Nie ma takiej kampanii.'; end if;
end;
$$;

create or replace function admin_client_wallet(p_client uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p profiles;
  v_bal int;
begin
  perform assert_owner();
  select * into p from profiles where id = p_client;
  if not found then raise exception 'Nie ma takiego klienta.'; end if;
  v_bal := dukat_balance(p.id);
  return jsonb_build_object(
    'id', p.id, 'name', coalesce(p.full_name, p.email), 'email', p.email, 'phone', p.phone, 'birthDate', p.birth_date,
    'balance', v_bal, 'value', dukat_value(v_bal),
    'card', jsonb_build_object('count', loyalty_card_count(p.id), 'size', loyalty_card_size(voucher_today())),
    'referredBy', (select coalesce(r.full_name, r.email) from profiles r where r.id = p.referred_by),
    'friends', (select count(*) from profiles f where f.referred_by = p.id),
    'visits', (select count(*) from bookings b where b.client_id = p.id and b.settled_at is not null and b.status <> 'cancelled'),
    'spent', (select coalesce(sum(b.paid_amount), 0) from bookings b where b.client_id = p.id and b.settled_at is not null and b.status <> 'cancelled'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'points', e.points, 'at', e.created_at,
                                                              'note', e.note, 'multiplier', e.multiplier, 'remaining', e.remaining,
                                                              'expiresOn', case when e.points > 0 then e.expires_on end,
                                                              'undone', e.undone_at is not null) order by e.created_at desc, e.id desc)
                         from (select * from dukat_entries where client_id = p.id order by created_at desc, id desc limit 100) e), '[]'::jsonb));
end;
$$;

-- Ręczna korekta: + prezent / przeprosiny, − pomyłka. Zawsze z powodem.
create or replace function admin_adjust_dukaty(p_client uuid, p_points int, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
begin
  perform assert_owner();
  if not exists (select 1 from profiles where id = p_client) then raise exception 'Nie ma takiego klienta.'; end if;
  if coalesce(p_points, 0) = 0 or abs(p_points) > 100000 then raise exception 'Podaj liczbę dukatów (np. 50 albo -50).'; end if;
  if length(v_note) not between 3 and 200 then raise exception 'Wpisz powód (np. „przeprosiny za spóźnienie”).'; end if;
  if p_points > 0 then
    perform dukat_earn(p_client, 'manual', p_points, null, null, v_note, auth.uid());
    perform push_personal(p_client, 'info', 'Prezent od Zapiecka 🎁',
      '+' || pl_dukaty(p_points) || ' (' || pl_money(dukat_value(p_points)) || '): ' || v_note || '.', '/portfel', 'adj:' || gen_random_uuid());
  else
    perform dukat_spend(p_client, -p_points, 'manual', null, v_note, auth.uid());
  end if;
  return admin_client_wallet(p_client);
end;
$$;

create or replace function admin_adjust_stamps(p_client uuid, p_delta int, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  if not exists (select 1 from profiles where id = p_client) then raise exception 'Nie ma takiego klienta.'; end if;
  if p_delta = 1 then
    insert into loyalty_stamps (location_id, client_id, note) values (current_location(), p_client, left(nullif(btrim(coalesce(p_note, '')), ''), 200));
    perform loyalty_check_card(p_client);
  elsif p_delta = -1 then
    update loyalty_stamps set undone_at = now()
      where id = (select id from loyalty_stamps where client_id = p_client and undone_at is null and rewarded_at is null
                  order by created_at desc, id desc limit 1);
    if not found then raise exception 'Na karcie nie ma pieczątek do zdjęcia.'; end if;
  else
    raise exception 'Dodaj albo zdejmij jedną pieczątkę.';
  end if;
  return admin_client_wallet(p_client);
end;
$$;

-- =========================================================
-- AUTOMATY: ważność, przypomnienia, urodziny, zmiana sezonu (w push_tick)
-- =========================================================
create or replace function loyalty_run() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := loyalty_settings();
  v_today date := voucher_today();
  v_leap boolean := extract(day from (date_trunc('year', v_today) + interval '2 months' - interval '1 day')) = 29;
  r record;
  v_id bigint;
  n_exp int := 0;
  n_rem int := 0;
  n_bday int := 0;
  n_card int := 0;
  v_key text;
begin
  -- 1. przepadłe dukaty (po końcu ważności)
  for r in select id, client_id, location_id, remaining from dukat_entries
           where points > 0 and undone_at is null and remaining > 0 and expires_on < v_today for update skip locked loop
    insert into dukat_entries (location_id, client_id, kind, points, ref, note)
      values (r.location_id, r.client_id, 'expire', -r.remaining, 'expire:' || r.id, 'Minęła ważność');
    update dukat_entries set remaining = 0 where id = r.id;
    n_exp := n_exp + 1;
  end loop;
  if not (s->>'enabled')::boolean or not push_in_window('campaign') then
    return jsonb_build_object('expired', n_exp, 'reminders', 0, 'birthdays', 0, 'cards', 0);
  end if;
  -- 2. przypomnienie: dukaty tracą ważność w ciągu 30 dni (najwyżej raz na 30 dni — klucz z numeru 30-dniowego okresu)
  for r in select client_id, sum(remaining)::int as pts, min(expires_on) as d from dukat_entries
           where points > 0 and undone_at is null and remaining > 0 and expires_on between v_today and v_today + 30
           group by client_id loop
    v_key := 'dx:' || r.client_id || ':' || ((v_today - date '2000-01-01') / 30);
    continue when exists (select 1 from push_messages m where m.dedupe_key = v_key);
    perform push_personal(r.client_id, 'reminder', 'Dukaty wkrótce przepadną ⏳',
      'Masz ' || pl_dukaty(r.pts) || ' (' || pl_money(dukat_value(r.pts)) || '), które tracą ważność ' || to_char(r.d, 'DD.MM.YYYY')
        || '. Wykorzystaj je przy najbliższej wizycie — zapłacisz nimi w aplikacji.', '/portfel', v_key);
    n_rem := n_rem + 1;
  end loop;
  -- 3. urodziny (29 lutego → 28 lutego w roku nieprzestępnym)
  if (s->>'birthdayEnabled')::boolean and (s->>'birthdayPoints')::int > 0 then
    for r in select p.id from profiles p
             where p.birth_date is not null
               and (to_char(p.birth_date, 'MM-DD') = to_char(v_today, 'MM-DD')
                    or (not v_leap and to_char(p.birth_date, 'MM-DD') = '02-29' and to_char(v_today, 'MM-DD') = '02-28')) loop
      v_id := dukat_earn(r.id, 'birthday', (s->>'birthdayPoints')::int, null, 'birthday:' || extract(year from v_today), 'Prezent urodzinowy 🎂');
      continue when v_id is null;
      perform push_personal(r.id, 'info', 'Wszystkiego najlepszego! 🎂',
        'Z okazji urodzin dostajesz ' || pl_dukaty((s->>'birthdayPoints')::int) || ' (' || pl_money(dukat_value((s->>'birthdayPoints')::int))
          || ') do wykorzystania w Zapiecku. Zrób sobie prezent — masaż albo wieczór w saunie!', '/portfel', 'bday:' || r.id || ':' || extract(year from v_today));
      n_bday := n_bday + 1;
    end loop;
  end if;
  -- 4. zmiana sezonu: karta zmniejszona — kto ma komplet, dostaje nagrodę
  for r in select client_id from loyalty_stamps where undone_at is null and rewarded_at is null
           group by client_id having count(*) >= loyalty_card_size(v_today) loop
    n_card := n_card + loyalty_check_card(r.client_id);
  end loop;
  return jsonb_build_object('expired', n_exp, 'reminders', n_rem, 'birthdays', n_bday, 'cards', n_card);
end;
$$;

create or replace function push_tick() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_auto jsonb;
  c record;
  v_fan int := 0;
  v_sent int;
  v_proc int;
begin
  if not pg_try_advisory_xact_lock(hashtext('zapiecek-push')) then return jsonb_build_object('skipped', true); end if;
  v_auto := push_run_automations() || jsonb_build_object('vouchers', voucher_run_reminders(), 'passes', pass_run_reminders(),
                                                         'reviews', review_run_requests(), 'loyalty', loyalty_run());
  for c in select id, topic from push_campaigns where status = 'scheduled' and scheduled_for <= push_clock() order by scheduled_for loop
    if push_in_window(case when c.topic = 'info' then 'info' else 'campaign' end) then
      v_fan := v_fan + push_fanout(c.id);
    end if;
  end loop;
  v_proc := push_process_responses();
  v_sent := push_dispatch();
  return v_auto || jsonb_build_object('fanout', v_fan, 'dispatched', v_sent, 'processed', v_proc);
end;
$$;

-- =========================================================
-- WYZWALACZE: odwołanie wizyty, zakup bonu/karnetu, nowe konto
-- =========================================================
-- Odwołanie: dukaty wydane na wizytę wracają; nagrody za rozliczoną wizytę są cofane.
create or replace function bookings_cancel_loyalty() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  e record;
begin
  for e in select id from dukat_entries where booking_id = new.id and kind = 'redeem' and undone_at is null loop
    perform dukat_unspend(e.id);
  end loop;
  if new.settled_at is not null then perform loyalty_undo_booking(new.id); end if;
  return null;
end;
$$;
drop trigger if exists bookings_cancel_loyalty on bookings;
create trigger bookings_cancel_loyalty after update of status on bookings
  for each row when (new.status = 'cancelled' and old.status is distinct from 'cancelled')
  execute function bookings_cancel_loyalty();

-- Zakup bonu w aplikacji (opłacony) → dukaty dla kupującego; anulowanie opłaconego bonu → cofnięcie.
create or replace function vouchers_loyalty() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  e record;
begin
  if new.buyer_id is null or new.source = 'reward' then return null; end if;
  if new.paid_at is not null and new.status <> 'cancelled' and (tg_op = 'INSERT' or old.paid_at is null) then
    perform dukat_earn(new.buyer_id, 'purchase', floor(new.value * (loyalty_settings()->>'earnPerZloty')::numeric)::int, null,
                       'voucher:' || new.id, 'Zakup: ' || new.title);
  elsif tg_op = 'UPDATE' and new.status = 'cancelled' and old.status <> 'cancelled' then
    for e in select id from dukat_entries where client_id = new.buyer_id and ref = 'voucher:' || new.id and undone_at is null loop
      perform dukat_take_back(e.id, 'Anulowany bon');
    end loop;
  end if;
  return null;
end;
$$;
drop trigger if exists vouchers_loyalty on vouchers;
create trigger vouchers_loyalty after insert or update of paid_at, status on vouchers
  for each row execute function vouchers_loyalty();

create or replace function passes_loyalty() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  e record;
begin
  if new.client_id is null then return null; end if;
  if new.paid_at is not null and new.status <> 'cancelled' and (tg_op = 'INSERT' or old.paid_at is null) then
    perform dukat_earn(new.client_id, 'purchase', floor(new.price * (loyalty_settings()->>'earnPerZloty')::numeric)::int, null,
                       'pass:' || new.id, 'Zakup: ' || new.title);
  elsif tg_op = 'UPDATE' and new.status = 'cancelled' and old.status <> 'cancelled' then
    for e in select id from dukat_entries where client_id = new.client_id and ref = 'pass:' || new.id and undone_at is null loop
      perform dukat_take_back(e.id, 'Anulowany karnet');
    end loop;
  end if;
  return null;
end;
$$;
drop trigger if exists passes_loyalty on passes;
create trigger passes_loyalty after insert or update of paid_at, status on passes
  for each row execute function passes_loyalty();

-- Nowe konto: dukaty na powitanie + kod polecający podany przy rejestracji (metadane „ref”).
create or replace function profiles_loyalty() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := loyalty_settings();
  v_code text;
  v_referrer uuid;
begin
  -- program lojalnościowy nigdy nie blokuje założenia konta
  begin
    if (s->>'enabled')::boolean and (s->>'welcomeEnabled')::boolean then
      perform dukat_earn(new.id, 'welcome', (s->>'welcomePoints')::int, null, 'welcome', 'Prezent na powitanie');
    end if;
    if (s->>'referralEnabled')::boolean then
      select lower(regexp_replace(coalesce(u.raw_user_meta_data->>'ref', ''), '[^0-9A-Za-z]', '', 'g')) into v_code from auth.users u where u.id = new.id;
      if coalesce(v_code, '') <> '' then
        select id into v_referrer from profiles where referral_code = v_code and id <> new.id;
        if v_referrer is not null then update profiles set referred_by = v_referrer where id = new.id; end if;
      end if;
    end if;
  exception when others then
    raise warning 'profiles_loyalty: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists profiles_loyalty on profiles;
create trigger profiles_loyalty after insert on profiles for each row execute function profiles_loyalty();

-- =========================================================
-- ZMIENIONE FUNKCJE (dopisane rozliczenie i dukaty)
-- =========================================================
-- Bon przy rezerwacji (z 0020): kwota liczona po rabacie dukatami; po rozliczeniu — tylko w recepcji.
create or replace function pay_booking_with_voucher(p_booking uuid, p_voucher uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  b bookings;
  v vouchers;
  it record;
  v_start timestamptz;
  v_end timestamptz;
  v_price numeric;
  v_amt numeric;
  v_rid bigint;
begin
  if v_uid is null then raise exception 'Zaloguj się.'; end if;
  select * into b from bookings where id = p_booking for update;
  if not found or b.client_id is distinct from v_uid then raise exception 'Nie ma takiej rezerwacji.'; end if;
  if b.status not in ('pending', 'confirmed') then raise exception 'Ta rezerwacja jest odwołana.'; end if;
  if b.settled_at is not null then raise exception 'Ta wizyta jest już rozliczona.'; end if;
  if booking_pass(b.id) is not null then raise exception 'Ta wizyta jest już opłacona karnetem.'; end if;
  if exists (select 1 from voucher_redemptions r where r.booking_id = b.id and r.undone_at is null) then
    raise exception 'Ta wizyta jest już opłacona bonem.';
  end if;

  select bi.service_id, bi.variant_id, bi.seats, bi.session_id into it from booking_items bi
    where bi.booking_id = b.id and bi.service_id is not null order by bi.id limit 1;
  select coalesce(min(lower(r.during)), (select se.starts_at from sessions se where se.id = it.session_id)),
         coalesce(max(upper(r.during)), (select se.ends_at from sessions se where se.id = it.session_id))
    into v_start, v_end
    from resource_reservations r where r.booking_id = b.id and r.provider_id is not null;
  if v_end is not null and v_end <= now() then raise exception 'Ta wizyta już się odbyła — bon pokaż w recepcji.'; end if;

  select * into v from vouchers where id = p_voucher and location_id = current_location() for update;
  if not found or not (v.holder_id is not distinct from v_uid or v.buyer_id is not distinct from v_uid) then raise exception 'Nie ma takiego bonu na Twoim koncie.'; end if;
  if v.status = 'pending' then raise exception 'Ten bon nie jest jeszcze opłacony.'; end if;
  if v.status = 'used' then raise exception 'Ten bon został już wykorzystany.'; end if;
  if v.status = 'cancelled' then raise exception 'Ten bon jest anulowany.'; end if;
  if v.valid_until < coalesce((v_start at time zone push_tz())::date, voucher_today()) then
    raise exception 'Bon jest ważny do % — wizyta jest później. Zapłacisz na miejscu.', to_char(v.valid_until, 'DD.MM.YYYY');
  end if;

  if v.kind = 'service' then
    if v.service_id is null then raise exception 'Ten bon wykorzystasz w recepcji — pokaż kod przy wizycie.'; end if;
    if v.service_id is distinct from it.service_id or (v.variant_id is not null and v.variant_id is distinct from it.variant_id) then
      raise exception 'Ten bon jest na: % — nie obejmuje tej wizyty.', v.title;
    end if;
    if it.seats > v.people then
      raise exception 'Bon jest dla % %, a rezerwacja na %.', v.people, pl_plural(v.people, 'osoby', 'osób', 'osób'), it.seats;
    end if;
    if booking_dukaty(b.id) is not null then
      raise exception 'Ta wizyta jest częściowo opłacona dukatami — bon na usługę obejmuje całość. Najpierw zrezygnuj z dukatów.';
    end if;
    insert into voucher_redemptions (voucher_id, amount, booking_id, note, created_by)
      values (v.id, null, b.id, 'Zapłacone w aplikacji przy rezerwacji', v_uid) returning id into v_rid;
    update vouchers set status = 'used', updated_at = now() where id = v.id returning * into v;
    return jsonb_build_object('voucher', voucher_json(v, false), 'paid', null, 'toPay', 0);
  end if;

  v_price := booking_price(b.id) - coalesce((booking_dukaty(b.id)->>'value')::numeric, 0);
  if v_price is null or v_price <= 0 then
    raise exception 'Cena tej wizyty nie jest jeszcze ustalona — bon wykorzystasz na miejscu.';
  end if;
  v_amt := least(v.balance, v_price);
  insert into voucher_redemptions (voucher_id, amount, booking_id, note, created_by)
    values (v.id, v_amt, b.id, 'Zapłacone w aplikacji przy rezerwacji', v_uid) returning id into v_rid;
  update vouchers set balance = balance - v_amt, status = case when balance - v_amt = 0 then 'used' else status end, updated_at = now()
    where id = v.id returning * into v;
  return jsonb_build_object('voucher', voucher_json(v, false), 'paid', v_amt, 'toPay', v_price - v_amt);
end;
$$;

create or replace function unpay_booking_voucher(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Zaloguj się.'; end if;
  if not exists (select 1 from bookings b where b.id = p_booking and b.client_id = auth.uid() and b.status in ('pending', 'confirmed')
                 and b.settled_at is null) then
    raise exception 'Nie ma takiej rezerwacji.';
  end if;
  if booking_start(p_booking) <= now() then
    raise exception 'Wizyta już się zaczęła — zmianę płatności załatwisz w recepcji.';
  end if;
  perform booking_return_vouchers(p_booking);
end;
$$;

-- Moje wizyty: + dukaty, rozliczenie, do zapłaty.
create or replace function app_my_bookings() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'start'), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', b.id, 'status', b.status,
      'kind', case when se.id is null then 'masaz' when se.kind = 'sauna_evening' then 'sauna' else 'wydarzenie' end,
      'service', coalesce(se.title, s.name),
      'serviceId', it.service_id,
      'variantId', it.variant_id,
      'minutes', v.duration_minutes,
      'seats', case when se.id is not null then it.seats end,
      'price', it.unit_price,
      'therapist', rr.therapist,
      'room', rr.room,
      'start', coalesce(rr.st, se.starts_at),
      'end', coalesce(rr.en, se.ends_at),
      'pass', booking_pass(b.id),
      'voucher', booking_voucher(b.id),
      'dukaty', booking_dukaty(b.id),
      'due', booking_due(b.id),
      'settled', b.settled_at is not null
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

-- Lista gości wieczoru / wydarzenia (z 0017): + cena, do zapłaty, rozliczenie, bon, dukaty.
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
        'seats', bi.seats, 'source', b.source, 'createdAt', b.created_at,
        'pass', booking_pass(b.id),
        'clientId', b.client_id,
        'price', case when bi.unit_price is not null then bi.unit_price * bi.seats end,
        'due', booking_due(b.id),
        'voucher', booking_voucher(b.id),
        'dukaty', booking_dukaty(b.id),
        'settled', booking_settled(b.id)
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

-- Plan dnia (z 0017): + rozliczenie, do zapłaty, bon, dukaty przy masażach; utarg dnia (właściciel).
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
        'due', case when v_owner then booking_due(b.id) end,
        'voucher', case when v_owner then booking_voucher(b.id) end,
        'dukaty', case when v_owner then booking_dukaty(b.id) end,
        'settled', case when v_owner then booking_settled(b.id) end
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
    'rentals', case when v_owner then coalesce((
      select jsonb_agg(jsonb_build_object('bookingId', b.id, 'name', coalesce(b.booked_for_name, 'Wynajem'),
                                          'start', lower(rr.during), 'end', upper(rr.during), 'note', b.notes)
                       order by lower(rr.during))
      from resource_reservations rr
      join resources r on r.id = rr.resource_id and r.kind = 'venue'
      join bookings b on b.id = rr.booking_id
      where rr.active and rr.during && v_day and b.status in ('pending', 'confirmed')), '[]'::jsonb) end,
    'tasks', case when v_owner then coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'dueDate', t.due_date, 'important', t.important)
                       order by t.due_date, t.important desc, t.created_at)
      from tasks t
      where not t.done and t.due_date <= p_date and (t.location_id = current_location() or t.location_id is null)), '[]'::jsonb) end,
    'revenue', case when v_owner then (
      select jsonb_build_object('total', coalesce(sum(b.paid_amount), 0), 'count', count(*),
                                'cash', coalesce(sum(b.paid_amount) filter (where b.paid_with = 'cash'), 0),
                                'card', coalesce(sum(b.paid_amount) filter (where b.paid_with in ('card', 'blik')), 0))
      from bookings b where b.location_id = current_location() and b.settled_at is not null and b.status <> 'cancelled'
        and b.settled_at <@ v_day) end
  );
end;
$$;

-- Sprzedaż bonów w panelu: nagrody z karty wizyt nie są sprzedażą.
create or replace function admin_voucher_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_month timestamptz := date_trunc('month', push_clock() at time zone push_tz()) at time zone push_tz();
begin
  perform assert_owner();
  return (
    select jsonb_build_object(
      'pending', count(*) filter (where v.status = 'pending'),
      'active', count(*) filter (where voucher_state(v.status, v.valid_until) = 'active'),
      'activeValue', coalesce(sum(case when v.kind = 'amount' then v.balance else v.value end)
                              filter (where voucher_state(v.status, v.valid_until) = 'active'), 0),
      'expiringSoon', count(*) filter (where voucher_state(v.status, v.valid_until) = 'active' and v.valid_until <= voucher_today() + 30),
      'soldMonth', count(*) filter (where v.paid_at >= v_month and v.status <> 'cancelled' and v.source <> 'reward'),
      'soldMonthValue', coalesce(sum(v.value) filter (where v.paid_at >= v_month and v.status <> 'cancelled' and v.source <> 'reward'), 0),
      'redeemedMonthValue', coalesce((
        select sum(coalesce(r.amount, x.value)) from voucher_redemptions r join vouchers x on x.id = r.voucher_id
        where x.location_id = current_location() and r.undone_at is null and r.created_at >= v_month), 0))
    from vouchers v where v.location_id = current_location());
end;
$$;

-- Powiadomienie z panelu może prowadzić do „Mojego portfela” (kampanie, program lojalnościowy).
create or replace function admin_send_push(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_topic text := coalesce(p->>'topic', '');
  v_title text := btrim(coalesce(p->>'title', ''));
  v_body text := btrim(coalesce(p->>'body', ''));
  v_route text := nullif(btrim(coalesce(p->>'route', '')), '');
  v_route_id text := nullif(btrim(coalesce(p->>'routeId', '')), '');
  v_aud text;
  v_at timestamptz;
  v_id uuid;
  v_n int := 0;
begin
  perform assert_owner();
  if v_topic not in ('events', 'promotions', 'articles', 'recaps', 'last_minute', 'nudges', 'info') then raise exception 'Wybierz temat wiadomości.'; end if;
  if length(v_title) < 1 then raise exception 'Wpisz tytuł.'; end if;
  if length(v_title) > 65 then raise exception 'Tytuł może mieć najwyżej 65 znaków (na telefonie i tak się nie zmieści więcej).'; end if;
  if length(v_body) < 1 then raise exception 'Wpisz treść.'; end if;
  if length(v_body) > 240 then raise exception 'Treść może mieć najwyżej 240 znaków.'; end if;
  if v_route is not null and v_route not in ('/', '/masaz', '/sauna', '/wydarzenia', '/wiedza', '/zapytanie', '/artykul', '/konto', '/bony', '/karnety', '/portfel') then
    raise exception 'Przycisk może prowadzić tylko do ekranów aplikacji.';
  end if;
  if v_route = '/artykul' and not exists (select 1 from education_articles where id = try_uuid(v_route_id) and published) then
    raise exception 'Wybierz opublikowany artykuł.';
  end if;
  v_aud := push_validate_audience(p->>'audience');
  begin
    v_at := coalesce(nullif(btrim(coalesce(p->>'scheduledFor', '')), '')::timestamptz, push_clock());
  exception when others then
    raise exception 'Nieprawidłowa data wysyłki.';
  end;
  if v_at < push_clock() - interval '5 minutes' then raise exception 'Termin wysyłki jest w przeszłości.'; end if;
  if v_at > push_clock() + interval '60 days' then raise exception 'Wysyłkę można zaplanować najwyżej 60 dni naprzód.'; end if;

  insert into push_campaigns (location_id, topic, title, body, route, route_id, audience, scheduled_for, created_by)
    values (current_location(), v_topic, v_title, v_body, coalesce(v_route, '/'), v_route_id, v_aud, v_at, auth.uid())
    returning id into v_id;
  if v_at <= push_clock() and push_in_window(case when v_topic = 'info' then 'info' else 'campaign' end) then
    v_n := push_fanout(v_id);
  end if;
  return jsonb_build_object('id', v_id, 'scheduledFor', v_at, 'sentNow', v_n > 0 or exists (select 1 from push_campaigns where id = v_id and status = 'sent'),
    'recipients', v_n,
    'push', (select count(*) from push_messages where campaign_id = v_id and status = 'queued'),
    'inbox', (select count(*) from push_messages where campaign_id = v_id and status = 'inbox'));
end;
$$;

-- =========================================================
-- UPRAWNIENIA
-- =========================================================
do $$
declare f text;
begin
  -- wewnętrzne: niedostępne z API
  foreach f in array array[
    'loyalty_settings()', 'dukat_value(int)', 'dukat_balance(uuid)',
    'dukat_earn(uuid, text, int, uuid, text, text, uuid, numeric)', 'dukat_consume(uuid, int, bigint)',
    'dukat_spend(uuid, int, text, uuid, text, uuid)', 'dukat_unspend(bigint)', 'dukat_take_back(bigint, text)',
    'booking_kind(uuid)', 'booking_title(uuid)', 'booking_start(uuid)', 'booking_end(uuid)', 'pl_dukaty(int)', 'booking_dukaty(uuid)', 'booking_due(uuid)', 'booking_settled(uuid)',
    'loyalty_multiplier(timestamptz)', 'loyalty_card_size(date)', 'loyalty_card_count(uuid)', 'loyalty_check_card(uuid)',
    'loyalty_undo_booking(uuid)', 'loyalty_campaigns_json(date)', 'loyalty_run()',
    'bookings_cancel_loyalty()', 'vouchers_loyalty()', 'passes_loyalty()', 'profiles_loyalty()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  -- klient
  foreach f in array array['pay_booking_with_dukaty(uuid, int)', 'unpay_booking_dukaty(uuid)', 'claim_referral(text)',
                           'set_my_birth_date(date)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  execute 'revoke execute on function app_my_wallet() from public';
  execute 'grant execute on function app_my_wallet() to anon, authenticated';
  -- właściciel (sprawdza assert_owner)
  foreach f in array array['admin_settle_booking(uuid, numeric, text)', 'admin_unsettle_booking(uuid)', 'admin_revenue(date, date)',
                           'admin_loyalty()', 'admin_save_loyalty_settings(jsonb)', 'admin_save_campaign(jsonb)', 'admin_delete_campaign(uuid)',
                           'admin_client_wallet(uuid)', 'admin_adjust_dukaty(uuid, int, text)', 'admin_adjust_stamps(uuid, int, text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
