-- 0077_price_rules.sql - "edycja na maxa", batch 8 (22.12.2026): prices depending on the day (M3).
--   * table price_rules: "+20 zł at weekends", "-10 % on Mondays", "24-26.12: +50 zł", "18:00-22:00: +10 zł" - for all massages,
--     one massage or one length; provider_id null = Zapiecek's rule, otherwise the therapist's own rule;
--   * provider_price_at() = the usual price (provider_price, 0025) + exactly ONE rule: the therapist's own matching rules go first,
--     Zapiecek's only when none of them matches; then the most specific one, a rule with dates before an open-ended one, the newest;
--   * the price is counted when a visit is booked, added, or its massage / length changes. Moving a visit does not touch its price,
--     and a promotion keeps the price of the promotion - as before;
--   * app_catalog gets priceRules, so the app shows the same price before booking (the same logic: mobile/src/price-rules.ts).
-- Without any rule every price stays exactly as it was. Older apps ignore the new key; the database stores the right price for them too.

-- ===== Table (read by everyone like the price list; written only through the functions below)
create table if not exists price_rules (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id) on delete cascade,
  provider_id uuid references providers(id) on delete cascade,
  -- cascade, never "set null": a rule for one massage must not become a rule for all of them
  service_id uuid references services(id) on delete cascade,
  variant_id uuid references service_variants(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  kind text not null check (kind in ('amount', 'percent')),
  value numeric(10,2) not null check (value <> 0),
  weekdays int[] not null default '{}' check (weekdays <@ array[1, 2, 3, 4, 5, 6, 7]),
  starts_on date,
  ends_on date,
  hour_from time,
  hour_to time,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (case kind when 'percent' then value > -100 and value <= 1000 else value between -5000 and 5000 end),
  check (variant_id is null or service_id is not null),
  check (starts_on is null or ends_on is null or ends_on >= starts_on),
  check ((hour_from is null) = (hour_to is null) and (hour_from is null or hour_to > hour_from))
);
comment on table price_rules is 'Price rules (0077): weekday (isodow), period and hours in Warsaw time; provider_id null = Zapiecek';
create index if not exists price_rules_location on price_rules (location_id);
create index if not exists price_rules_provider on price_rules (provider_id);
create index if not exists price_rules_service on price_rules (service_id);
create index if not exists price_rules_variant on price_rules (variant_id);
alter table price_rules enable row level security;
drop policy if exists public_read on price_rules;
create policy public_read on price_rules for select using (true);
revoke all on price_rules from anon, authenticated;
grant select on price_rules to anon, authenticated;

-- ===== Helpers
-- One rule as the app sees it. No access to data (row in, JSON out); app_catalog calls it with the caller's rights, hence the grant.
create or replace function price_rule_json(r price_rules) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'providerId', r.provider_id, 'serviceId', r.service_id, 'variantId', r.variant_id,
    'name', r.name, 'kind', r.kind, 'value', trim_scale(r.value), 'weekdays', to_jsonb(r.weekdays),
    'startsOn', to_char(r.starts_on, 'YYYY-MM-DD'), 'endsOn', to_char(r.ends_on, 'YYYY-MM-DD'),
    'hourFrom', to_char(r.hour_from, 'HH24:MI'), 'hourTo', to_char(r.hour_to, 'HH24:MI'),
    'active', r.active, 'createdAt', to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
$$;

-- Which rule wins: length > massage > everything, then a rule with dates before an open-ended one (then created_at desc, id).
create or replace function price_rule_rank(r price_rules) returns int
language sql immutable set search_path = public as $$
  select 2 * (case when r.variant_id is not null then 3 when r.service_id is not null then 2 else 1 end)
       + (case when r.starts_on is not null or r.ends_on is not null then 1 else 0 end);
$$;
revoke all on function price_rule_json(price_rules), price_rule_rank(price_rules) from public;
grant execute on function price_rule_json(price_rules), price_rule_rank(price_rules) to anon, authenticated;

-- Does the rule apply to this massage at this time? Day and hour in Poland; hours are [from, to).
create or replace function price_rule_matches(r price_rules, p_service uuid, p_variant uuid, p_at timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(r.active
    and (r.variant_id is null or r.variant_id = p_variant)
    and (r.service_id is null or r.service_id = p_service)
    and (r.starts_on is null or t.at::date >= r.starts_on)
    and (r.ends_on is null or t.at::date <= r.ends_on)
    and (cardinality(r.weekdays) = 0 or extract(isodow from t.at)::int = any (r.weekdays))
    and (r.hour_from is null or (t.at::time >= r.hour_from and t.at::time < r.hour_to)), false)
  from (select p_at at time zone 'Europe/Warsaw' as at) t;
$$;

-- The price of a massage at a given time. p_provider null = booked without a person (the owner), p_variant null = a massage without lengths.
create or replace function provider_price_at(p_provider uuid, p_service uuid, p_variant uuid, p_at timestamptz) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare
  v_base numeric;
  r price_rules;
begin
  if p_variant is not null then v_base := provider_price(p_provider, p_variant);
  else select price into v_base from services where id = p_service;
  end if;
  if v_base is null then return null; end if; -- "cenę podamy wkrótce"
  select x.* into r from price_rules x
    where x.location_id = current_location() and (x.provider_id is null or x.provider_id = p_provider)
      and price_rule_matches(x, p_service, p_variant, p_at)
    order by (x.provider_id is not null) desc, price_rule_rank(x) desc, x.created_at desc, x.id limit 1;
  if not found then return v_base::numeric(10,2); end if;
  return greatest(0, case r.kind when 'percent' then round(v_base * (1 + r.value / 100), 0) else v_base + r.value end)::numeric(10,2);
end;
$$;

-- Rules of one person (null = Zapiecek), the winning order first.
create or replace function price_rules_of(p_provider uuid, p_only_active boolean default false) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(price_rule_json(r) order by price_rule_rank(r) desc, r.created_at desc, r.id), '[]'::jsonb)
  from price_rules r
  where r.location_id = current_location() and r.provider_id is not distinct from p_provider and (r.active or not p_only_active);
$$;

-- Shared save. Without "id" a new rule; with "id" a change, where a missing key means "no change" and null clears the field.
create or replace function price_rule_save(p_rule jsonb, p_provider uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
  r price_rules;
  k text;
  e jsonb;
begin
  if p_rule is null or jsonb_typeof(p_rule) <> 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  for k in select jsonb_object_keys(p_rule) loop
    if k not in ('id', 'name', 'kind', 'value', 'serviceId', 'variantId', 'weekdays', 'startsOn', 'endsOn', 'hourFrom', 'hourTo', 'active') then
      raise exception 'Nieznane pole: %.', k;
    end if;
  end loop;

  v := p_rule;
  if nullif(p_rule->>'id', '') is not null then
    select * into r from price_rules
      where id = try_uuid(p_rule->>'id') and location_id = current_location() and provider_id is not distinct from p_provider for update;
    if not found then raise exception 'Nie ma takiej reguły.'; end if;
    v := price_rule_json(r) || p_rule;
  end if;

  r.name := btrim(coalesce(v->>'name', ''));
  if length(r.name) not between 1 and 60 then raise exception 'Podaj nazwę reguły (do 60 znaków).'; end if;

  r.kind := v->>'kind';
  if r.kind is null or r.kind not in ('amount', 'percent') or jsonb_typeof(v->'value') is distinct from 'number' then
    raise exception 'Podaj kwotę albo procent różny od zera.';
  end if;
  -- limits before the cast, so a huge number gives a message and not a numeric overflow
  if r.kind = 'percent' then
    if round((v->>'value')::numeric, 2) <= -100 then raise exception 'Obniżka nie może być większa niż 100 %%.'; end if;
    if round((v->>'value')::numeric, 2) > 1000 then raise exception 'Procent: najwyżej 1000.'; end if;
  elsif round((v->>'value')::numeric, 2) not between -5000 and 5000 then
    raise exception 'Kwota: od -5000 do 5000 zł.';
  end if;
  r.value := (v->>'value')::numeric;
  if r.value = 0 then raise exception 'Podaj kwotę albo procent różny od zera.'; end if;

  r.weekdays := '{}';
  if coalesce(jsonb_typeof(v->'weekdays'), 'null') <> 'null' then
    if jsonb_typeof(v->'weekdays') <> 'array' then raise exception 'Dni tygodnia: liczby od 1 (poniedziałek) do 7 (niedziela).'; end if;
    for e in select x from jsonb_array_elements(v->'weekdays') x loop
      if jsonb_typeof(e) <> 'number' or (e #>> '{}')::numeric not in (1, 2, 3, 4, 5, 6, 7) then
        raise exception 'Dni tygodnia: liczby od 1 (poniedziałek) do 7 (niedziela).';
      end if;
    end loop;
    r.weekdays := array(select distinct (x #>> '{}')::numeric::int from jsonb_array_elements(v->'weekdays') x order by 1);
  end if;

  if coalesce(nullif(v->>'startsOn', ''), '2000-01-01') !~ '^\d{4}-\d\d-\d\d$' or coalesce(nullif(v->>'endsOn', ''), '2000-01-01') !~ '^\d{4}-\d\d-\d\d$' then
    raise exception 'Sprawdź datę — takiego dnia nie ma w kalendarzu.';
  end if;
  begin
    r.starts_on := nullif(v->>'startsOn', '')::date;
    r.ends_on := nullif(v->>'endsOn', '')::date;
  exception when others then raise exception 'Sprawdź datę — takiego dnia nie ma w kalendarzu.';
  end;
  if r.ends_on < r.starts_on then raise exception 'Data „do” nie może być wcześniejsza niż „od”.'; end if;

  if (nullif(v->>'hourFrom', '') is null) <> (nullif(v->>'hourTo', '') is null) then raise exception 'Podaj obie godziny albo żadnej.'; end if;
  -- 24:00 = until midnight
  if coalesce(nullif(v->>'hourFrom', ''), '00:00') !~ '^([01]\d|2[0-3]):[0-5]\d$' or coalesce(nullif(v->>'hourTo', ''), '00:00') !~ '^(([01]\d|2[0-3]):[0-5]\d|24:00)$' then
    raise exception 'Godziny wpisz tak: 18:00.';
  end if;
  r.hour_from := nullif(v->>'hourFrom', '')::time;
  r.hour_to := nullif(v->>'hourTo', '')::time;
  if r.hour_to <= r.hour_from then raise exception 'Godzina „do” musi być późniejsza niż „od”.'; end if;

  -- a wrong id must not turn into "all massages"
  r.service_id := try_uuid(nullif(v->>'serviceId', ''));
  r.variant_id := try_uuid(nullif(v->>'variantId', ''));
  if nullif(v->>'serviceId', '') is not null and not exists (
      select 1 from services s where s.id = r.service_id and s.category = 'masaz' and s.location_id = current_location()
        and (p_provider is null or s.provider_id is null or s.provider_id = p_provider)) then
    raise exception 'Ten masaż nie należy do Ciebie ani do Zapiecka.';
  end if;
  if nullif(v->>'variantId', '') is not null and not exists (
      select 1 from service_variants x where x.id = r.variant_id and x.service_id = r.service_id
        and (p_provider is null or x.provider_id is null or x.provider_id = p_provider)) then
    raise exception 'Ten czas nie pasuje do wybranego masażu.';
  end if;

  if coalesce(jsonb_typeof(v->'active'), 'null') not in ('boolean', 'null') then raise exception 'Nieprawidłowe dane.'; end if;
  r.active := coalesce((v->>'active')::boolean, true);

  if r.id is null then
    insert into price_rules (location_id, provider_id, service_id, variant_id, name, kind, value, weekdays, starts_on, ends_on, hour_from, hour_to, active)
      values (current_location(), p_provider, r.service_id, r.variant_id, r.name, r.kind, r.value, r.weekdays, r.starts_on, r.ends_on, r.hour_from, r.hour_to, r.active)
      returning * into r;
  else
    update price_rules set service_id = r.service_id, variant_id = r.variant_id, name = r.name, kind = r.kind, value = r.value, weekdays = r.weekdays,
        starts_on = r.starts_on, ends_on = r.ends_on, hour_from = r.hour_from, hour_to = r.hour_to, active = r.active, updated_at = now()
      where id = r.id returning * into r;
  end if;
  return price_rule_json(r);
end;
$$;

-- Shared delete (booked visits keep their stored price).
create or replace function price_rule_delete(p_rule uuid, p_provider uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from price_rules where id = p_rule and location_id = current_location() and provider_id is not distinct from p_provider;
  if not found then raise exception 'Nie ma takiej reguły.'; end if;
end;
$$;

-- Unknown keys of the outer object.
create or replace function price_rule_keys(p jsonb, p_allowed text[]) returns void
language plpgsql immutable security definer set search_path = public as $$
declare k text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  for k in select jsonb_object_keys(p) loop
    if not k = any (p_allowed) then raise exception 'Nieznane pole: %.', k; end if;
  end loop;
end;
$$;
revoke all on function price_rule_matches(price_rules, uuid, uuid, timestamptz), provider_price_at(uuid, uuid, uuid, timestamptz),
  price_rules_of(uuid, boolean), price_rule_save(jsonb, uuid), price_rule_delete(uuid, uuid), price_rule_keys(jsonb, text[]) from public, anon, authenticated;

-- ===== The therapist for themselves, the owner for everyone (id)
create or replace function therapist_price_rules(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid := provider_target(p);
begin
  return jsonb_build_object(
    'providerId', v_id,
    'canEdit', is_owner() or coalesce((select self_manage from providers where id = v_id), true),
    'rules', price_rules_of(v_id),
    'zapiecek', price_rules_of(null, true));
end;
$$;

create or replace function therapist_save_price_rule(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_can_manage(p);
  v_rule jsonb;
begin
  perform price_rule_keys(p, array['id', 'rule']);
  v_rule := price_rule_save(p->'rule', v_id);
  return jsonb_build_object('rule', v_rule, 'rules', price_rules_of(v_id));
end;
$$;

create or replace function therapist_delete_price_rule(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := provider_can_manage(p);
begin
  perform price_rule_keys(p, array['id', 'ruleId']);
  perform price_rule_delete(try_uuid(p->>'ruleId'), v_id);
  return jsonb_build_object('rules', price_rules_of(v_id));
end;
$$;

-- ===== Zapiecek's rules (the owner)
create or replace function admin_price_rules() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return jsonb_build_object('rules', price_rules_of(null));
end;
$$;

create or replace function admin_save_price_rule(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_rule jsonb;
begin
  perform assert_owner();
  perform price_rule_keys(p, array['rule']);
  v_rule := price_rule_save(p->'rule', null);
  return jsonb_build_object('rule', v_rule, 'rules', price_rules_of(null));
end;
$$;

create or replace function admin_delete_price_rule(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  perform price_rule_keys(p, array['ruleId']);
  perform price_rule_delete(try_uuid(p->>'ruleId'), null);
  return jsonb_build_object('rules', price_rules_of(null));
end;
$$;
revoke all on function therapist_price_rules(jsonb), therapist_save_price_rule(jsonb), therapist_delete_price_rule(jsonb),
  admin_price_rules(), admin_save_price_rule(jsonb), admin_delete_price_rule(jsonb) from public, anon;
grant execute on function therapist_price_rules(jsonb), therapist_save_price_rule(jsonb), therapist_delete_price_rule(jsonb),
  admin_price_rules(), admin_save_price_rule(jsonb), admin_delete_price_rule(jsonb) to authenticated;

-- ===== Booking by a client (version from 0072; only the price lines changed: one provider_price_at call before the insert)
CREATE OR REPLACE FUNCTION public.book_appointment(p_service uuid, p_resource uuid, p_provider uuid, p_start timestamp with time zone, p_addons uuid[] DEFAULT '{}'::uuid[], p_for_name text DEFAULT NULL::text, p_variant uuid DEFAULT NULL::uuid, p_pass uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  svc services;
  var service_variants;
  res resources;
  extra int;
  dur int;
  price numeric(10,2);
  b_id uuid;
  a uuid;
  v_end timestamptz;
  v_owner boolean := is_owner();
  v_upcoming int;
  v_rules jsonb := massage_rules();
  v_lead int := (v_rules->>'leadMin')::int;
  v_ahead int := (v_rules->>'maxAheadDays')::int;
  v_max_open int := (v_rules->>'maxOpen')::int;
  v_own jsonb;
  v_per_day int;
  v_today int;
  v_next timestamptz;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  select * into svc from services where id = p_service and active and archived_at is null;
  select * into res from resources where id = p_resource and active;
  if svc.id is null or res.id is null then raise exception 'Usługa lub gabinet niedostępne'; end if;
  -- tylko wizyty (masaże) i tylko w gabinecie masażu — nie strefa saun, nie cały obiekt
  if svc.model <> 'appointment' or res.kind <> 'massage_room' then raise exception 'Usługa lub gabinet niedostępne'; end if;
  if p_provider is null and not v_owner then raise exception 'Wybierz masażystę albo „Dowolna osoba”.'; end if;
  if p_variant is not null then
    select * into var from service_variants where id = p_variant and service_id = p_service and active;
    if var.id is null then raise exception 'Wybrany wariant jest niedostępny'; end if;
    dur := var.duration_minutes;
  elsif exists (select 1 from service_variants where service_id = p_service and active) then
    raise exception 'Wybierz czas masażu.';
  else
    dur := svc.duration_minutes;
  end if;
  if p_start is null or p_start < now() then raise exception 'Termin w przeszłości'; end if;
  if not v_owner then
    -- własne wyprzedzenie masażysty (0072) zastępuje ogólne
    v_own := therapist_rules(p_provider);
    if jsonb_typeof(v_own->'leadMin') = 'number' then v_lead := (v_own->>'leadMin')::int; end if;
    -- aplikacja nie pokazuje godzin bliższych niż leadMin; baza zostawia 30 min zapasu na wypełnienie formularza
    if p_start < now() + make_interval(mins => greatest(v_lead - 30, 0)) then
      raise exception 'Ten termin jest już zbyt blisko — zadzwoń do nas, sprawdzimy.';
    end if;
    if p_start > now() + make_interval(days => v_ahead) then
      raise exception 'Masaże rezerwujemy najwyżej % dni do przodu.', v_ahead;
    end if;
    select count(*) into v_upcoming from bookings b
      where b.client_id = auth.uid() and b.status in ('pending', 'confirmed')
        and exists (select 1 from resource_reservations rr
                    where rr.booking_id = b.id and rr.active and rr.provider_id is not null and upper(rr.during) > now());
    if v_upcoming >= v_max_open then
      raise exception 'Masz już % %. Kolejne zarezerwujemy telefonicznie.', v_max_open,
        case when v_max_open = 1 then 'zaplanowany masaż' when v_max_open < 5 then 'zaplanowane masaże' else 'zaplanowanych masaży' end;
    end if;
    -- limit wizyt dziennie u tej osoby (0072); dzień liczony w Polsce
    if jsonb_typeof(v_own->'maxPerDay') = 'number' then
      v_per_day := (v_own->>'maxPerDay')::int;
      select count(distinct rr.booking_id) into v_today
        from resource_reservations rr join bookings b on b.id = rr.booking_id
        where rr.provider_id = p_provider and rr.active and b.status in ('pending', 'confirmed')
          and (lower(rr.during) at time zone 'Europe/Warsaw')::date = (p_start at time zone 'Europe/Warsaw')::date;
      if v_today >= v_per_day then
        raise exception 'Masażysta ma już komplet wizyt tego dnia. Wybierz inny dzień albo inną osobę.';
      end if;
    end if;
  end if;
  select coalesce(sum(extra_minutes), 0) into extra from addons where id = any(coalesce(p_addons, '{}')) and active;
  v_end := p_start + make_interval(mins => dur + extra);

  if p_provider is not null then
    if not provider_does_service(p_provider, p_service) then
      raise exception 'Ten masażysta nie wykonuje tego masażu';
    end if;
    -- „mały kraj” (0025): masażysta może nie robić danego czasu masażu i ma własną cenę
    if var.id is not null then
      if not provider_offers_variant(p_provider, var.id) then
        raise exception 'Ten masażysta nie robi masażu % min. Wybierz inny czas albo inną osobę.', var.duration_minutes;
      end if;
    end if;
    if not provider_available(p_provider, tstzrange(p_start, v_end, '[)')) then
      raise exception 'Masażysta nie pracuje w tym czasie. Wybierz inną godzinę.';
    end if;
    -- dyżury, na które przypada ta wizyta (także dwa sąsiednie), nie znikną w trakcie rezerwacji (równoległe usunięcie poczeka i zobaczy klienta)
    perform 1 from provider_shifts s where s.provider_id = p_provider and s.during && tstzrange(p_start, v_end, '[)') for share;
    -- dwie rezerwacje u tej samej osoby naraz czekają na siebie: samych przerw ani limitu dziennego nie pilnuje „exclude”
    perform 1 from providers where id = p_provider for no key update;
  end if;

  -- cena tej osoby (albo Zapiecka) w tym dniu i o tej godzinie (0077)
  price := provider_price_at(p_provider, p_service, var.id, p_start);
  insert into bookings (location_id, client_id, booked_for_name, status)
    values (res.location_id, auth.uid(), p_for_name,
            case when svc.requires_approval then 'pending'::booking_status else 'confirmed' end)
    returning id into b_id;
  insert into booking_items (booking_id, service_id, variant_id, unit_price) values (b_id, p_service, p_variant, price);
  foreach a in array coalesce(p_addons, '{}') loop
    insert into booking_items (booking_id, addon_id, unit_price)
      select b_id, id, addons.price from addons where id = a and active;
  end loop;
  insert into resource_reservations (booking_id, resource_id, provider_id, during)
    values (b_id, p_resource, p_provider, tstzrange(p_start, v_end, '[)'));
  if res.buffer_minutes > 0 then
    insert into resource_reservations (booking_id, resource_id, during)
      values (b_id, p_resource, tstzrange(v_end, v_end + make_interval(mins => res.buffer_minutes), '[)'));
  end if;
  -- przerwa masażysty przed i po tej wizycie (0065); właściciela nie dotyczy
  if p_provider is not null and not v_owner then
    select max(upper(rr.during) + make_interval(mins => massage_break(p_provider, booking_variant(rr.booking_id)))) into v_next
      from resource_reservations rr
      where rr.provider_id = p_provider and rr.active and rr.booking_id <> b_id and upper(rr.during) <= p_start
        and upper(rr.during) > p_start - interval '600 minutes'; -- najdłuższa możliwa przerwa
    if p_start < v_next then
      raise exception 'Masażysta ma przerwę między masażami do %. Wybierz inną godzinę.', to_char(v_next at time zone 'Europe/Warsaw', 'HH24:MI');
    end if;
    if exists (select 1 from resource_reservations rr
               where rr.provider_id = p_provider and rr.active and rr.booking_id <> b_id and lower(rr.during) >= v_end
                 and lower(rr.during) < v_end + make_interval(mins => massage_break(p_provider, p_variant))) then
      raise exception 'Po tym masażu masażysta nie miałby przerwy przed następnym klientem. Wybierz inną godzinę.';
    end if;
  end if;
  if p_pass is not null then
    perform pass_consume(p_pass, b_id, auth.uid(), p_service, p_variant, 1, (p_start at time zone push_tz())::date);
  end if;
  return b_id;
exception when exclusion_violation then
  raise exception 'Ten termin właśnie się zajął. Wybierz inny.';
end;
$function$;
revoke execute on function book_appointment(uuid, uuid, uuid, timestamptz, uuid[], text, uuid, uuid) from public, anon;
grant execute on function book_appointment(uuid, uuid, uuid, timestamptz, uuid[], text, uuid, uuid) to authenticated;

-- ===== Editing and adding visits: only the price call changes, made on the latest definitions (0049, 0061).
-- Each text must occur exactly once, otherwise the migration stops.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception 'patch %: text not found exactly once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $f$;
select pg_temp.patch('therapist_edit_visit(uuid, jsonb)', $x$provider_price(v_prov, var.id)$x$, $x$provider_price_at(v_prov, svc.id, var.id, v_start)$x$);
select pg_temp.patch('therapist_add_visit(jsonb)', $x$provider_price(v_prov, var.id)$x$, $x$provider_price_at(v_prov, svc.id, var.id, v_start)$x$);
-- the owner's edit also covers a visit without a person and a massage without lengths, so the price is counted once the visit time is known
select pg_temp.patch('admin_edit_massage(uuid, jsonb)', $x$v_price := coalesce(var.price, svc.price);$x$, '-- cena: niżej, gdy znana jest godzina wizyty (0077)');
select pg_temp.patch('admin_edit_massage(uuid, jsonb)', $x$if not found then raise exception 'Ta wizyta nie ma zarezerwowanego gabinetu.'; end if;$x$,
  $x$if not found then raise exception 'Ta wizyta nie ma zarezerwowanego gabinetu.'; end if;
    v_price := coalesce(provider_price_at(m.provider_id, v_service, var.id, lower(m.during)), case when m.provider_id is null then svc.price end);$x$);
select pg_temp.patch('admin_edit_massage(uuid, jsonb)', $x$v_price := provider_price(m.provider_id, var.id);$x$, '-- cena tej osoby policzona wyżej (0077)');

-- ===== Catalog (version from 0074 + priceRules: active rules that have not ended, the winning order first)
create or replace function app_catalog(p_include_hidden boolean default false) returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'location', (select jsonb_build_object('id', l.id, 'name', l.name, 'address', l.address)
                 from locations l order by l.created_at, l.id limit 1),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'sort', c.sort) order by c.sort, c.name)
      from service_categories c where c.active), '[]'::jsonb),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'categoryId', s.category_id, 'name', s.name,
        'short', coalesce(s.short_description, ''), 'description', coalesce(s.description, ''),
        'badge', s.badge, 'providerId', s.provider_id, 'photos', to_jsonb(s.photos), 'visible', s.active, 'archived', s.archived_at is not null,
        'variants', coalesce((
          select jsonb_agg(jsonb_build_object('id', v.id, 'minutes', v.duration_minutes, 'price', v.price, 'label', v.label, 'providerId', v.provider_id)
                           order by v.sort, v.duration_minutes)
          from service_variants v where v.service_id = s.id and v.active), '[]'::jsonb)
      ) order by s.sort, s.name)
      from services s
      where s.category = 'masaz' and (p_include_hidden or (s.active and s.archived_at is null
              and (s.provider_id is null or exists (select 1 from providers o where o.id = s.provider_id and o.active))))), '[]'::jsonb),
    'therapists', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.display_name, 'bio', coalesce(p.bio, ''), 'external', p.is_external,
        'active', p.active, 'allServices', p.all_services, 'color', coalesce(p.color, '#8A7B6E'),
        'about', coalesce(p.about, ''), 'photo', p.photo_path, 'cover', p.cover_path, 'selfManage', p.self_manage, 'profileBg', p.profile_bg,
        'gallery', p.gallery, 'certificates', p.certificates, 'specialties', p.specialties, 'languages', p.languages,
        'texts', coalesce((select jsonb_object_agg(x.service_id, jsonb_build_object('short', coalesce(x.short_description, ''), 'description', coalesce(x.description, '')))
                           from provider_service_texts x where x.provider_id = p.id), '{}'::jsonb),
        'prices', coalesce((select jsonb_object_agg(pv.variant_id, jsonb_build_object('price', pv.price, 'offered', pv.offered))
                            from provider_variant_prices pv where pv.provider_id = p.id), '{}'::jsonb),
        'serviceIds', coalesce((select jsonb_agg(sp.service_id) from service_providers sp where sp.provider_id = p.id), '[]'::jsonb),
        'hours', (select jsonb_object_agg((r.weekday % 7)::text,
                    jsonb_build_array(to_char(r.start_time, 'HH24:MI'), to_char(r.end_time, 'HH24:MI')))
                  from availability_rules r where r.provider_id = p.id),
        'accountEmail', (select coalesce(pr.email, pr.phone) from profiles pr where pr.id = p.profile_id)
      ) order by p.sort, p.display_name)
      from providers p where p_include_hidden or p.active), '[]'::jsonb),
    'rooms', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'bufferMin', r.buffer_minutes) order by r.name)
      from resources r where r.kind = 'massage_room' and r.active), '[]'::jsonb),
    'priceRules', coalesce((
      select jsonb_agg(price_rule_json(pr) order by price_rule_rank(pr) desc, pr.created_at desc, pr.id)
      from price_rules pr
      where pr.active and pr.location_id = (select l.id from locations l order by l.created_at, l.id limit 1)
        and (pr.ends_on is null or pr.ends_on >= (now() at time zone 'Europe/Warsaw')::date)), '[]'::jsonb)
  );
$$;
revoke all on function app_catalog(boolean) from public;
grant execute on function app_catalog(boolean) to anon, authenticated;
