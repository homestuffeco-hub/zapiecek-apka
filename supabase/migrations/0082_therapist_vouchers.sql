-- 0082: a therapist's own vouchers (partia 12, M4a). Until now only passes, promotions and card rewards could belong to a therapist.
--   * voucher_offers.provider_id: an offer can belong to a therapist (null = Zapiecek). A sold voucher takes the therapist from its offer
--     and is accepted only on visits to that person (pay_booking_with_voucher already checks it since 0026, not changed here).
--   * The therapist runs the offer, sells at the desk, marks orders as paid, redeems and undoes vouchers, cancels unpaid orders.
--     Extending or cancelling a paid voucher stays with the owner. providers.self_manage = false blocks every write (provider_can_manage).
--   * A switched-off therapist (providers.active = false) cannot save offers, sell or mark as paid (voucher_seller), but can still
--     redeem, undo and cancel, so that clients who have already paid are served. The owner can do everything for that person.
--   * Orders of a therapist's voucher are paid on site only: the bank account in the settings is Zapiecek's.
--   * Dukaty for the purchase go to the therapist's wallet; the takings screen shows the therapist's own voucher and pass sales.
--   * The owner's functions keep their names, messages and results: they call the same shared cores as the therapist's functions.
-- Two kinds of vouchers have provider_id: a reward from the visit card (source = 'reward') and a sold one (any other source).

-- =====================================================================
-- 1. SCHEMA
alter table voucher_offers add column if not exists provider_id uuid references providers(id) on delete set null;
create index if not exists voucher_offers_provider on voucher_offers (provider_id) where provider_id is not null;
create index if not exists vouchers_provider on vouchers (provider_id) where provider_id is not null;

-- A voucher takes over the therapist of its offer (order in the app and sale at the desk, also by the owner).
create or replace function vouchers_set_provider() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.offer_id is not null and new.provider_id is null then
    new.provider_id := (select provider_id from voucher_offers where id = new.offer_id);
  end if;
  return new;
end;
$$;
drop trigger if exists vouchers_set_provider on vouchers;
create trigger vouchers_set_provider before insert on vouchers for each row execute function vouchers_set_provider();

-- An order placed in the app: tell the therapist too (the owners get their notice from order_voucher as before).
create or replace function vouchers_notify_provider() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_prof uuid := (select profile_id from providers where id = new.provider_id);
begin
  if new.provider_id is not null and new.source = 'app' and v_prof is not null then
    perform push_personal(v_prof, 'info', 'Nowe zamówienie bonu 🎁',
      new.title || ' · ' || coalesce((select coalesce(nullif(full_name, ''), email) from profiles where id = new.buyer_id), 'Klient')
        || ' · nr ' || new.number || '. Oznacz jako opłacony po zapłacie (Panel → Moje bony).', '/moje-bony', 'vord-t:' || new.id);
  end if;
  return null;
end;
$$;
drop trigger if exists vouchers_notify_provider on vouchers;
create trigger vouchers_notify_provider after insert on vouchers for each row execute function vouchers_notify_provider();

-- =====================================================================
-- 2. JSON: whose voucher it is
create or replace function voucher_json(v vouchers, p_owner boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', v.id, 'number', v.number, 'kind', v.kind, 'title', v.title, 'description', v.description,
    'value', v.value, 'balance', v.balance, 'people', v.people, 'serviceId', v.service_id, 'variantId', v.variant_id,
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

create or replace function voucher_offer_json(o voucher_offers) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'kind', o.kind, 'title', o.title, 'description', coalesce(o.description, ''), 'price', o.price,
    'serviceId', o.service_id, 'variantId', o.variant_id, 'people', o.people,
    'validMonths', coalesce(o.valid_months, (voucher_settings()->>'validMonths')::int), 'ownValidity', o.valid_months is not null,
    'visible', o.visible, 'archived', o.archived_at is not null, 'sort', o.sort,
    'therapistId', o.provider_id,
    'therapist', (select pr.display_name from providers pr where pr.id = o.provider_id),
    'therapistColor', (select pr.color from providers pr where pr.id = o.provider_id),
    'service', (select s.name from services s where s.id = o.service_id),
    'minutes', (select sv.duration_minutes from service_variants sv where sv.id = o.variant_id));
$$;

-- Can a client still buy this offer? Zapiecek's: always. A therapist's: the person works here and (a service voucher) still does this
-- massage in this length - it was checked when the offer was saved, but the therapist can change the price list later.
create or replace function voucher_offer_open(o voucher_offers) returns boolean
language sql stable security definer set search_path = public as $$
  select o.provider_id is null
    or (exists (select 1 from providers pr where pr.id = o.provider_id and pr.active)
        and (o.kind <> 'service'
             or (provider_does_service(o.provider_id, o.service_id)
                 and exists (select 1 from services s where s.id = o.service_id and s.archived_at is null)
                 and (o.variant_id is null or provider_offers_variant(o.provider_id, o.variant_id)))));
$$;

-- The shop skips offers that cannot be used any more (voucher_offer_open).
create or replace function app_voucher_shop() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'offers', coalesce((select jsonb_agg(voucher_offer_json(o) order by o.sort, o.created_at) from voucher_offers o
                        where o.location_id = current_location() and o.visible and o.archived_at is null and voucher_offer_open(o)), '[]'::jsonb),
    'settings', (select jsonb_build_object(
        'onlineOrders', (s->>'onlineOrders')::boolean, 'customAmount', (s->>'customAmount')::boolean,
        'minAmount', (s->>'minAmount')::int, 'maxAmount', (s->>'maxAmount')::int, 'validMonths', (s->>'validMonths')::int,
        'transfer', (s->>'transferAccount') is not null, 'terms', s->>'terms')
      from voucher_settings() s));
$$;

-- =====================================================================
-- 3. OFFER
-- A therapist's service voucher: only a massage this person does, in a length this person offers.
-- (provider_does_service alone is not enough: "does everything" would also let the sauna evening through.)
create or replace function voucher_check_massage(p_provider uuid, p_service uuid, p_variant uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_service is null then raise exception 'Wybierz masaż, na który jest bon.'; end if;
  if exists (select 1 from providers where id = p_provider and not active) then
    raise exception 'Ta osoba ma teraz wyłączony profil. Włącz go, żeby zapisać lub sprzedać bon na jej masaż.';
  end if;
  if not exists (select 1 from services where id = p_service and model = 'appointment' and category = 'masaz' and archived_at is null)
     or not provider_does_service(p_provider, p_service) then
    raise exception 'Ten masażysta nie robi tego masażu.';
  end if;
  if p_variant is not null then
    if not exists (select 1 from service_variants where id = p_variant and service_id = p_service) then
      raise exception 'Wybrany czas nie pasuje do usługi.';
    end if;
    if not provider_offers_variant(p_provider, p_variant) then raise exception 'Ten masażysta nie oferuje tego czasu.'; end if;
  end if;
end;
$$;

-- Shared by the owner and the therapist; the caller has checked permissions and whose offer it is.
create or replace function voucher_offer_save(p_offer jsonb, p_provider uuid) returns uuid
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
begin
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
  if p_provider is not null and v_kind = 'service' then perform voucher_check_massage(p_provider, v_service, v_variant); end if;
  if v_people not between 1 and 10 then raise exception 'Liczba osób: od 1 do 10.'; end if;
  if v_months is not null and v_months not between 1 and 36 then raise exception 'Ważność: od 1 do 36 miesięcy.'; end if;
  if v_id is null then
    insert into voucher_offers (location_id, kind, title, description, price, service_id, variant_id, people, valid_months, visible, sort, provider_id)
      values (current_location(), v_kind, v_title, v_desc, v_price, v_service, v_variant, v_people, v_months,
              coalesce((p_offer->>'visible')::boolean, true),
              coalesce((select max(sort) + 1 from voucher_offers where location_id = current_location()), 0), p_provider)
      returning id into v_id;
  else
    update voucher_offers set kind = v_kind, title = v_title, description = v_desc, price = v_price, service_id = v_service,
           variant_id = v_variant, people = v_people, valid_months = v_months, visible = coalesce((p_offer->>'visible')::boolean, visible),
           provider_id = p_provider, updated_at = now()
      where id = v_id and location_id = current_location() and archived_at is null;
    if not found then raise exception 'Nie ma takiego bonu w ofercie.'; end if;
  end if;
  return v_id;
end;
$$;

-- The owner: as before + optional providerId. No key = the therapist stays as is (older apps do not send it); null = Zapiecek.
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
  return voucher_offer_save(p, v_prov);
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
    'offers', coalesce((select jsonb_agg(voucher_offer_json(o) order by o.sort, o.created_at) from voucher_offers o
                        where o.provider_id = v_prov and o.location_id = current_location() and o.archived_at is null), '[]'::jsonb),
    'settings', jsonb_build_object('validMonths', (s->>'validMonths')::int, 'customAmount', (s->>'customAmount')::boolean,
                                   'minAmount', (s->>'minAmount')::int, 'maxAmount', (s->>'maxAmount')::int));
end;
$$;

-- Who offers and sells vouchers: provider_can_manage + the profile must be switched on (the owner may act for a switched-off person too).
create or replace function voucher_seller(p jsonb) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid := provider_can_manage(p);
begin
  if not is_owner() and exists (select 1 from providers where id = v_id and not active) then
    raise exception 'Twój profil jest teraz wyłączony — w sprawie bonów napisz do właściciela Zapiecka.';
  end if;
  return v_id;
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
  return voucher_offer_save(v, v_prov);
end;
$$;

-- p: {id?, offerId, action: show | hide | delete}; an offer that has been sold goes to the archive
create or replace function therapist_voucher_offer_action(p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_prov uuid := provider_can_manage(p);
  a text := coalesce(p->>'action', '');
  v_id uuid;
begin
  select id into v_id from voucher_offers
    where id = try_uuid(p->>'offerId') and provider_id = v_prov and location_id = current_location() and archived_at is null for update;
  if not found then raise exception 'Nie ma takiego bonu w Twojej ofercie.'; end if;
  if a in ('show', 'hide') then
    update voucher_offers set visible = (a = 'show'), updated_at = now() where id = v_id;
    return case a when 'show' then 'shown' else 'hidden' end;
  elsif a = 'delete' then
    if exists (select 1 from vouchers where offer_id = v_id) then
      update voucher_offers set archived_at = now(), visible = false, updated_at = now() where id = v_id;
      return 'archived';
    end if;
    delete from voucher_offers where id = v_id;
    return 'deleted';
  end if;
  raise exception 'Nieznana operacja.';
end;
$$;

-- =====================================================================
-- 4. SHARED CORES (no permission checks inside: every caller checks first)
-- p_sale: {offerId} or {kind, title, value, serviceId?, variantId?}; the rest as in admin_sell_voucher (0015).
-- p_provider: whose voucher; null = Zapiecek (an offer of a therapist still gives the voucher to that therapist, see the trigger).
create or replace function voucher_sell_core(p_sale jsonb, p_provider uuid, p_by uuid) returns uuid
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
  v_paid boolean := coalesce((p_sale->>'paid')::boolean, true);
  v_with text := nullif(p_sale->>'paidWith', '');
  v_id uuid;
begin
  if try_uuid(p_sale->>'offerId') is not null then
    select * into o from voucher_offers where id = try_uuid(p_sale->>'offerId') and location_id = current_location() and archived_at is null
      and (p_provider is null or provider_id = p_provider);
    if not found then
      if p_provider is not null then raise exception 'Nie ma takiego bonu w Twojej ofercie.'; end if;
      raise exception 'Nie ma takiego bonu w ofercie.';
    end if;
    v_kind := o.kind; v_title := o.title; v_desc := o.description; v_value := o.price;
    v_service := o.service_id; v_variant := o.variant_id; v_people := o.people; v_months := o.valid_months;
    -- the therapist may have stopped doing this massage since the offer was saved
    if o.provider_id is not null and o.kind = 'service' then perform voucher_check_massage(o.provider_id, o.service_id, o.variant_id); end if;
  else
    v_kind := coalesce(p_sale->>'kind', 'amount');
    if v_kind not in ('amount', 'service') then raise exception 'Wybierz: bon na kwotę albo na usługę.'; end if;
    v_value := voucher_amount(p_sale, 'value');
    if v_value is null or v_value <= 0 then raise exception 'Podaj %.', case when v_kind = 'amount' then 'kwotę bonu' else 'cenę bonu' end; end if;
    if v_value > 10000 then raise exception 'Kwota jest za wysoka (najwyżej 10 000 zł).'; end if;
    v_title := coalesce(voucher_text(p_sale, 'title', 60, 'Nazwa'), case when v_kind = 'amount' then 'Bon ' || pl_money(v_value) end);
    if v_title is null then raise exception 'Wpisz, na co jest bon (np. „Masaż dla dwojga”).'; end if;
    v_desc := voucher_text(p_sale, 'description', 400, 'Opis');
    if p_provider is not null and v_kind = 'service' then
      v_service := try_uuid(p_sale->>'serviceId');
      v_variant := try_uuid(p_sale->>'variantId');
      perform voucher_check_massage(p_provider, v_service, v_variant);
    end if;
  end if;
  v_months := coalesce(voucher_int(p_sale, 'validMonths', 'Ważność'), v_months, (voucher_settings()->>'validMonths')::int);
  if v_months not between 1 and 36 then raise exception 'Ważność: od 1 do 36 miesięcy.'; end if;
  if v_paid and (v_with is null or v_with not in ('cash', 'card', 'transfer', 'blik', 'other')) then
    raise exception 'Zaznacz, jak klient zapłacił.';
  end if;
  insert into vouchers (location_id, offer_id, kind, title, description, value, balance, people, service_id, variant_id, code,
                        status, source, paid_with, paid_at, valid_months, valid_until,
                        recipient_name, from_name, message, buyer_name, buyer_phone, note, created_by, provider_id)
    values (current_location(), o.id, v_kind, v_title, v_desc, v_value, case when v_kind = 'amount' then v_value end, v_people,
            v_service, v_variant, voucher_code(),
            case when v_paid then 'active' else 'pending' end, 'admin', case when v_paid then v_with end,
            case when v_paid then push_clock() end, v_months, case when v_paid then voucher_valid_until(push_clock(), v_months) end,
            voucher_text(p_sale, 'recipientName', 60, 'Dla kogo'), voucher_text(p_sale, 'fromName', 60, 'Od kogo'),
            voucher_text(p_sale, 'message', 200, 'Życzenia'), voucher_text(p_sale, 'buyerName', 80, 'Kupujący'),
            voucher_text(p_sale, 'buyerPhone', 30, 'Telefon'), voucher_text(p_sale, 'note', 500, 'Notatka'), p_by, p_provider)
    returning id into v_id;
  return v_id;
end;
$$;

-- p_actor (here and in voucher_undo_core): there is no column for it yet, kept so that all cores have the same shape.
create or replace function voucher_paid_core(p_id uuid, p_with text, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v vouchers;
begin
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

create or replace function voucher_redeem_core(p_id uuid, p_amount numeric, p_note text, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v vouchers;
  v_amt numeric;
  v_rid bigint;
  v_to uuid;
begin
  -- the row lock keeps two redemptions at the same moment from spending the same money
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
    insert into voucher_redemptions (voucher_id, amount, note, created_by) values (v.id, null, nullif(btrim(p_note), ''), p_actor)
      returning id into v_rid;
    update vouchers set status = 'used', updated_at = now() where id = v.id returning * into v;
  else
    v_amt := round(coalesce(p_amount, v.balance), 2);
    if v_amt <= 0 then raise exception 'Podaj kwotę większą od zera.'; end if;
    if v_amt > v.balance then raise exception 'Na bonie zostało tylko %.', pl_money(v.balance); end if;
    insert into voucher_redemptions (voucher_id, amount, note, created_by) values (v.id, v_amt, nullif(btrim(p_note), ''), p_actor)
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

create or replace function voucher_undo_core(p_redemption bigint, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r voucher_redemptions;
  v vouchers;
begin
  select * into r from voucher_redemptions where id = p_redemption for update;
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

-- The owner's functions: the same names, arguments, results and messages as in 0015.
create or replace function admin_sell_voucher(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v vouchers;
begin
  perform assert_owner();
  if nullif(p->>'providerId', '') is not null and not exists (select 1 from providers where id = try_uuid(p->>'providerId')) then
    raise exception 'Nie ma takiego masażysty.';
  end if;
  v_id := voucher_sell_core(p, try_uuid(p->>'providerId'), auth.uid());
  select * into v from vouchers where id = v_id;
  return voucher_json(v, true);
end;
$$;

create or replace function admin_mark_voucher_paid(p_id uuid, p_with text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  return voucher_paid_core(p_id, p_with, auth.uid());
end;
$$;

create or replace function admin_redeem_voucher(p_id uuid, p_amount numeric default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  return voucher_redeem_core(p_id, p_amount, p_note, auth.uid());
end;
$$;

create or replace function admin_undo_voucher_redemption(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  return voucher_undo_core(p_id, auth.uid());
end;
$$;

-- =====================================================================
-- 5. THE CLIENT'S ORDER (0015 + a therapist's offer is paid on site; an offer that no longer works cannot be ordered)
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
  -- before the check of the bank account, so that the client gets the real reason
  if v_choice = 'transfer' and exists (select 1 from voucher_offers x where x.id = try_uuid(p->>'offerId') and x.provider_id is not null) then
    raise exception 'Bon u masażysty opłacisz na miejscu.';
  end if;
  if v_choice = 'transfer' and (s->>'transferAccount') is null then raise exception 'Płatność przelewem jest chwilowo niedostępna — zapłać na miejscu.'; end if;
  if (select count(*) from vouchers where buyer_id = v_uid and status = 'pending') >= 5 then
    raise exception 'Masz już 5 zamówień czekających na płatność. Opłać je albo anuluj, zanim zamówisz kolejne.';
  end if;
  if (select count(*) from vouchers where buyer_id = v_uid and source = 'app' and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Za dużo zamówień jednego dnia — zadzwoń do nas, pomożemy.';
  end if;
  if try_uuid(p->>'offerId') is not null then
    select * into o from voucher_offers
      where id = try_uuid(p->>'offerId') and location_id = current_location() and visible and archived_at is null
        and voucher_offer_open(voucher_offers);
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

-- =====================================================================
-- 6. THE THERAPIST: orders, sale, redemption. Reads: provider_target(p); writes: provider_can_manage(p); p.id only for the owner.
-- Whose voucher it is, for redeeming and undoing (rewards from the therapist's card count as the therapist's).
create or replace function voucher_assert_provider(p_voucher uuid, p_provider uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  v vouchers;
begin
  select * into v from vouchers where id = p_voucher and location_id = current_location();
  if not found then raise exception 'Nie ma takiego bonu.'; end if;
  if v.provider_id is null then raise exception 'To bon Zapiecka — wykorzystasz go w recepcji.'; end if;
  if v.provider_id <> p_provider then raise exception 'Ten bon jest do wykorzystania u: %.', wallet_name(v.provider_id); end if;
end;
$$;

-- used = the last 50 used or expired (each has its own "state"); active and rewards = still valid
create or replace function therapist_vouchers(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_prov uuid := provider_target(p);
begin
  return jsonb_build_object(
    'pending', coalesce((select jsonb_agg(voucher_json(v, true) order by v.created_at) from vouchers v
                         where v.provider_id = v_prov and v.status = 'pending'), '[]'::jsonb),
    'active', coalesce((select jsonb_agg(voucher_json(v, true) order by v.valid_until, v.number) from vouchers v
                        where v.provider_id = v_prov and v.source <> 'reward' and voucher_state(v.status, v.valid_until) = 'active'), '[]'::jsonb),
    'used', coalesce((select jsonb_agg(voucher_json(v, true) order by v.updated_at desc, v.number desc) from vouchers v
                      where v.id in (select x.id from vouchers x
                                     where x.provider_id = v_prov and voucher_state(x.status, x.valid_until) in ('used', 'expired')
                                     order by x.updated_at desc, x.number desc limit 50)), '[]'::jsonb),
    'rewards', coalesce((select jsonb_agg(voucher_json(v, true) order by v.valid_until, v.number) from vouchers v
                         where v.provider_id = v_prov and v.source = 'reward' and voucher_state(v.status, v.valid_until) = 'active'), '[]'::jsonb));
end;
$$;

-- p: {id?, sale: {offerId} or {kind, title, value, serviceId, variantId}, + the fields of admin_sell_voucher}
create or replace function therapist_sell_voucher(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_prov uuid := voucher_seller(p);
  v_id uuid;
  v vouchers;
begin
  if jsonb_typeof(p->'sale') is distinct from 'object' then raise exception 'Nieprawidłowe dane.'; end if;
  v_id := voucher_sell_core(p->'sale', v_prov, auth.uid());
  select * into v from vouchers where id = v_id;
  return voucher_json(v, true);
end;
$$;

create or replace function therapist_mark_voucher_paid(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_prov uuid := voucher_seller(p);
  v_id uuid := try_uuid(p->>'voucherId');
begin
  if not exists (select 1 from vouchers where id = v_id and provider_id = v_prov) then raise exception 'Nie ma takiego bonu u Ciebie.'; end if;
  return voucher_paid_core(v_id, p->>'with', auth.uid());
end;
$$;

-- Returns {ok: true, voucher} or {ok: false, error}, like claim_voucher: a miss has to be saved, so it cannot be an exception.
-- Someone else's code and a code that does not exist give the same answer. Only misses count towards the limit (20 an hour),
-- so a busy desk is never blocked by correct codes. The counter is shared with claim_voucher and claim_referral (their limit is 10).
create or replace function therapist_find_voucher(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_prov uuid := provider_target(p);
  v_uid uuid := auth.uid();
  v vouchers;
begin
  if (select count(*) from voucher_claim_attempts where user_id = v_uid and created_at > now() - interval '1 hour') >= 20 then
    return jsonb_build_object('ok', false, 'error', 'Za dużo prób. Spróbuj za godzinę.');
  end if;
  select * into v from vouchers where id = voucher_find(p->>'code') and provider_id = v_prov;
  if not found then
    if v_uid is not null then insert into voucher_claim_attempts (user_id) values (v_uid); end if;
    return jsonb_build_object('ok', false, 'error', 'Nie ma takiego bonu u Ciebie.');
  end if;
  return jsonb_build_object('ok', true, 'voucher', voucher_json(v, true));
end;
$$;

create or replace function therapist_redeem_voucher(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_prov uuid := provider_can_manage(p);
  v_id uuid := try_uuid(p->>'voucherId');
  v_until date;
begin
  perform voucher_assert_provider(v_id, v_prov);
  -- the shared core tells the owner to extend the voucher; a therapist cannot do that
  select valid_until into v_until from vouchers where id = v_id and status = 'active' and valid_until < voucher_today();
  if found and not is_owner() then
    raise exception 'Bon był ważny do % — ważność może przedłużyć właściciel.', to_char(v_until, 'DD.MM.YYYY');
  end if;
  return voucher_redeem_core(v_id, voucher_amount(p, 'amount'), p->>'note', auth.uid());
end;
$$;

create or replace function therapist_undo_voucher_redemption(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_prov uuid := provider_can_manage(p);
  v_red bigint;
  v_voucher uuid;
begin
  begin v_red := (p->>'redemptionId')::bigint; exception when others then v_red := null; end;
  select voucher_id into v_voucher from voucher_redemptions where id = v_red;
  if not found then raise exception 'Nie ma czego cofać.'; end if;
  perform voucher_assert_provider(v_voucher, v_prov);
  return voucher_undo_core(v_red, auth.uid());
end;
$$;

create or replace function therapist_cancel_voucher(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_prov uuid := provider_can_manage(p);
  v_id uuid := try_uuid(p->>'voucherId');
  v vouchers;
begin
  if length(coalesce(p->>'reason', '')) > 200 then raise exception 'Powód: najwyżej 200 znaków.'; end if;
  if not exists (select 1 from vouchers where id = v_id and provider_id = v_prov) then raise exception 'Nie ma takiego bonu u Ciebie.'; end if;
  update vouchers set status = 'cancelled', cancelled_at = now(), cancel_reason = nullif(btrim(p->>'reason'), ''), updated_at = now()
    where id = v_id and provider_id = v_prov and status = 'pending'
    returning * into v;
  if not found then raise exception 'Anulować można tylko nieopłacone zamówienie — opłacony bon anuluje właściciel.'; end if;
  if v.buyer_id is not null then
    -- the same message as in admin_cancel_voucher (0015)
    perform push_personal(v.buyer_id, 'info', 'Zamówienie bonu anulowane',
      'Zamówienie „' || v.title || '” (nr ' || v.number || ') zostało anulowane. Masz pytania? Zadzwoń albo napisz do nas.',
      '/bony', 'vcan:' || v.id);
  end if;
  return voucher_json(v, true);
end;
$$;

-- =====================================================================
-- 7. DUKATY, TAKINGS, A THERAPIST WHO LEAVES
-- A bought voucher gives dukaty in the wallet it belongs to (like passes since 0027).
create or replace function vouchers_loyalty() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  e record;
begin
  if new.buyer_id is null or new.source = 'reward' then return null; end if;
  if new.paid_at is not null and new.status <> 'cancelled' and (tg_op = 'INSERT' or old.paid_at is null) then
    perform dukat_earn(new.buyer_id, 'purchase', floor(new.value * (loyalty_settings_for(new.provider_id)->>'earnPerZloty')::numeric)::int, null,
                       'voucher:' || new.id, 'Zakup: ' || new.title, null, null, new.provider_id);
  elsif tg_op = 'UPDATE' and new.status = 'cancelled' and old.status <> 'cancelled' then
    for e in select id from dukat_entries where client_id = new.buyer_id and ref = 'voucher:' || new.id and undone_at is null loop
      perform dukat_take_back(e.id, 'Anulowany bon');
    end loop;
  end if;
  return null;
end;
$$;

-- vouchersSold / passesSold: the owner - everything as before, plus how much of it belongs to therapists; a therapist - own sales (was always 0).
create or replace function revenue_json(p_from date, p_to date, p_provider uuid, p_all boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  with x as (
    select b.id, b.paid_amount, b.paid_with, booking_kind(b.id) as k, booking_provider(b.id) as prov from bookings b
    where b.location_id = current_location() and b.settled_at is not null and b.status <> 'cancelled'
      and (b.settled_at at time zone push_tz())::date between p_from and p_to),
  vs as (
    select coalesce(sum(v.value) filter (where p_all or v.provider_id = p_provider), 0) as sold,
           coalesce(sum(v.value) filter (where v.provider_id is not null), 0) as therapists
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
                                               'passesSoldTherapists', (select therapists from ps)) else '{}'::jsonb end
  from x where p_all or x.prov = p_provider;
$$;

-- A removed therapist (0058, 0061): the voucher and pass offers go to the archive too, otherwise "on delete set null" would turn them
-- into Zapiecek's offers. Vouchers and passes already sold stay valid and are honoured by Zapiecek.
create or replace function providers_archive_own() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update services set active = false, badge = null, archived_at = coalesce(archived_at, now()) where provider_id = old.id;
  update service_variants set active = false where provider_id = old.id;
  update promotions set archived_at = coalesce(archived_at, now()), visible = false where provider_id = old.id;
  update voucher_offers set archived_at = coalesce(archived_at, now()), visible = false, updated_at = now() where provider_id = old.id;
  update pass_offers set archived_at = coalesce(archived_at, now()), visible = false, updated_at = now() where provider_id = old.id;
  return old;
end;
$$;

-- =====================================================================
-- 8. GRANTS (functions that existed before keep theirs; the internal ones are repeated to be safe)
do $$
declare f text;
begin
  foreach f in array array[
    'vouchers_set_provider()', 'vouchers_notify_provider()', 'vouchers_loyalty()', 'providers_archive_own()',
    'voucher_json(vouchers, boolean)', 'voucher_offer_json(voucher_offers)', 'revenue_json(date, date, uuid, boolean)',
    'voucher_offer_open(voucher_offers)', 'voucher_seller(jsonb)',
    'voucher_check_massage(uuid, uuid, uuid)', 'voucher_offer_save(jsonb, uuid)', 'voucher_assert_provider(uuid, uuid)',
    'voucher_sell_core(jsonb, uuid, uuid)', 'voucher_paid_core(uuid, text, uuid)', 'voucher_redeem_core(uuid, numeric, text, uuid)',
    'voucher_undo_core(bigint, uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'therapist_voucher_offers(jsonb)', 'therapist_save_voucher_offer(jsonb)', 'therapist_voucher_offer_action(jsonb)',
    'therapist_vouchers(jsonb)', 'therapist_sell_voucher(jsonb)', 'therapist_mark_voucher_paid(jsonb)', 'therapist_find_voucher(jsonb)',
    'therapist_redeem_voucher(jsonb)', 'therapist_undo_voucher_redemption(jsonb)', 'therapist_cancel_voucher(jsonb)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
