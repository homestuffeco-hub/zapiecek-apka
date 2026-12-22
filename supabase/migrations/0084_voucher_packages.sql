-- 0084: the package voucher "massage + sauna entry" (plan "edycja na maxa", partia 12b, M4b; Paweł's decision of 22.12.2026:
-- the owner sets how the price is split between the massage and the sauna).
--   * voucher_offers.evening: a service voucher for a massage that also covers the sauna evening of the SAME DAY for "people" guests.
--   * massage_part + sauna_part = price. Only the owner sets the split and the price of such an offer; default for the sauna:
--     price of one entry x people. A sold voucher keeps its own copy (vouchers_set_provider).
--   * Paying for a massage with such a voucher (pay_booking_with_voucher) also books the evening for 0 zl. No room, a closed day, an event
--     or a limit = the whole payment is refused and nothing changes. The two bookings form a package (promotion_group without promotion_id),
--     so cancelling one cancels the other and the voucher comes back (0049 and 0020, not changed here).
--   * Redeeming at the desk uses up the whole voucher and books no evening: the desk arranges the entry.
--   * Money: a therapist's takings and dukaty come from massage_part, Zapiecek's from sauna_part.
-- Vouchers without "evening" behave as before. Built on 0082 (vouchers), 0026 (paying), 0021 (giving up the payment), 0056 (editing).

-- =====================================================================
-- 1. SCHEMA
alter table voucher_offers
  add column if not exists evening boolean not null default false,
  add column if not exists massage_part numeric(10,2),
  add column if not exists sauna_part numeric(10,2);
alter table voucher_offers
  add constraint voucher_offers_evening check (not evening or kind = 'service'),
  add constraint voucher_offers_parts check ((massage_part is null) = (sauna_part is null)
    and (massage_part is null or (massage_part >= 0 and sauna_part >= 0 and massage_part + sauna_part = price)));

alter table vouchers
  add column if not exists evening boolean not null default false,
  add column if not exists massage_part numeric(10,2),
  add column if not exists sauna_part numeric(10,2),
  add column if not exists evening_booking_id uuid references bookings(id) on delete set null;
alter table vouchers
  add constraint vouchers_evening check (not evening or kind = 'service'),
  add constraint vouchers_parts check ((massage_part is null) = (sauna_part is null)
    and (massage_part is null or (massage_part >= 0 and sauna_part >= 0 and massage_part + sauna_part = value)));
create index if not exists vouchers_evening_booking on vouchers (evening_booking_id) where evening_booking_id is not null;

-- The split is business information: a direct API read of the offers does not show it (pattern from 0064). The app reads through functions.
revoke select on public.voucher_offers from anon, authenticated;
do $$
begin
  execute (select format('grant select (%s) on public.voucher_offers to anon, authenticated', string_agg(quote_ident(attname), ', ' order by attnum))
             from pg_attribute where attrelid = 'public.voucher_offers'::regclass and attnum > 0 and not attisdropped
              and attname not in ('massage_part', 'sauna_part'));
end $$;

-- A voucher takes over the therapist and the package of its offer (order in the app and sale at the desk, also by the owner).
create or replace function vouchers_set_provider() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o voucher_offers;
begin
  if new.offer_id is not null then
    select * into o from voucher_offers where id = new.offer_id;
    new.provider_id := coalesce(new.provider_id, o.provider_id);
    if o.evening then
      new.evening := true;
      if new.massage_part is null and new.sauna_part is null then
        new.massage_part := o.massage_part;
        new.sauna_part := o.sauna_part;
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- =====================================================================
-- 2. JSON
-- + evening, eveningBookingId (only while that booking is not cancelled), the split only for the owner and the therapist
create or replace function voucher_json(v vouchers, p_owner boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', v.id, 'number', v.number, 'kind', v.kind, 'title', v.title, 'description', v.description,
    'value', v.value, 'balance', v.balance, 'people', v.people, 'serviceId', v.service_id, 'variantId', v.variant_id,
    'evening', v.evening,
    'eveningBookingId', (select b.id from bookings b where b.id = v.evening_booking_id and b.status <> 'cancelled'),
    'massagePart', case when p_owner then v.massage_part end, 'saunaPart', case when p_owner then v.sauna_part end,
    'therapistId', v.provider_id, 'therapist', case when v.provider_id is not null then wallet_name(v.provider_id) end,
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

-- Public (the shop): says that the sauna is included, never how the price is split.
create or replace function voucher_offer_json(o voucher_offers) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'kind', o.kind, 'title', o.title, 'description', coalesce(o.description, ''), 'price', o.price,
    'serviceId', o.service_id, 'variantId', o.variant_id, 'people', o.people, 'evening', o.evening,
    'validMonths', coalesce(o.valid_months, (voucher_settings()->>'validMonths')::int), 'ownValidity', o.valid_months is not null,
    'visible', o.visible, 'archived', o.archived_at is not null, 'sort', o.sort,
    'therapistId', o.provider_id,
    'therapist', (select pr.display_name from providers pr where pr.id = o.provider_id),
    'therapistColor', (select pr.color from providers pr where pr.id = o.provider_id),
    'service', (select s.name from services s where s.id = o.service_id),
    'minutes', (select sv.duration_minutes from service_variants sv where sv.id = o.variant_id));
$$;

create or replace function admin_voucher_offers() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return jsonb_build_object(
    'offers', coalesce((select jsonb_agg(voucher_offer_json(o) || jsonb_build_object('massagePart', o.massage_part, 'saunaPart', o.sauna_part)
                                         order by o.sort, o.created_at) from voucher_offers o
                        where o.location_id = current_location() and o.archived_at is null), '[]'::jsonb),
    'settings', voucher_settings());
end;
$$;

-- p: {id?} - id of the therapist, only for the owner
create or replace function therapist_voucher_offers(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_prov uuid := provider_target(p);
  s jsonb := voucher_settings();
begin
  return jsonb_build_object(
    'offers', coalesce((select jsonb_agg(voucher_offer_json(o) || jsonb_build_object('massagePart', o.massage_part, 'saunaPart', o.sauna_part)
                                         order by o.sort, o.created_at) from voucher_offers o
                        where o.provider_id = v_prov and o.location_id = current_location() and o.archived_at is null), '[]'::jsonb),
    'settings', jsonb_build_object('validMonths', (s->>'validMonths')::int, 'customAmount', (s->>'customAmount')::boolean,
                                   'minAmount', (s->>'minAmount')::int, 'maxAmount', (s->>'maxAmount')::int));
end;
$$;

-- =====================================================================
-- 3. OFFER
-- Shared by the owner and the therapist; the caller has checked permissions and whose offer it is.
-- New keys: evening, massagePart, saunaPart - only with p_owner. A missing key keeps the stored value (older apps).
drop function if exists voucher_offer_save(jsonb, uuid);
create function voucher_offer_save(p_offer jsonb, p_provider uuid, p_owner boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p_offer->>'id');
  v_kind text := coalesce(p_offer->>'kind', '');
  v_title text := btrim(coalesce(p_offer->>'title', ''));
  v_desc text := voucher_text(p_offer, 'description', 400, 'Opis');
  v_price numeric := voucher_amount(p_offer, 'price');
  v_service uuid := try_uuid(p_offer->>'serviceId');
  v_variant uuid := try_uuid(p_offer->>'variantId');
  v_people int := coalesce(voucher_int(p_offer, 'people', 'Liczba osób'), 1);
  v_months int := voucher_int(p_offer, 'validMonths', 'Ważność');
  o voucher_offers;                                                   -- as stored now (empty for a new offer)
  v_evening boolean;
  v_massage numeric := voucher_amount(p_offer, 'massagePart');
  v_sauna numeric := voucher_amount(p_offer, 'saunaPart');
begin
  if v_id is not null then
    select * into o from voucher_offers where id = v_id and location_id = current_location() and archived_at is null for update;
  end if;
  if not p_owner then
    if p_offer ?| array['evening', 'massagePart', 'saunaPart'] then raise exception 'Podział kwoty na masaż i saunę ustala właściciel.'; end if;
    if o.evening then
      -- the same price or number of people may be sent back unchanged; more people = more sauna entries, so that is the owner's too
      if p_offer ? 'price' and v_price is distinct from o.price then raise exception 'Cenę bonu z sauną ustala właściciel.'; end if;
      if p_offer ? 'people' and v_people <> o.people then raise exception 'Podział kwoty na masaż i saunę ustala właściciel.'; end if;
      v_price := o.price;
      v_people := o.people;
    end if;
  end if;
  if coalesce(jsonb_typeof(p_offer->'evening'), 'null') not in ('boolean', 'null') then raise exception 'Nieprawidłowe dane.'; end if;
  v_evening := coalesce((p_offer->>'evening')::boolean, o.evening, false);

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
  if v_evening and (v_kind <> 'service' or not exists (select 1 from services where id = v_service and model = 'appointment' and category = 'masaz')) then
    raise exception 'Bon z sauną musi być bonem na masaż.';
  end if;
  if p_provider is not null and v_kind = 'service' then perform voucher_check_massage(p_provider, v_service, v_variant); end if;
  if v_people not between 1 and 10 then raise exception 'Liczba osób: od 1 do 10.'; end if;
  if v_months is not null and v_months not between 1 and 36 then raise exception 'Ważność: od 1 do 36 miesięcy.'; end if;

  if not v_evening then
    v_massage := null;
    v_sauna := null;
  elsif v_massage is null and v_sauna is null then
    -- no split sent: the stored one stays only while the price and the number of people stay; otherwise the default (entry price x people)
    if o.evening and v_price = o.price and v_people = o.people and not (p_offer ?| array['massagePart', 'saunaPart']) then
      v_massage := o.massage_part;
      v_sauna := o.sauna_part;
    else
      v_sauna := least(v_price, round(coalesce((select c.price from sauna_config() c), 0) * v_people, 2));
      v_massage := v_price - v_sauna;
    end if;
  elsif v_massage is null or v_sauna is null or v_massage < 0 or v_sauna < 0 or v_massage + v_sauna <> v_price then
    raise exception 'Za masaż i za saunę muszą razem dać cenę bonu.';
  end if;

  if v_id is null then
    insert into voucher_offers (location_id, kind, title, description, price, service_id, variant_id, people, valid_months, visible, sort, provider_id,
                                evening, massage_part, sauna_part)
      values (current_location(), v_kind, v_title, v_desc, v_price, v_service, v_variant, v_people, v_months,
              coalesce((p_offer->>'visible')::boolean, true),
              coalesce((select max(sort) + 1 from voucher_offers where location_id = current_location()), 0), p_provider,
              v_evening, v_massage, v_sauna)
      returning id into v_id;
  else
    update voucher_offers set kind = v_kind, title = v_title, description = v_desc, price = v_price, service_id = v_service,
           variant_id = v_variant, people = v_people, valid_months = v_months, visible = coalesce((p_offer->>'visible')::boolean, visible),
           provider_id = p_provider, evening = v_evening, massage_part = v_massage, sauna_part = v_sauna, updated_at = now()
      where id = v_id and location_id = current_location() and archived_at is null;
    if not found then raise exception 'Nie ma takiego bonu w ofercie.'; end if;
  end if;
  return v_id;
end;
$$;

-- The owner: as in 0082 + evening, massagePart, saunaPart.
create or replace function admin_save_voucher_offer(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_prov uuid;
begin
  perform assert_owner();
  if p ? 'providerId' then
    v_prov := try_uuid(p->>'providerId');
    if nullif(p->>'providerId', '') is not null and not exists (select 1 from providers where id = v_prov) then
      raise exception 'Nie ma takiego masażysty.';
    end if;
  else
    select provider_id into v_prov from voucher_offers where id = try_uuid(p->>'id');
  end if;
  return voucher_offer_save(p, v_prov, true);
end;
$$;

-- p: {id?, offer: {id?, kind, title, description, price, serviceId, variantId, people, validMonths, visible}}
create or replace function therapist_save_voucher_offer(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_prov uuid := voucher_seller(p);
  v jsonb := p->'offer';
begin
  if jsonb_typeof(v) is distinct from 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  if nullif(v->>'id', '') is not null
     and not exists (select 1 from voucher_offers where id = try_uuid(v->>'id') and provider_id = v_prov and archived_at is null) then
    raise exception 'Nie ma takiego bonu w Twojej ofercie.';
  end if;
  return voucher_offer_save(v, v_prov, false);
end;
$$;

-- =====================================================================
-- 4. PAYING FOR A MASSAGE
-- 0026 + a package voucher also books the sauna evening of the same day (key "evening" in the result = that booking).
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
  v_ev uuid;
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
    -- before the two bookings become a package: a service voucher is refused on one (voucher_not_for_package, 0049)
    insert into voucher_redemptions (voucher_id, amount, booking_id, note, created_by)
      values (v.id, null, b.id, 'Zapłacone w aplikacji przy rezerwacji', v_uid) returning id into v_rid;
    if v.evening then
      -- the client's own path with all its rules; any error refuses the whole payment
      v_ev := book_sauna_evening((booking_start(b.id) at time zone push_tz())::date, v.people, b.booked_for_name);
      update booking_items set unit_price = 0 where booking_id = v_ev and session_id is not null;
      update bookings set promotion_group = b.id, promotion_main = (id = b.id) where id in (b.id, v_ev);
    end if;
    update vouchers set status = 'used', evening_booking_id = v_ev, updated_at = now() where id = v.id returning * into v;
    return jsonb_build_object('voucher', voucher_json(v, false), 'paid', null, 'toPay', 0)
      || case when v_ev is not null then jsonb_build_object('evening', v_ev) else '{}'::jsonb end;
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

-- The voucher is taken off the massage, the massage stays: its sauna evening goes away. The pair is unlinked first, otherwise
-- bookings_cancel_package would cancel the massage too. An evening that has already started stays, at the ordinary price (as in 0049).
create or replace function voucher_release_evening(p_voucher uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  e bookings;
begin
  select * into e from bookings where id = (select evening_booking_id from vouchers where id = p_voucher) for update;
  if found and e.status in ('pending', 'confirmed') then
    if e.settled_at is not null then raise exception 'Wejście na saunę z tego bonu jest już rozliczone — najpierw cofnij jego rozliczenie.'; end if;
    update bookings set promotion_group = null, promotion_main = (promotion_main and promotion_id is not null)
      where id = e.id or promotion_group = e.promotion_group;
    if coalesce(booking_start(e.id) > now(), true) then
      update bookings set status = 'cancelled', cancelled_at = now(), notes = concat_ws(' · ', notes, 'Bon zwrócony') where id = e.id;
      update resource_reservations set active = false where booking_id = e.id;
    else
      update booking_items bi set unit_price = coalesce(se.price, (select price from services where id = se.service_id))
        from sessions se where se.id = bi.session_id and bi.booking_id = e.id;
    end if;
  end if;
  update vouchers set evening_booking_id = null where id = p_voucher and evening_booking_id is not null;
end;
$$;

-- 0021 + the evening of a package voucher is cancelled; the massage stays, to be paid on site.
-- Lock order: the massage booking first, then its evening, redemption and voucher (voucher_undo_core also starts from the massage).
create or replace function unpay_booking_voucher(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_voucher uuid;
  e bookings;
begin
  if auth.uid() is null then raise exception 'Zaloguj się.'; end if;
  perform 1 from bookings b where b.id = p_booking and b.client_id = auth.uid() and b.status in ('pending', 'confirmed')
                 and b.settled_at is null for update;
  if not found then raise exception 'Nie ma takiej rezerwacji.'; end if;
  if booking_start(p_booking) <= now() then
    raise exception 'Wizyta już się zaczęła — zmianę płatności załatwisz w recepcji.';
  end if;
  select v.id into v_voucher from voucher_redemptions r join vouchers v on v.id = r.voucher_id
    where r.booking_id = p_booking and r.undone_at is null and v.evening_booking_id is not null;
  if v_voucher is not null then
    -- a massage late in the evening: the guest may already be in the sauna
    select b.* into e from bookings b join vouchers v on v.evening_booking_id = b.id where v.id = v_voucher;
    if e.status in ('pending', 'confirmed') and (e.settled_at is not null or booking_start(e.id) <= now()) then
      raise exception 'Wieczór w saunie z tego bonu już się zaczął — zmianę płatności załatwisz w recepcji.';
    end if;
    perform voucher_release_evening(v_voucher);
  end if;
  perform booking_return_vouchers(p_booking);
end;
$$;

-- 0082 + undoing a payment made in the app also takes back the evening. A redemption at the desk has no booking: nothing changes for it.
-- Lock order: the massage booking first (as in unpay_booking_voucher, pay_booking_with_voucher and cancel_booking), then the redemption,
-- the voucher and the evening. Without a booking: the redemption, then the voucher.
create or replace function voucher_undo_core(p_redemption bigint, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r voucher_redemptions;
  v vouchers;
begin
  perform 1 from bookings where id = (select booking_id from voucher_redemptions where id = p_redemption) for update;
  -- read only now: the payment may have been undone while we waited for the booking
  select * into r from voucher_redemptions where id = p_redemption for update;
  if not found or r.undone_at is not null then raise exception 'Nie ma czego cofać.'; end if;
  select * into v from vouchers where id = r.voucher_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiego bonu.'; end if;
  if v.status = 'cancelled' then raise exception 'Ten bon jest anulowany.'; end if;
  if r.booking_id is not null and v.evening_booking_id is not null then perform voucher_release_evening(v.id); end if;
  update voucher_redemptions set undone_at = now() where id = r.id;
  update vouchers set balance = case when kind = 'amount' then balance + r.amount else balance end, status = 'active', updated_at = now()
    where id = v.id returning * into v;
  return voucher_json(v, true);
end;
$$;

-- Moving an evening keeps its price in every package, not only in one from a promotion.
-- The text must occur exactly once, otherwise the migration stops. create or replace keeps the grants.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception 'patch %: text not found exactly once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $f$;
select pg_temp.patch('admin_edit_booking(uuid, jsonb)', $x$and b.promotion_id is null -- promocja$x$,
                     $x$and b.promotion_id is null and b.promotion_group is null -- pakiet z bonu (0084), promocja$x$);

-- =====================================================================
-- 5. DUKATY AND TAKINGS
-- A therapist's package voucher: the massage part gives dukaty in the therapist's wallet, the sauna part in Zapiecek's (own rate each).
create or replace function vouchers_loyalty() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  e record;
  v_split boolean := new.provider_id is not null and new.massage_part is not null and new.sauna_part is not null;
begin
  if new.buyer_id is null or new.source = 'reward' then return null; end if;
  if new.paid_at is not null and new.status <> 'cancelled' and (tg_op = 'INSERT' or old.paid_at is null) then
    perform dukat_earn(new.buyer_id, 'purchase',
                       floor(case when v_split then new.massage_part else new.value end
                             * (loyalty_settings_for(new.provider_id)->>'earnPerZloty')::numeric)::int, null,
                       'voucher:' || new.id, 'Zakup: ' || new.title, null, null, new.provider_id);
    if v_split then
      perform dukat_earn(new.buyer_id, 'purchase', floor(new.sauna_part * (loyalty_settings_for(null)->>'earnPerZloty')::numeric)::int, null,
                         'voucher:' || new.id || ':sauna', 'Zakup: ' || new.title, null, null, null);
    end if;
  elsif tg_op = 'UPDATE' and new.status = 'cancelled' and old.status <> 'cancelled' then
    for e in select id from dukat_entries where client_id = new.buyer_id and undone_at is null
               and ref in ('voucher:' || new.id, 'voucher:' || new.id || ':sauna') loop
      perform dukat_take_back(e.id, 'Anulowany bon');
    end loop;
  end if;
  return null;
end;
$$;

-- 0082 + package vouchers: a therapist sees the massage part only; the owner's vouchersSold stays the full amount,
-- vouchersSoldTherapists = the therapists' parts, vouchersSaunaFromTherapists = the sauna part of the therapists' vouchers.
create or replace function revenue_json(p_from date, p_to date, p_provider uuid, p_all boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  with x as (
    select b.id, b.paid_amount, b.paid_with, booking_kind(b.id) as k, booking_provider(b.id) as prov from bookings b
    where b.location_id = current_location() and b.settled_at is not null and b.status <> 'cancelled'
      and (b.settled_at at time zone push_tz())::date between p_from and p_to),
  vs as (
    select coalesce(sum(case when p_all then v.value else coalesce(v.massage_part, v.value) end) filter (where p_all or v.provider_id = p_provider), 0) as sold,
           coalesce(sum(coalesce(v.massage_part, v.value)) filter (where v.provider_id is not null), 0) as therapists,
           coalesce(sum(v.sauna_part) filter (where v.provider_id is not null), 0) as sauna
    from vouchers v
    where v.location_id = current_location() and v.paid_at is not null and v.source <> 'reward' and v.status <> 'cancelled'
      and (v.paid_at at time zone push_tz())::date between p_from and p_to),
  ps as (
    select coalesce(sum(p.price) filter (where p_all or p.provider_id = p_provider), 0) as sold,
           coalesce(sum(p.price) filter (where p.provider_id is not null), 0) as therapists
    from passes p
    where p.location_id = current_location() and p.paid_at is not null and p.status <> 'cancelled'
      and (p.paid_at at time zone push_tz())::date between p_from and p_to)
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
    'vouchersSold', (select sold from vs),
    'passesSold', (select sold from ps),
    'dukatyRedeemed', (select coalesce(sum(dukat_value(-e.points, e.provider_id)), 0) from dukat_entries e
                       where e.location_id = current_location() and e.kind = 'redeem' and e.undone_at is null
                         and (p_all or e.provider_id = p_provider)
                         and (e.created_at at time zone push_tz())::date between p_from and p_to),
    'unsettled', (select count(*) from bookings b
                  where b.location_id = current_location() and b.status in ('pending', 'confirmed') and b.settled_at is null
                    and b.created_at < (p_to + 1)::timestamp at time zone push_tz()
                    and (p_all or booking_provider(b.id) = p_provider)
                    and booking_end(b.id) < now() and (booking_end(b.id) at time zone push_tz())::date between p_from and p_to))
    || case when p_all then jsonb_build_object('vouchersSoldTherapists', (select therapists from vs),
                                               'vouchersSaunaFromTherapists', (select sauna from vs),
                                               'passesSoldTherapists', (select therapists from ps)) else '{}'::jsonb end
  from x where p_all or x.prov = p_provider;
$$;

-- =====================================================================
-- 6. GRANTS (functions that existed before keep theirs; repeated to be safe)
do $$
declare f text;
begin
  foreach f in array array[
    'vouchers_set_provider()', 'vouchers_loyalty()', 'voucher_json(vouchers, boolean)', 'voucher_offer_json(voucher_offers)',
    'revenue_json(date, date, uuid, boolean)', 'voucher_offer_save(jsonb, uuid, boolean)', 'voucher_undo_core(bigint, uuid)',
    'voucher_release_evening(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'admin_voucher_offers()', 'admin_save_voucher_offer(jsonb)', 'therapist_voucher_offers(jsonb)', 'therapist_save_voucher_offer(jsonb)',
    'pay_booking_with_voucher(uuid, uuid)', 'unpay_booking_voucher(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
