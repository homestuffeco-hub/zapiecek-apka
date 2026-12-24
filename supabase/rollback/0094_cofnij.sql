-- Cofa 0094 (rola „Recepcja / Menedżer”). Wszystko albo nic. Puszczać przez apply_migration pod nazwą 0094_cofnij.
-- Osoby z tą rolą od razu tracą dostęp (znów są zwykłymi klientami). Kasuje listę tych osób, czekające zaproszenia i historię zmian
-- (tabele desk_staff, desk_invites, change_log); są w nocnej kopii bazy. Rezerwacje, rozliczenia, bony i karnety zostają bez zmian.
-- Telefony z nową aplikacją działają dalej: brak klucza „desk” w app_me = brak roli.
create or replace function pg_temp.cofnij_0094(p_fn regprocedure, variadic p text[]) returns void language plpgsql as $f$
declare
  d text := replace(pg_get_functiondef(p_fn), E'\r', '');
  v_now text;
begin
  for i in 1..cardinality(p) by 2 loop
    v_now := replace(p[i], E'\r', '');
    if (length(d) - length(replace(d, v_now, ''))) / length(v_now) <> 1 then raise exception 'Funkcja % wygląda inaczej niż po 0094. Nic nie zmieniono.', p_fn; end if;
    d := replace(d, v_now, replace(p[i + 1], E'\r', ''));
  end loop;
  execute d;
end $f$;

drop trigger change_log_booking on bookings;
drop trigger change_log_reservation on resource_reservations;
drop trigger change_log_item on booking_items;
drop trigger change_log_voucher on vouchers;
drop trigger change_log_pass on passes;
drop trigger change_log_use on pass_uses;
drop trigger change_log_use on voucher_redemptions;
drop trigger change_log_rental on venue_inquiries;

select pg_temp.cofnij_0094('admin_report(date, date)',
  $x$perform assert_desk('reports');$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_cancel_rental(uuid, text, boolean)',
  $x$perform assert_desk();
  perform desk_not_own_rental(p_id);
  if desk_only() and exists (select 1 from venue_inquiries i join bookings b on b.id = i.booking_id where i.id = p_id and (b.settled_at is not null or upper(i.wanted) <= now())) then
    raise exception 'Rozliczony albo zakończony wynajem odwołuje tylko właściciel.' using errcode = '42501';
  end if;$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_edit_rental(uuid, jsonb)',
  $x$  n.wanted := tstzrange(v_start, v_end, '[)');
  n := desk_rental_after(q, n);$x$, $x$  n.wanted := tstzrange(v_start, v_end, '[)');$x$,
  $x$    n.contact_name := coalesce(desk_keep(btrim(coalesce(p->>'name', '')), q.contact_name), '');$x$, $x$    n.contact_name := btrim(coalesce(p->>'name', ''));$x$,
  $x$perform assert_desk();
  perform desk_no_price(p ? 'price');
  perform desk_not_own_rental(p_id);
  if p ? 'phone' and desk_only() and not desk_can('phones') then raise exception 'Telefon klienta jest ukryty, więc zmienia go tylko właściciel.' using errcode = '42501'; end if;$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_add_rental(jsonb)',
  $x$  v_quote := rental_quote(v_keys, v_people, v_whisks);
  if desk_only() then perform desk_rental_too_long(v_start, v_end, make_interval(hours => (v_quote->>'hours')::int)); end if;$x$, $x$  v_quote := rental_quote(v_keys, v_people, v_whisks);$x$,
  $x$perform assert_desk();
  perform desk_no_price(nullif(btrim(coalesce(p->>'price', '')), '') is not null);$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_accept_inquiry(uuid, timestamp with time zone, timestamp with time zone, numeric, text, boolean)',
  $x$  perform desk_check_accept(q, p_start, p_end);
  v_during := tstzrange(p_start, p_end, '[)');$x$, $x$  v_during := tstzrange(p_start, p_end, '[)');$x$,
  $x$perform assert_desk();
  perform desk_no_price(p_price is not null);
  perform desk_not_own_rental(p_id);$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_update_inquiry(uuid, jsonb)',
  $x$perform assert_desk();
  perform desk_no_price(p ?| array['price', 'ownerNote']);
  perform desk_not_own_rental(p_id);$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_rental_messages()',
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_rental_settings()',
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_inquiries()',
  $x$    )) order by (q.status = 'new') desc$x$, $x$    ) order by (q.status = 'new') desc$x$,
  $x$'ownerNote', case when not desk_only() then q.owner_note end,$x$, $x$'ownerNote', q.owner_note,$x$,
  $x$    select jsonb_agg(desk_view(jsonb_build_object($x$, $x$    select jsonb_agg(jsonb_build_object($x$,
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_undo_pass_use(bigint)',
  $x$return desk_item(pass_json(x, true));$x$, $x$return pass_json(x, true);$x$,
  $x$perform assert_desk('undo');
  perform desk_not_own_pass((select pass_id from pass_uses where id = p_id));$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_use_pass(uuid, integer, text, uuid)',
  $x$  return desk_item(pass_json(x, true));
end;$x$, $x$  return pass_json(x, true);
end;$x$,
  $x$      return desk_item(pass_json(x, true));
    end if;$x$, $x$      return pass_json(x, true);
    end if;$x$,
  $x$perform assert_desk();
  perform desk_not_own_pass(p_id);$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_mark_pass_paid(uuid, text)',
  $x$return desk_item(pass_paid_core(p_id, p_with, auth.uid()));$x$, $x$return pass_paid_core(p_id, p_with, auth.uid());$x$,
  $x$perform assert_desk();
  perform desk_not_own_pass(p_id);$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_sell_pass(jsonb)',
  $x$  return desk_item(pass_json(x, true));
end;$x$, $x$  return pass_json(x, true);
end;$x$,
  $x$  if not found then raise exception 'Wybierz karnet z oferty.'; end if;
  if desk_only() and (not o.visible or o.provider_id is not null) then raise exception 'Tego karnetu nie ma teraz w sprzedaży. Sprzedać go może właściciel.' using errcode = '42501'; end if;$x$, $x$  if not found then raise exception 'Wybierz karnet z oferty.'; end if;$x$,
  $x$if found then return desk_item(pass_json(x, true)); end if;$x$, $x$if found then return pass_json(x, true); end if;$x$,
  $x$perform assert_desk();
  perform desk_not_own(v_client);$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_pass_overview()',
  $x$u.created_at >= v_month), 0)))$x$, $x$u.created_at >= v_month), 0))$x$,
  $x$    select desk_money(jsonb_build_object($x$, $x$    select jsonb_build_object($x$,
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_pass_offers()',
  $x$and o.archived_at is null and (not desk_only() or o.visible and o.provider_id is null))$x$, $x$and o.archived_at is null)$x$,
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_pass(uuid)',
  $x$return desk_item(pass_json(x, true));$x$, $x$return pass_json(x, true);$x$,
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_passes(text, text)',
  $x$(length(v_digits) >= 3 and not v_hide and regexp_replace(coalesce(pr.phone$x$, $x$(length(v_digits) >= 3 and regexp_replace(coalesce(pr.phone$x$,
  $x$(not v_hide and pr.email ilike '%' || v_q || '%')$x$, $x$pr.email ilike '%' || v_q || '%'$x$,
  $x$(length(v_digits) >= 3 and not v_hide and regexp_replace(coalesce(y.holder_phone$x$, $x$(length(v_digits) >= 3 and regexp_replace(coalesce(y.holder_phone$x$,
  $x$jsonb_agg(desk_item(pass_json(x, true)) order by$x$, $x$jsonb_agg(pass_json(x, true) order by$x$,
  $x$desk_name(pr.full_name, v_hide) ilike$x$, $x$pr.full_name ilike$x$,
  $x$desk_name(y.holder_name, v_hide) ilike$x$, $x$y.holder_name ilike$x$,
  $x$'[^0-9]', '', 'g'), '');
  v_hide boolean := desk_only() and not desk_can('phones');
begin$x$, $x$'[^0-9]', '', 'g'), '');
begin$x$,
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_undo_voucher_redemption(bigint)',
  $x$return desk_item(voucher_undo_core(p_id, auth.uid()));$x$, $x$return voucher_undo_core(p_id, auth.uid());$x$,
  $x$perform assert_desk('undo');
  perform desk_not_own_voucher((select voucher_id from voucher_redemptions where id = p_id));$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_redeem_voucher(uuid, numeric, text, uuid)',
  $x$return desk_item(voucher_redeem_core(p_id, p_amount, p_note, auth.uid(), p_request));$x$, $x$return voucher_redeem_core(p_id, p_amount, p_note, auth.uid(), p_request);$x$,
  $x$perform assert_desk();
  perform desk_not_own_voucher(p_id);$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_mark_voucher_paid(uuid, text)',
  $x$return desk_item(voucher_paid_core(p_id, p_with, auth.uid()));$x$, $x$return voucher_paid_core(p_id, p_with, auth.uid());$x$,
  $x$perform assert_desk();
  perform desk_not_own_voucher(p_id);$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('claim_voucher(text)',
  $x$  if not is_owner() and v.holder_id is null and v.buyer_id is distinct from v_uid
     and (desk_can('desk') or v.created_by = v_uid and v.source = 'admin' and v.provider_id is null) then
    return jsonb_build_object('ok', false, 'error', 'Pomagasz w recepcji, więc bon na to konto może przyjąć tylko właściciel.');
  end if;
  update vouchers set holder_id = v_uid,$x$, $x$  update vouchers set holder_id = v_uid,$x$);
select pg_temp.cofnij_0094('admin_sell_voucher(jsonb)',
  $x$return desk_item(voucher_json(v, true));$x$, $x$return voucher_json(v, true);$x$,
  $x$perform assert_desk();
  perform desk_check_sale(p);$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_voucher_overview()',
  $x$r.created_at >= v_month), 0)))$x$, $x$r.created_at >= v_month), 0))$x$,
  $x$    select desk_money(jsonb_build_object($x$, $x$    select jsonb_build_object($x$,
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_voucher_offers()',
  $x$and o.archived_at is null and (not desk_only() or o.visible and o.provider_id is null))$x$, $x$and o.archived_at is null)$x$,
  $x$voucher_offer_json(o) || case when desk_only() then '{}'::jsonb else jsonb_build_object('massagePart', o.massage_part, 'saunaPart', o.sauna_part) end$x$, $x$voucher_offer_json(o) || jsonb_build_object('massagePart', o.massage_part, 'saunaPart', o.sauna_part)$x$,
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_find_voucher(text)',
  $x$return desk_item(voucher_json(v, true), true);$x$, $x$return voucher_json(v, true);$x$,
  $x$if not found then
    if desk_only() then insert into voucher_claim_attempts (user_id) values (auth.uid()); end if;
    return null;
  end if;$x$, $x$if not found then return null; end if;$x$,
  $x$perform assert_desk();
  if desk_only() and (select count(*) from voucher_claim_attempts where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Za dużo błędnych kodów. Spróbuj ponownie za godzinę.';
  end if;$x$, $x$perform assert_owner();$x$,
  $x$ SECURITY DEFINER$x$, $x$ STABLE SECURITY DEFINER$x$);
select pg_temp.cofnij_0094('admin_voucher(uuid)',
  $x$return desk_item(voucher_json(v, true));$x$, $x$return voucher_json(v, true);$x$,
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_vouchers(text, text)',
  $x$(length(v_digits) >= 3 and not v_hide and regexp_replace(coalesce(pr.phone$x$, $x$(length(v_digits) >= 3 and regexp_replace(coalesce(pr.phone$x$,
  $x$(not v_hide and pr.email ilike '%' || v_q || '%')$x$, $x$pr.email ilike '%' || v_q || '%'$x$,
  $x$(length(v_digits) >= 3 and not v_hide and regexp_replace(coalesce(x.buyer_phone$x$, $x$(length(v_digits) >= 3 and regexp_replace(coalesce(x.buyer_phone$x$,
  $x$(length(v_key) >= 4 and case when desk_only() then length(v_key) in (4, 8, 11) and right(x.code_key, 4) = right(v_key, 4) else x.code_key like '%' || v_key || '%' end)$x$, $x$(length(v_key) >= 4 and x.code_key like '%' || v_key || '%')$x$,
  $x$jsonb_agg(desk_item(voucher_json(v, true)) order by$x$, $x$jsonb_agg(voucher_json(v, true) order by$x$,
  $x$desk_name(pr.full_name, v_hide) ilike$x$, $x$pr.full_name ilike$x$,
  $x$desk_name(x.from_name, v_hide) ilike$x$, $x$x.from_name ilike$x$,
  $x$desk_name(x.buyer_name, v_hide) ilike$x$, $x$x.buyer_name ilike$x$,
  $x$desk_name(x.recipient_name, v_hide) ilike$x$, $x$x.recipient_name ilike$x$,
  $x$'[^0-9]', '', 'g'), '');
  v_hide boolean := desk_only() and not desk_can('phones');
begin$x$, $x$'[^0-9]', '', 'g'), '');
begin$x$,
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_find_clients(text)',
  $x$  if desk_only() then
    return desk_view(coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(p.full_name, p.email), 'email', p.email, 'phone', p.phone) order by p.full_name nulls last, p.email)
      from (select * from profiles p
            where p.role <> 'admin' and (desk_name(p.full_name, v_hide) ilike '%' || v_q || '%'
               or desk_can('phones') and (p.email ilike '%' || v_q || '%'
                    or (length(v_digits) >= 3 and regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g') like '%' || v_digits || '%')))
            order by p.full_name nulls last, p.email limit 10) p), '[]'::jsonb));
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id,$x$, $x$  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id,$x$,
  $x$'[^0-9]', '', 'g');
  v_hide boolean := desk_only() and not desk_can('phones');
begin$x$, $x$'[^0-9]', '', 'g');
begin$x$,
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_unsettle_booking(uuid)',
  $x$  if not found or not (can_settle(b.id) or desk_can('desk')) then raise exception 'Nie ma takiej rezerwacji.'; end if;
  if not can_settle(b.id) then perform assert_desk('undo'); end if;
  perform desk_not_own(b.client_id, (select q.client_id from venue_inquiries q where q.booking_id = b.id));
$x$, $x$  if not found or not can_settle(b.id) then raise exception 'Nie ma takiej rezerwacji.'; end if;
$x$);
select pg_temp.cofnij_0094('admin_settle_booking(uuid, numeric, text)',
  $x$and undone_at is null) then
      if v_referrer = auth.uid() and not can_settle(b.id) then
        raise exception 'To osoba z Twojego polecenia. Jej pierwszą wizytę rozlicza właściciel.' using errcode = '42501';
      end if;
      perform dukat_earn(b.client_id, 'referral_friend',$x$, $x$and undone_at is null) then
      perform dukat_earn(b.client_id, 'referral_friend',$x$,
  $x$  if not can_settle(b.id) then perform desk_check_amount(b.id, v_amount); end if;
  if v_amount > 0 and coalesce(p_method, '') not in ($x$, $x$  if v_amount > 0 and coalesce(p_method, '') not in ($x$,
  $x$not (can_settle(b.id) or desk_can('desk')) then raise exception 'Nie ma takiej rezerwacji.'; end if;
  perform desk_not_own(b.client_id, (select q.client_id from venue_inquiries q where q.booking_id = b.id));
$x$, $x$not can_settle(b.id) then raise exception 'Nie ma takiej rezerwacji.'; end if;
$x$);
select pg_temp.cofnij_0094('therapist_add_visit(jsonb)',
  $x$  v_prov uuid := desk_visit_provider(p);$x$, $x$  v_prov uuid := provider_can_manage(p);$x$);
select pg_temp.cofnij_0094('booking_package_info(uuid)',
  $x$not (is_owner() or desk_can('desk') or$x$, $x$not (is_owner() or$x$);
select pg_temp.cofnij_0094('visit_cancel_until(uuid)',
  $x$and (is_owner() or desk_can('desk') or$x$, $x$and (is_owner() or$x$);
select pg_temp.cofnij_0094('cancel_booking(uuid, boolean)',
  $x$  v_other := booking_package_sibling(p_booking);
  if v_owner and desk_only() then
    if exists (select 1 from bookings where id in (p_booking, v_other) and settled_at is not null) then raise exception 'Ta wizyta jest rozliczona — najpierw trzeba cofnąć rozliczenie.'; end if;
    if desk_ended(p_booking) then raise exception 'Ta wizyta już się odbyła. Odwołać może ją tylko właściciel.'; end if;
    if exists (select 1 from venue_inquiries where booking_id = p_booking) then raise exception 'To wynajem — odwołasz go w zapytaniach o wynajem.'; end if;
  end if;
$x$, $x$  v_other := booking_package_sibling(p_booking);
$x$,
  $x$  v_owner boolean := is_owner() or desk_over_booking(p_booking);$x$, $x$  v_owner boolean := is_owner();$x$);
select pg_temp.cofnij_0094('admin_move_evening_booking(uuid, date)',
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_edit_massage(uuid, jsonb)',
  $x$  perform desk_not_own(b.client_id);
  -- a package or a voucher for this massage covers the whole price: another massage would come for free
  if desk_only() and p ?| array['serviceId', 'variantId'] and (b.promotion_id is not null or b.promotion_group is not null
     or exists (select 1 from voucher_redemptions r where r.booking_id = b.id and r.undone_at is null and r.amount is null)) then
    raise exception 'Ta wizyta jest z promocji albo z bonu na usługę. Masaż zmieni w niej tylko właściciel.' using errcode = '42501';
  end if;
  if b.settled_at is not null then$x$, $x$  if b.settled_at is not null then$x$,
  $x$perform assert_desk();
  if p ? 'price' and desk_only() then raise exception 'Cenę wizyty zmienia właściciel.' using errcode = '42501'; end if;$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_edit_booking(uuid, jsonb)',
  $x$set notes = desk_keep(nullif(btrim(coalesce(p->>'note', '')), ''), b.notes) where$x$, $x$set notes = nullif(btrim(coalesce(p->>'note', '')), '') where$x$,
  $x$set booked_for_name = desk_keep(nullif(btrim(coalesce(p->>'forName', '')), ''), b.booked_for_name) where$x$, $x$set booked_for_name = nullif(btrim(coalesce(p->>'forName', '')), '') where$x$,
  $x$  perform desk_not_own(b.client_id);
  perform desk_check_edit(b.id, p);
  -- imię gościa i notatka (każda rezerwacja)
$x$, $x$  -- imię gościa i notatka (każda rezerwacja)
$x$,
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_add_guest(uuid, date, integer, text, text)',
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('admin_session_guests(uuid, date)',
  $x$      where w.session_id = v_session), '[]'::jsonb)
  ));$x$, $x$      where w.session_id = v_session), '[]'::jsonb)
  );$x$,
  $x$  return desk_view(jsonb_build_object(
    'guests', coalesce(($x$, $x$  return jsonb_build_object(
    'guests', coalesce(($x$,
  $x$perform assert_desk();$x$, $x$perform assert_owner();$x$);
select pg_temp.cofnij_0094('app_day_agenda(date)',
  $x$and (v_money or booking_provider(b.id) = v_me)) end
$x$, $x$and (v_owner or booking_provider(b.id) = v_me))
$x$,
  $x$    'revenue', case when v_money or v_me is not null then (
$x$, $x$    'revenue', (
$x$,
  $x$    'tasks', case when is_owner() then$x$, $x$    'tasks', case when v_owner then$x$,
  $x$'end', upper(q.wanted), 'note', b.notes))$x$, $x$'end', upper(q.wanted), 'note', b.notes)$x$,
  $x$      select jsonb_agg(desk_view(jsonb_build_object('bookingId', b.id,
                                          'name',$x$, $x$      select jsonb_agg(jsonb_build_object('bookingId', b.id,
                                          'name',$x$,
  $x$      ), coalesce(rr.provider_id = v_me, false)) order by lower(rr.during), pr.display_name)$x$, $x$      ) order by lower(rr.during), pr.display_name)$x$,
  $x$      select jsonb_agg(desk_view(jsonb_build_object(
        'bookingId', b.id, 'start', lower(rr.during)$x$, $x$      select jsonb_agg(jsonb_build_object(
        'bookingId', b.id, 'start', lower(rr.during)$x$,
  $x$  v_owner boolean := is_owner() or desk_can('desk'); -- the reception sees the whole day (0094)
  v_money boolean := is_owner() or desk_can('reports');$x$, $x$  v_owner boolean := is_owner();$x$);
select pg_temp.cofnij_0094('app_me()',
  $x$'role', pr.role, 'desk', desk_rights(),$x$, $x$'role', pr.role,$x$);
select pg_temp.cofnij_0094('owner_promote(uuid)',
  $x$  if not found then return false; end if;
  delete from desk_staff where user_id = p_user;
  delete from desk_invites where email in (first_identity_email(p_user), (select lower(btrim(email)) from profiles where id = p_user));
  return true;$x$, $x$  return found;$x$);
select pg_temp.cofnij_0094('handle_auth_user()',
  $x$begin perform owner_promote(new.id); perform desk_promote(new.id); exception$x$, $x$begin perform owner_promote(new.id); exception$x$);
select pg_temp.cofnij_0094('handle_auth_signin()',
  $x$begin perform owner_promote(new.id); perform desk_promote(new.id); exception$x$, $x$begin perform owner_promote(new.id); exception$x$);
select pg_temp.cofnij_0094('handle_auth_identity()',
  $x$begin perform owner_promote(new.user_id); perform desk_promote(new.user_id); exception$x$, $x$begin perform owner_promote(new.user_id); exception$x$);

do $do$
declare r record;
begin
  for r in select p.oid::regprocedure::text as fn from pg_proc p where p.pronamespace = 'public'::regnamespace
            and p.proname in ('desk_can', 'desk_only', 'assert_desk', 'desk_not_own', 'desk_over_booking', 'desk_ended', 'desk_rights', 'desk_hide_text', 'desk_name', 'desk_hide', 'desk_view', 'desk_keep', 'desk_item', 'desk_money', 'change_write', 'change_on_booking', 'change_on_reservation', 'change_on_item', 'change_on_voucher', 'change_on_pass', 'change_on_use', 'change_on_rental', 'admin_change_log', 'desk_promote', 'desk_switch', 'admin_desk', 'admin_invite_desk', 'admin_save_desk', 'admin_revoke_desk', 'admin_cancel_desk_invite', 'desk_check_edit', 'desk_visit_provider', 'desk_check_amount', 'desk_client', 'desk_events', 'desk_check_sale', 'desk_not_own_voucher', 'desk_not_own_pass', 'desk_no_price', 'desk_not_own_rental', 'desk_rental_hours', 'desk_rental_too_long', 'desk_check_accept', 'desk_rental_after') loop
    execute 'drop function ' || r.fn;
  end loop;
end $do$;
drop table change_log, desk_invites, desk_staff;
