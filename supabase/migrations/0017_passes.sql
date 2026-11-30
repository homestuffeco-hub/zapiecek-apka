-- 0017: karnety — wejścia opłacone z góry (np. 5 wieczorów w saunie, 5 masaży 60 min, 3 ceremonie).
-- Właściciel: rodzaje karnetów w ofercie, sprzedaż w recepcji (na konto klienta z aplikacji albo na imię i telefon),
-- zamówienia z aplikacji (płatność na miejscu albo przelewem), potwierdzenie płatności, „odbij wejście” w recepcji,
-- cofnięcie pomyłki, przedłużenie, anulowanie, poprawki, lista z szukaniem, podsumowanie.
-- Klient: zakup karnetu, „Moje karnety”, płatność karnetem przy rezerwacji (sauna, wydarzenie, masaż) — atomowo z rezerwacją.
-- Każde odwołanie rezerwacji (klient, właściciel, odwołane wydarzenie, usunięte konto) oddaje wejścia — pilnuje tego wyzwalacz.
-- Przypomnienia: karnet z wejściami traci ważność za 14 i 3 dni.

-- =========================================================
-- TABELE
-- =========================================================
create table pass_offers (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 60),
  description text check (description is null or length(description) <= 400),
  service_id uuid not null references services(id),
  variant_id uuid references service_variants(id) on delete set null, -- masaż: konkretny czas; puste = każdy czas tej usługi
  entries int not null check (entries between 2 and 50),
  price numeric(10,2) not null check (price > 0 and price <= 20000),
  valid_months int not null default 3 check (valid_months between 1 and 24),
  visible boolean not null default true,
  sort int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index pass_offers_loc on pass_offers (location_id, sort);

-- Tabela passes z 0001 jest pusta — rozbudowa do pełnego karnetu. Karnet jest imienny: konto w aplikacji albo imię i telefon.
alter table passes drop constraint passes_client_id_fkey;
alter table passes alter column client_id drop not null;
alter table passes add constraint passes_client_id_fkey foreign key (client_id) references profiles(id) on delete set null;
alter table passes rename column name to title;
alter table passes drop column entries_used; -- liczymy z pass_uses
alter table passes alter column entries_total set not null;
alter table passes
  add column number bigint generated always as identity (start with 501),
  add column location_id uuid not null references locations(id) on delete cascade,
  add column offer_id uuid references pass_offers(id) on delete set null,
  add column description text check (description is null or length(description) <= 400),
  add column service_id uuid not null references services(id),
  add column variant_id uuid references service_variants(id) on delete set null,
  add column price numeric(10,2) not null check (price > 0 and price <= 20000),
  add column status text not null default 'pending' check (status in ('pending', 'active', 'used', 'cancelled')),
  add column source text not null default 'admin' check (source in ('app', 'admin')),
  add column pay_choice text check (pay_choice in ('onsite', 'transfer')),
  add column paid_with text check (paid_with in ('cash', 'card', 'transfer', 'blik', 'other')),
  add column paid_at timestamptz,
  add column valid_months int not null default 3 check (valid_months between 1 and 24),
  add column holder_name text check (holder_name is null or length(holder_name) <= 80),
  add column holder_phone text check (holder_phone is null or length(holder_phone) <= 30),
  add column note text check (note is null or length(note) <= 500),
  add column created_by uuid references profiles(id) on delete set null,
  add column cancelled_at timestamptz,
  add column cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 200),
  add column updated_at timestamptz not null default now(),
  add constraint passes_entries check (entries_total between 1 and 50),
  add constraint passes_title check (length(btrim(title)) between 1 and 60),
  add constraint passes_paid check (status in ('pending', 'cancelled') or (paid_at is not null and valid_until is not null));
create index passes_client on passes (client_id) where client_id is not null;
create index passes_loc on passes (location_id, created_at desc);

-- Wykorzystane wejścia: przy rezerwacji (booking_id) albo w recepcji (bez rezerwacji). Cofnięcie = undone_at.
create table pass_uses (
  id bigserial primary key,
  pass_id uuid not null references passes(id) on delete cascade,
  booking_id uuid references bookings(id) on delete set null,
  entries int not null check (entries between 1 and 20),
  note text check (note is null or length(note) <= 200),
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index pass_uses_pass on pass_uses (pass_id);
create unique index pass_uses_one_per_booking on pass_uses (booking_id) where booking_id is not null and undone_at is null;

-- Nowy automat powiadomień: „karnet wkrótce wygasa”.
alter table push_automations drop constraint push_automations_key_check;
alter table push_automations add constraint push_automations_key_check
  check (key in ('reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge', 'voucher_expiry', 'pass_expiry'));

alter table pass_offers enable row level security;
alter table pass_uses enable row level security;
create policy admin_all on pass_offers for all using (is_admin()) with check (is_admin());
create policy public_read on pass_offers for select using (visible and archived_at is null);
create policy admin_all on pass_uses for all using (is_admin()) with check (is_admin());
create policy own_pass_uses on pass_uses for select using (
  exists (select 1 from passes p where p.id = pass_id and p.client_id = auth.uid()));
-- passes: admin_all i own_passes (client_id = auth.uid()) z 0001 zostają.

-- =========================================================
-- POMOCNICZE (wewnętrzne)
-- =========================================================
create or replace function pass_left(p_pass uuid) returns int
language sql stable security definer set search_path = public as $$
  select p.entries_total - coalesce((select sum(u.entries) from pass_uses u where u.pass_id = p.id and u.undone_at is null), 0)::int
  from passes p where p.id = p_pass;
$$;

-- Na co jest karnet: sauna | event | massage.
create or replace function pass_service_kind(p_service uuid) returns text
language sql stable security definer set search_path = public as $$
  select case s.category when 'sauna' then 'sauna' when 'wydarzenie' then 'event' else 'massage' end from services s where s.id = p_service;
$$;

-- Cena jednego wejścia bez karnetu (do pokazania, ile klient oszczędza).
create or replace function pass_single_price(p_service uuid, p_variant uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select v.price from service_variants v where v.id = p_variant), (select s.price from services s where s.id = p_service));
$$;

create or replace function pass_json(p passes, p_owner boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', p.id, 'number', p.number, 'title', p.title, 'description', p.description,
    'serviceId', p.service_id, 'variantId', p.variant_id, 'kind', pass_service_kind(p.service_id),
    'service', (select s.name from services s where s.id = p.service_id),
    'minutes', (select v.duration_minutes from service_variants v where v.id = p.variant_id),
    'entries', p.entries_total, 'left', pass_left(p.id), 'price', p.price,
    'status', p.status, 'state', case when p.status = 'active' and p.valid_until < voucher_today() then 'expired' else p.status end,
    'validUntil', p.valid_until, 'validMonths', p.valid_months,
    'payChoice', p.pay_choice, 'paidWith', case when p_owner then p.paid_with end, 'paidAt', p.paid_at,
    'createdAt', p.created_at, 'cancelReason', p.cancel_reason, 'source', p.source,
    'holderName', case when p_owner then coalesce(p.holder_name, (select coalesce(pr.full_name, pr.email) from profiles pr where pr.id = p.client_id)) end,
    'holderPhone', case when p_owner then coalesce(p.holder_phone, (select pr.phone from profiles pr where pr.id = p.client_id)) end,
    'holderEmail', case when p_owner then (select pr.email from profiles pr where pr.id = p.client_id) end,
    'account', case when p_owner then p.client_id is not null end,
    'note', case when p_owner then p.note end,
    'uses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', u.id, 'entries', u.entries, 'at', u.created_at, 'undone', u.undone_at is not null, 'bookingId', u.booking_id,
        'note', case when p_owner then u.note end,
        'visit', (select coalesce(se.starts_at, (select min(lower(r.during)) from resource_reservations r
                                                 where r.booking_id = u.booking_id and r.provider_id is not null))
                  from booking_items bi left join sessions se on se.id = bi.session_id
                  where bi.booking_id = u.booking_id and bi.service_id is not null order by bi.id limit 1)
      ) order by u.created_at, u.id)
      from pass_uses u where u.pass_id = p.id and (p_owner or u.undone_at is null)), '[]'::jsonb)
  ));
$$;

create or replace function pass_offer_json(o pass_offers) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'title', o.title, 'description', coalesce(o.description, ''), 'serviceId', o.service_id, 'variantId', o.variant_id,
    'kind', pass_service_kind(o.service_id), 'service', (select s.name from services s where s.id = o.service_id),
    'minutes', (select v.duration_minutes from service_variants v where v.id = o.variant_id),
    'entries', o.entries, 'price', o.price, 'single', pass_single_price(o.service_id, o.variant_id),
    'validMonths', o.valid_months, 'visible', o.visible, 'archived', o.archived_at is not null, 'sort', o.sort);
$$;

-- Wejście z karnetu za rezerwację: blokada wiersza (równoległe rezerwacje nie zejdą poniżej zera), właściciel karnetu,
-- usługa, ważność w dniu wizyty, liczba wejść. Wywoływane w tej samej transakcji co rezerwacja.
create or replace function pass_consume(p_pass uuid, p_booking uuid, p_client uuid, p_service uuid, p_variant uuid, p_entries int, p_day date)
returns void
language plpgsql security definer set search_path = public as $$
declare
  p passes;
  v_left int;
begin
  select * into p from passes where id = p_pass for update;
  if not found or p.client_id is distinct from p_client then raise exception 'Nie masz takiego karnetu.'; end if;
  if p.status = 'pending' then raise exception 'Karnet nie jest jeszcze opłacony — zapłać w Zapiecku albo przelewem.'; end if;
  if p.status = 'used' then raise exception 'Na karnecie nie ma już wejść.'; end if;
  if p.status = 'cancelled' then raise exception 'Ten karnet jest anulowany.'; end if;
  if p.service_id <> p_service or (p.variant_id is not null and p.variant_id is distinct from p_variant) then
    raise exception 'Ten karnet nie obejmuje tej usługi (jest na: %).', p.title;
  end if;
  if p.valid_until < p_day then
    raise exception 'Karnet jest ważny do % — wybierz wcześniejszy termin albo zapłać na miejscu.', to_char(p.valid_until, 'DD.MM.YYYY');
  end if;
  v_left := pass_left(p.id);
  if v_left < p_entries then
    raise exception 'Na karnecie % % — za mało dla % %.', pl_plural(v_left, 'zostało', 'zostały', 'zostało'),
      v_left || ' ' || pl_plural(v_left, 'wejście', 'wejścia', 'wejść'), p_entries, pl_plural(p_entries, 'osoby', 'osób', 'osób');
  end if;
  insert into pass_uses (pass_id, booking_id, entries, created_by) values (p.id, p_booking, p_entries, p_client);
  if v_left = p_entries then update passes set status = 'used', updated_at = now() where id = p.id; end if;
end;
$$;

-- Każde odwołanie rezerwacji oddaje wejścia z karnetu (klient, właściciel, odwołane wydarzenie, usunięcie konta).
create or replace function bookings_return_pass_entries() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  with u as (update pass_uses set undone_at = now() where booking_id = new.id and undone_at is null returning pass_id)
  update passes set status = 'active', updated_at = now() where id in (select pass_id from u) and status = 'used';
  return null;
end;
$$;
create trigger bookings_cancel_returns_pass after update of status on bookings
  for each row when (new.status = 'cancelled' and old.status is distinct from 'cancelled')
  execute function bookings_return_pass_entries();

-- Karnet przy rezerwacji (dla listy gości, planu dnia, moich wizyt): {number, title, entries} albo null.
create or replace function booking_pass(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('number', p.number, 'title', p.title, 'entries', u.entries)
  from pass_uses u join passes p on p.id = u.pass_id
  where u.booking_id = p_booking and u.undone_at is null
  limit 1;
$$;

-- =========================================================
-- SKLEP I KLIENT
-- =========================================================
create or replace function app_pass_shop() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'offers', coalesce((select jsonb_agg(pass_offer_json(o) order by o.sort, o.created_at) from pass_offers o
                        where o.location_id = current_location() and o.visible and o.archived_at is null), '[]'::jsonb),
    'settings', (select jsonb_build_object('onlineOrders', (s->>'onlineOrders')::boolean, 'transfer', (s->>'transferAccount') is not null)
                 from voucher_settings() s));
$$;

-- {offerId, payChoice: onsite | transfer}
create or replace function order_pass(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  s jsonb := voucher_settings();
  o pass_offers;
  v_choice text := coalesce(nullif(p->>'payChoice', ''), 'onsite');
  x passes;
  v_who text;
begin
  if v_uid is null then raise exception 'Zaloguj się, żeby kupić karnet.'; end if;
  if not (s->>'onlineOrders')::boolean then raise exception 'Karnety kupisz teraz na miejscu w Zapiecku.'; end if;
  if v_choice not in ('onsite', 'transfer') then raise exception 'Wybierz sposób płatności.'; end if;
  if v_choice = 'transfer' and (s->>'transferAccount') is null then raise exception 'Płatność przelewem jest chwilowo niedostępna — zapłać na miejscu.'; end if;
  if (select count(*) from passes where client_id = v_uid and status = 'pending') >= 3 then
    raise exception 'Masz już 3 karnety czekające na płatność. Opłać je albo anuluj, zanim zamówisz kolejny.';
  end if;
  select * into o from pass_offers where id = try_uuid(p->>'offerId') and location_id = current_location() and visible and archived_at is null;
  if not found then raise exception 'Tego karnetu nie ma już w ofercie.'; end if;
  insert into passes (location_id, offer_id, client_id, title, description, service_id, variant_id, entries_total, price,
                      status, source, pay_choice, valid_months, created_by)
    values (current_location(), o.id, v_uid, o.title, o.description, o.service_id, o.variant_id, o.entries, o.price,
            'pending', 'app', v_choice, o.valid_months, v_uid)
    returning * into x;
  select coalesce(nullif(full_name, ''), email, 'Klient') into v_who from profiles where id = v_uid;
  perform notify_owners('Nowe zamówienie karnetu 🎟️',
    x.title || ' · ' || coalesce(v_who, 'Klient') || ' · ' || case v_choice when 'transfer' then 'przelew' else 'płatność na miejscu' end
      || ' (nr ' || x.number || ')', '/admin/karnety', 'pord:' || x.id);
  return pass_json(x, false) || case when v_choice = 'transfer' then jsonb_build_object('transfer', jsonb_build_object(
      'name', s->>'transferName', 'account', s->>'transferAccount', 'title', 'Karnet nr ' || x.number, 'amount', x.price)) else '{}'::jsonb end;
end;
$$;

create or replace function cancel_my_pass_order(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  update passes set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Anulowane przez klienta', updated_at = now()
    where id = p_id and client_id = auth.uid() and status = 'pending';
  if not found then raise exception 'Tego zamówienia nie można już anulować.'; end if;
end;
$$;

-- Moje karnety: aktywne i czekające na płatność najpierw; wykorzystane i wygasłe — z ostatnich 90 dni.
create or replace function app_my_passes() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(pass_json(x, false)
      || case when x.status = 'pending' and x.pay_choice = 'transfer' then
           (select jsonb_build_object('transfer', jsonb_build_object('name', s->>'transferName', 'account', s->>'transferAccount',
                    'title', 'Karnet nr ' || x.number, 'amount', x.price)) from voucher_settings() s)
         else '{}'::jsonb end
      order by (x.status in ('pending', 'active') and coalesce(x.valid_until, voucher_today()) >= voucher_today()) desc, x.created_at desc), '[]'::jsonb)
  from passes x
  where auth.uid() is not null and x.client_id = auth.uid()
    and (x.status in ('pending', 'active') or x.updated_at > now() - interval '90 days');
$$;

-- =========================================================
-- WŁAŚCICIEL: OFERTA
-- =========================================================
create or replace function admin_pass_offers() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((select jsonb_agg(pass_offer_json(o) order by o.sort, o.created_at) from pass_offers o
                   where o.location_id = current_location() and o.archived_at is null), '[]'::jsonb);
end;
$$;

-- {id?, title, description, serviceId, variantId, entries, price, validMonths, visible}
create or replace function admin_save_pass_offer(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_title text := btrim(coalesce(p->>'title', ''));
  v_desc text := voucher_text(p, 'description', 400, 'Opis');
  v_service uuid := try_uuid(p->>'serviceId');
  v_variant uuid := try_uuid(p->>'variantId');
  v_entries int := voucher_int(p, 'entries', 'Liczba wejść');
  v_price numeric := voucher_amount(p, 'price');
  v_months int := coalesce(voucher_int(p, 'validMonths', 'Ważność'), 3);
begin
  perform assert_owner();
  if length(v_title) < 1 then raise exception 'Wpisz nazwę karnetu.'; end if;
  if length(v_title) > 60 then raise exception 'Nazwa może mieć najwyżej 60 znaków.'; end if;
  if v_service is null or not exists (select 1 from services where id = v_service and location_id = current_location()) then
    raise exception 'Wybierz, na co jest karnet (sauna, masaż albo wydarzenie).';
  end if;
  if v_variant is not null and not exists (select 1 from service_variants where id = v_variant and service_id = v_service) then
    raise exception 'Wybrany czas nie pasuje do masażu.';
  end if;
  if v_entries is null or v_entries not between 2 and 50 then raise exception 'Liczba wejść: od 2 do 50.'; end if;
  if v_price is null or v_price <= 0 then raise exception 'Podaj cenę karnetu.'; end if;
  if v_price > 20000 then raise exception 'Cena jest za wysoka.'; end if;
  if v_months not between 1 and 24 then raise exception 'Ważność: od 1 do 24 miesięcy.'; end if;
  if v_id is null then
    insert into pass_offers (location_id, title, description, service_id, variant_id, entries, price, valid_months, visible, sort)
      values (current_location(), v_title, v_desc, v_service, v_variant, v_entries, v_price, v_months, coalesce((p->>'visible')::boolean, true),
              coalesce((select max(sort) + 1 from pass_offers where location_id = current_location()), 0))
      returning id into v_id;
  else
    update pass_offers set title = v_title, description = v_desc, service_id = v_service, variant_id = v_variant, entries = v_entries,
           price = v_price, valid_months = v_months, visible = coalesce((p->>'visible')::boolean, visible), updated_at = now()
      where id = v_id and location_id = current_location() and archived_at is null;
    if not found then raise exception 'Nie ma takiego karnetu w ofercie.'; end if;
  end if;
  return v_id;
end;
$$;

create or replace function admin_set_pass_offer_visible(p_id uuid, p_visible boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  if p_visible is null then raise exception 'Brak wartości.'; end if;
  update pass_offers set visible = p_visible, updated_at = now() where id = p_id and location_id = current_location() and archived_at is null;
  if not found then raise exception 'Nie ma takiego karnetu w ofercie.'; end if;
end;
$$;

create or replace function admin_move_pass_offer(p_id uuid, p_dir int) returns void
language plpgsql security definer set search_path = public as $$
declare
  ids uuid[];
  i int;
  j int;
begin
  perform assert_owner();
  select array_agg(id order by sort, created_at) into ids from pass_offers where location_id = current_location() and archived_at is null;
  i := array_position(ids, p_id);
  if i is null then raise exception 'Nie ma takiego karnetu w ofercie.'; end if;
  j := i + sign(coalesce(p_dir, 0))::int;
  if j < 1 or j > array_length(ids, 1) or j = i then return; end if;
  ids[i] := ids[j];
  ids[j] := p_id;
  update pass_offers o set sort = x.n - 1 from unnest(ids) with ordinality as x(id, n) where o.id = x.id;
end;
$$;

create or replace function admin_delete_pass_offer(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  if not exists (select 1 from pass_offers where id = p_id and location_id = current_location() and archived_at is null) then
    raise exception 'Nie ma takiego karnetu w ofercie.';
  end if;
  if exists (select 1 from passes where offer_id = p_id) then
    update pass_offers set archived_at = now(), visible = false, updated_at = now() where id = p_id;
    return 'archived';
  end if;
  delete from pass_offers where id = p_id;
  return 'deleted';
end;
$$;

-- =========================================================
-- WŁAŚCICIEL: SPRZEDAŻ, PŁATNOŚĆ, WEJŚCIA
-- =========================================================
-- Klienci z aplikacji do wyboru przy sprzedaży karnetu (imię, e-mail albo telefon; najwyżej 10).
create or replace function admin_find_clients(p_query text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := btrim(coalesce(p_query, ''));
  v_digits text := regexp_replace(coalesce(p_query, ''), '[^0-9]', '', 'g');
begin
  perform assert_owner();
  if length(v_q) < 2 then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(p.full_name, p.email), 'email', p.email, 'phone', p.phone)
                     order by p.full_name nulls last, p.email)
    from (select * from profiles p
          where p.full_name ilike '%' || v_q || '%' or p.email ilike '%' || v_q || '%'
             or (length(v_digits) >= 3 and regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g') like '%' || v_digits || '%')
          order by p.full_name nulls last, p.email limit 10) p), '[]'::jsonb);
end;
$$;

-- {offerId, clientId? | holderName, holderPhone; paid (domyślnie tak), paidWith, note}
create or replace function admin_sell_pass(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  o pass_offers;
  v_client uuid := try_uuid(p->>'clientId');
  v_paid boolean := coalesce((p->>'paid')::boolean, true);
  v_with text := nullif(p->>'paidWith', '');
  v_name text := voucher_text(p, 'holderName', 80, 'Imię i nazwisko');
  x passes;
begin
  perform assert_owner();
  select * into o from pass_offers where id = try_uuid(p->>'offerId') and location_id = current_location() and archived_at is null;
  if not found then raise exception 'Wybierz karnet z oferty.'; end if;
  if v_client is not null and not exists (select 1 from profiles where id = v_client) then raise exception 'Nie ma takiego klienta.'; end if;
  if v_client is null and v_name is null then raise exception 'Wybierz klienta z aplikacji albo wpisz imię i nazwisko — karnet jest imienny.'; end if;
  if v_paid and (v_with is null or v_with not in ('cash', 'card', 'transfer', 'blik', 'other')) then raise exception 'Zaznacz, jak klient zapłacił.'; end if;
  insert into passes (location_id, offer_id, client_id, title, description, service_id, variant_id, entries_total, price, status, source,
                      paid_with, paid_at, valid_months, valid_until, holder_name, holder_phone, note, created_by)
    values (current_location(), o.id, v_client, o.title, o.description, o.service_id, o.variant_id, o.entries, o.price,
            case when v_paid then 'active' else 'pending' end, 'admin', case when v_paid then v_with end,
            case when v_paid then push_clock() end, o.valid_months, case when v_paid then voucher_valid_until(push_clock(), o.valid_months) end,
            v_name, voucher_text(p, 'holderPhone', 30, 'Telefon'), voucher_text(p, 'note', 500, 'Notatka'), auth.uid())
    returning * into x;
  if v_paid and v_client is not null then
    perform push_personal(v_client, 'info', 'Karnet gotowy 🎟️',
      x.title || ' — ' || x.entries_total || ' ' || pl_plural(x.entries_total, 'wejście', 'wejścia', 'wejść') || ', ważny do '
        || to_char(x.valid_until, 'DD.MM.YYYY') || '. Płacisz nim przy rezerwacji w aplikacji.', '/karnety', 'ppaid:' || x.id);
  end if;
  return pass_json(x, true);
end;
$$;

create or replace function admin_mark_pass_paid(p_id uuid, p_with text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  x passes;
begin
  perform assert_owner();
  if p_with is null or p_with not in ('cash', 'card', 'transfer', 'blik', 'other') then raise exception 'Zaznacz, jak klient zapłacił.'; end if;
  update passes set status = 'active', paid_with = p_with, paid_at = push_clock(),
         valid_until = voucher_valid_until(push_clock(), valid_months), updated_at = now()
    where id = p_id and location_id = current_location() and status = 'pending'
    returning * into x;
  if not found then raise exception 'Ten karnet nie czeka na płatność.'; end if;
  if x.client_id is not null then
    perform push_personal(x.client_id, 'info', 'Karnet gotowy 🎟️',
      x.title || ' — opłacony, ważny do ' || to_char(x.valid_until, 'DD.MM.YYYY') || '. Płacisz nim przy rezerwacji w aplikacji.',
      '/karnety', 'ppaid:' || x.id);
  end if;
  return pass_json(x, true);
end;
$$;

-- Recepcja: „odbij wejście” (klient bez rezerwacji w aplikacji).
create or replace function admin_use_pass(p_id uuid, p_entries int default 1, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  x passes;
  v_left int;
begin
  perform assert_owner();
  select * into x from passes where id = p_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiego karnetu.'; end if;
  if x.status = 'pending' then raise exception 'Karnet nie jest jeszcze opłacony.'; end if;
  if x.status = 'used' then raise exception 'Na karnecie nie ma już wejść.'; end if;
  if x.status = 'cancelled' then raise exception 'Ten karnet jest anulowany.'; end if;
  if x.valid_until < voucher_today() then
    raise exception 'Karnet był ważny do % — jeśli chcesz go uznać, najpierw przedłuż ważność.', to_char(x.valid_until, 'DD.MM.YYYY');
  end if;
  if p_entries is null or p_entries not between 1 and 20 then raise exception 'Liczba wejść: od 1 do 20.'; end if;
  if length(coalesce(p_note, '')) > 200 then raise exception 'Notatka: najwyżej 200 znaków.'; end if;
  v_left := pass_left(x.id);
  if v_left < p_entries then
    raise exception 'Na karnecie % %.', pl_plural(v_left, 'zostało', 'zostały', 'zostało'), v_left || ' ' || pl_plural(v_left, 'wejście', 'wejścia', 'wejść');
  end if;
  insert into pass_uses (pass_id, entries, note, created_by) values (x.id, p_entries, nullif(btrim(p_note), ''), auth.uid());
  v_left := v_left - p_entries;
  if v_left = 0 then update passes set status = 'used', updated_at = now() where id = x.id returning * into x; end if;
  if x.client_id is not null and v_left <= 1 then
    perform push_personal(x.client_id, 'info',
      case when v_left = 1 then 'Zostało ostatnie wejście 🙂' else 'Karnet wykorzystany — dziękujemy! 🙏' end,
      case when v_left = 1 then x.title || ': zostało 1 wejście (ważny do ' || to_char(x.valid_until, 'DD.MM.YYYY') || '). Kolejny karnet kupisz w aplikacji.'
           else x.title || ' — wszystkie wejścia wykorzystane. Kolejny karnet kupisz w aplikacji i znowu zaoszczędzisz.' end,
      '/karnety', 'pl' || v_left || ':' || x.id);
  end if;
  return pass_json(x, true);
end;
$$;

create or replace function admin_undo_pass_use(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  u pass_uses;
  x passes;
begin
  perform assert_owner();
  select * into u from pass_uses where id = p_id for update;
  if not found or u.undone_at is not null then raise exception 'Nie ma czego cofać.'; end if;
  if u.booking_id is not null and exists (select 1 from bookings where id = u.booking_id and status in ('pending', 'confirmed')) then
    raise exception 'To wejście jest za rezerwację — odwołaj rezerwację, a wejście wróci samo.';
  end if;
  select * into x from passes where id = u.pass_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiego karnetu.'; end if;
  if x.status = 'cancelled' then raise exception 'Ten karnet jest anulowany.'; end if;
  update pass_uses set undone_at = now() where id = u.id;
  update passes set status = 'active', updated_at = now() where id = x.id returning * into x;
  return pass_json(x, true);
end;
$$;

create or replace function admin_extend_pass(p_id uuid, p_valid_until date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  x passes;
begin
  perform assert_owner();
  if p_valid_until is null then raise exception 'Wybierz nową datę ważności.'; end if;
  if p_valid_until < voucher_today() then raise exception 'Ta data już minęła.'; end if;
  if p_valid_until > voucher_today() + interval '2 years' then raise exception 'Najwyżej 2 lata naprzód.'; end if;
  update passes set valid_until = p_valid_until, updated_at = now()
    where id = p_id and location_id = current_location() and status = 'active'
    returning * into x;
  if not found then raise exception 'Ważność można zmienić tylko opłaconemu karnetowi z wejściami.'; end if;
  return pass_json(x, true);
end;
$$;

-- Anulowanie (zwrot pieniędzy albo pomyłka). Przyszłe rezerwacje opłacone tym karnetem zostają — klient zapłaci na miejscu.
create or replace function admin_cancel_pass(p_id uuid, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  x passes;
  v_was text;
begin
  perform assert_owner();
  if length(coalesce(p_reason, '')) > 200 then raise exception 'Powód: najwyżej 200 znaków.'; end if;
  select status into v_was from passes where id = p_id and location_id = current_location() for update;
  update passes set status = 'cancelled', cancelled_at = now(), cancel_reason = nullif(btrim(p_reason), ''), updated_at = now()
    where id = p_id and location_id = current_location() and status in ('pending', 'active')
    returning * into x;
  if not found then raise exception 'Tego karnetu nie da się anulować (jest wykorzystany albo już anulowany).'; end if;
  if v_was = 'pending' and x.client_id is not null then
    perform push_personal(x.client_id, 'info', 'Zamówienie karnetu anulowane',
      'Zamówienie „' || x.title || '” (nr ' || x.number || ') zostało anulowane. Masz pytania? Zadzwoń albo napisz do nas.', '/karnety', 'pcan:' || x.id);
  end if;
  return pass_json(x, true);
end;
$$;

-- Poprawki: {holderName, holderPhone, note}
create or replace function admin_update_pass(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  x passes;
  k text;
begin
  perform assert_owner();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('holderName', 'holderPhone', 'note') then raise exception 'Tego pola nie można zmienić.'; end if;
  end loop;
  update passes set
      holder_name = case when p ? 'holderName' then voucher_text(p, 'holderName', 80, 'Imię i nazwisko') else holder_name end,
      holder_phone = case when p ? 'holderPhone' then voucher_text(p, 'holderPhone', 30, 'Telefon') else holder_phone end,
      note = case when p ? 'note' then voucher_text(p, 'note', 500, 'Notatka') else note end,
      updated_at = now()
    where id = p_id and location_id = current_location()
    returning * into x;
  if not found then raise exception 'Nie ma takiego karnetu.'; end if;
  if x.client_id is null and x.holder_name is null then raise exception 'Karnet jest imienny — wpisz imię i nazwisko.'; end if;
  return pass_json(x, true);
end;
$$;

-- p_filter: all | pending | active | expired | used | cancelled; p_search: imię, telefon, e-mail, numer
create or replace function admin_passes(p_filter text default 'active', p_search text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_digits text := nullif(regexp_replace(coalesce(p_search, ''), '[^0-9]', '', 'g'), '');
begin
  perform assert_owner();
  if coalesce(p_filter, 'all') not in ('all', 'pending', 'active', 'expired', 'used', 'cancelled') then raise exception 'Nieznany filtr.'; end if;
  return coalesce((
    select jsonb_agg(pass_json(x, true) order by x.created_at desc)
    from passes x
    where x.id in (
      select y.id from passes y
      where y.location_id = current_location()
        and (coalesce(p_filter, 'all') = 'all'
             or (case when y.status = 'active' and y.valid_until < voucher_today() then 'expired' else y.status end) = p_filter)
        and (v_q is null
             or y.number::text = v_q
             or y.holder_name ilike '%' || v_q || '%'
             or (length(v_digits) >= 3 and regexp_replace(coalesce(y.holder_phone, ''), '[^0-9]', '', 'g') like '%' || v_digits || '%')
             or exists (select 1 from profiles pr where pr.id = y.client_id
                        and (pr.full_name ilike '%' || v_q || '%' or pr.email ilike '%' || v_q || '%'
                             or (length(v_digits) >= 3 and regexp_replace(coalesce(pr.phone, ''), '[^0-9]', '', 'g') like '%' || v_digits || '%'))))
      order by y.created_at desc
      limit 200)), '[]'::jsonb);
end;
$$;

create or replace function admin_pass(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  x passes;
begin
  perform assert_owner();
  select * into x from passes where id = p_id and location_id = current_location();
  if not found then raise exception 'Nie ma takiego karnetu.'; end if;
  return pass_json(x, true);
end;
$$;

create or replace function admin_pass_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_month timestamptz := date_trunc('month', push_clock() at time zone push_tz()) at time zone push_tz();
begin
  perform assert_owner();
  return (
    select jsonb_build_object(
      'pending', count(*) filter (where x.status = 'pending'),
      'active', count(*) filter (where x.status = 'active' and x.valid_until >= voucher_today()),
      'entriesLeft', coalesce(sum(pass_left(x.id)) filter (where x.status = 'active' and x.valid_until >= voucher_today()), 0),
      'expiringSoon', count(*) filter (where x.status = 'active' and x.valid_until between voucher_today() and voucher_today() + 14),
      'soldMonth', count(*) filter (where x.paid_at >= v_month and x.status <> 'cancelled'),
      'soldMonthValue', coalesce(sum(x.price) filter (where x.paid_at >= v_month and x.status <> 'cancelled'), 0),
      'usedMonth', coalesce((select sum(u.entries) from pass_uses u join passes y on y.id = u.pass_id
                             where y.location_id = current_location() and u.undone_at is null and u.created_at >= v_month), 0))
    from passes x where x.location_id = current_location());
end;
$$;

-- =========================================================
-- REZERWACJE Z KARNETEM (nowy parametr p_pass; reszta jak w 0007 i 0016_review_fixes — session_book bez zmian)
-- =========================================================
drop function book_sauna_evening(date, int, text);
create function book_sauna_evening(p_date date, p_seats int, p_for_name text default null, p_pass uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone coalesce((select c.tz from sauna_config() c), 'Europe/Warsaw'))::date;
  v_session uuid;
  v_booking uuid;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  if p_date is null or p_date < v_today then raise exception 'Ten wieczór już minął.'; end if;
  if p_date > v_today + 180 then raise exception 'Zapisy są otwarte na pół roku do przodu.'; end if;
  v_session := ensure_sauna_evening(p_date);
  v_booking := session_book(v_session, p_seats, auth.uid(), p_for_name, null, 'app', false);
  if p_pass is not null then
    perform pass_consume(p_pass, v_booking, auth.uid(), (select service_id from sessions where id = v_session), null, p_seats, p_date);
  end if;
  return v_booking;
end;
$$;

drop function book_session(uuid, int, text);
create function book_session(p_session uuid, p_seats int, p_for_name text default null, p_pass uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_booking uuid;
  s sessions;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  v_booking := session_book(p_session, p_seats, auth.uid(), p_for_name, null, 'app', false);
  if p_pass is not null then
    select * into s from sessions where id = p_session;
    perform pass_consume(p_pass, v_booking, auth.uid(), s.service_id, null, p_seats, (s.starts_at at time zone push_tz())::date);
  end if;
  return v_booking;
end;
$$;

-- book_appointment z 0016_review_fixes (tylko masaż, gabinet, masażysta, limity) + p_pass
drop function book_appointment(uuid, uuid, uuid, timestamptz, uuid[], text, uuid);
create function book_appointment(
  p_service uuid, p_resource uuid, p_provider uuid, p_start timestamptz,
  p_addons uuid[] default '{}', p_for_name text default null, p_variant uuid default null, p_pass uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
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
    dur := var.duration_minutes; price := var.price;
  elsif exists (select 1 from service_variants where service_id = p_service and active) then
    raise exception 'Wybierz czas masażu.';
  else
    dur := svc.duration_minutes; price := svc.price;
  end if;
  if p_start is null or p_start < now() then raise exception 'Termin w przeszłości'; end if;
  if not v_owner then
    if p_start < now() + interval '30 minutes' then
      raise exception 'Ten termin jest już zbyt blisko — zadzwoń do nas, sprawdzimy.';
    end if;
    if p_start > now() + interval '180 days' then raise exception 'Masaże rezerwujemy najwyżej pół roku do przodu.'; end if;
    select count(*) into v_upcoming from bookings b
      where b.client_id = auth.uid() and b.status in ('pending', 'confirmed')
        and exists (select 1 from resource_reservations rr
                    where rr.booking_id = b.id and rr.active and rr.provider_id is not null and upper(rr.during) > now());
    if v_upcoming >= 8 then
      raise exception 'Masz już 8 zaplanowanych masaży. Kolejne zarezerwujemy telefonicznie.';
    end if;
  end if;
  select coalesce(sum(extra_minutes), 0) into extra from addons where id = any(coalesce(p_addons, '{}')) and active;
  v_end := p_start + make_interval(mins => dur + extra);

  if p_provider is not null then
    if not provider_does_service(p_provider, p_service) then
      raise exception 'Ten masażysta nie wykonuje tego masażu';
    end if;
    if not provider_available(p_provider, tstzrange(p_start, v_end, '[)')) then
      raise exception 'Masażysta nie pracuje w tym czasie. Wybierz inną godzinę.';
    end if;
    -- dyżur, w którym jest ta wizyta, nie zniknie w trakcie rezerwacji (równoległe usunięcie poczeka i zobaczy klienta)
    perform 1 from provider_shifts s where s.provider_id = p_provider and s.during @> tstzrange(p_start, v_end, '[)') for share;
  end if;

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
  if p_pass is not null then
    perform pass_consume(p_pass, b_id, auth.uid(), p_service, p_variant, 1, (p_start at time zone push_tz())::date);
  end if;
  return b_id;
exception when exclusion_violation then
  raise exception 'Ten termin właśnie się zajął. Wybierz inny.';
end;
$$;

-- =========================================================
-- „OPŁACONE KARNETEM” W MOICH WIZYTACH, NA LIŚCIE GOŚCI I W PLANIE DNIA (dopisane pole pass)
-- =========================================================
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
      'end', coalesce(rr.en, se.ends_at),
      'pass', booking_pass(b.id)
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
        'pass', booking_pass(b.id)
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
        'pass', booking_pass(b.id)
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
      where not t.done and t.due_date <= p_date and (t.location_id = current_location() or t.location_id is null)), '[]'::jsonb) end
  );
end;
$$;

-- =========================================================
-- PRZYPOMNIENIA: karnet z wejściami traci ważność za 14 i 3 dni
-- =========================================================
create or replace function pass_run_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_today date := voucher_today();
  r record;
  n int := 0;
  v_key text;
begin
  if not push_automation_on('pass_expiry') then return 0; end if;
  for r in
    select x.id, x.title, x.client_id, x.valid_until, x.valid_until - v_today as days, pass_left(x.id) as left_n
    from passes x
    where x.location_id = current_location() and x.status = 'active' and x.client_id is not null
      and x.valid_until >= v_today and x.valid_until - v_today <= 14
  loop
    continue when r.left_n <= 0;
    v_key := case when r.days <= 3 then 'px3:' else 'px14:' end || r.id;
    continue when exists (select 1 from push_messages where dedupe_key = v_key);
    perform push_personal(r.client_id, 'reminder',
      case when r.days <= 3 then 'Karnet traci ważność ' || case r.days when 0 then 'dziś' when 1 then 'jutro' else 'za ' || r.days || ' dni' end || ' ⏳'
           else 'Na karnecie ' || pl_plural(r.left_n, 'czeka', 'czekają', 'czeka') || ' ' || r.left_n || ' '
                || pl_plural(r.left_n, 'wejście', 'wejścia', 'wejść') || ' 🎟️' end,
      r.title || ': ' || pl_plural(r.left_n, 'zostało', 'zostały', 'zostało') || ' ' || r.left_n || ' '
        || pl_plural(r.left_n, 'wejście', 'wejścia', 'wejść') || ', ważny do ' || to_char(r.valid_until, 'DD.MM.YYYY')
        || '. Zarezerwuj termin w aplikacji — szkoda, żeby przepadły.', '/karnety', v_key);
    n := n + 1;
  end loop;
  return n;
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
  v_auto := push_run_automations() || jsonb_build_object('vouchers', voucher_run_reminders(), 'passes', pass_run_reminders());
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
      from unnest(array['reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge', 'voucher_expiry', 'pass_expiry']) k
      left join push_automations a on a.location_id = current_location() and a.key = k));
end;
$$;

create or replace function admin_set_push_automation(p_key text, p_enabled boolean, p_params jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  k text;
begin
  perform assert_owner();
  if p_key not in ('reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge', 'voucher_expiry', 'pass_expiry') then raise exception 'Nieznany automat.'; end if;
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

-- Przycisk we wpisie i w powiadomieniu może prowadzić też do karnetów.
create or replace function post_cta_label(p_target text) returns text
language sql immutable set search_path = public as $$
  select case p_target when '/masaz' then 'Zarezerwuj masaż' when '/sauna' then 'Zarezerwuj saunę'
    when '/wydarzenia' then 'Zobacz wydarzenia' when '/zapytanie' then 'Zapytaj o termin' when '/wiedza' then 'Czytaj'
    when '/bony' then 'Kup bon' when '/karnety' then 'Kup karnet' end;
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
  if v_route is not null and v_route not in ('/', '/masaz', '/sauna', '/wydarzenia', '/wiedza', '/zapytanie', '/artykul', '/konto', '/bony', '/karnety') then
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
-- USUNIĘCIE KONTA (z 0015) + karnety: nieopłacone anulowane, pozostałe bez powiązania z osobą
-- =========================================================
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
  update passes set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Konto usunięte', updated_at = now()
    where client_id = v_uid and status = 'pending';
  update passes set client_id = null, holder_name = null, holder_phone = null where client_id = v_uid;
  update passes set created_by = null where created_by = v_uid;
  update pass_uses set created_by = null where created_by = v_uid;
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
    'pass_left(uuid)', 'pass_service_kind(uuid)', 'pass_single_price(uuid, uuid)', 'pass_json(passes, boolean)',
    'pass_offer_json(pass_offers)', 'pass_consume(uuid, uuid, uuid, uuid, uuid, int, date)', 'bookings_return_pass_entries()',
    'booking_pass(uuid)', 'pass_run_reminders()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  execute 'revoke execute on function app_pass_shop() from public';
  execute 'grant execute on function app_pass_shop() to anon, authenticated';
  foreach f in array array[
    'order_pass(jsonb)', 'cancel_my_pass_order(uuid)', 'app_my_passes()',
    'admin_pass_offers()', 'admin_save_pass_offer(jsonb)', 'admin_set_pass_offer_visible(uuid, boolean)', 'admin_move_pass_offer(uuid, int)',
    'admin_delete_pass_offer(uuid)', 'admin_find_clients(text)', 'admin_sell_pass(jsonb)', 'admin_mark_pass_paid(uuid, text)',
    'admin_use_pass(uuid, int, text)', 'admin_undo_pass_use(bigint)', 'admin_extend_pass(uuid, date)', 'admin_cancel_pass(uuid, text)',
    'admin_update_pass(uuid, jsonb)', 'admin_passes(text, text)', 'admin_pass(uuid)', 'admin_pass_overview()',
    'book_sauna_evening(date, int, text, uuid)', 'book_session(uuid, int, text, uuid)',
    'book_appointment(uuid, uuid, uuid, timestamptz, uuid[], text, uuid, uuid)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
-- app_my_bookings, admin_session_guests, app_day_agenda, push_tick, admin_push_overview, admin_set_push_automation,
-- post_cta_label, admin_send_push, delete_my_account: create or replace zachowuje dotychczasowe uprawnienia.
