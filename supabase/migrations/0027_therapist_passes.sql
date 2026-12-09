-- 0027: „mały kraj” masażysty, krok 5 — karnety u konkretnego masażysty (feedback klienta 08.12.2026:
-- „możliwość wykupienia karnetów u każdego masażysty indywidualnie”).
--   * Oferta karnetu może należeć do masażysty (pass_offers.provider_id) — tylko na masaż, który ta osoba robi.
--   * Kupiony karnet pamięta masażystę (passes.provider_id, ustawiane samo z oferty) i działa tylko na wizyty u niego.
--   * Masażysta sam układa swoje karnety, widzi zamówienia i oznacza je jako opłacone; dostaje powiadomienie o zamówieniu.
--   * Zakup karnetu masażysty daje dukaty w portfelu u niego (0026); właściciel widzi i zarządza wszystkimi jak dotąd.

-- =====================================================================
alter table pass_offers add column if not exists provider_id uuid references providers(id) on delete set null;
alter table passes add column if not exists provider_id uuid references providers(id) on delete set null;

-- Karnet przejmuje masażystę z oferty (sprzedaż w recepcji i zamówienie w aplikacji).
create or replace function passes_set_provider() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.offer_id is not null then
    new.provider_id := (select provider_id from pass_offers where id = new.offer_id);
  end if;
  return new;
end;
$$;
drop trigger if exists passes_set_provider on passes;
create trigger passes_set_provider before insert on passes for each row execute function passes_set_provider();

-- Zamówienie karnetu masażysty w aplikacji → powiadomienie do masażysty (właściciel dostaje jak dotąd).
create or replace function passes_notify_provider() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_prof uuid := (select profile_id from providers where id = new.provider_id);
begin
  if new.provider_id is not null and new.source = 'app' and v_prof is not null then
    perform push_personal(v_prof, 'info', 'Nowe zamówienie karnetu 🎟️',
      new.title || ' · ' || coalesce((select coalesce(nullif(full_name, ''), email) from profiles where id = new.client_id), 'Klient')
        || ' · nr ' || new.number || '. Oznacz jako opłacony po zapłacie (Panel → Moje karnety).', '/moje-karnety', 'pord-t:' || new.id);
  end if;
  return null;
end;
$$;
drop trigger if exists passes_notify_provider on passes;
create trigger passes_notify_provider after insert on passes for each row execute function passes_notify_provider();

-- =====================================================================
create or replace function pass_json(p passes, p_owner boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', p.id, 'number', p.number, 'title', p.title, 'description', p.description,
    'serviceId', p.service_id, 'variantId', p.variant_id, 'kind', pass_service_kind(p.service_id),
    'therapistId', p.provider_id, 'therapist', (select pr.display_name from providers pr where pr.id = p.provider_id),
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
    'validMonths', o.valid_months, 'visible', o.visible, 'archived', o.archived_at is not null, 'sort', o.sort,
    'therapistId', o.provider_id, 'therapist', (select pr.display_name from providers pr where pr.id = o.provider_id),
    'therapistColor', (select pr.color from providers pr where pr.id = o.provider_id));
$$;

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
  -- karnet u masażysty (0027): tylko na wizyty u niego
  if p.provider_id is not null and p.provider_id is distinct from booking_provider(p_booking) then
    raise exception 'Ten karnet jest do wykorzystania tylko u: % — wybierz wizytę u tej osoby.', wallet_name(p.provider_id);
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

-- =====================================================================
-- Zapis oferty karnetu (wspólny dla właściciela i masażysty).
create or replace function pass_offer_save(p jsonb, p_provider uuid) returns uuid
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
  if length(v_title) < 1 then raise exception 'Wpisz nazwę karnetu.'; end if;
  if length(v_title) > 60 then raise exception 'Nazwa może mieć najwyżej 60 znaków.'; end if;
  if v_service is null or not exists (select 1 from services where id = v_service and location_id = current_location()) then
    raise exception 'Wybierz, na co jest karnet (sauna, masaż albo wydarzenie).';
  end if;
  -- karnet u masażysty (0027): tylko na masaż, który ta osoba robi
  if p_provider is not null then
    if pass_service_kind(v_service) <> 'massage' then raise exception 'Karnet u masażysty może być tylko na masaż.'; end if;
    if not provider_does_service(p_provider, v_service) then raise exception 'Ten masażysta nie robi tego masażu.'; end if;
  end if;
  if v_variant is not null and not exists (select 1 from service_variants where id = v_variant and service_id = v_service) then
    raise exception 'Wybrany czas nie pasuje do masażu.';
  end if;
  if v_entries is null or v_entries not between 2 and 50 then raise exception 'Liczba wejść: od 2 do 50.'; end if;
  if v_price is null or v_price <= 0 then raise exception 'Podaj cenę karnetu.'; end if;
  if v_price > 20000 then raise exception 'Cena jest za wysoka.'; end if;
  if v_months not between 1 and 24 then raise exception 'Ważność: od 1 do 24 miesięcy.'; end if;
  if v_id is null then
    insert into pass_offers (location_id, title, description, service_id, variant_id, entries, price, valid_months, visible, sort, provider_id)
      values (current_location(), v_title, v_desc, v_service, v_variant, v_entries, v_price, v_months, coalesce((p->>'visible')::boolean, true),
              coalesce((select max(sort) + 1 from pass_offers where location_id = current_location()), 0), p_provider)
      returning id into v_id;
  else
    update pass_offers set title = v_title, description = v_desc, service_id = v_service, variant_id = v_variant, entries = v_entries,
           price = v_price, valid_months = v_months, visible = coalesce((p->>'visible')::boolean, visible), updated_at = now(),
           provider_id = p_provider
      where id = v_id and location_id = current_location() and archived_at is null;
    if not found then raise exception 'Nie ma takiego karnetu w ofercie.'; end if;
  end if;
  return v_id;
end;
$$;

-- Właściciel: jak dotąd + opcjonalnie providerId (karnet u masażysty).
create or replace function admin_save_pass_offer(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  return pass_offer_save(p, try_uuid(p->>'providerId'));
end;
$$;

-- =====================================================================
-- MASAŻYSTA: swoje karnety — oferta, zamówienia do opłacenia, sprzedane.
create or replace function therapist_passes() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me uuid := my_provider_id();
begin
  if v_me is null then raise exception 'To konto nie jest kontem masażysty.'; end if;
  return jsonb_build_object(
    'offers', coalesce((select jsonb_agg(pass_offer_json(o) order by o.sort, o.created_at) from pass_offers o
                        where o.provider_id = v_me and o.archived_at is null), '[]'::jsonb),
    'pending', coalesce((select jsonb_agg(pass_json(x, true) order by x.created_at) from passes x
                         where x.provider_id = v_me and x.status = 'pending'), '[]'::jsonb),
    'active', coalesce((select jsonb_agg(pass_json(x, true) order by x.valid_until) from passes x
                        where x.provider_id = v_me and x.status = 'active' and x.valid_until >= voucher_today()), '[]'::jsonb));
end;
$$;

create or replace function therapist_save_pass_offer(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := my_provider_id();
  v_id uuid := try_uuid(p->>'id');
begin
  if v_me is null then raise exception 'To konto nie jest kontem masażysty.'; end if;
  if v_id is not null and not exists (select 1 from pass_offers where id = v_id and provider_id = v_me) then
    raise exception 'Nie ma takiego karnetu w Twojej ofercie.';
  end if;
  return pass_offer_save(p, v_me);
end;
$$;

-- Ukryj / pokaż albo usuń (z historią sprzedaży — do archiwum) swój karnet.
create or replace function therapist_pass_offer_action(p_id uuid, p_action text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := my_provider_id();
begin
  if v_me is null then raise exception 'To konto nie jest kontem masażysty.'; end if;
  if not exists (select 1 from pass_offers where id = p_id and provider_id = v_me and archived_at is null) then
    raise exception 'Nie ma takiego karnetu w Twojej ofercie.';
  end if;
  if p_action = 'show' or p_action = 'hide' then
    update pass_offers set visible = (p_action = 'show'), updated_at = now() where id = p_id;
    return p_action;
  elsif p_action = 'delete' then
    if exists (select 1 from passes where offer_id = p_id) then
      update pass_offers set archived_at = now(), visible = false, updated_at = now() where id = p_id;
      return 'archived';
    end if;
    delete from pass_offers where id = p_id;
    return 'deleted';
  end if;
  raise exception 'Nieznana operacja.';
end;
$$;

-- Masażysta oznacza swój karnet jako opłacony (te same zasady co u właściciela).
create or replace function therapist_mark_pass_paid(p_id uuid, p_with text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  x passes;
begin
  if my_provider_id() is null then raise exception 'To konto nie jest kontem masażysty.'; end if;
  if p_with is null or p_with not in ('cash', 'card', 'transfer', 'blik', 'other') then raise exception 'Zaznacz, jak klient zapłacił.'; end if;
  update passes set status = 'active', paid_with = p_with, paid_at = push_clock(),
         valid_until = voucher_valid_until(push_clock(), valid_months), updated_at = now()
    where id = p_id and provider_id = my_provider_id() and status = 'pending'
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

-- Zakup karnetu w aplikacji → dukaty: karnet masażysty — w portfelu u niego (0026), reszta — Zapiecek.
create or replace function passes_loyalty() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  e record;
begin
  if new.client_id is null then return null; end if;
  if new.paid_at is not null and new.status <> 'cancelled' and (tg_op = 'INSERT' or old.paid_at is null) then
    perform dukat_earn(new.client_id, 'purchase', floor(new.price * (loyalty_settings_for(new.provider_id)->>'earnPerZloty')::numeric)::int, null,
                       'pass:' || new.id, 'Zakup: ' || new.title, null, null, new.provider_id);
  elsif tg_op = 'UPDATE' and new.status = 'cancelled' and old.status <> 'cancelled' then
    for e in select id from dukat_entries where client_id = new.client_id and ref = 'pass:' || new.id and undone_at is null loop
      perform dukat_take_back(e.id, 'Anulowany karnet');
    end loop;
  end if;
  return null;
end;
$$;

-- =====================================================================
revoke execute on function passes_set_provider() from public, anon, authenticated;
revoke execute on function passes_notify_provider() from public, anon, authenticated;
revoke execute on function pass_offer_save(jsonb, uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['therapist_passes()', 'therapist_save_pass_offer(jsonb)', 'therapist_pass_offer_action(uuid, text)',
                           'therapist_mark_pass_paid(uuid, text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
