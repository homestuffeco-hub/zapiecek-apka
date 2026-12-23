-- Vouchers and passes (money): fixes after the audit of 23.12.2026 (docs/AUDYT-BEZPIECZENSTWA-2026-12-23.md, Z29 and plan B2, B3, B5).
-- 1. Z29 / n4-3 (B2). A massage time removed by the owner was deleted, and "on delete set null" left the sold vouchers and passes with an
--    empty time, which means "any time": a 60-minute voucher paid for 120 minutes. The cause is the foreign key, so now the database
--    refuses to delete a time (or a whole massage) that a voucher, a pass, their offers or a promotion point to, and the functions
--    switch it off instead. Changing the minutes of such a time makes a new time and switches the old one off; the prices, breaks and
--    price rules of that position go to the new one, unless the owner moved the minutes between times that stay on the list: then
--    everybody's own price stays with its minutes. Adding the same time again brings the old one back with everything it had: its vouchers
--    work again, and so do the therapists' own prices (also "I do not do this one"), the breaks and the price rules, which the owner sees.
--    An offer for a time that is switched off is not sold in the app (before, it was sold as "any time"); the owner sees timeOff.
-- 2. n2-8 (B3). An answer lost on the way made the phone save the same thing again: a second voucher, pass, entry or redemption.
--    A save may carry its own number (requestId / p_request, a uuid made by the phone). The same number from the same person gives the
--    result of the first save and does nothing again. Two calls at once: the second waits for the first one. No number = as before.
--    A cancelled order and an undone entry forget their number: otherwise the same tap repeated after "Cofnij" would quietly do nothing.
-- 3. n2-6 (B5). Taking back a voucher payment is refused when the visit is settled. When it cancels the sauna evening from a package
--    voucher (0084), the client gets a message and the answer says what was cancelled (cancelledVisit).
-- 4. n2-7 (B5). A pass or a voucher that pays for visits still ahead is not cancelled: the visits have to be cancelled first.
--    The owner's answers get refundAmount (at most how much to give back, a hint and not a payout), futureVisits and paidOnline, and in
--    the history requestId (the phone finds its own save after a lost answer) and bookingCancelled (0088: the client gave the visit up
--    too late, the voucher or the entry stayed used and the owner may give it back).
-- Old apps work with this database without an update: no key and no parameter is removed.
--
-- Changed: service_save (0058), therapist_save_variant (0058), voucher_offer_open (0082), voucher_offer_json (0084), pass_offer_json (0027),
--   app_pass_shop (0087), order_voucher (0087), order_pass (0087), voucher_sell_core (0082), admin_sell_pass (0017),
--   voucher_redeem_core and admin_redeem_voucher (0082, new last parameter), therapist_redeem_voucher (0082),
--   admin_use_pass (0017, new last parameter), voucher_undo_core (0084), voucher_json (0084), pass_json (0027),
--   admin_cancel_pass (0017), admin_cancel_voucher (0015). remove_service, therapist_service_action and admin_delete_event_type keep their
--   text: they already move a massage to the archive when the database refuses to delete it.
-- New, internal: variant_sold, variant_for_minutes, variant_move_settings, variant_off, request_begin, request_forget (triggers),
--   voucher_order_json, pass_order_json, item_future_visits, assert_no_future_visits, item_refund_info.
--
-- Large functions are changed in place, like in 0083, 0088 and 0089: each text must occur exactly once, otherwise the migration stops.
-- When this file is uploaded in parts, every part needs the patch function below at its beginning.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare
  d text := replace(pg_get_functiondef(p_fn), E'\r', '');
  v_old text := replace(p_old, E'\r', '');
begin
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception 'patch %: text not found exactly once: %', p_fn, p_old; end if;
  execute replace(d, v_old, replace(p_new, E'\r', ''));
end $f$;

-- =====================================================================
-- 1. A time or a massage that somebody has paid for is never deleted
-- Not before 0087: without its tables the vouchers would not open, and 0087 uploaded later would take back three functions from here.
do $$ begin
  if to_regclass('public.online_payments') is null then raise exception 'Najpierw wgraj 0087_online_payments, dopiero potem 0090.'; end if;
end $$;
-- All table locks at once and without waiting in the queue: otherwise a client saving at this moment could end in a deadlock, and behind
-- a long read (a backup) everybody would wait.
do $$ begin
  for i in 1..200 loop
    begin lock table vouchers, voucher_offers, passes, pass_offers, promotions, services, service_variants in access exclusive mode nowait; return; exception when lock_not_available then perform pg_sleep(0.05); end;
  end loop;
  raise exception 'Baza jest zajęta. Spróbuj wgrać tę część jeszcze raz.';
end $$;
alter table vouchers drop constraint vouchers_variant_id_fkey, add constraint vouchers_variant_id_fkey foreign key (variant_id) references service_variants(id);
alter table vouchers drop constraint vouchers_service_id_fkey, add constraint vouchers_service_id_fkey foreign key (service_id) references services(id);
alter table voucher_offers drop constraint voucher_offers_variant_id_fkey, add constraint voucher_offers_variant_id_fkey foreign key (variant_id) references service_variants(id);
alter table voucher_offers drop constraint voucher_offers_service_id_fkey, add constraint voucher_offers_service_id_fkey foreign key (service_id) references services(id);
alter table passes drop constraint passes_variant_id_fkey, add constraint passes_variant_id_fkey foreign key (variant_id) references service_variants(id);
alter table pass_offers drop constraint pass_offers_variant_id_fkey, add constraint pass_offers_variant_id_fkey foreign key (variant_id) references service_variants(id);
alter table promotions drop constraint promotions_variant_id_fkey, add constraint promotions_variant_id_fkey foreign key (variant_id) references service_variants(id);

-- Somebody was promised exactly this time.
create or replace function variant_sold(p_variant uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from vouchers where variant_id = p_variant) or exists (select 1 from passes where variant_id = p_variant)
      or exists (select 1 from voucher_offers where variant_id = p_variant) or exists (select 1 from pass_offers where variant_id = p_variant)
      or exists (select 1 from promotions where variant_id = p_variant);
$$;

-- The row to save a time into (null = a new one). p_id = the row the person is editing, null when the time is just being added.
create or replace function variant_for_minutes(p_service uuid, p_provider uuid, p_id uuid, p_minutes int, p_label text) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select v.id from service_variants v where v.id = p_id and v.duration_minutes = p_minutes),
    -- the same time was switched off before: it comes back, so its vouchers and passes work again (also when the same save arrives twice)
    (select v.id from service_variants v
      where v.service_id = p_service and v.provider_id is not distinct from p_provider and not v.active and v.duration_minutes = p_minutes
        and lower(coalesce(v.label, '')) = lower(btrim(coalesce(p_label, ''))) order by variant_sold(v.id) desc, v.sort, v.id limit 1),
    case when not variant_sold(p_id) then p_id end);
$$;

-- The therapists' own prices, the breaks and the price rules stay with the position on the list, as they did when the minutes were changed in place.
-- What the target already has stays, unless the same person has it on the source too.
create or replace function variant_move_settings(p_from uuid, p_to uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  delete from provider_variant_prices t where t.variant_id = p_to and exists (select 1 from provider_variant_prices s where s.variant_id = p_from and s.provider_id = t.provider_id);
  update provider_variant_prices set variant_id = p_to where variant_id = p_from;
  delete from massage_breaks t where t.variant_id = p_to and exists (select 1 from massage_breaks s where s.variant_id = p_from and s.provider_id = t.provider_id);
  update massage_breaks set variant_id = p_to where variant_id = p_from;
  update price_rules set variant_id = p_to where variant_id = p_from;
end;
$$;

-- Removes a time; one with visits, vouchers, passes, offers or promotions is only switched off.
create or replace function variant_off(p_variant uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  delete from service_variants where id = p_variant;
exception when foreign_key_violation then
  update service_variants set active = false where id = p_variant;
end;
$$;

revoke all on function variant_sold(uuid), variant_for_minutes(uuid, uuid, uuid, int, text), variant_move_settings(uuid, uuid), variant_off(uuid) from public, anon, authenticated;

select pg_temp.patch('service_save(jsonb, uuid)', $x$  v_vid uuid;
$x$, $x$  v_vid uuid;
  v_old uuid;
  v_was uuid[];         -- 0090: the times that were on the list before this save
  v_from uuid[] := '{}'; -- the row of each saved time before (null = just added) and now
$x$);
select pg_temp.patch('service_save(jsonb, uuid)', $x$  for v in select x from jsonb_array_elements(v_variants) x order by (x->>'minutes')::int loop
$x$, $x$  -- 0090: first every time that is not coming back unchanged goes off, so a sold time removed and added again in one save comes back
  v_was := array(select x.id from service_variants x where x.service_id = v_id and x.provider_id is null and x.active);
  update service_variants x set active = false
   where x.service_id = v_id and x.provider_id is null
     and not exists (select 1 from jsonb_array_elements(v_variants) e where try_uuid(e->>'id') = x.id and (e->>'minutes')::int = x.duration_minutes);
  for v in select x from jsonb_array_elements(v_variants) x order by (x->>'minutes')::int loop
$x$);
select pg_temp.patch('service_save(jsonb, uuid)', $x$    v_vid := try_uuid(v->>'id');
    if v_vid is not null and exists (select 1 from service_variants where id = v_vid and service_id = v_id) then$x$,
  $x$    v_old := (select x.id from service_variants x where x.id = try_uuid(v->>'id') and x.service_id = v_id);
    -- 0090: other minutes than those somebody paid for = a new time, the old one is switched off below
    v_vid := variant_for_minutes(v_id, null, v_old, (v->>'minutes')::int, v->>'label');
    if v_vid = any(v_keep) then v_vid := null; end if; -- that row is already another time of this save (30 and 45 changed to 45 and 60)
    if v_vid is not null then$x$);
select pg_temp.patch('service_save(jsonb, uuid)', $x$      returning id into v_vid;
    end if;
$x$, $x$      returning id into v_vid;
    end if;
    v_from := array_append(v_from, v_old);
$x$);
select pg_temp.patch('service_save(jsonb, uuid)', $x$  update service_variants set active = false
   where service_id = v_id and not (id = any(v_keep)) and provider_id is null
     and exists (select 1 from booking_items bi where bi.variant_id = service_variants.id);
  delete from service_variants
   where service_id = v_id and not (id = any(v_keep)) and provider_id is null
     and not exists (select 1 from booking_items bi where bi.variant_id = service_variants.id);
$x$, $x$  -- after the loop, when it is known which rows stay: a time that was on the list keeps its settings, a new one takes them from the row that goes off
  for i in 1 .. cardinality(v_keep) loop
    if not (v_from[i] = any(v_keep)) and not (v_keep[i] = any(v_was)) then perform variant_move_settings(v_from[i], v_keep[i]); end if;
  end loop;
  for v_old in select x.id from service_variants x where x.service_id = v_id and not (x.id = any(v_keep)) and x.provider_id is null loop
    perform variant_off(v_old);
  end loop;
$x$);

select pg_temp.patch('therapist_save_variant(jsonb)', $x$  v_var uuid := try_uuid(p->>'variantId');
$x$, $x$  v_var uuid := try_uuid(p->>'variantId');
  v_old uuid;
$x$);
select pg_temp.patch('therapist_save_variant(jsonb)', $x$  if v_var is null then
    insert into service_variants$x$, $x$  v_old := v_var; -- 0090: other minutes than those somebody paid for = a new time, the old one is switched off
  v_var := variant_for_minutes(v_service, v_id, v_old, v_min, null);
  if v_var is null then
    insert into service_variants$x$);
select pg_temp.patch('therapist_save_variant(jsonb)', $x$    delete from provider_variant_prices where provider_id = v_id and variant_id = v_var;
  end if;
$x$, $x$    delete from provider_variant_prices where provider_id = v_id and variant_id = v_var;
  end if;
  if v_old <> v_var then
    perform variant_move_settings(v_old, v_var);
    perform variant_off(v_old);
  end if;
$x$);

-- An offer for a time that is switched off: the client could not book it, so the app does not sell it. timeOff tells the owner why.
create or replace function voucher_offer_open(o voucher_offers) returns boolean language sql stable security definer set search_path = public as $$
  select (o.variant_id is null or exists (select 1 from service_variants x where x.id = o.variant_id and x.active))
    and (o.provider_id is null
      or (exists (select 1 from providers pr where pr.id = o.provider_id and pr.active)
        and (o.kind <> 'service'
             or (provider_does_service(o.provider_id, o.service_id)
                 and exists (select 1 from services s where s.id = o.service_id and s.archived_at is null)
                 and (o.variant_id is null or provider_offers_variant(o.provider_id, o.variant_id))))));
$$;
select pg_temp.patch('app_pass_shop()', $x$o.visible and o.archived_at is null)$x$,
  $x$o.visible and o.archived_at is null
                          and (o.variant_id is null or exists (select 1 from service_variants x where x.id = o.variant_id and x.active)))$x$);
select pg_temp.patch('voucher_offer_json(voucher_offers)', $x$'minutes', (select sv.duration_minutes from service_variants sv where sv.id = o.variant_id));$x$,
  $x$'minutes', (select sv.duration_minutes from service_variants sv where sv.id = o.variant_id))
    || case when exists (select 1 from service_variants sv where sv.id = o.variant_id and not sv.active) then '{"timeOff": true}'::jsonb else '{}'::jsonb end;$x$);
select pg_temp.patch('pass_offer_json(pass_offers)', $x$'therapistColor', (select pr.color from providers pr where pr.id = o.provider_id));$x$,
  $x$'therapistColor', (select pr.color from providers pr where pr.id = o.provider_id))
    || case when exists (select 1 from service_variants v where v.id = o.variant_id and not v.active) then '{"timeOff": true}'::jsonb else '{}'::jsonb end;$x$);

-- =====================================================================
-- 2. The number of a save
-- All table locks at once and without waiting in the queue: otherwise a client saving at this moment could end in a deadlock, and behind
-- a long read (a backup) everybody would wait.
do $$ begin
  for i in 1..200 loop
    begin lock table vouchers, passes, pass_uses, voucher_redemptions in access exclusive mode nowait; return; exception when lock_not_available then perform pg_sleep(0.05); end;
  end loop;
  raise exception 'Baza jest zajęta. Spróbuj wgrać tę część jeszcze raz.';
end $$;
alter table vouchers add column if not exists request_id uuid;
alter table passes add column if not exists request_id uuid;
alter table pass_uses add column if not exists request_id uuid;
alter table voucher_redemptions add column if not exists request_id uuid;
-- together with the person: somebody else's number is simply another number
create unique index if not exists vouchers_request on vouchers (created_by, request_id) where request_id is not null;
create unique index if not exists passes_request on passes (created_by, request_id) where request_id is not null;
create unique index if not exists pass_uses_request on pass_uses (created_by, request_id) where request_id is not null;
create unique index if not exists voucher_redemptions_request on voucher_redemptions (created_by, request_id) where request_id is not null;

-- True when the save has a number. From here to the end of the transaction the same number of the same person waits, so the caller's next
-- query already sees the row of the first save.
create or replace function request_begin(p_who uuid, p_request uuid) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if p_who is null or p_request is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('request:' || p_who || ':' || p_request, 0));
  return true;
end;
$$;

-- "Cofnij" or a cancelled order ends the save: the same number may come again (the phone keeps it when the first answer got lost).
create or replace function request_forget() returns trigger language plpgsql set search_path = public as $$
begin
  new.request_id := null;
  return new;
end;
$$;
revoke all on function request_forget() from public, anon, authenticated;
create trigger vouchers_request_forget before update of status on vouchers for each row when (new.status = 'cancelled' and new.request_id is not null) execute function request_forget();
create trigger passes_request_forget before update of status on passes for each row when (new.status = 'cancelled' and new.request_id is not null) execute function request_forget();
create trigger pass_uses_request_forget before update of undone_at on pass_uses for each row when (new.undone_at is not null and new.request_id is not null) execute function request_forget();
create trigger voucher_redemptions_request_forget before update of undone_at on voucher_redemptions for each row when (new.undone_at is not null and new.request_id is not null) execute function request_forget();

-- What a client gets after ordering (0087), the same for the first and for a repeated call.
create or replace function voucher_order_json(v vouchers) returns jsonb language sql stable security definer set search_path = public as $$
  select voucher_json(v, false) || case when v.status = 'pending' and v.pay_choice = 'transfer' then jsonb_build_object('transfer', jsonb_build_object(
      'name', s->>'transferName', 'account', s->>'transferAccount', 'title', 'Bon nr ' || v.number, 'amount', v.value)) else '{}'::jsonb end
  from voucher_settings() s;
$$;
create or replace function pass_order_json(x passes) returns jsonb language sql stable security definer set search_path = public as $$
  select pass_json(x, false) || case when x.status = 'pending' and x.pay_choice = 'transfer' then jsonb_build_object('transfer', jsonb_build_object(
      'name', s->>'transferName', 'account', s->>'transferAccount', 'title', 'Karnet nr ' || x.number, 'amount', x.price)) else '{}'::jsonb end
  from voucher_settings() s;
$$;
revoke all on function request_begin(uuid, uuid), voucher_order_json(vouchers), pass_order_json(passes) from public, anon, authenticated;

-- a voucher ordered in the app
select pg_temp.patch('order_voucher(jsonb)', $x$  v_who text;
begin
$x$, $x$  v_who text;
  v_req uuid := try_uuid(p->>'requestId');
begin
$x$);
select pg_temp.patch('order_voucher(jsonb)', $x$raise exception 'Zaloguj się, żeby zamówić bon.'; end if;
$x$, $x$raise exception 'Zaloguj się, żeby zamówić bon.'; end if;
  if request_begin(v_uid, v_req) then
    select * into v from vouchers where created_by = v_uid and request_id = v_req;
    if found then return voucher_order_json(v); end if;
  end if;
$x$);
select pg_temp.patch('order_voucher(jsonb)', $x$status, source, pay_choice, valid_months, recipient_name, from_name, message, buyer_id, created_by)$x$,
  $x$status, source, pay_choice, valid_months, recipient_name, from_name, message, buyer_id, created_by, request_id)$x$);
select pg_temp.patch('order_voucher(jsonb)', $x$'Życzenia'), v_uid, v_uid)
      returning * into v;
  else$x$, $x$'Życzenia'), v_uid, v_uid, v_req)
      returning * into v;
  else$x$);
select pg_temp.patch('order_voucher(jsonb)', $x$                          recipient_name, from_name, message, buyer_id, created_by)$x$,
  $x$                          recipient_name, from_name, message, buyer_id, created_by, request_id)$x$);
select pg_temp.patch('order_voucher(jsonb)', $x$'Życzenia'), v_uid, v_uid)
      returning * into v;
  end if;$x$, $x$'Życzenia'), v_uid, v_uid, v_req)
      returning * into v;
  end if;$x$);
select pg_temp.patch('order_voucher(jsonb)', $x$  return voucher_json(v, false) || case when v_choice = 'transfer' then jsonb_build_object('transfer', jsonb_build_object(
      'name', s->>'transferName', 'account', s->>'transferAccount', 'title', 'Bon nr ' || v.number, 'amount', v.value)) else '{}'::jsonb end;$x$,
  $x$  return voucher_order_json(v);$x$);

-- a pass ordered in the app
select pg_temp.patch('order_pass(jsonb)', $x$  v_who text;
begin
$x$, $x$  v_who text;
  v_req uuid := try_uuid(p->>'requestId');
begin
$x$);
select pg_temp.patch('order_pass(jsonb)', $x$raise exception 'Zaloguj się, żeby kupić karnet.'; end if;
$x$, $x$raise exception 'Zaloguj się, żeby kupić karnet.'; end if;
  if request_begin(v_uid, v_req) then
    select * into x from passes where created_by = v_uid and request_id = v_req;
    if found then return pass_order_json(x); end if;
  end if;
$x$);
select pg_temp.patch('order_pass(jsonb)', $x$location_id = current_location() and visible and archived_at is null;$x$,
  $x$location_id = current_location() and visible and archived_at is null
    and (variant_id is null or exists (select 1 from service_variants sv where sv.id = pass_offers.variant_id and sv.active));$x$);
select pg_temp.patch('order_pass(jsonb)', $x$status, source, pay_choice, valid_months, created_by)$x$, $x$status, source, pay_choice, valid_months, created_by, request_id)$x$);
select pg_temp.patch('order_pass(jsonb)', $x$'pending', 'app', v_choice, o.valid_months, v_uid)$x$, $x$'pending', 'app', v_choice, o.valid_months, v_uid, v_req)$x$);
select pg_temp.patch('order_pass(jsonb)', $x$  return pass_json(x, false) || case when v_choice = 'transfer' then jsonb_build_object('transfer', jsonb_build_object(
      'name', s->>'transferName', 'account', s->>'transferAccount', 'title', 'Karnet nr ' || x.number, 'amount', x.price)) else '{}'::jsonb end;$x$,
  $x$  return pass_order_json(x);$x$);

-- a voucher sold by the owner or by a therapist (admin_sell_voucher: p.requestId, therapist_sell_voucher: p.sale.requestId)
select pg_temp.patch('voucher_sell_core(jsonb, uuid, uuid)', $x$  v_id uuid;
begin
$x$, $x$  v_id uuid;
  v_req uuid := try_uuid(p_sale->>'requestId');
begin
  if request_begin(p_by, v_req) then
    select id into v_id from vouchers where created_by = p_by and request_id = v_req;
    if found then return v_id; end if;
  end if;
$x$);
select pg_temp.patch('voucher_sell_core(jsonb, uuid, uuid)', $x$buyer_phone, note, created_by, provider_id)$x$, $x$buyer_phone, note, created_by, provider_id, request_id)$x$);
select pg_temp.patch('voucher_sell_core(jsonb, uuid, uuid)', $x$'Notatka'), p_by, p_provider)$x$, $x$'Notatka'), p_by, p_provider, v_req)$x$);

-- a pass sold by the owner
select pg_temp.patch('admin_sell_pass(jsonb)', $x$  x passes;
begin
  perform assert_owner();
$x$, $x$  x passes;
  v_req uuid := try_uuid(p->>'requestId');
begin
  perform assert_owner();
  if request_begin(auth.uid(), v_req) then
    select * into x from passes where created_by = auth.uid() and request_id = v_req;
    if found then return pass_json(x, true); end if;
  end if;
$x$);
select pg_temp.patch('admin_sell_pass(jsonb)', $x$holder_name, holder_phone, note, created_by)$x$, $x$holder_name, holder_phone, note, created_by, request_id)$x$);
select pg_temp.patch('admin_sell_pass(jsonb)', $x$'Notatka'), auth.uid())$x$, $x$'Notatka'), auth.uid(), v_req)$x$);

-- an entry taken off at the desk: the same text with a new last parameter, then the old version goes
select pg_temp.patch('admin_use_pass(uuid, integer, text)', $x$p_note text DEFAULT NULL::text)$x$, $x$p_note text DEFAULT NULL::text, p_request uuid DEFAULT NULL::uuid)$x$);
drop function admin_use_pass(uuid, integer, text);
select pg_temp.patch('admin_use_pass(uuid, integer, text, uuid)', $x$  perform assert_owner();
$x$, $x$  perform assert_owner();
  if request_begin(auth.uid(), p_request) then
    select y.* into x from pass_uses u join passes y on y.id = u.pass_id where u.created_by = auth.uid() and u.request_id = p_request;
    if found then
      if x.id <> p_id then raise exception 'Ten numer zapisu był już użyty przy innym karnecie. Otwórz karnet jeszcze raz.'; end if;
      return pass_json(x, true);
    end if;
  end if;
$x$);
select pg_temp.patch('admin_use_pass(uuid, integer, text, uuid)', $x$insert into pass_uses (pass_id, entries, note, created_by) values (x.id, p_entries, nullif(btrim(p_note), ''), auth.uid());$x$,
  $x$insert into pass_uses (pass_id, entries, note, created_by, request_id) values (x.id, p_entries, nullif(btrim(p_note), ''), auth.uid(), p_request);$x$);
revoke all on function admin_use_pass(uuid, integer, text, uuid) from public, anon;
grant execute on function admin_use_pass(uuid, integer, text, uuid) to authenticated;

-- a voucher used at the desk or at the therapist's
select pg_temp.patch('voucher_redeem_core(uuid, numeric, text, uuid)', $x$p_actor uuid)$x$, $x$p_actor uuid, p_request uuid DEFAULT NULL::uuid)$x$);
drop function voucher_redeem_core(uuid, numeric, text, uuid);
select pg_temp.patch('voucher_redeem_core(uuid, numeric, text, uuid, uuid)', $x$begin
  -- the row lock$x$, $x$begin
  if request_begin(p_actor, p_request) then
    select x.* into v from voucher_redemptions r join vouchers x on x.id = r.voucher_id where r.created_by = p_actor and r.request_id = p_request;
    if found then
      if v.id <> p_id then raise exception 'Ten numer zapisu był już użyty przy innym bonie. Otwórz bon jeszcze raz.'; end if;
      return voucher_json(v, true);
    end if;
  end if;
  -- the row lock$x$);
select pg_temp.patch('voucher_redeem_core(uuid, numeric, text, uuid, uuid)', $x$(voucher_id, amount, note, created_by) values (v.id, null, nullif(btrim(p_note), ''), p_actor)$x$,
  $x$(voucher_id, amount, note, created_by, request_id) values (v.id, null, nullif(btrim(p_note), ''), p_actor, p_request)$x$);
select pg_temp.patch('voucher_redeem_core(uuid, numeric, text, uuid, uuid)', $x$(voucher_id, amount, note, created_by) values (v.id, v_amt, nullif(btrim(p_note), ''), p_actor)$x$,
  $x$(voucher_id, amount, note, created_by, request_id) values (v.id, v_amt, nullif(btrim(p_note), ''), p_actor, p_request)$x$);
revoke all on function voucher_redeem_core(uuid, numeric, text, uuid, uuid) from public, anon, authenticated;

drop function admin_redeem_voucher(uuid, numeric, text);
create or replace function admin_redeem_voucher(p_id uuid, p_amount numeric default null, p_note text default null, p_request uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  return voucher_redeem_core(p_id, p_amount, p_note, auth.uid(), p_request);
end;
$$;
revoke all on function admin_redeem_voucher(uuid, numeric, text, uuid) from public, anon;
grant execute on function admin_redeem_voucher(uuid, numeric, text, uuid) to authenticated;
select pg_temp.patch('therapist_redeem_voucher(jsonb)', $x$p->>'note', auth.uid());$x$, $x$p->>'note', auth.uid(), try_uuid(p->>'requestId'));$x$);

-- =====================================================================
-- 3. Taking back a voucher payment (0084). Used by the owner and by the therapist.
create or replace function voucher_undo_core(p_redemption bigint, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r voucher_redemptions;
  v vouchers;
  b bookings; -- the visit paid with the voucher
  e bookings; -- the sauna evening from the same voucher
  s bookings; -- a package given up late: the evening that stayed was cheaper by this payment (0088)
  v_out jsonb := '{}'::jsonb;
begin
  select * into b from bookings where id = (select booking_id from voucher_redemptions where id = p_redemption) for update;
  if b.status = 'cancelled' then
    select * into s from bookings where promotion_group = b.promotion_group and id <> b.id and not promotion_main and status in ('pending', 'confirmed') for update;
  end if;
  -- read only now: the payment may have been undone while we waited for the booking
  select * into r from voucher_redemptions where id = p_redemption for update;
  if not found or r.undone_at is not null then raise exception 'Nie ma czego cofać.'; end if;
  select * into v from vouchers where id = r.voucher_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiego bonu.'; end if;
  if v.status = 'cancelled' then raise exception 'Ten bon jest anulowany.'; end if;
  if b.settled_at is not null then raise exception 'Ta wizyta jest już rozliczona — najpierw cofnij rozliczenie.'; end if;
  if s.settled_at is not null then raise exception 'Wieczór w saunie z tego pakietu jest już rozliczony — najpierw cofnij jego rozliczenie.'; end if;
  if r.booking_id is not null and v.evening_booking_id is not null then
    select * into e from bookings where id = v.evening_booking_id for update;
    perform voucher_release_evening(v.id);
    if e.status in ('pending', 'confirmed') and exists (select 1 from bookings where id = e.id and status = 'cancelled') then
      v_out := jsonb_build_object('cancelledVisit', jsonb_build_object('id', e.id, 'title', booking_title(e.id), 'start', booking_start(e.id)));
      if e.client_id is distinct from p_actor then
        perform visit_tell(e.id, 'Rezerwacja odwołana', 'To wejście było z bonu, a płatność bonem została cofnięta'
          || case when booking_start(b.id) > now() then '. ' || coalesce(booking_title(b.id), 'Masaż') || ', '
               || to_char(booking_start(b.id) at time zone push_tz(), 'DD.MM, HH24:MI') || ', zostaje bez zmian, zapłacisz na miejscu' else '' end, null, true, false);
      end if;
    end if;
  end if;
  update voucher_redemptions set undone_at = now() where id = r.id;
  update vouchers set balance = case when kind = 'amount' then balance + r.amount else balance end, status = 'active', updated_at = now()
    where id = v.id returning * into v;
  perform package_evening_alone(s.id);
  return voucher_json(v, true) || v_out;
end;
$$;

-- =====================================================================
-- 4. Cancelling a voucher or a pass
-- Visits paid with this voucher or pass that are still ahead; also the evening booked from a package voucher (0084).
-- plpgsql, like item_refund_info: the plan is kept between calls, and the lists in the Panel call it up to 200 times.
create or replace function item_future_visits(p_item uuid, out o_count int, out o_next timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  select count(*)::int, min(q.at) into o_count, o_next from (
    select coalesce(booking_start(b.id), (select min(lower(rr.during)) from resource_reservations rr where rr.booking_id = b.id and rr.active)) as at
      from bookings b
     where b.status in ('pending', 'confirmed') and b.settled_at is null and b.id in (
       select u.booking_id from pass_uses u where u.pass_id = p_item and u.undone_at is null
       union all select r.booking_id from voucher_redemptions r where r.voucher_id = p_item and r.undone_at is null
       union all select v.evening_booking_id from vouchers v where v.id = p_item)) q
   where q.at > now();
end;
$$;

-- p_what: „karnet” or „bon”. Called after the row is locked: a payment made at the same moment is already visible.
create or replace function assert_no_future_visits(p_item uuid, p_what text) returns void language plpgsql stable security definer set search_path = public as $$
declare
  f record;
begin
  select * into f from item_future_visits(p_item);
  if f.o_count > 0 then
    raise exception '% opłacone są przyszłe wizyty: %, najbliższa %. Najpierw odwołaj wizyty, potem anuluj %.',
      case p_what when 'karnet' then 'Tym karnetem' else 'Tym bonem' end, f.o_count, to_char(f.o_next at time zone push_tz(), 'DD.MM.YYYY, HH24:MI'), p_what;
  end if;
end;
$$;

-- p_left = the value still unused. Money that went back to the client online is taken off it. An online payment counts when it started this
-- order (0087: no problem) or when the owner started the order because of it; a double payment is settled separately.
create or replace function item_refund_info(p_item uuid, p_left numeric) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_back numeric;
  v_online boolean;
begin
  select coalesce(sum(o.refund_amount) filter (where o.refund_status in ('requested', 'pending', 'done')), 0), count(*) > 0 into v_back, v_online
    from online_payments o
   where (o.voucher_id = p_item or o.pass_id = p_item) and o.status = 'paid'
     and (o.problem is null or o.problem = 'item_cancelled' or (o.problem in ('amount', 'activation') and o.refund_status is null));
  return jsonb_build_object('refundAmount', greatest(0, p_left - v_back), 'futureVisits', (item_future_visits(p_item)).o_count, 'paidOnline', v_online);
end;
$$;
revoke all on function item_future_visits(uuid), assert_no_future_visits(uuid, text), item_refund_info(uuid, numeric) from public, anon, authenticated;

-- The owner's answers. bookingId in the history: the screen can tell a payment for a booking from one at the desk.
select pg_temp.patch('voucher_json(vouchers, boolean)', $x$'at', r.created_at, 'undone', r.undone_at is not null)$x$,
  $x$'at', r.created_at, 'undone', r.undone_at is not null, 'bookingId', case when p_owner then r.booking_id end,
                                          'requestId', case when p_owner then r.request_id end,
                                          'bookingCancelled', case when p_owner then (select true from bookings b where b.id = r.booking_id and b.status = 'cancelled') end)$x$);
select pg_temp.patch('voucher_json(vouchers, boolean)', $x$           when v.holder_id = auth.uid() then 'received' else 'bought' end end
  ));$x$, $x$           when v.holder_id = auth.uid() then 'received' else 'bought' end end
  )) || case when p_owner then item_refund_info(v.id, case
      when v.paid_at is null or v.source = 'reward' then 0
      when v.kind = 'amount' then least(v.balance, v.value)
      when exists (select 1 from voucher_redemptions r where r.voucher_id = v.id and r.undone_at is null) then 0
      else v.value end) else '{}'::jsonb end;$x$);
select pg_temp.patch('pass_json(passes, boolean)', $x$'note', case when p_owner then u.note end,$x$, $x$'note', case when p_owner then u.note end,
        'requestId', case when p_owner then u.request_id end,
        'bookingCancelled', case when p_owner then (select true from bookings b where b.id = u.booking_id and b.status = 'cancelled') end,$x$);
select pg_temp.patch('pass_json(passes, boolean)', $x$(p_owner or u.undone_at is null)), '[]'::jsonb)
  ));$x$, $x$(p_owner or u.undone_at is null)), '[]'::jsonb)
  )) || case when p_owner then item_refund_info(p.id, case when p.paid_at is null then 0
      else round(p.price * pass_left(p.id) / p.entries_total, 2) end) else '{}'::jsonb end;$x$);

select pg_temp.patch('admin_cancel_pass(uuid, text)', $x$  select status into v_was from passes where id = p_id and location_id = current_location() for update;
$x$, $x$  select status into v_was from passes where id = p_id and location_id = current_location() for update;
  if v_was in ('active', 'used') then perform assert_no_future_visits(p_id, 'karnet'); end if;
$x$);
select pg_temp.patch('admin_cancel_voucher(uuid, text)', $x$  select status into v_was from vouchers where id = p_id and location_id = current_location() for update;
$x$, $x$  select status into v_was from vouchers where id = p_id and location_id = current_location() for update;
  if v_was in ('active', 'used') then perform assert_no_future_visits(p_id, 'bon'); end if;
$x$);
