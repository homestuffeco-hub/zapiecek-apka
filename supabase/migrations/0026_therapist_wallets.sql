-- 0026: „mały kraj” masażysty, kroki 3–4 (decyzje właściciela 08.12.2026):
--   * MASAŻYSTA ROZLICZA SWOJE WIZYTY i widzi swój utarg; właściciel widzi utarg każdego.
--   * OSOBNE PORTFELE DUKATÓW: Zapiecek (sauna, wydarzenia, zakupy bonów/karnetów, powitanie, urodziny, polecenia)
--     i każdy masażysta osobno (za jego masaże; płacić nimi można tylko u niego). Portfele się nie łączą.
--   * MASAŻYSTA SAM USTALA ZASADY swojego programu (włączony/wyłączony, ile dukatów za 1 zł, wartość, karta wizyt, nagroda).
--     Domyślnie takie jak program Zapiecka na starcie (1 zł = 1 dukat, 100 dukatów = 10 zł, 7 wizyt → bon 100 zł),
--     więc dla klientów nic się nie zmienia, dopóki masażysta sam czegoś nie zmieni.
--   * Nagroda z karty wizyt masażysty = bon ważny tylko u niego (vouchers.provider_id).
-- Portfel = kolumna provider_id (null = Zapiecek). W bazie na żywo w chwili pisania nie było żadnych dukatów.

-- =====================================================================
alter table dukat_entries add column if not exists provider_id uuid references providers(id) on delete cascade;
alter table loyalty_stamps add column if not exists provider_id uuid references providers(id) on delete cascade;
alter table loyalty_campaigns add column if not exists provider_id uuid references providers(id) on delete cascade;
alter table vouchers add column if not exists provider_id uuid references providers(id) on delete set null;
alter table providers add column if not exists loyalty jsonb not null default '{}'::jsonb;
create index if not exists dukat_entries_wallet on dukat_entries (client_id, provider_id, expires_on)
  where points > 0 and remaining > 0 and undone_at is null;

-- Zasady portfela: Zapiecek (null) — jak dotąd; masażysta — jego ustawienia na bazowych wartościach.
create or replace function loyalty_settings_for(p_provider uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when p_provider is null then loyalty_settings()
    else jsonb_build_object(
           'enabled', true, 'earnPerZloty', 1, 'valuePer100', 10, 'minRedeem', 100, 'maxRedeemPercent', 50, 'validMonths', 12,
           'stampsEnabled', true, 'stampsVisits', 7, 'rewardTitle', 'Wizyta gratis', 'rewardValue', 100, 'rewardValidMonths', 3)
         || coalesce((select loyalty from providers where id = p_provider), '{}'::jsonb)
         || jsonb_build_object('stampKinds', jsonb_build_array('masaz'),
                               'welcomeEnabled', false, 'birthdayEnabled', false, 'referralEnabled', false) end;
$$;

-- Czyj portfel dotyczy wizyty: masaż → masażysta, reszta → Zapiecek (null).
create or replace function booking_provider(p_booking uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select r.provider_id from resource_reservations r where r.booking_id = p_booking and r.provider_id is not null
  order by lower(r.during) limit 1;
$$;

create or replace function wallet_name(p_provider uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select display_name from providers where id = p_provider), 'Zapiecek');
$$;

-- =====================================================================
-- Funkcje wewnętrzne z 0021 z dodanym portfelem (ostatni parametr, domyślnie Zapiecek — stare wywołania działają).
drop function if exists dukat_value(int);
create function dukat_value(p_points int, p_provider uuid default null) returns numeric
language sql stable security definer set search_path = public as $$
  select round(coalesce(p_points, 0) * (loyalty_settings_for(p_provider)->>'valuePer100')::numeric / 100, 2);
$$;

drop function if exists dukat_balance(uuid);
create function dukat_balance(p_client uuid, p_provider uuid default null) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(remaining), 0)::int from dukat_entries
  where client_id = p_client and provider_id is not distinct from p_provider
    and points > 0 and undone_at is null and remaining > 0 and expires_on >= voucher_today();
$$;

drop function if exists dukat_earn(uuid, text, int, uuid, text, text, uuid, numeric);
create function dukat_earn(p_client uuid, p_kind text, p_points int, p_booking uuid default null, p_ref text default null,
                           p_note text default null, p_by uuid default null, p_mult numeric default null,
                           p_provider uuid default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := loyalty_settings_for(p_provider);
  v_id bigint;
begin
  if p_client is null or coalesce(p_points, 0) <= 0 or current_location() is null then return null; end if;
  if not (s->>'enabled')::boolean and p_kind not in ('manual', 'refund') then return null; end if;
  insert into dukat_entries (location_id, client_id, kind, points, remaining, expires_on, booking_id, ref, note, multiplier, created_by, provider_id)
    values (current_location(), p_client, p_kind, p_points, p_points,
            (voucher_today() + make_interval(months => (s->>'validMonths')::int))::date,
            p_booking, p_ref, left(p_note, 200), p_mult, p_by, p_provider)
    on conflict (client_id, ref) where ref is not null and undone_at is null do nothing
    returning id into v_id;
  return v_id;
end;
$$;

-- Zdejmuje dukaty z partii TEGO SAMEGO portfela co wpis wydatku (najpierw najwcześniej tracące ważność).
create or replace function dukat_consume(p_client uuid, p_points int, p_entry bigint) returns int
language plpgsql security definer set search_path = public as $$
declare
  lot record;
  v_left int := p_points;
  v_take int;
  v_prov uuid := (select provider_id from dukat_entries where id = p_entry);
begin
  for lot in
    select id, remaining from dukat_entries
    where client_id = p_client and provider_id is not distinct from v_prov
      and points > 0 and undone_at is null and remaining > 0 and expires_on >= voucher_today()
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

drop function if exists dukat_spend(uuid, int, text, uuid, text, uuid);
create function dukat_spend(p_client uuid, p_points int, p_kind text, p_booking uuid default null,
                            p_note text default null, p_by uuid default null, p_provider uuid default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_id bigint;
  v_got int;
  v_bal int;
begin
  if coalesce(p_points, 0) <= 0 then raise exception 'Podaj liczbę dukatów.'; end if;
  perform pg_advisory_xact_lock(hashtext('dukaty:' || p_client || ':' || coalesce(p_provider::text, 'z')));
  v_bal := dukat_balance(p_client, p_provider);
  if v_bal < p_points then raise exception 'Na koncie jest tylko %.', pl_dukaty(v_bal); end if;
  insert into dukat_entries (location_id, client_id, kind, points, booking_id, note, created_by, provider_id)
    values (current_location(), p_client, p_kind, -p_points, p_booking, left(p_note, 200), p_by, p_provider) returning id into v_id;
  v_got := dukat_consume(p_client, p_points, v_id);
  if v_got < p_points then raise exception 'Na koncie jest za mało dukatów.'; end if;
  return v_id;
end;
$$;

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
      v_lost := least(p.shortfall, p.points);
      update dukat_entries set shortfall = shortfall - v_lost where id = p.earn_id;
      if p.points - v_lost > 0 then
        perform dukat_earn(e.client_id, 'refund', p.points - v_lost, e.booking_id, null, 'Zwrot dukatów', null, null, e.provider_id);
        n := n + p.points - v_lost;
      end if;
    end if;
  end loop;
  return n;
end;
$$;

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
    insert into dukat_entries (location_id, client_id, kind, points, booking_id, note, provider_id)
      values (e.location_id, e.client_id, 'reversal', -v_short, e.booking_id, left(coalesce(p_note, 'Korekta'), 200), e.provider_id)
      returning id into v_rev;
    v_got := dukat_consume(e.client_id, v_short, v_rev);
    if v_got = 0 then delete from dukat_entries where id = v_rev;
    elsif v_got < v_short then update dukat_entries set points = -v_got where id = v_rev;
    end if;
    if v_got < v_short then update dukat_entries set shortfall = v_short - v_got where id = e.id; end if;
  end if;
  return e.remaining + v_got;
end;
$$;

create or replace function booking_dukaty(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('points', -sum(points), 'value', dukat_value(-sum(points)::int, (array_agg(provider_id))[1]),
                            'therapistId', (array_agg(provider_id))[1])
  from dukat_entries where booking_id = p_booking and kind = 'redeem' and undone_at is null
  having count(*) > 0;
$$;

drop function if exists loyalty_multiplier(timestamptz);
create function loyalty_multiplier(p_at timestamptz, p_provider uuid default null) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(max(c.multiplier), 1) from loyalty_campaigns c
  where c.location_id = current_location() and c.active and c.provider_id is not distinct from p_provider
    and (p_at at time zone push_tz())::date between c.starts_on and c.ends_on
    and (c.weekdays is null or extract(isodow from p_at at time zone push_tz())::int = any (c.weekdays))
    and (c.hour_from is null or (extract(hour from p_at at time zone push_tz())::int >= c.hour_from
                                 and extract(hour from p_at at time zone push_tz())::int < c.hour_to));
$$;

drop function if exists loyalty_card_size(date);
create function loyalty_card_size(p_day date, p_provider uuid default null) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select min(c.stamps_visits) from loyalty_campaigns c
                   where c.location_id = current_location() and c.active and c.stamps_visits is not null
                     and c.provider_id is not distinct from p_provider and p_day between c.starts_on and c.ends_on),
                  (loyalty_settings_for(p_provider)->>'stampsVisits')::int);
$$;

drop function if exists loyalty_card_count(uuid);
create function loyalty_card_count(p_client uuid, p_provider uuid default null) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from loyalty_stamps
  where client_id = p_client and provider_id is not distinct from p_provider and undone_at is null and rewarded_at is null;
$$;

drop function if exists loyalty_check_card(uuid);
create function loyalty_check_card(p_client uuid, p_provider uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare
  s jsonb := loyalty_settings_for(p_provider);
  v_size int := loyalty_card_size(voucher_today(), p_provider);
  v_value numeric := (s->>'rewardValue')::numeric;
  v_months int := (s->>'rewardValidMonths')::int;
  v_title text := s->>'rewardTitle';
  v_who text := case when p_provider is not null then ' u: ' || wallet_name(p_provider) else '' end;
  v_vid uuid;
  v_until date;
  n int := 0;
begin
  if p_client is null or not (s->>'enabled')::boolean or not (s->>'stampsEnabled')::boolean then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('card:' || p_client || ':' || coalesce(p_provider::text, 'z')));
  while loyalty_card_count(p_client, p_provider) >= v_size loop
    v_until := (voucher_today() + make_interval(months => v_months))::date;
    insert into vouchers (location_id, kind, title, description, value, balance, people, code, status, source, paid_with, paid_at,
                          valid_months, valid_until, holder_id, note, provider_id)
      values (current_location(), 'amount', v_title || v_who,
              'Nagroda z karty wizyt' || v_who || ': komplet ' || v_size || ' pieczątek. Opłaca wizytę do ' || pl_money(v_value)
                || case when p_provider is not null then ' — tylko u tej osoby.' else '.' end,
              v_value, v_value, 1, voucher_code(), 'active', 'reward', 'other', now(), v_months, v_until, p_client,
              'Nagroda: karta wizyt' || v_who, p_provider)
      returning id into v_vid;
    update loyalty_stamps set rewarded_at = now(), reward_voucher_id = v_vid
      where id in (select id from loyalty_stamps where client_id = p_client and provider_id is not distinct from p_provider
                     and undone_at is null and rewarded_at is null order by created_at, id limit v_size);
    perform push_personal(p_client, 'info', '🎉 ' || v_title || v_who || '!',
      'Masz komplet ' || v_size || ' pieczątek. W Moich bonach czeka „' || v_title || '” do ' || pl_money(v_value)
        || ', ważny do ' || to_char(v_until, 'DD.MM.YYYY') || '. Zarezerwuj termin i zapłać bonem w aplikacji!', '/bony', 'card:' || v_vid);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- =====================================================================
-- ROZLICZENIE: właściciel każdą wizytę, masażysta — swoje masaże.
create or replace function can_settle(p_booking uuid) returns boolean
language sql stable security definer set search_path = public as $$
  -- coalesce: wizyta bez masażysty (sauna, wydarzenie) → null = … daje „nieznane”, a ma dać „nie”
  select is_owner() or coalesce(my_provider_id() is not null and booking_provider(p_booking) = my_provider_id(), false);
$$;

create or replace function admin_settle_booking(p_booking uuid, p_amount numeric, p_method text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  v_prov uuid;
  s jsonb;
  z jsonb := loyalty_settings();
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
  v_who text;
begin
  if auth.uid() is null and not is_owner() then raise exception 'Zaloguj się.'; end if;
  select * into b from bookings where id = p_booking and location_id = current_location() for update;
  if not found or not can_settle(b.id) then raise exception 'Nie ma takiej rezerwacji.'; end if;
  if b.status not in ('pending', 'confirmed') then raise exception 'Ta rezerwacja jest odwołana.'; end if;
  if b.settled_at is not null then raise exception 'Ta wizyta jest już rozliczona.'; end if;
  if v_amount is null or v_amount < 0 or v_amount > 100000 then raise exception 'Wpisz kwotę, którą klient zapłacił na miejscu (0 lub więcej).'; end if;
  if v_amount > 0 and coalesce(p_method, '') not in ('cash', 'card', 'blik', 'transfer', 'other') then
    raise exception 'Zaznacz, jak klient zapłacił.';
  end if;
  update bookings set paid_amount = v_amount, paid_with = case when v_amount > 0 then p_method end,
                      settled_at = now(), settled_by = auth.uid(), payment = 'paid_onsite'
    where id = b.id;

  v_prov := booking_provider(b.id);              -- portfel: masażysta (masaż) albo Zapiecek
  s := loyalty_settings_for(v_prov);
  v_who := case when v_prov is not null then ' u: ' || wallet_name(v_prov) else '' end;
  if b.client_id is not null and (s->>'enabled')::boolean then
    v_kind := booking_kind(b.id);
    v_start := booking_start(b.id);
    v_mult := loyalty_multiplier(coalesce(v_start, push_clock()), v_prov);
    v_pts := floor(v_amount * (s->>'earnPerZloty')::numeric * v_mult)::int;
    perform dukat_earn(b.client_id, 'visit', v_pts, b.id, 'visit:' || b.id, booking_title(b.id), auth.uid(),
                       case when v_mult > 1 then v_mult end, v_prov);
    -- pieczątka: opłacona wizyta; bez pieczątki: karnet i wizyta opłacona nagrodą z karty
    if (s->>'stampsEnabled')::boolean and coalesce(s->'stampKinds', '[]'::jsonb) ? v_kind and booking_pass(b.id) is null
       and not exists (select 1 from voucher_redemptions r join vouchers x on x.id = r.voucher_id
                       where r.booking_id = b.id and r.undone_at is null and x.source = 'reward')
       and (v_amount > 0 or exists (select 1 from voucher_redemptions r where r.booking_id = b.id and r.undone_at is null)) then
      insert into loyalty_stamps (location_id, client_id, booking_id, provider_id) values (current_location(), b.client_id, b.id, v_prov);
      v_stamp := true;
      v_rewards := loyalty_check_card(b.client_id, v_prov);
    end if;
  end if;
  -- polecenie (tylko program Zapiecka): pierwsza opłacona wizyta osoby z kodem → nagroda dla obojga
  if b.client_id is not null and (z->>'enabled')::boolean and (z->>'referralEnabled')::boolean and v_amount > 0 then
    select referred_by into v_referrer from profiles where id = b.client_id;
    if v_referrer is not null and not exists (select 1 from dukat_entries where client_id = b.client_id and kind = 'referral_friend'
                                              and undone_at is null) then
      perform dukat_earn(b.client_id, 'referral_friend', (z->>'referralFriendPoints')::int, b.id, 'referral_friend',
                         'Prezent za pierwszą wizytę z polecenia', auth.uid());
      if (select count(*) from dukat_entries where client_id = v_referrer and kind = 'referral' and undone_at is null
            and created_at > now() - interval '30 days') < 10
         and dukat_earn(v_referrer, 'referral', (z->>'referralPoints')::int, b.id, 'referral:' || b.client_id,
                        'Polecenie — dziękujemy!', auth.uid()) is not null then
        perform push_personal(v_referrer, 'info', 'Twoje polecenie zadziałało 🎁',
          'Osoba z Twoim kodem była u nas na pierwszej wizycie. Dostajesz ' || pl_dukaty((z->>'referralPoints')::int)
            || ' (' || pl_money(dukat_value((z->>'referralPoints')::int)) || '). Dziękujemy, że polecasz Zapiecek!',
          '/portfel', 'ref:' || b.client_id);
      end if;
    end if;
  end if;
  if b.client_id is not null and (v_pts > 0 or v_stamp) then
    v_size := loyalty_card_size(voucher_today(), v_prov);
    v_count := loyalty_card_count(b.client_id, v_prov);
    v_body := 'Dziękujemy za wizytę!'
      || case when v_pts > 0 then ' +' || pl_dukaty(v_pts) || v_who || case when v_mult > 1 then ' (×' || replace(v_mult::text, '.0', '') || ')' else '' end
                                  || ' — masz ' || pl_dukaty(dukat_balance(b.client_id, v_prov)) || v_who || '.' else '' end
      || case when v_stamp and v_rewards = 0 then ' Karta wizyt' || v_who || ': ' || v_count || '/' || v_size
                || case when v_size - v_count = 1 then ' — następna opłacona wizyta da Ci nagrodę!' else '.' end else '' end;
    perform push_personal(b.client_id, 'info', 'Dukaty dodane 💰', v_body, '/portfel', 'settle:' || b.id || ':' || v_amount);
  end if;

  return jsonb_build_object('points', v_pts, 'multiplier', v_mult, 'stamp', v_stamp, 'rewards', v_rewards,
    'card', case when b.client_id is not null then jsonb_build_object('count', loyalty_card_count(b.client_id, v_prov),
                                                                       'size', loyalty_card_size(voucher_today(), v_prov)) end,
    'balance', case when b.client_id is not null then dukat_balance(b.client_id, v_prov) end,
    'wallet', case when v_prov is not null then wallet_name(v_prov) end,
    'client', b.client_id is not null);
end;
$$;

create or replace function admin_unsettle_booking(p_booking uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  v_warn text;
begin
  select * into b from bookings where id = p_booking and location_id = current_location() for update;
  if not found or not can_settle(b.id) then raise exception 'Nie ma takiej rezerwacji.'; end if;
  if b.settled_at is null then raise exception 'Ta wizyta nie jest rozliczona.'; end if;
  v_warn := loyalty_undo_booking(b.id);
  update bookings set paid_amount = null, paid_with = null, settled_at = null, settled_by = null, payment = 'unpaid' where id = b.id;
  return jsonb_build_object('warning', v_warn);
end;
$$;

-- =====================================================================
-- UTARG: właściciel — wszystko + osobno każdy masażysta; masażysta — swoje masaże.
create or replace function revenue_json(p_from date, p_to date, p_provider uuid, p_all boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  with x as (
    select b.id, b.paid_amount, b.paid_with, booking_kind(b.id) as k, booking_provider(b.id) as prov from bookings b
    where b.location_id = current_location() and b.settled_at is not null and b.status <> 'cancelled'
      and (b.settled_at at time zone push_tz())::date between p_from and p_to)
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
    'therapists', case when p_all then (
      select coalesce(jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.display_name, 'color', pr.color,
                                                   'total', t.total, 'count', t.n) order by t.total desc), '[]'::jsonb)
      from (select prov, sum(paid_amount) as total, count(*) as n from x where prov is not null group by prov) t
      join providers pr on pr.id = t.prov) end,
    'vouchersSold', case when p_all then (select coalesce(sum(v.value), 0) from vouchers v
                     where v.location_id = current_location() and v.paid_at is not null and v.source <> 'reward' and v.status <> 'cancelled'
                       and (v.paid_at at time zone push_tz())::date between p_from and p_to) else 0 end,
    'passesSold', case when p_all then (select coalesce(sum(p.price), 0) from passes p
                   where p.location_id = current_location() and p.paid_at is not null and p.status <> 'cancelled'
                     and (p.paid_at at time zone push_tz())::date between p_from and p_to) else 0 end,
    'dukatyRedeemed', (select coalesce(sum(dukat_value(-e.points, e.provider_id)), 0) from dukat_entries e
                       where e.location_id = current_location() and e.kind = 'redeem' and e.undone_at is null
                         and (p_all or e.provider_id = p_provider)
                         and (e.created_at at time zone push_tz())::date between p_from and p_to),
    'unsettled', (select count(*) from bookings b
                  where b.location_id = current_location() and b.status in ('pending', 'confirmed') and b.settled_at is null
                    and b.created_at < (p_to + 1)::timestamp at time zone push_tz()
                    and (p_all or booking_provider(b.id) = p_provider)
                    and booking_end(b.id) < now() and (booking_end(b.id) at time zone push_tz())::date between p_from and p_to))
  from x where p_all or x.prov = p_provider;
$$;

create or replace function admin_revenue(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Wybierz zakres dat.'; end if;
  if p_to - p_from > 366 then raise exception 'Najwyżej rok naraz.'; end if;
  return revenue_json(p_from, p_to, null, true);
end;
$$;

create or replace function therapist_revenue(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me uuid := my_provider_id();
begin
  if v_me is null then raise exception 'To konto nie jest kontem masażysty.'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Wybierz zakres dat.'; end if;
  if p_to - p_from > 366 then raise exception 'Najwyżej rok naraz.'; end if;
  return revenue_json(p_from, p_to, v_me, false);
end;
$$;

-- =====================================================================
-- KLIENT: portfel Zapiecka (jak dotąd) + portfele masażystów.
create or replace function wallet_rules(p_provider uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'enabled', (s->>'enabled')::boolean, 'earnPerZloty', (s->>'earnPerZloty')::numeric, 'valuePer100', (s->>'valuePer100')::numeric,
    'minRedeem', (s->>'minRedeem')::int, 'maxRedeemPercent', (s->>'maxRedeemPercent')::int, 'validMonths', (s->>'validMonths')::int,
    'stampsEnabled', (s->>'stampsEnabled')::boolean, 'cardSize', loyalty_card_size(voucher_today(), p_provider), 'stampKinds', s->'stampKinds',
    'rewardTitle', s->>'rewardTitle', 'rewardValue', (s->>'rewardValue')::numeric,
    'welcomeEnabled', (s->>'welcomeEnabled')::boolean, 'welcomePoints', (s->>'welcomePoints')::int,
    'birthdayEnabled', (s->>'birthdayEnabled')::boolean, 'birthdayPoints', (s->>'birthdayPoints')::int,
    'referralEnabled', (s->>'referralEnabled')::boolean, 'referralPoints', (s->>'referralPoints')::int,
    'referralFriendPoints', (s->>'referralFriendPoints')::int,
    'multiplierNow', loyalty_multiplier(push_clock(), p_provider))
  from (select loyalty_settings_for(p_provider) as s) x;
$$;

create or replace function app_my_wallet() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_today date := voucher_today();
  v_rules jsonb := wallet_rules(null);
  v_bal int;
  p profiles;
  v_ther jsonb;
begin
  -- portfele masażystów: aktywni z włączonym programem albo z dukatami / pieczątkami klienta
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', pr.id, 'name', pr.display_name, 'color', pr.color, 'photo', pr.photo_path,
      'rules', wallet_rules(pr.id),
      'balance', case when v_uid is not null then dukat_balance(v_uid, pr.id) else 0 end,
      'value', case when v_uid is not null then dukat_value(dukat_balance(v_uid, pr.id), pr.id) else 0 end,
      'card', jsonb_build_object('count', case when v_uid is not null then loyalty_card_count(v_uid, pr.id) else 0 end,
                                 'size', loyalty_card_size(v_today, pr.id))
    ) order by pr.sort, pr.display_name), '[]'::jsonb) into v_ther
  from providers pr
  where pr.location_id = current_location() and pr.active
    and ((loyalty_settings_for(pr.id)->>'enabled')::boolean
         or (v_uid is not null and (dukat_balance(v_uid, pr.id) > 0 or loyalty_card_count(v_uid, pr.id) > 0)));
  if v_uid is null then
    return jsonb_build_object('loggedIn', false, 'rules', v_rules, 'campaigns', loyalty_campaigns_json(v_today), 'therapists', v_ther);
  end if;
  select * into p from profiles where id = v_uid;
  v_bal := dukat_balance(v_uid);
  return jsonb_build_object(
    'loggedIn', true, 'rules', v_rules, 'campaigns', loyalty_campaigns_json(v_today), 'therapists', v_ther,
    'balance', v_bal, 'value', dukat_value(v_bal),
    'expiring', (select jsonb_build_object('points', sum(remaining), 'date', min(expires_on)) from dukat_entries
                 where client_id = v_uid and points > 0 and undone_at is null and remaining > 0
                   and expires_on between v_today and v_today + 30 having sum(remaining) > 0),
    'card', jsonb_build_object('count', loyalty_card_count(v_uid), 'size', loyalty_card_size(v_today),
                               'rewards', (select count(distinct reward_voucher_id) from loyalty_stamps where client_id = v_uid and rewarded_at is not null)),
    'history', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'points', e.points, 'at', e.created_at,
                                                              'note', e.note, 'multiplier', e.multiplier, 'expiresOn', case when e.points > 0 then e.expires_on end,
                                                              'undone', e.undone_at is not null,
                                                              'wallet', case when e.provider_id is not null then wallet_name(e.provider_id) end)
                                          order by e.created_at desc, e.id desc)
                         from (select * from dukat_entries where client_id = v_uid order by created_at desc, id desc limit 60) e), '[]'::jsonb),
    'referral', jsonb_build_object('code', upper(p.referral_code), 'referred', p.referred_by is not null,
                                   'canClaim', p.referred_by is null and p.created_at > now() - interval '30 days'
                                               and not exists (select 1 from bookings b where b.client_id = v_uid and b.settled_at is not null and b.paid_amount > 0),
                                   'friends', (select count(*) from profiles f where f.referred_by = v_uid),
                                   'rewarded', (select count(*) from dukat_entries x where x.client_id = v_uid and x.kind = 'referral' and x.undone_at is null)),
    'birthDate', p.birth_date);
end;
$$;

-- Płacenie dukatami: z portfela tego, czyja jest wizyta (masaż → masażysta, reszta → Zapiecek), na jego zasadach.
create or replace function pay_booking_with_dukaty(p_booking uuid, p_points int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  b bookings;
  v_prov uuid;
  s jsonb;
  v_min int;
  v_end timestamptz;
  v_price numeric;
  v_due numeric;
  v_max int;
  v_bal int;
  v_pts int;
  v_who text;
begin
  if v_uid is null then raise exception 'Zaloguj się.'; end if;
  select * into b from bookings where id = p_booking for update;
  if not found or b.client_id is distinct from v_uid then raise exception 'Nie ma takiej rezerwacji.'; end if;
  v_prov := booking_provider(b.id);
  s := loyalty_settings_for(v_prov);
  v_min := (s->>'minRedeem')::int;
  v_who := case when v_prov is not null then ' u: ' || wallet_name(v_prov) else '' end;
  if not (s->>'enabled')::boolean then raise exception 'Program dukatów%jest teraz wyłączony.', v_who || ' '; end if;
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
  v_bal := dukat_balance(v_uid, v_prov);
  if v_bal < v_min then raise exception '%', 'Do wymiany potrzebujesz co najmniej ' || pl_dukaty(v_min) || v_who || ' — masz ' || pl_dukaty(v_bal) || '.'; end if;
  if v_max < v_min then raise exception 'Tej wizyty nie opłacisz dukatami — do zapłaty zostało tylko %.', pl_money(v_due); end if;
  v_pts := coalesce(p_points, least(v_bal, v_max));
  if v_pts < v_min then raise exception 'Najmniej %.', pl_dukaty(v_min); end if;
  if v_pts > v_max then
    raise exception 'Za tę wizytę zapłacisz dukatami najwyżej % (do % ceny).', pl_dukaty(v_max), (s->>'maxRedeemPercent') || '%';
  end if;
  if v_pts > v_bal then raise exception '%', 'Masz tylko ' || pl_dukaty(v_bal) || v_who || '.'; end if;
  perform dukat_spend(v_uid, v_pts, 'redeem', b.id, booking_title(b.id), v_uid, v_prov);
  return jsonb_build_object('points', v_pts, 'value', dukat_value(v_pts, v_prov), 'toPay', booking_due(b.id),
                            'balance', dukat_balance(v_uid, v_prov), 'wallet', case when v_prov is not null then wallet_name(v_prov) end);
end;
$$;

-- Portfel klienta w panelu: Zapiecek (jak dotąd) + saldo i karta u każdego masażysty.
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
    'therapists', coalesce((select jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.display_name,
                                                                'balance', dukat_balance(p.id, pr.id),
                                                                'card', jsonb_build_object('count', loyalty_card_count(p.id, pr.id),
                                                                                           'size', loyalty_card_size(voucher_today(), pr.id)))
                                             order by pr.sort)
                            from providers pr
                            where exists (select 1 from dukat_entries e where e.client_id = p.id and e.provider_id = pr.id)
                               or exists (select 1 from loyalty_stamps st where st.client_id = p.id and st.provider_id = pr.id)), '[]'::jsonb),
    'referredBy', (select coalesce(r.full_name, r.email) from profiles r where r.id = p.referred_by),
    'friends', (select count(*) from profiles f where f.referred_by = p.id),
    'visits', (select count(*) from bookings b where b.client_id = p.id and b.settled_at is not null and b.status <> 'cancelled'),
    'spent', (select coalesce(sum(b.paid_amount), 0) from bookings b where b.client_id = p.id and b.settled_at is not null and b.status <> 'cancelled'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'points', e.points, 'at', e.created_at,
                                                              'note', e.note, 'multiplier', e.multiplier, 'remaining', e.remaining,
                                                              'expiresOn', case when e.points > 0 then e.expires_on end,
                                                              'undone', e.undone_at is not null,
                                                              'wallet', case when e.provider_id is not null then wallet_name(e.provider_id) end)
                                          order by e.created_at desc, e.id desc)
                         from (select * from dukat_entries where client_id = p.id order by created_at desc, id desc limit 100) e), '[]'::jsonb));
end;
$$;

-- =====================================================================
-- AUTOMAT (w push_tick): jak w 0021, ale karta wizyt i przypomnienia liczone dla każdego portfela.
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
  -- 1. przepadłe dukaty (każdy portfel)
  for r in select id, client_id, location_id, remaining, provider_id from dukat_entries
           where points > 0 and undone_at is null and remaining > 0 and expires_on < v_today for update skip locked loop
    insert into dukat_entries (location_id, client_id, kind, points, ref, note, provider_id)
      values (r.location_id, r.client_id, 'expire', -r.remaining, 'expire:' || r.id, 'Minęła ważność', r.provider_id);
    update dukat_entries set remaining = 0 where id = r.id;
    n_exp := n_exp + 1;
  end loop;
  if not push_in_window('campaign') then
    return jsonb_build_object('expired', n_exp, 'reminders', 0, 'birthdays', 0, 'cards', 0);
  end if;
  -- 2. przypomnienie: dukaty (z wszystkich portfeli) tracą ważność w ciągu 30 dni — raz na 30 dni
  for r in select client_id, sum(remaining)::int as pts, sum(dukat_value(remaining, provider_id)) as val, min(expires_on) as d
           from dukat_entries
           where points > 0 and undone_at is null and remaining > 0 and expires_on between v_today and v_today + 30
           group by client_id loop
    v_key := 'dx:' || r.client_id || ':' || ((v_today - date '2000-01-01') / 30);
    continue when exists (select 1 from push_messages m where m.dedupe_key = v_key);
    perform push_personal(r.client_id, 'reminder', 'Dukaty wkrótce przepadną ⏳',
      'Masz ' || pl_dukaty(r.pts) || ' (' || pl_money(r.val) || '), które tracą ważność ' || to_char(r.d, 'DD.MM.YYYY')
        || '. Wykorzystaj je przy najbliższej wizycie — zapłacisz nimi w aplikacji.', '/portfel', v_key);
    n_rem := n_rem + 1;
  end loop;
  -- 3. urodziny (tylko program Zapiecka; 29 lutego → 28 lutego w roku nieprzestępnym)
  if (s->>'enabled')::boolean and (s->>'birthdayEnabled')::boolean and (s->>'birthdayPoints')::int > 0 then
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
  -- 4. karta zmniejszona (kampania / zmiana zasad) — w każdym portfelu, kto ma komplet, dostaje nagrodę
  for r in select client_id, provider_id from loyalty_stamps where undone_at is null and rewarded_at is null
           group by client_id, provider_id having count(*) >= loyalty_card_size(v_today, provider_id) loop
    n_card := n_card + loyalty_check_card(r.client_id, r.provider_id);
  end loop;
  return jsonb_build_object('expired', n_exp, 'reminders', n_rem, 'birthdays', n_bday, 'cards', n_card);
end;
$$;

-- =====================================================================
-- MASAŻYSTA: zasady jego programu dukatów + podsumowanie.
create or replace function therapist_loyalty(p_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid := provider_target(case when p_id is null then '{}'::jsonb else jsonb_build_object('id', p_id) end);
  v_today date := voucher_today();
  v_month timestamptz := date_trunc('month', push_clock() at time zone push_tz()) at time zone push_tz();
  v_out int;
begin
  select coalesce(sum(remaining), 0) into v_out from dukat_entries
    where provider_id = v_id and points > 0 and undone_at is null and remaining > 0 and expires_on >= v_today;
  return jsonb_build_object(
    'therapistId', v_id, 'name', wallet_name(v_id),
    'settings', loyalty_settings_for(v_id) - 'stampKinds' - 'welcomeEnabled' - 'birthdayEnabled' - 'referralEnabled',
    'cardSizeToday', loyalty_card_size(v_today, v_id),
    'stats', jsonb_build_object(
      'outstanding', v_out, 'outstandingValue', dukat_value(v_out, v_id),
      'members', (select count(distinct client_id) from dukat_entries where provider_id = v_id and undone_at is null),
      'earnedMonth', (select coalesce(sum(points), 0) from dukat_entries where provider_id = v_id and points > 0
                        and undone_at is null and created_at >= v_month),
      'redeemedMonth', (select coalesce(-sum(points), 0) from dukat_entries where provider_id = v_id and kind = 'redeem'
                          and undone_at is null and created_at >= v_month),
      'rewardsMonth', (select count(*) from vouchers where provider_id = v_id and source = 'reward' and created_at >= v_month),
      'openCards', (select count(distinct client_id) from loyalty_stamps where provider_id = v_id and undone_at is null and rewarded_at is null)));
end;
$$;

create or replace function therapist_save_loyalty(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_target(p);
  q jsonb := p - 'id';
  v jsonb;
  k text;
begin
  if q is null or jsonb_typeof(q) <> 'object' then raise exception 'Nieprawidłowe ustawienia.'; end if;
  for k in select jsonb_object_keys(q) loop
    if k not in ('enabled', 'earnPerZloty', 'valuePer100', 'minRedeem', 'maxRedeemPercent', 'validMonths', 'stampsEnabled', 'stampsVisits',
                 'rewardTitle', 'rewardValue', 'rewardValidMonths') then
      raise exception 'Nieznane ustawienie: %', k;
    end if;
  end loop;
  v := (loyalty_settings_for(v_id) - 'stampKinds' - 'welcomeEnabled' - 'birthdayEnabled' - 'referralEnabled') || q;
  begin
    if (v->>'enabled')::boolean is null or (v->>'stampsEnabled')::boolean is null then raise exception 'bad'; end if;
    if (v->>'earnPerZloty')::numeric not between 0.1 and 10 then raise exception 'Dukaty za 1 zł: od 0,1 do 10.'; end if;
    if (v->>'valuePer100')::numeric not between 1 and 100 then raise exception 'Wartość 100 dukatów: od 1 do 100 zł.'; end if;
    if (v->>'minRedeem')::int not between 1 and 10000 then raise exception 'Najmniej do wymiany: od 1 do 10 000 dukatów.'; end if;
    if (v->>'maxRedeemPercent')::int not between 1 and 100 then raise exception 'Część ceny płatna dukatami: od 1 do 100%%.'; end if;
    if (v->>'validMonths')::int not between 1 and 60 then raise exception 'Ważność dukatów: od 1 do 60 miesięcy.'; end if;
    if (v->>'stampsVisits')::int not between 2 and 30 then raise exception 'Karta wizyt: od 2 do 30 wizyt.'; end if;
    if (v->>'rewardValue')::numeric not between 1 and 10000 then raise exception 'Wartość nagrody: od 1 do 10 000 zł.'; end if;
    if (v->>'rewardValidMonths')::int not between 1 and 24 then raise exception 'Ważność nagrody: od 1 do 24 miesięcy.'; end if;
    if length(btrim(coalesce(v->>'rewardTitle', ''))) not between 1 and 60 then raise exception 'Nazwa nagrody: od 1 do 60 znaków.'; end if;
  exception
    when raise_exception then
      if sqlerrm = 'bad' then raise exception 'Nieprawidłowe ustawienia.'; end if;
      raise;
    when others then raise exception 'Nieprawidłowe ustawienia — sprawdź liczby.';
  end;
  v := jsonb_set(v, '{rewardTitle}', to_jsonb(btrim(v->>'rewardTitle')));
  update providers set loyalty = v where id = v_id;
  -- mniejsza karta od dziś: kto ma komplet u tego masażysty — dostaje nagrodę od razu
  perform loyalty_check_card(c.client_id, v_id) from (select distinct client_id from loyalty_stamps
                                                      where provider_id = v_id and undone_at is null and rewarded_at is null) c;
  return therapist_loyalty(case when is_owner() and p ? 'id' then v_id end);
end;
$$;

-- =====================================================================
-- ZMIENIONE FUNKCJE Z 0021 (pełne kopie z dopiskami 0026)
-- Bon przy rezerwacji: nagroda z karty masażysty działa tylko u niego.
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
  -- nagroda z karty masażysty: tylko u niego (0026)
  if v.provider_id is not null and v.provider_id is distinct from booking_provider(b.id) then
    raise exception 'Ten bon wykorzystasz tylko u: % — wybierz wizytę u tej osoby.', wallet_name(v.provider_id);
  end if;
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

-- Moje wizyty: + therapistId (aplikacja wybiera portfel dukatów masażysty).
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
      'therapistId', booking_provider(b.id),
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

-- Plan dnia: masażysta widzi do zapłaty / rozliczenie przy swoich masażach i swój utarg dnia.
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
    'revenue', (
      select jsonb_build_object('total', coalesce(sum(b.paid_amount), 0), 'count', count(*),
                                'cash', coalesce(sum(b.paid_amount) filter (where b.paid_with = 'cash'), 0),
                                'card', coalesce(sum(b.paid_amount) filter (where b.paid_with in ('card', 'blik')), 0))
      from bookings b where b.location_id = current_location() and b.settled_at is not null and b.status <> 'cancelled'
        and b.settled_at <@ v_day and (v_owner or booking_provider(b.id) = v_me))
  );
end;
$$;

-- Program lojalnościowy (właściciel): statystyki portfela Zapiecka + programy masażystów.
create or replace function admin_loyalty() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := voucher_today();
  v_month timestamptz := date_trunc('month', push_clock() at time zone push_tz()) at time zone push_tz();
  v_out int;
begin
  perform assert_owner();
  select coalesce(sum(remaining), 0) into v_out from dukat_entries
    where location_id = current_location() and provider_id is null and points > 0 and undone_at is null and remaining > 0 and expires_on >= v_today;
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
    -- programy masażystów (0026): włączony, zasady w skrócie, dukaty w obiegu
    'therapists', coalesce((select jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.display_name, 'color', pr.color,
        'enabled', (loyalty_settings_for(pr.id)->>'enabled')::boolean,
        'earnPerZloty', (loyalty_settings_for(pr.id)->>'earnPerZloty')::numeric, 'valuePer100', (loyalty_settings_for(pr.id)->>'valuePer100')::numeric,
        'cardSize', loyalty_card_size(v_today, pr.id),
        'outstanding', (select coalesce(sum(remaining), 0) from dukat_entries e where e.provider_id = pr.id and e.points > 0
                          and e.undone_at is null and e.remaining > 0 and e.expires_on >= v_today)) order by pr.sort, pr.display_name)
      from providers pr where pr.location_id = current_location() and pr.active), '[]'::jsonb),
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'title', c.title, 'description', c.description, 'startsOn', c.starts_on, 'endsOn', c.ends_on,
        'multiplier', c.multiplier, 'weekdays', c.weekdays, 'hourFrom', c.hour_from, 'hourTo', c.hour_to,
        'stampsVisits', c.stamps_visits, 'active', c.active,
        'status', case when not c.active then 'off' when c.ends_on < v_today then 'past' when c.starts_on > v_today then 'upcoming' else 'now' end)
        order by (c.ends_on < v_today), c.starts_on desc)
      from loyalty_campaigns c where c.location_id = current_location()), '[]'::jsonb));
end;
$$;

-- =====================================================================
-- Korekta właściciela (prezent / przeprosiny / pomyłka): domyślnie portfel Zapiecka, opcjonalnie portfel masażysty.
drop function if exists admin_adjust_dukaty(uuid, int, text);
create function admin_adjust_dukaty(p_client uuid, p_points int, p_note text, p_provider uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
begin
  perform assert_owner();
  if not exists (select 1 from profiles where id = p_client) then raise exception 'Nie ma takiego klienta.'; end if;
  if p_provider is not null and not exists (select 1 from providers where id = p_provider) then raise exception 'Nie ma takiego masażysty.'; end if;
  if coalesce(p_points, 0) = 0 or abs(p_points) > 100000 then raise exception 'Podaj liczbę dukatów (np. 50 albo -50).'; end if;
  if length(v_note) not between 3 and 200 then raise exception 'Wpisz powód (np. „przeprosiny za spóźnienie”).'; end if;
  if p_points > 0 then
    perform dukat_earn(p_client, 'manual', p_points, null, null, v_note, auth.uid(), null, p_provider);
    perform push_personal(p_client, 'info',
      case when p_provider is null then 'Prezent od Zapiecka 🎁' else 'Prezent 🎁 — dukaty u: ' || wallet_name(p_provider) end,
      '+' || pl_dukaty(p_points) || ' (' || pl_money(dukat_value(p_points, p_provider)) || '): ' || v_note || '.', '/portfel', 'adj:' || gen_random_uuid());
  else
    perform dukat_spend(p_client, -p_points, 'manual', null, v_note, auth.uid(), p_provider);
  end if;
  return admin_client_wallet(p_client);
end;
$$;
revoke execute on function admin_adjust_dukaty(uuid, int, text, uuid) from public, anon;
grant execute on function admin_adjust_dukaty(uuid, int, text, uuid) to authenticated;

-- =====================================================================
-- Uprawnienia: funkcje odtworzone (drop + create) tracą odebrane wcześniej prawa — odbieramy ponownie.
do $$
declare f text;
begin
  foreach f in array array['loyalty_settings_for(uuid)', 'booking_provider(uuid)', 'wallet_name(uuid)', 'can_settle(uuid)',
    'revenue_json(date, date, uuid, boolean)', 'wallet_rules(uuid)',
    'dukat_value(int, uuid)', 'dukat_balance(uuid, uuid)', 'dukat_earn(uuid, text, int, uuid, text, text, uuid, numeric, uuid)',
    'dukat_consume(uuid, int, bigint)', 'dukat_spend(uuid, int, text, uuid, text, uuid, uuid)', 'dukat_unspend(bigint)',
    'dukat_take_back(bigint, text)', 'booking_dukaty(uuid)', 'loyalty_multiplier(timestamptz, uuid)', 'loyalty_card_size(date, uuid)',
    'loyalty_card_count(uuid, uuid)', 'loyalty_check_card(uuid, uuid)', 'loyalty_run()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['therapist_revenue(date, date)', 'therapist_loyalty(uuid)', 'therapist_save_loyalty(jsonb)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
