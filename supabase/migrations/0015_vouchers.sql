-- 0015: bony podarunkowe.
-- Właściciel: rodzaje bonów w ofercie (na kwotę albo na usługę), sprzedaż w recepcji / przez telefon, zamówienia z aplikacji
-- (płatność na miejscu albo przelewem), potwierdzenie płatności, realizacja (usługa — w całości; kwota — w częściach),
-- cofnięcie pomyłki, przedłużenie ważności, anulowanie, ustawienia (ważność, dowolna kwota, dane do przelewu, regulamin).
-- Klient: sklep z bonami, zamówienie, „Moje bony” (kupione i otrzymane), dodanie otrzymanego bonu do konta kodem.
-- Zasady: kod klient widzi dopiero po opłaceniu; ważność liczy się od dnia płatności; przypomnienia 30 i 7 dni przed końcem.

alter table locations add column if not exists settings jsonb not null default '{}'::jsonb;

-- =========================================================
-- TABELE
-- =========================================================
create table voucher_offers (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id) on delete cascade,
  kind text not null check (kind in ('amount', 'service')),
  title text not null check (length(btrim(title)) between 1 and 60),
  description text check (description is null or length(description) <= 400),
  price numeric(10,2) not null check (price > 0 and price <= 10000), -- kwota bonu albo cena usługi
  service_id uuid references services(id) on delete set null,
  variant_id uuid references service_variants(id) on delete set null,
  people int not null default 1 check (people between 1 and 10),
  valid_months int check (valid_months between 1 and 36), -- puste = jak w ustawieniach
  visible boolean not null default true,
  sort int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index voucher_offers_loc on voucher_offers (location_id, sort);

-- Tabela vouchers z 0001 jest pusta — rozbudowa do pełnego bonu.
alter table vouchers drop column redeemed_booking_id;
alter table vouchers alter column description drop not null;
alter table vouchers alter column code drop default; -- kody nadaje voucher_code()
alter table vouchers
  add column number bigint generated always as identity (start with 1001),
  add column location_id uuid not null references locations(id) on delete cascade,
  add column offer_id uuid references voucher_offers(id) on delete set null,
  add column kind text not null check (kind in ('amount', 'service')),
  add column title text not null check (length(btrim(title)) between 1 and 60),
  add column service_id uuid references services(id) on delete set null,
  add column variant_id uuid references service_variants(id) on delete set null,
  add column people int not null default 1 check (people between 1 and 10),
  add column balance numeric(10,2),
  add column status text not null default 'pending' check (status in ('pending', 'active', 'used', 'cancelled')),
  add column source text not null default 'admin' check (source in ('app', 'admin')),
  add column pay_choice text check (pay_choice in ('onsite', 'transfer')),
  add column paid_with text check (paid_with in ('cash', 'card', 'transfer', 'blik', 'other')),
  add column paid_at timestamptz,
  add column valid_months int not null default 6 check (valid_months between 1 and 36),
  add column from_name text check (from_name is null or length(from_name) <= 60),
  add column message text check (message is null or length(message) <= 200),
  add column buyer_name text check (buyer_name is null or length(buyer_name) <= 80),
  add column buyer_phone text check (buyer_phone is null or length(buyer_phone) <= 30),
  add column holder_id uuid references profiles(id) on delete set null,
  add column created_by uuid references profiles(id) on delete set null,
  add column note text check (note is null or length(note) <= 500),
  add column cancelled_at timestamptz,
  add column cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 200),
  add column updated_at timestamptz not null default now(),
  add column code_key text generated always as (regexp_replace(code, '[^A-Z0-9]', '', 'g')) stored,
  add constraint vouchers_value check (value is not null and value > 0 and value <= 10000),
  add constraint vouchers_balance check (kind <> 'amount' or (balance is not null and balance >= 0 and balance <= value)),
  add constraint vouchers_paid check (status in ('pending', 'cancelled') or (paid_at is not null and valid_until is not null)),
  add constraint vouchers_recipient check (recipient_name is null or length(recipient_name) <= 60);
create unique index vouchers_code_norm on vouchers (code_key);
create index vouchers_buyer on vouchers (buyer_id) where buyer_id is not null;
create index vouchers_holder on vouchers (holder_id) where holder_id is not null;
create index vouchers_loc on vouchers (location_id, created_at desc);

-- Realizacje: każda wizyta opłacona bonem (bon kwotowy — z kwotą). Pomyłkę można cofnąć (undone_at).
create table voucher_redemptions (
  id bigserial primary key,
  voucher_id uuid not null references vouchers(id) on delete cascade,
  amount numeric(10,2) check (amount is null or amount > 0),
  booking_id uuid references bookings(id) on delete set null,
  note text check (note is null or length(note) <= 200),
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index voucher_redemptions_voucher on voucher_redemptions (voucher_id);

-- Nowy automat powiadomień: „bon wkrótce wygasa”.
alter table push_automations drop constraint push_automations_key_check;
alter table push_automations add constraint push_automations_key_check
  check (key in ('reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge', 'voucher_expiry'));

-- Nieudane próby dodania bonu kodem (ochrona przed zgadywaniem kodów).
create table voucher_claim_attempts (
  id bigserial primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index voucher_claim_attempts_user on voucher_claim_attempts (user_id, created_at);

alter table voucher_offers enable row level security;
alter table voucher_redemptions enable row level security;
alter table voucher_claim_attempts enable row level security;
create policy admin_all on voucher_offers for all using (is_admin()) with check (is_admin());
create policy public_read on voucher_offers for select using (visible and archived_at is null);
create policy admin_all on voucher_redemptions for all using (is_admin()) with check (is_admin());
create policy own_redemptions on voucher_redemptions for select using (
  exists (select 1 from vouchers v where v.id = voucher_id and (v.buyer_id = auth.uid() or v.holder_id = auth.uid())));
create policy admin_read on voucher_claim_attempts for select using (is_admin());
drop policy if exists own_vouchers on vouchers;
create policy own_vouchers on vouchers for select using (buyer_id = auth.uid() or holder_id = auth.uid());

-- =========================================================
-- POMOCNICZE (wewnętrzne)
-- =========================================================
-- Ustawienia bonów obiektu (z wartościami domyślnymi).
create or replace function voucher_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
      'validMonths', 6, 'onlineOrders', true, 'customAmount', true, 'minAmount', 50, 'maxAmount', 2000,
      'transferName', null, 'transferAccount', null, 'codePrefix', 'ZAP',
      'terms', 'Bon można wykorzystać na masaże, wieczory w saunie i wydarzenia w Saunie Zapiecek. '
            || 'Termin wizyty ustal wcześniej w aplikacji albo telefonicznie. '
            || 'Bon na kwotę można wykorzystywać w częściach aż do końca ważności. '
            || 'Bon na usługę obejmuje wskazaną usługę bez dopłat. Bonu nie można wymienić na gotówkę.')
    || coalesce((select settings->'vouchers' from locations where id = current_location()), '{}'::jsonb);
$$;

create or replace function voucher_today() returns date
language sql stable security definer set search_path = public as $$
  select (push_clock() at time zone push_tz())::date;
$$;

-- Ważny do (włącznie): dzień płatności + liczba miesięcy.
create or replace function voucher_valid_until(p_paid timestamptz, p_months int) returns date
language sql stable security definer set search_path = public as $$
  select ((p_paid at time zone push_tz())::date + make_interval(months => p_months))::date;
$$;

-- Stan bonu na dziś: pending | active | expired | used | cancelled.
create or replace function voucher_state(p_status text, p_valid_until date) returns text
language sql stable security definer set search_path = public as $$
  select case when p_status = 'active' and p_valid_until < voucher_today() then 'expired' else p_status end;
$$;

-- „120 zł”, „120,50 zł”
create or replace function pl_money(p numeric) returns text
language sql immutable set search_path = public as $$
  select case when p = trunc(p) then trunc(p)::text else replace(to_char(p, 'FM999999990.00'), '.', ',') end || ' zł';
$$;

-- Kod bonu: ZAP-XXXX-XXXX (bez liter i cyfr, które łatwo pomylić: 0/O, 1/I/L).
create or replace function voucher_code() returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  a constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_prefix text := coalesce(nullif(regexp_replace(upper(coalesce(voucher_settings()->>'codePrefix', '')), '[^A-Z0-9]', '', 'g'), ''), 'ZAP');
  b bytea;
  s text;
  i int;
begin
  loop
    b := decode(md5(gen_random_uuid()::text || gen_random_uuid()::text), 'hex');
    s := '';
    for i in 0..7 loop
      s := s || substr(a, (get_byte(b, i) % length(a)) + 1, 1);
    end loop;
    s := v_prefix || '-' || substr(s, 1, 4) || '-' || substr(s, 5, 4);
    exit when not exists (select 1 from vouchers where code_key = regexp_replace(s, '[^A-Z0-9]', '', 'g'));
  end loop;
  return s;
end;
$$;

-- Bon po kodzie wpisanym przez człowieka (małe litery, spacje, bez kresek, bez przedrostka — wszystko jedno).
create or replace function voucher_find(p_code text) returns uuid
language sql stable security definer set search_path = public as $$
  select v.id from vouchers v,
    (select regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g') as k) x
  where v.location_id = current_location() and length(x.k) >= 8
    and (v.code_key = x.k or (length(x.k) = 8 and right(v.code_key, 8) = x.k))
  order by v.created_at desc
  limit 1;
$$;

-- Bon jako JSON: dla właściciela (p_owner) — wszystko; dla klienta — bez notatek i danych kupującego, kod dopiero po opłaceniu.
create or replace function voucher_json(v vouchers, p_owner boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', v.id, 'number', v.number, 'kind', v.kind, 'title', v.title, 'description', v.description,
    'value', v.value, 'balance', v.balance, 'people', v.people, 'serviceId', v.service_id, 'variantId', v.variant_id,
    'status', v.status, 'state', voucher_state(v.status, v.valid_until),
    'code', case when p_owner or v.status <> 'pending' then v.code end,
    'validUntil', v.valid_until, 'validMonths', v.valid_months,
    'recipientName', v.recipient_name, 'fromName', v.from_name, 'message', v.message,
    'payChoice', v.pay_choice, 'paidWith', case when p_owner then v.paid_with end, 'paidAt', v.paid_at,
    'createdAt', v.created_at, 'cancelledAt', v.cancelled_at, 'cancelReason', v.cancel_reason, 'source', v.source,
    'buyerName', case when p_owner then coalesce(v.buyer_name, (select coalesce(p.full_name, p.email) from profiles p where p.id = v.buyer_id)) end,
    'buyerPhone', case when p_owner then coalesce(v.buyer_phone, (select p.phone from profiles p where p.id = v.buyer_id)) end,
    'buyerEmail', case when p_owner then (select p.email from profiles p where p.id = v.buyer_id) end,
    'buyerAccount', case when p_owner then v.buyer_id is not null end,
    'holderName', case when p_owner then (select coalesce(p.full_name, p.email) from profiles p where p.id = v.holder_id) end,
    'note', case when p_owner then v.note end,
    'redemptions', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'amount', r.amount, 'note', case when p_owner then r.note end,
                                          'at', r.created_at, 'undone', r.undone_at is not null) order by r.created_at, r.id)
      from voucher_redemptions r where r.voucher_id = v.id and (p_owner or r.undone_at is null)), '[]'::jsonb),
    'mine', case when not p_owner then
      case when v.buyer_id = auth.uid() and v.holder_id = auth.uid() then 'both'
           when v.holder_id = auth.uid() then 'received' else 'bought' end end
  ));
$$;

create or replace function voucher_offer_json(o voucher_offers) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'kind', o.kind, 'title', o.title, 'description', coalesce(o.description, ''), 'price', o.price,
    'serviceId', o.service_id, 'variantId', o.variant_id, 'people', o.people,
    'validMonths', coalesce(o.valid_months, (voucher_settings()->>'validMonths')::int), 'ownValidity', o.valid_months is not null,
    'visible', o.visible, 'archived', o.archived_at is not null, 'sort', o.sort,
    'service', (select s.name from services s where s.id = o.service_id),
    'minutes', (select sv.duration_minutes from service_variants sv where sv.id = o.variant_id));
$$;

-- Liczba całkowita z JSON albo błąd z ludzkim komunikatem.
create or replace function voucher_int(p jsonb, p_key text, p_label text) returns int
language plpgsql immutable set search_path = public as $$
begin
  if p->p_key is null or jsonb_typeof(p->p_key) = 'null' or btrim(p->>p_key) = '' then return null; end if;
  return (p->>p_key)::int;
exception when others then
  raise exception '% musi być liczbą całkowitą.', p_label;
end;
$$;

create or replace function voucher_amount(p jsonb, p_key text) returns numeric
language plpgsql immutable set search_path = public as $$
begin
  if p->p_key is null or jsonb_typeof(p->p_key) = 'null' or btrim(p->>p_key) = '' then return null; end if;
  return round(replace(btrim(p->>p_key), ',', '.')::numeric, 2);
exception when others then
  raise exception 'Kwota musi być liczbą.';
end;
$$;

-- Krótkie teksty od klienta: przycięte, puste = brak.
create or replace function voucher_text(p jsonb, p_key text, p_max int, p_label text) returns text
language plpgsql immutable set search_path = public as $$
declare
  t text := nullif(btrim(coalesce(p->>p_key, '')), '');
begin
  if length(t) > p_max then raise exception '%: najwyżej % znaków.', p_label, p_max; end if;
  return t;
end;
$$;

-- Wiadomość do wszystkich właścicieli (np. nowe zamówienie bonu).
create or replace function notify_owners(p_title text, p_body text, p_route text, p_dedupe text) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from profiles where role = 'admin' loop
    perform push_personal(r.id, 'info', p_title, p_body, p_route, p_dedupe || ':' || r.id);
  end loop;
end;
$$;

-- =========================================================
-- SKLEP (każdy, także bez logowania)
-- =========================================================
create or replace function app_voucher_shop() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'offers', coalesce((select jsonb_agg(voucher_offer_json(o) order by o.sort, o.created_at) from voucher_offers o
                        where o.location_id = current_location() and o.visible and o.archived_at is null), '[]'::jsonb),
    'settings', (select jsonb_build_object(
        'onlineOrders', (s->>'onlineOrders')::boolean, 'customAmount', (s->>'customAmount')::boolean,
        'minAmount', (s->>'minAmount')::int, 'maxAmount', (s->>'maxAmount')::int, 'validMonths', (s->>'validMonths')::int,
        'transfer', (s->>'transferAccount') is not null, 'terms', s->>'terms')
      from voucher_settings() s));
$$;

-- =========================================================
-- WŁAŚCICIEL: OFERTA I USTAWIENIA
-- =========================================================
create or replace function admin_voucher_offers() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return jsonb_build_object(
    'offers', coalesce((select jsonb_agg(voucher_offer_json(o) order by o.sort, o.created_at) from voucher_offers o
                        where o.location_id = current_location() and o.archived_at is null), '[]'::jsonb),
    'settings', voucher_settings());
end;
$$;

-- {id?, kind: amount|service, title, description, price, serviceId, variantId, people, validMonths (puste = domyślna), visible}
create or replace function admin_save_voucher_offer(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_kind text := coalesce(p->>'kind', '');
  v_title text := btrim(coalesce(p->>'title', ''));
  v_desc text := voucher_text(p, 'description', 400, 'Opis');
  v_price numeric := voucher_amount(p, 'price');
  v_service uuid := try_uuid(p->>'serviceId');
  v_variant uuid := try_uuid(p->>'variantId');
  v_people int := coalesce(voucher_int(p, 'people', 'Liczba osób'), 1);
  v_months int := voucher_int(p, 'validMonths', 'Ważność');
begin
  perform assert_owner();
  if v_kind not in ('amount', 'service') then raise exception 'Wybierz: bon na kwotę albo na usługę.'; end if;
  if length(v_title) < 1 then raise exception 'Wpisz nazwę bonu.'; end if;
  if length(v_title) > 60 then raise exception 'Nazwa może mieć najwyżej 60 znaków.'; end if;
  if v_price is null or v_price <= 0 then raise exception 'Podaj %.', case when v_kind = 'amount' then 'kwotę bonu' else 'cenę bonu' end; end if;
  if v_price > 10000 then raise exception 'Kwota jest za wysoka (najwyżej 10 000 zł).'; end if;
  if v_kind = 'amount' then v_service := null; v_variant := null; v_people := 1; end if;
  if v_service is not null and not exists (select 1 from services where id = v_service) then raise exception 'Nie ma takiej usługi.'; end if;
  if v_variant is not null and not exists (select 1 from service_variants where id = v_variant and service_id = v_service) then
    raise exception 'Wybrany czas nie pasuje do usługi.';
  end if;
  if v_people not between 1 and 10 then raise exception 'Liczba osób: od 1 do 10.'; end if;
  if v_months is not null and v_months not between 1 and 36 then raise exception 'Ważność: od 1 do 36 miesięcy.'; end if;
  if v_id is null then
    insert into voucher_offers (location_id, kind, title, description, price, service_id, variant_id, people, valid_months, visible, sort)
      values (current_location(), v_kind, v_title, v_desc, v_price, v_service, v_variant, v_people, v_months,
              coalesce((p->>'visible')::boolean, true),
              coalesce((select max(sort) + 1 from voucher_offers where location_id = current_location()), 0))
      returning id into v_id;
  else
    update voucher_offers set kind = v_kind, title = v_title, description = v_desc, price = v_price, service_id = v_service,
           variant_id = v_variant, people = v_people, valid_months = v_months, visible = coalesce((p->>'visible')::boolean, visible),
           updated_at = now()
      where id = v_id and location_id = current_location() and archived_at is null;
    if not found then raise exception 'Nie ma takiego bonu w ofercie.'; end if;
  end if;
  return v_id;
end;
$$;

create or replace function admin_set_voucher_offer_visible(p_id uuid, p_visible boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  if p_visible is null then raise exception 'Brak wartości.'; end if;
  update voucher_offers set visible = p_visible, updated_at = now() where id = p_id and location_id = current_location() and archived_at is null;
  if not found then raise exception 'Nie ma takiego bonu w ofercie.'; end if;
end;
$$;

create or replace function admin_move_voucher_offer(p_id uuid, p_dir int) returns void
language plpgsql security definer set search_path = public as $$
declare
  ids uuid[];
  i int;
  j int;
begin
  perform assert_owner();
  select array_agg(id order by sort, created_at) into ids
    from voucher_offers where location_id = current_location() and archived_at is null;
  i := array_position(ids, p_id);
  if i is null then raise exception 'Nie ma takiego bonu w ofercie.'; end if;
  j := i + sign(coalesce(p_dir, 0))::int;
  if j < 1 or j > array_length(ids, 1) or j = i then return; end if;
  ids[i] := ids[j];
  ids[j] := p_id;
  update voucher_offers o set sort = x.n - 1 from unnest(ids) with ordinality as x(id, n) where o.id = x.id;
end;
$$;

-- Usuwa z oferty. Gdy bon był już sprzedawany — zostaje w archiwum (historia sprzedaży się zgadza). Zwraca deleted | archived.
create or replace function admin_delete_voucher_offer(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  if not exists (select 1 from voucher_offers where id = p_id and location_id = current_location() and archived_at is null) then
    raise exception 'Nie ma takiego bonu w ofercie.';
  end if;
  if exists (select 1 from vouchers where offer_id = p_id) then
    update voucher_offers set archived_at = now(), visible = false, updated_at = now() where id = p_id;
    return 'archived';
  end if;
  delete from voucher_offers where id = p_id;
  return 'deleted';
end;
$$;

-- {validMonths, onlineOrders, customAmount, minAmount, maxAmount, transferName, transferAccount, terms} — zmienia tylko podane.
create or replace function admin_save_voucher_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb := coalesce((select settings->'vouchers' from locations where id = current_location()), '{}'::jsonb);
  k text;
  v_min int;
  v_max int;
  v_acc text;
  v_txt text;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe ustawienia.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('validMonths', 'onlineOrders', 'customAmount', 'minAmount', 'maxAmount', 'transferName', 'transferAccount', 'terms') then
      raise exception 'Nieznane ustawienie.';
    end if;
  end loop;
  if p ? 'validMonths' then
    if voucher_int(p, 'validMonths', 'Ważność') is null or voucher_int(p, 'validMonths', 'Ważność') not between 1 and 36 then
      raise exception 'Ważność bonu: od 1 do 36 miesięcy.';
    end if;
    v := v || jsonb_build_object('validMonths', voucher_int(p, 'validMonths', 'Ważność'));
  end if;
  foreach k in array array['onlineOrders', 'customAmount'] loop
    if p ? k then
      if jsonb_typeof(p->k) <> 'boolean' then raise exception 'Nieprawidłowe ustawienia.'; end if;
      v := v || jsonb_build_object(k, (p->>k)::boolean);
    end if;
  end loop;
  if p ? 'minAmount' or p ? 'maxAmount' then
    v_min := coalesce(voucher_int(p, 'minAmount', 'Najmniejsza kwota'), (voucher_settings()->>'minAmount')::int);
    v_max := coalesce(voucher_int(p, 'maxAmount', 'Największa kwota'), (voucher_settings()->>'maxAmount')::int);
    if v_min < 10 or v_max > 10000 or v_min > v_max then raise exception 'Kwoty: od 10 do 10 000 zł, najmniejsza nie większa od największej.'; end if;
    v := v || jsonb_build_object('minAmount', v_min, 'maxAmount', v_max);
  end if;
  if p ? 'transferName' then
    v_txt := voucher_text(p, 'transferName', 120, 'Odbiorca przelewu');
    v := v || jsonb_build_object('transferName', v_txt);
  end if;
  if p ? 'transferAccount' then
    v_acc := upper(regexp_replace(coalesce(p->>'transferAccount', ''), '[\s-]', '', 'g'));
    if v_acc = '' then
      v := v || '{"transferAccount": null}'::jsonb;
    else
      if v_acc ~ '^[0-9]{26}$' then v_acc := 'PL' || v_acc; end if;
      if v_acc !~ '^PL[0-9]{26}$' then raise exception 'Numer konta: 26 cyfr (polski rachunek bankowy).'; end if;
      -- suma kontrolna IBAN (mod 97) — wyłapuje literówki w numerze
      if (substr(v_acc, 5) || '2521' || substr(v_acc, 3, 2))::numeric % 97 <> 1 then
        raise exception 'W numerze konta jest błąd (nie zgadza się suma kontrolna) — sprawdź cyfry.';
      end if;
      v := v || jsonb_build_object('transferAccount',
        'PL' || substr(v_acc, 3, 2) || ' ' || regexp_replace(substr(v_acc, 5), '([0-9]{4})(?=[0-9])', '\1 ', 'g'));
    end if;
  end if;
  if p ? 'terms' then
    v_txt := voucher_text(p, 'terms', 2000, 'Regulamin');
    v := case when v_txt is null then v - 'terms' else v || jsonb_build_object('terms', v_txt) end;
  end if;
  if (v->>'transferAccount') is not null and nullif(v->>'transferName', '') is null then
    raise exception 'Wpisz też odbiorcę przelewu (nazwę firmy albo imię i nazwisko).';
  end if;
  update locations set settings = jsonb_set(settings, '{vouchers}', v) where id = current_location();
  return voucher_settings();
end;
$$;

-- =========================================================
-- WŁAŚCICIEL: SPRZEDAŻ, PŁATNOŚĆ, REALIZACJA
-- =========================================================
-- Sprzedaż w recepcji / przez telefon.
-- {offerId} albo {kind, title, value} (bon spoza oferty); recipientName, fromName, message, buyerName, buyerPhone, note,
-- paid (domyślnie tak), paidWith: cash|card|transfer|blik|other, validMonths (puste = z oferty / ustawień)
create or replace function admin_sell_voucher(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  o voucher_offers;
  v_kind text;
  v_title text;
  v_desc text;
  v_value numeric;
  v_service uuid;
  v_variant uuid;
  v_people int := 1;
  v_months int;
  v_paid boolean := coalesce((p->>'paid')::boolean, true);
  v_with text := nullif(p->>'paidWith', '');
  v vouchers;
begin
  perform assert_owner();
  if try_uuid(p->>'offerId') is not null then
    select * into o from voucher_offers where id = try_uuid(p->>'offerId') and location_id = current_location() and archived_at is null;
    if not found then raise exception 'Nie ma takiego bonu w ofercie.'; end if;
    v_kind := o.kind; v_title := o.title; v_desc := o.description; v_value := o.price;
    v_service := o.service_id; v_variant := o.variant_id; v_people := o.people; v_months := o.valid_months;
  else
    v_kind := coalesce(p->>'kind', 'amount');
    if v_kind not in ('amount', 'service') then raise exception 'Wybierz: bon na kwotę albo na usługę.'; end if;
    v_value := voucher_amount(p, 'value');
    if v_value is null or v_value <= 0 then raise exception 'Podaj %.', case when v_kind = 'amount' then 'kwotę bonu' else 'cenę bonu' end; end if;
    if v_value > 10000 then raise exception 'Kwota jest za wysoka (najwyżej 10 000 zł).'; end if;
    v_title := coalesce(voucher_text(p, 'title', 60, 'Nazwa'), case when v_kind = 'amount' then 'Bon ' || pl_money(v_value) end);
    if v_title is null then raise exception 'Wpisz, na co jest bon (np. „Masaż dla dwojga”).'; end if;
    v_desc := voucher_text(p, 'description', 400, 'Opis');
  end if;
  v_months := coalesce(voucher_int(p, 'validMonths', 'Ważność'), v_months, (voucher_settings()->>'validMonths')::int);
  if v_months not between 1 and 36 then raise exception 'Ważność: od 1 do 36 miesięcy.'; end if;
  if v_paid and (v_with is null or v_with not in ('cash', 'card', 'transfer', 'blik', 'other')) then
    raise exception 'Zaznacz, jak klient zapłacił.';
  end if;
  insert into vouchers (location_id, offer_id, kind, title, description, value, balance, people, service_id, variant_id, code,
                        status, source, paid_with, paid_at, valid_months, valid_until,
                        recipient_name, from_name, message, buyer_name, buyer_phone, note, created_by)
    values (current_location(), o.id, v_kind, v_title, v_desc, v_value, case when v_kind = 'amount' then v_value end, v_people,
            v_service, v_variant, voucher_code(),
            case when v_paid then 'active' else 'pending' end, 'admin', case when v_paid then v_with end,
            case when v_paid then push_clock() end, v_months, case when v_paid then voucher_valid_until(push_clock(), v_months) end,
            voucher_text(p, 'recipientName', 60, 'Dla kogo'), voucher_text(p, 'fromName', 60, 'Od kogo'),
            voucher_text(p, 'message', 200, 'Życzenia'), voucher_text(p, 'buyerName', 80, 'Kupujący'),
            voucher_text(p, 'buyerPhone', 30, 'Telefon'), voucher_text(p, 'note', 500, 'Notatka'), auth.uid())
    returning * into v;
  return voucher_json(v, true);
end;
$$;

create or replace function admin_mark_voucher_paid(p_id uuid, p_with text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v vouchers;
begin
  perform assert_owner();
  if p_with is null or p_with not in ('cash', 'card', 'transfer', 'blik', 'other') then raise exception 'Zaznacz, jak klient zapłacił.'; end if;
  update vouchers set status = 'active', paid_with = p_with, paid_at = push_clock(),
         valid_until = voucher_valid_until(push_clock(), valid_months), updated_at = now()
    where id = p_id and location_id = current_location() and status = 'pending'
    returning * into v;
  if not found then raise exception 'Ten bon nie czeka na płatność.'; end if;
  if v.buyer_id is not null then
    perform push_personal(v.buyer_id, 'info', 'Bon gotowy 🎁',
      'Dziękujemy! ' || v.title || ' jest opłacony i ważny do ' || to_char(v.valid_until, 'DD.MM.YYYY')
        || '. Kod i bon do wysłania znajdziesz w aplikacji: Konto → Moje bony.', '/bony', 'vpaid:' || v.id);
  end if;
  return voucher_json(v, true);
end;
$$;

-- Realizacja przy wizycie: bon na usługę — w całości; bon na kwotę — podana kwota (domyślnie całość, co zostało).
create or replace function admin_redeem_voucher(p_id uuid, p_amount numeric default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v vouchers;
  v_amt numeric;
  v_rid bigint;
  v_to uuid;
begin
  perform assert_owner();
  select * into v from vouchers where id = p_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiego bonu.'; end if;
  if v.status = 'pending' then raise exception 'Bon nie jest jeszcze opłacony.'; end if;
  if v.status = 'used' then raise exception 'Ten bon został już wykorzystany.'; end if;
  if v.status = 'cancelled' then raise exception 'Ten bon jest anulowany.'; end if;
  if v.valid_until < voucher_today() then
    raise exception 'Bon był ważny do % — jeśli chcesz go uznać, najpierw przedłuż ważność.', to_char(v.valid_until, 'DD.MM.YYYY');
  end if;
  if length(coalesce(p_note, '')) > 200 then raise exception 'Notatka: najwyżej 200 znaków.'; end if;
  if v.kind = 'service' then
    if p_amount is not null then raise exception 'Bon na usługę wykorzystuje się w całości.'; end if;
    insert into voucher_redemptions (voucher_id, amount, note, created_by) values (v.id, null, nullif(btrim(p_note), ''), auth.uid())
      returning id into v_rid;
    update vouchers set status = 'used', updated_at = now() where id = v.id returning * into v;
  else
    v_amt := round(coalesce(p_amount, v.balance), 2);
    if v_amt <= 0 then raise exception 'Podaj kwotę większą od zera.'; end if;
    if v_amt > v.balance then raise exception 'Na bonie zostało tylko %.', pl_money(v.balance); end if;
    insert into voucher_redemptions (voucher_id, amount, note, created_by) values (v.id, v_amt, nullif(btrim(p_note), ''), auth.uid())
      returning id into v_rid;
    update vouchers set balance = balance - v_amt, status = case when balance - v_amt = 0 then 'used' else status end, updated_at = now()
      where id = v.id returning * into v;
  end if;
  v_to := coalesce(v.holder_id, v.buyer_id);
  if v_to is not null then
    if v.kind = 'amount' and v.status = 'active' then
      perform push_personal(v_to, 'info', 'Wykorzystano ' || pl_money(v_amt) || ' z bonu',
        'Na bonie zostało ' || pl_money(v.balance) || ' — ważny do ' || to_char(v.valid_until, 'DD.MM.YYYY') || '. Do zobaczenia w Zapiecku!',
        '/bony', 'vred:' || v_rid);
    else
      perform push_personal(v_to, 'info', 'Bon wykorzystany 🙂',
        v.title || ' — dziękujemy za wizytę w Zapiecku! Wracaj, kiedy tylko zechcesz odpocząć.', '/bony', 'vred:' || v_rid);
    end if;
  end if;
  return voucher_json(v, true);
end;
$$;

-- Cofnięcie pomyłki przy realizacji.
create or replace function admin_undo_voucher_redemption(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r voucher_redemptions;
  v vouchers;
begin
  perform assert_owner();
  select * into r from voucher_redemptions where id = p_id for update;
  if not found or r.undone_at is not null then raise exception 'Nie ma czego cofać.'; end if;
  select * into v from vouchers where id = r.voucher_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiego bonu.'; end if;
  if v.status = 'cancelled' then raise exception 'Ten bon jest anulowany.'; end if;
  update voucher_redemptions set undone_at = now() where id = r.id;
  update vouchers set balance = case when kind = 'amount' then balance + r.amount else balance end, status = 'active', updated_at = now()
    where id = v.id returning * into v;
  return voucher_json(v, true);
end;
$$;

create or replace function admin_extend_voucher(p_id uuid, p_valid_until date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v vouchers;
begin
  perform assert_owner();
  if p_valid_until is null then raise exception 'Wybierz nową datę ważności.'; end if;
  if p_valid_until < voucher_today() then raise exception 'Ta data już minęła.'; end if;
  if p_valid_until > voucher_today() + interval '3 years' then raise exception 'Najwyżej 3 lata naprzód.'; end if;
  update vouchers set valid_until = p_valid_until, updated_at = now()
    where id = p_id and location_id = current_location() and status = 'active'
    returning * into v;
  if not found then raise exception 'Ważność można zmienić tylko opłaconemu, niewykorzystanemu bonowi.'; end if;
  return voucher_json(v, true);
end;
$$;

create or replace function admin_cancel_voucher(p_id uuid, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v vouchers;
  v_was text;
begin
  perform assert_owner();
  if length(coalesce(p_reason, '')) > 200 then raise exception 'Powód: najwyżej 200 znaków.'; end if;
  select status into v_was from vouchers where id = p_id and location_id = current_location() for update;
  update vouchers set status = 'cancelled', cancelled_at = now(), cancel_reason = nullif(btrim(p_reason), ''), updated_at = now()
    where id = p_id and location_id = current_location() and status in ('pending', 'active')
    returning * into v;
  if not found then raise exception 'Tego bonu nie da się anulować (jest wykorzystany albo już anulowany).'; end if;
  if v_was = 'pending' and v.buyer_id is not null then
    perform push_personal(v.buyer_id, 'info', 'Zamówienie bonu anulowane',
      'Zamówienie „' || v.title || '” (nr ' || v.number || ') zostało anulowane. Masz pytania? Zadzwoń albo napisz do nas.',
      '/bony', 'vcan:' || v.id);
  end if;
  return voucher_json(v, true);
end;
$$;

-- Poprawki: {recipientName, fromName, message, buyerName, buyerPhone, note} — zmienia tylko podane.
create or replace function admin_update_voucher(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v vouchers;
  k text;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('recipientName', 'fromName', 'message', 'buyerName', 'buyerPhone', 'note') then raise exception 'Tego pola nie można zmienić.'; end if;
  end loop;
  update vouchers set
      recipient_name = case when p ? 'recipientName' then voucher_text(p, 'recipientName', 60, 'Dla kogo') else recipient_name end,
      from_name = case when p ? 'fromName' then voucher_text(p, 'fromName', 60, 'Od kogo') else from_name end,
      message = case when p ? 'message' then voucher_text(p, 'message', 200, 'Życzenia') else message end,
      buyer_name = case when p ? 'buyerName' then voucher_text(p, 'buyerName', 80, 'Kupujący') else buyer_name end,
      buyer_phone = case when p ? 'buyerPhone' then voucher_text(p, 'buyerPhone', 30, 'Telefon') else buyer_phone end,
      note = case when p ? 'note' then voucher_text(p, 'note', 500, 'Notatka') else note end,
      updated_at = now()
    where id = p_id and location_id = current_location()
    returning * into v;
  if not found then raise exception 'Nie ma takiego bonu.'; end if;
  return voucher_json(v, true);
end;
$$;

-- =========================================================
-- WŁAŚCICIEL: LISTA, SZUKANIE, PODSUMOWANIE
-- =========================================================
-- p_filter: all | pending | active | expired | used | cancelled; p_search: kod (min. 4 znaki), numer, imię, telefon, e-mail
create or replace function admin_vouchers(p_filter text default 'all', p_search text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_key text := regexp_replace(upper(coalesce(p_search, '')), '[^A-Z0-9]', '', 'g');
  v_digits text := nullif(regexp_replace(coalesce(p_search, ''), '[^0-9]', '', 'g'), '');
begin
  perform assert_owner();
  if coalesce(p_filter, 'all') not in ('all', 'pending', 'active', 'expired', 'used', 'cancelled') then raise exception 'Nieznany filtr.'; end if;
  return coalesce((
    select jsonb_agg(voucher_json(v, true) order by v.created_at desc)
    from vouchers v
    where v.id in (
      select x.id from vouchers x
      where x.location_id = current_location()
        and (coalesce(p_filter, 'all') = 'all' or voucher_state(x.status, x.valid_until) = p_filter)
        and (v_q is null
             or (length(v_key) >= 4 and x.code_key like '%' || v_key || '%')
             or x.number::text = v_q
             or x.recipient_name ilike '%' || v_q || '%' or x.buyer_name ilike '%' || v_q || '%' or x.from_name ilike '%' || v_q || '%'
             or (length(v_digits) >= 3 and regexp_replace(coalesce(x.buyer_phone, ''), '[^0-9]', '', 'g') like '%' || v_digits || '%')
             or exists (select 1 from profiles pr where pr.id in (x.buyer_id, x.holder_id)
                        and (pr.full_name ilike '%' || v_q || '%' or pr.email ilike '%' || v_q || '%'
                             or (length(v_digits) >= 3 and regexp_replace(coalesce(pr.phone, ''), '[^0-9]', '', 'g') like '%' || v_digits || '%'))))
      order by x.created_at desc
      limit 200)), '[]'::jsonb);
end;
$$;

create or replace function admin_voucher(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v vouchers;
begin
  perform assert_owner();
  select * into v from vouchers where id = p_id and location_id = current_location();
  if not found then raise exception 'Nie ma takiego bonu.'; end if;
  return voucher_json(v, true);
end;
$$;

-- Recepcja: wpisany kod → bon (albo null, gdy nie ma takiego).
create or replace function admin_find_voucher(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v vouchers;
begin
  perform assert_owner();
  select * into v from vouchers where id = voucher_find(p_code);
  if not found then return null; end if;
  return voucher_json(v, true);
end;
$$;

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
      'soldMonth', count(*) filter (where v.paid_at >= v_month and v.status <> 'cancelled'),
      'soldMonthValue', coalesce(sum(v.value) filter (where v.paid_at >= v_month and v.status <> 'cancelled'), 0),
      'redeemedMonthValue', coalesce((
        select sum(coalesce(r.amount, x.value)) from voucher_redemptions r join vouchers x on x.id = r.voucher_id
        where x.location_id = current_location() and r.undone_at is null and r.created_at >= v_month), 0))
    from vouchers v where v.location_id = current_location());
end;
$$;

-- =========================================================
-- KLIENT
-- =========================================================
-- {offerId} albo {amount} (dowolna kwota), recipientName, fromName, message, payChoice: onsite | transfer
create or replace function order_voucher(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  s jsonb := voucher_settings();
  o voucher_offers;
  v_choice text := coalesce(nullif(p->>'payChoice', ''), 'onsite');
  v_amount numeric;
  v_months int;
  v vouchers;
  v_who text;
begin
  if v_uid is null then raise exception 'Zaloguj się, żeby zamówić bon.'; end if;
  if not (s->>'onlineOrders')::boolean then raise exception 'Bony kupisz teraz na miejscu w Zapiecku albo telefonicznie.'; end if;
  if v_choice not in ('onsite', 'transfer') then raise exception 'Wybierz sposób płatności.'; end if;
  if v_choice = 'transfer' and (s->>'transferAccount') is null then raise exception 'Płatność przelewem jest chwilowo niedostępna — zapłać na miejscu.'; end if;
  if (select count(*) from vouchers where buyer_id = v_uid and status = 'pending') >= 5 then
    raise exception 'Masz już 5 zamówień czekających na płatność. Opłać je albo anuluj, zanim zamówisz kolejne.';
  end if;
  if (select count(*) from vouchers where buyer_id = v_uid and source = 'app' and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Za dużo zamówień jednego dnia — zadzwoń do nas, pomożemy.';
  end if;
  if try_uuid(p->>'offerId') is not null then
    select * into o from voucher_offers
      where id = try_uuid(p->>'offerId') and location_id = current_location() and visible and archived_at is null;
    if not found then raise exception 'Tego bonu nie ma już w ofercie.'; end if;
    v_months := coalesce(o.valid_months, (s->>'validMonths')::int);
    insert into vouchers (location_id, offer_id, kind, title, description, value, balance, people, service_id, variant_id, code,
                          status, source, pay_choice, valid_months, recipient_name, from_name, message, buyer_id, created_by)
      values (current_location(), o.id, o.kind, o.title, o.description, o.price, case when o.kind = 'amount' then o.price end, o.people,
              o.service_id, o.variant_id, voucher_code(), 'pending', 'app', v_choice, v_months,
              voucher_text(p, 'recipientName', 60, 'Dla kogo'), voucher_text(p, 'fromName', 60, 'Od kogo'),
              voucher_text(p, 'message', 200, 'Życzenia'), v_uid, v_uid)
      returning * into v;
  else
    if not (s->>'customAmount')::boolean then raise exception 'Wybierz bon z listy.'; end if;
    v_amount := voucher_amount(p, 'amount');
    if v_amount is null then raise exception 'Wpisz kwotę bonu.'; end if;
    if v_amount <> trunc(v_amount) then raise exception 'Kwota bonu w pełnych złotych.'; end if;
    if v_amount < (s->>'minAmount')::numeric or v_amount > (s->>'maxAmount')::numeric then
      raise exception 'Kwota bonu: od % do % zł.', s->>'minAmount', s->>'maxAmount';
    end if;
    insert into vouchers (location_id, kind, title, value, balance, code, status, source, pay_choice, valid_months,
                          recipient_name, from_name, message, buyer_id, created_by)
      values (current_location(), 'amount', 'Bon ' || pl_money(v_amount), v_amount, v_amount, voucher_code(), 'pending', 'app', v_choice,
              (s->>'validMonths')::int, voucher_text(p, 'recipientName', 60, 'Dla kogo'), voucher_text(p, 'fromName', 60, 'Od kogo'),
              voucher_text(p, 'message', 200, 'Życzenia'), v_uid, v_uid)
      returning * into v;
  end if;
  select coalesce(nullif(full_name, ''), email, 'Klient') into v_who from profiles where id = v_uid;
  perform notify_owners('Nowe zamówienie bonu 🎁',
    v.title || ' · ' || coalesce(v_who, 'Klient') || ' · ' || case v_choice when 'transfer' then 'przelew' else 'płatność na miejscu' end
      || ' (nr ' || v.number || ')', '/admin/bony', 'vord:' || v.id);
  return voucher_json(v, false) || case when v_choice = 'transfer' then jsonb_build_object('transfer', jsonb_build_object(
      'name', s->>'transferName', 'account', s->>'transferAccount', 'title', 'Bon nr ' || v.number, 'amount', v.value)) else '{}'::jsonb end;
end;
$$;

create or replace function cancel_my_voucher_order(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  update vouchers set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Anulowane przez klienta', updated_at = now()
    where id = p_id and buyer_id = auth.uid() and status = 'pending';
  if not found then raise exception 'Tego zamówienia nie można już anulować.'; end if;
end;
$$;

-- Moje bony: kupione i otrzymane (dodane kodem). Najpierw aktywne i czekające na płatność.
create or replace function app_my_vouchers() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(voucher_json(v, false)
      || case when v.status = 'pending' and v.pay_choice = 'transfer' and v.buyer_id = auth.uid() then
           (select jsonb_build_object('transfer', jsonb_build_object('name', s->>'transferName', 'account', s->>'transferAccount',
                    'title', 'Bon nr ' || v.number, 'amount', v.value)) from voucher_settings() s)
         else '{}'::jsonb end
      order by (voucher_state(v.status, v.valid_until) in ('pending', 'active')) desc, v.created_at desc), '[]'::jsonb)
  from vouchers v
  where auth.uid() is not null and (v.buyer_id = auth.uid() or v.holder_id = auth.uid())
    and not (v.status = 'cancelled' and v.cancelled_at < now() - interval '30 days');
$$;

-- Dodanie otrzymanego bonu do konta: wtedy widać go w aplikacji (ile zostało, do kiedy) i przychodzą przypomnienia.
-- Zwraca {ok: true, voucher} albo {ok: false, error} (nieudana próba musi się zapisać, więc bez wyjątku).
create or replace function claim_voucher(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v vouchers;
begin
  if v_uid is null then raise exception 'Zaloguj się, żeby dodać bon do konta.'; end if;
  if (select count(*) from voucher_claim_attempts where user_id = v_uid and created_at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'Za dużo prób. Spróbuj ponownie za godzinę.');
  end if;
  v_id := voucher_find(p_code);
  if v_id is not null then
    select * into v from vouchers where id = v_id for update;
  end if;
  if v_id is null or v.status = 'pending' then
    insert into voucher_claim_attempts (user_id) values (v_uid);
    return jsonb_build_object('ok', false, 'error', 'Nie znaleźliśmy bonu o tym kodzie. Sprawdź, czy kod jest przepisany dokładnie, np. ZAP-K7M2-9QX4.');
  end if;
  if v.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'error', 'Ten bon jest anulowany. Masz pytania? Zadzwoń do nas.');
  end if;
  if v.holder_id is not null and v.holder_id <> v_uid then
    return jsonb_build_object('ok', false, 'error', 'Ten bon jest już przypisany do innego konta.');
  end if;
  update vouchers set holder_id = v_uid, updated_at = now() where id = v.id returning * into v;
  return jsonb_build_object('ok', true, 'voucher', voucher_json(v, false));
end;
$$;

-- =========================================================
-- PRZYPOMNIENIA: bon wkrótce wygasa (30 i 7 dni przed końcem ważności)
-- =========================================================
create or replace function voucher_run_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_today date := voucher_today();
  r record;
  n int := 0;
  v_left text;
begin
  if not push_automation_on('voucher_expiry') then return 0; end if;
  for r in
    select v.id, v.title, v.kind, v.balance, v.valid_until, coalesce(v.holder_id, v.buyer_id) as to_user, v.valid_until - v_today as days
    from vouchers v
    where v.location_id = current_location() and v.status = 'active' and coalesce(v.holder_id, v.buyer_id) is not null
      and v.valid_until >= v_today and v.valid_until - v_today <= 30
  loop
    v_left := case when r.kind = 'amount' then ' (zostało ' || pl_money(r.balance) || ')' else '' end;
    if r.days <= 7 then
      if not exists (select 1 from push_messages where dedupe_key = 'vx7:' || r.id) then
        perform push_personal(r.to_user, 'reminder',
          case when r.days = 0 then 'Ostatni dzień ważności bonu ⏳'
               else 'Bon wygasa za ' || r.days || ' ' || pl_plural(r.days, 'dzień', 'dni', 'dni') || ' ⏳' end,
          r.title || v_left || ' jest ważny do ' || to_char(r.valid_until, 'DD.MM.YYYY')
            || '. Szkoda, żeby przepadł — zarezerwuj termin w aplikacji 🙂', '/bony', 'vx7:' || r.id);
        n := n + 1;
      end if;
    elsif not exists (select 1 from push_messages where dedupe_key = 'vx30:' || r.id)
          and exists (select 1 from vouchers x where x.id = r.id and x.paid_at < push_clock() - interval '14 days') then
      perform push_personal(r.to_user, 'reminder', 'Twój bon czeka 🎁',
        r.title || v_left || ' jest ważny do ' || to_char(r.valid_until, 'DD.MM.YYYY')
          || '. Umów masaż albo wieczór w saunie — należy Ci się odpoczynek.', '/bony', 'vx30:' || r.id);
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

-- push_tick (z 0012) + przypomnienia o bonach.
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
  v_auto := push_run_automations() || jsonb_build_object('vouchers', voucher_run_reminders());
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

-- Automaty z 0012 + „bon wkrótce wygasa”.
create or replace function admin_push_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return jsonb_build_object(
    'devices', (select count(*) from push_tokens where disabled_at is null),
    'people', (select count(distinct user_id) from push_tokens where disabled_at is null),
    'accounts', (select count(*) from profiles),
    'topics', jsonb_build_object(
      'events', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.events, true)),
      'promotions', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.promotions, true)),
      'articles', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.articles, true)),
      'recaps', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.recaps, true)),
      'last_minute', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.last_minute, true)),
      'nudges', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.nudges, true))),
    'automations', (select jsonb_object_agg(k, jsonb_build_object(
        'enabled', coalesce(a.enabled, true),
        'params', coalesce(a.params, '{}'::jsonb)))
      from unnest(array['reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge', 'voucher_expiry']) k
      left join push_automations a on a.location_id = current_location() and a.key = k));
end;
$$;

create or replace function admin_set_push_automation(p_key text, p_enabled boolean, p_params jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  k text;
begin
  perform assert_owner();
  if p_key not in ('reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge', 'voucher_expiry') then raise exception 'Nieznany automat.'; end if;
  if p_enabled is null then raise exception 'Brak wartości.'; end if;
  if p_params is not null then
    if jsonb_typeof(p_params) <> 'object' then raise exception 'Nieprawidłowe ustawienia.'; end if;
    for k in select jsonb_object_keys(p_params) loop
      if jsonb_typeof(p_params->k) <> 'number' then raise exception 'Nieprawidłowe ustawienia.'; end if;
    end loop;
    if (p_params ? 'hour' and (p_params->>'hour')::int not between 9 and 19)
       or (p_params ? 'minFree' and (p_params->>'minFree')::int not between 1 and 100)
       or (p_params ? 'weekday' and (p_params->>'weekday')::int not between 1 and 7)
       or (p_params ? 'afterDays' and (p_params->>'afterDays')::int not between 7 and 365) then
      raise exception 'Ustawienie poza zakresem.';
    end if;
  end if;
  insert into push_automations (location_id, key, enabled, params)
    values (current_location(), p_key, p_enabled, coalesce(p_params, '{}'::jsonb))
  on conflict (location_id, key) do update set enabled = excluded.enabled,
    params = case when p_params is null then push_automations.params else push_automations.params || p_params end;
end;
$$;

-- Przycisk we wpisie i w powiadomieniu może prowadzić też do bonów.
create or replace function post_cta_label(p_target text) returns text
language sql immutable set search_path = public as $$
  select case p_target when '/masaz' then 'Zarezerwuj masaż' when '/sauna' then 'Zarezerwuj saunę'
    when '/wydarzenia' then 'Zobacz wydarzenia' when '/zapytanie' then 'Zapytaj o termin' when '/wiedza' then 'Czytaj'
    when '/bony' then 'Kup bon' end;
$$;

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
  if v_route is not null and v_route not in ('/', '/masaz', '/sauna', '/wydarzenia', '/wiedza', '/zapytanie', '/artykul', '/konto', '/bony') then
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
-- USUNIĘCIE KONTA (z 0006) + bony
-- =========================================================
-- Kupione bony zostają ważne (to bony na okaziciela — obdarowany nadal z nich skorzysta), ale bez powiązania z kontem;
-- niezapłacone zamówienia są anulowane.
create or replace function delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Zaloguj się'; end if;
  if exists (select 1 from profiles where id = v_uid and role = 'admin')
     and not exists (select 1 from profiles where role = 'admin' and id <> v_uid) then
    raise exception 'Jesteś jedynym właścicielem — tego konta nie można usunąć z aplikacji.';
  end if;

  -- przyszłe wizyty: odwołaj i zwolnij terminy
  with future as (
    select b.id from bookings b
    where b.client_id = v_uid and b.status in ('pending', 'confirmed')
      and (exists (select 1 from resource_reservations rr where rr.booking_id = b.id and upper(rr.during) > now())
        or exists (select 1 from booking_items bi join sessions s on s.id = bi.session_id
                   where bi.booking_id = b.id and s.starts_at > now()))
  ), cancelled as (
    update bookings set status = 'cancelled', cancelled_at = now() where id in (select id from future) returning id
  )
  update resource_reservations set active = false where booking_id in (select id from cancelled);

  -- historia zostaje, ale bez powiązania z osobą
  update bookings set client_id = null, booked_for_name = null, notes = null where client_id = v_uid;
  update vouchers set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Konto usunięte', updated_at = now()
    where buyer_id = v_uid and status = 'pending';
  update vouchers set buyer_id = null where buyer_id = v_uid;
  update vouchers set holder_id = null where holder_id = v_uid;
  update vouchers set created_by = null where created_by = v_uid;
  update voucher_redemptions set created_by = null where created_by = v_uid;
  update tasks set owner_id = null where owner_id = v_uid;
  update profiles set referred_by = null where referred_by = v_uid;
  update providers set profile_id = null where profile_id = v_uid;

  delete from auth.users where id = v_uid;
end;
$$;

-- =========================================================
-- UPRAWNIENIA
-- =========================================================
do $$
declare f text;
begin
  foreach f in array array[
    'voucher_settings()', 'voucher_today()', 'voucher_valid_until(timestamptz, int)', 'voucher_state(text, date)', 'pl_money(numeric)',
    'voucher_code()', 'voucher_find(text)', 'voucher_json(vouchers, boolean)', 'voucher_offer_json(voucher_offers)',
    'voucher_int(jsonb, text, text)', 'voucher_amount(jsonb, text)', 'voucher_text(jsonb, text, int, text)',
    'notify_owners(text, text, text, text)', 'voucher_run_reminders()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  -- sklep: każdy, także bez logowania
  execute 'revoke execute on function app_voucher_shop() from public';
  execute 'grant execute on function app_voucher_shop() to anon, authenticated';
  foreach f in array array[
    'order_voucher(jsonb)', 'cancel_my_voucher_order(uuid)', 'app_my_vouchers()', 'claim_voucher(text)',
    'admin_voucher_offers()', 'admin_save_voucher_offer(jsonb)', 'admin_set_voucher_offer_visible(uuid, boolean)',
    'admin_move_voucher_offer(uuid, int)', 'admin_delete_voucher_offer(uuid)', 'admin_save_voucher_settings(jsonb)',
    'admin_sell_voucher(jsonb)', 'admin_mark_voucher_paid(uuid, text)', 'admin_redeem_voucher(uuid, numeric, text)',
    'admin_undo_voucher_redemption(bigint)', 'admin_extend_voucher(uuid, date)', 'admin_cancel_voucher(uuid, text)',
    'admin_update_voucher(uuid, jsonb)', 'admin_vouchers(text, text)', 'admin_voucher(uuid)', 'admin_find_voucher(text)',
    'admin_voucher_overview()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
-- push_tick, admin_push_overview, admin_set_push_automation, post_cta_label, admin_send_push, delete_my_account:
-- create or replace zachowuje dotychczasowe uprawnienia.
