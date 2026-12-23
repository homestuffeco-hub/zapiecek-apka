-- Visits and events: fixes after the audit of 23.12.2026 (docs/AUDYT-BEZPIECZENSTWA-2026-12-23.md, Z12, Z14, Z20, Z26).
-- 1. Z12 / b-1 (B1), a2-7. The builder's rule of 23.12.2026: a client cancels a massage or an event at least 3 hours before; later not
--    in the app, and the payment, voucher or pass entry is lost. The owner can always cancel.
--    Until now a client could cancel minutes before the start (or an evening in progress) and get the voucher, pass or dukaty back.
--    - massage_rules: defaults cancelHours 3 and cancelEnforce true. A value saved by the owner wins, also null and "off".
--    - cancel_booking: the window covers events too; a settled booking and a paid or packaged evening in progress are never cancelled
--      by the client; the row is locked before the checks. An evening alone has no window, an unpaid one in progress can be cancelled.
--    - unpay_booking_voucher, unpay_booking_dukaty: the same window. Otherwise a client who is too late to cancel takes the voucher or
--      the dukaty off the visit, does not come and loses nothing.
--    - admin_edit_booking: a client's massage cannot lose its therapist (it had no start then, so no rule could guard it).
--    - booking_cancel_until: one place that knows the last moment. When we move an event, its guests have at least 24 hours to give the
--      ticket back (the terms, point 7), otherwise an evening moved to "in two hours" could not be cancelled by anybody.
--    - bookings.late_cancel: the client gave the visit up after that moment. Written when it happens, so later changes of the rules do not
--      rewrite the history, and a visit cancelled by us is never held against the client. With such a cancellation the voucher or the pass
--      entry does not come back (dukaty do, as the terms say). cancel_booking and therapist_cancel_visit get p_by_client: the client called
--      and gave the visit up. Without it (old apps) everything comes back, as before.
--    - delete_my_account, profiles_before_delete: deleting the account just before a visit is a late cancellation too. A visit that has
--      started or is settled stays as it is (it was cancelled: the voucher came back and the income fell).
--    - visit_cancel_until: the same moment for the Panel, which then asks who gives the visit up.
--    - admin_client_flags: bookings get cancelledAt and lateCancel, the card gets lateCancels. Nothing is blocked automatically.
-- 2. Z14 / n3-1, n4-1, n4-2, vn4-1. Guests were not told about a cancelled or moved event.
--    - admin_remove_event: one message per person before cancelling, the answer adds notified and toCall. Called again (the first answer
--      was lost on the way) it gives the same people once more and tells nobody twice (sessions.cancelled_at).
--    - admin_save_event: a new start or end of a future event = "Zmiana terminu" and new reminders. It still returns the uuid (old apps
--      read it), so the owner's screen reads the people from admin_event_contacts.
--    - cancel_booking by the owner: a message to the client.
-- 3. Z20 / a2-5, va2-1. A name of any length went into bookings: at most 80 characters in book_appointment and session_book,
--    a guard on the table (not valid: old rows are not checked now), shortened in staff_booking_notice and handle_auth_user.
-- 4. Z26 / n1-1, n1-2. Reminders were written at night and sent at 7:00 with the wrong "jutro", also after the visit was cancelled.
--    push_run_automations writes them only in the sending hours (and says "call us" when it is too late to cancel in the app),
--    staff_booking_notice uses a date late in the evening, and waiting
--    r24 / r2 / cf messages are withdrawn when a booking is cancelled (trigger) or moved (reset_booking_reminders). At 7:00 a massage at
--    8:30 got two reminders at once: now only "2 hours before".
-- Old apps work with this database without an update: no key and no parameter is removed.
--
-- Changed: massage_rules (0072), cancel_booking (0072 + 0083, new last parameter), therapist_cancel_visit (0061 + 0076, new last parameter),
--   bookings_return_vouchers (0020), bookings_return_pass_entries (0017), bookings_cancel_package (0049), app_my_bookings (0083),
--   delete_my_account and profiles_before_delete (0064), unpay_booking_voucher (0084), unpay_booking_dukaty (0021), visit_tell (0076),
--   admin_edit_booking (0056 + 0084), admin_unsettle_booking (0026), admin_client_flags (0078), admin_remove_event (0007), admin_save_event (0056), book_appointment
--   (0077 + 0078), session_book (0083), staff_booking_notice (0050), handle_auth_user (0030), reset_booking_reminders (0049),
--   push_run_automations (0076).
-- New: booking_cancel_until, booking_keeps_payment, booking_kept_text, package_evening_alone, assert_unpay_in_time, event_people, event_contacts, event_tell,
--   bookings_cancel_reminders (internal), admin_event_contacts (owner), visit_cancel_until (owner, the visit's therapist);
--   sessions.moved_at, sessions.cancelled_at, bookings.late_cancel.
--
-- Large functions are changed in place, like in 0083: each text must occur exactly once, otherwise the migration stops.
-- Line ends are made equal first, because the files may have been saved with \r\n. create or replace keeps the grants.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare
  d text := replace(pg_get_functiondef(p_fn), E'\r', '');
  v_old text := replace(p_old, E'\r', '');
begin
  if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception 'patch %: text not found exactly once: %', p_fn, p_old; end if;
  execute replace(d, v_old, replace(p_new, E'\r', ''));
end $f$;

-- =====================================================================
-- 1. Cancelling: the default rule
create or replace function massage_rules() returns jsonb language sql stable security definer set search_path = public as $$
  select '{"breakMin": 30, "stepMin": 30, "leadMin": 120, "cancelHours": 3, "maxAheadDays": 180, "maxOpen": 8, "eventMaxSeats": 20, "anyPerson": true, "cancelEnforce": true}'::jsonb
    || coalesce((select settings->'massage' from locations where id = current_location()), '{}'::jsonb);
$$;

-- The message about a cancelled visit also works for a booking without a therapist (an evening, an event).
select pg_temp.patch('visit_tell(uuid, text, text, text, boolean, boolean)', $x$|| v_when || ', ' || v_name || coalesce($x$, $x$|| v_when || coalesce(', ' || v_name, '') || coalesce($x$);

-- =====================================================================
-- 1. Cancelling: who, until when
-- All table locks at once and without waiting in the queue: otherwise a client saving at this moment could end in a deadlock, and behind
-- a long read (a backup) everybody would wait.
do $$ begin
  for i in 1..200 loop
    begin lock table sessions, bookings in access exclusive mode nowait; return; exception when lock_not_available then perform pg_sleep(0.05); end;
  end loop;
  raise exception 'Baza jest zajęta. Spróbuj wgrać tę część jeszcze raz.';
end $$;
alter table sessions add column if not exists moved_at timestamptz; -- when we last changed the date of an event with guests
alter table sessions add column if not exists cancelled_at timestamptz; -- when we cancelled the event, the same moment as in its bookings
alter table bookings add column if not exists late_cancel boolean not null default false; -- the client gave it up after booking_cancel_until

-- The last moment for a client to cancel: cancelHours before the massage or the event, in a package before the earlier of them; null = no
-- such moment (no hours set, or an evening alone). Tickets bought before we moved the event: at least 24 hours from the change, up to the start.
create or replace function booking_cancel_until(p_booking uuid) returns timestamptz language sql stable security definer set search_path = public as $$
  select least(booking_massage_start(p_booking) - h.before, booking_massage_start(h.other) - h.before,
    (select min(case when s.moved_at > b.created_at then greatest(s.starts_at - h.before, least(s.starts_at, s.moved_at + interval '24 hours'))
                     else s.starts_at - h.before end)
       from bookings b join booking_items bi on bi.booking_id = b.id join sessions s on s.id = bi.session_id
      where b.id in (p_booking, h.other) and s.kind = 'event'))
  from (select make_interval(hours => nullif(massage_rules()->>'cancelHours', '')::int) as before, booking_package_sibling(p_booking) as other) h
  where h.before is not null;
$$;

-- A late cancellation: the voucher or the pass entry stays used, unless the owner does not watch the hours (cancelEnforce off).
create or replace function booking_keeps_payment(b bookings) returns boolean language sql stable security definer set search_path = public as $$
  select b.late_cancel and coalesce((massage_rules()->>'cancelEnforce')::boolean, false);
$$;
-- The same in words for the client, asked before cancelling; null = there is no voucher and no pass on this booking or on the rest of the package.
create or replace function booking_kept_text(p_booking uuid) returns text language sql stable security definer set search_path = public as $$
  select 'Odwołanie w ostatniej chwili: ' || case when x.pass then 'wejście z karnetu' else 'płatność bonem' end || ' nie wraca. Masz ważny powód? Zadzwoń do nas'
  from (select bool_or(booking_pass(b.id) is not null) as pass, bool_or(booking_voucher(b.id) is not null) as voucher
          from bookings b where b.id in (p_booking, booking_package_sibling(p_booking))) x
  where (x.pass or x.voucher) and coalesce((massage_rules()->>'cancelEnforce')::boolean, false);
$$;
revoke all on function booking_cancel_until(uuid), booking_keeps_payment(bookings), booking_kept_text(uuid) from public, anon, authenticated;

-- For the Panel, before cancelling. null = no such moment, or somebody else's visit.
create or replace function visit_cancel_until(p_booking uuid) returns timestamptz language sql stable security definer set search_path = public as $$
  select booking_cancel_until(b.id) from bookings b
  where b.id = p_booking and b.location_id = current_location() and (is_owner() or booking_provider(b.id) = my_provider_id());
$$;
revoke all on function visit_cancel_until(uuid) from public, anon;
grant execute on function visit_cancel_until(uuid) to authenticated;

select pg_temp.patch('bookings_return_vouchers()', $x$perform booking_return_vouchers(new.id);$x$,
  $x$if not booking_keeps_payment(new) then perform booking_return_vouchers(new.id); end if;$x$);
select pg_temp.patch('bookings_return_pass_entries()', $x$begin
  with u as$x$, $x$begin
  if booking_keeps_payment(new) then return null; end if;
  with u as$x$);
-- the other part of a package goes the same way
select pg_temp.patch('bookings_cancel_package()', $x$set status = 'cancelled', cancelled_at = now() where id = s.id$x$,
  $x$set status = 'cancelled', cancelled_at = now(), late_cancel = new.late_cancel where id = s.id$x$);
-- An evening in progress that stays without its massage costs the usual price (0049), less what the client has just lost on the voucher that
-- paid for the package: otherwise the sauna would be paid twice. Lost = a payment for the cancelled massage that nobody has undone, not today's
-- setting: the owner may switch it off later the same evening. Called again when the number of people changes, when the evening's settlement is
-- undone and when the owner gives that voucher back anyway (0090). It does nothing as long as the massage is still on.
create or replace function package_evening_alone(p_evening uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_lost numeric;
begin
  select coalesce(sum(coalesce(r.amount, 'Infinity')), 0) into v_lost -- no amount = a voucher for the whole package
    from bookings e join bookings m on m.promotion_group = e.promotion_group and m.id <> e.id
    join voucher_redemptions r on r.booking_id = m.id and r.undone_at is null
   where e.id = p_evening and m.status = 'cancelled';
  update booking_items bi set unit_price = case when v_lost = 'Infinity' then 0 else q.price - least(q.price, round(v_lost / bi.seats, 2)) end
    from (select i.id, coalesce(se.price, (select price from services where id = se.service_id),
                                (select round(pr.price / pr.evening_seats, 2) from promotions pr where pr.id = e.promotion_id)) as price
            from bookings e join booking_items i on i.booking_id = e.id join sessions se on se.id = i.session_id
           where e.id = p_evening and not e.promotion_main
             and exists (select 1 from bookings m where m.promotion_group = e.promotion_group and m.id <> e.id and m.status = 'cancelled')) q
   where bi.id = q.id;
end;
$$;
revoke all on function package_evening_alone(uuid) from public, anon, authenticated;
select pg_temp.patch('bookings_cancel_package()', $x$      update booking_items bi
        set unit_price = coalesce(se.price, (select price from services where id = se.service_id),
                                  (select round(pr.price / pr.evening_seats, 2) from promotions pr where pr.id = s.promotion_id))
        from sessions se where se.id = bi.session_id and bi.booking_id = s.id;$x$, $x$      if not booking_keeps_payment(new) then perform booking_return_vouchers(new.id); end if; -- before the price: it counts what is lost
      perform package_evening_alone(s.id);$x$);
select pg_temp.patch('admin_unsettle_booking(uuid)', $x$payment = 'unpaid' where id = b.id;$x$, $x$payment = 'unpaid' where id = b.id;
  perform package_evening_alone(b.id); -- settled for 0 before its massage was cancelled$x$);
select pg_temp.patch('admin_edit_booking(uuid, jsonb)', $x$      where id = v_item.id;
    if v_new_session$x$, $x$      where id = v_item.id;
    perform package_evening_alone(b.id);
    if v_new_session$x$);
-- otherwise a client two hours before a visit deletes the account, gets the voucher back and books again with a new one
select pg_temp.patch('delete_my_account()', $x$set status = 'cancelled', cancelled_at = now() where id in (select id from future)$x$,
  $x$set status = 'cancelled', cancelled_at = now(), late_cancel = coalesce(now() > booking_cancel_until(id), false)
        or coalesce(booking_start(booking_package_sibling(id)) <= now(), false) where id in (select id from future)$x$);
select pg_temp.patch('delete_my_account()', $x$where b.client_id = v_uid and b.status in ('pending', 'confirmed')
      and (exists$x$, $x$where b.client_id = v_uid and b.status in ('pending', 'confirmed') and b.settled_at is null and coalesce(booking_start(b.id) > now(), true)
      and (exists$x$);
select pg_temp.patch('profiles_before_delete()', $x$set status = 'cancelled', cancelled_at = now() where id in (select id from future)$x$,
  $x$set status = 'cancelled', cancelled_at = now(), late_cancel = coalesce(now() > booking_cancel_until(id), false)
        or coalesce(booking_start(booking_package_sibling(id)) <= now(), false) where id in (select id from future)$x$);
select pg_temp.patch('profiles_before_delete()', $x$where b.client_id = v_uid and b.status in ('pending', 'confirmed')
      and (exists$x$, $x$where b.client_id = v_uid and b.status in ('pending', 'confirmed') and b.settled_at is null and coalesce(booking_start(b.id) > now(), true)
      and (exists$x$);
-- the app shows "Odwołaj" until this moment; old apps count it themselves
select pg_temp.patch('app_my_bookings()', $x$'packageMassageStart', booking_massage_start(booking_package_sibling(b.id))$x$,
  $x$'packageMassageStart', booking_massage_start(booking_package_sibling(b.id)),
      'cancelUntil', booking_cancel_until(b.id)$x$);

-- p_by_client: the owner cancels because the client called and gave the visit up. Left out = the visit is cancelled by us.
drop function cancel_booking(uuid);
create or replace function cancel_booking(p_booking uuid, p_by_client boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_owner boolean := is_owner();
  b bookings;
  v_other uuid;           -- the other part of a package, if it is still on
  v_start timestamptz;
  v_rules jsonb := massage_rules();
  v_hours int;
  v_massage timestamptz;  -- the massage of this booking or of the other part (0083)
  v_event timestamptz;    -- the same for an event
  v_until timestamptz;
  v_late boolean;
  v_also text;
begin
  -- the lock comes first: a payment or a settlement made at the same moment is seen by the checks below; both parts of a package,
  -- always the main one first, so two calls at once wait for each other instead of a deadlock
  perform 1 from bookings where id in (p_booking, booking_package_sibling(p_booking)) order by promotion_main desc, id for update;
  select * into b from bookings where id = p_booking;
  if not found or b.status not in ('pending', 'confirmed') or not (v_owner or coalesce(b.client_id = auth.uid(), false)) then
    raise exception 'Nie ma takiej rezerwacji albo jest już odwołana.';
  end if;
  v_other := booking_package_sibling(p_booking);
  v_until := booking_cancel_until(p_booking);
  v_late := (not v_owner or coalesce(p_by_client, false)) and coalesce(now() > v_until, false);

  if not v_owner then
    if b.settled_at is not null then
      raise exception 'Ta wizyta jest już rozliczona, więc nie odwołasz jej w aplikacji. Zadzwoń do nas.';
    end if;
    if exists (select 1 from bookings where id = v_other and settled_at is not null) then
      raise exception 'Część tego pakietu jest już rozliczona, więc nie odwołasz go w aplikacji. Zadzwoń do nas.';
    end if;
    select least(
      (select min(lower(rr.during)) from resource_reservations rr where rr.booking_id = p_booking and rr.provider_id is not null),
      (select min(case when s.kind = 'sauna_evening' then s.ends_at - interval '2 hours' else s.starts_at end)
         from booking_items bi join sessions s on s.id = bi.session_id where bi.booking_id = p_booking)
    ) into v_start;
    if v_start is not null and now() >= v_start then
      raise exception 'Tej rezerwacji nie można już odwołać w aplikacji — zadzwoń do nas.';
    end if;
    if coalesce(booking_start(v_other) <= now(), false) then
      raise exception 'Część tego pakietu już się odbyła — zmianę załatwisz telefonicznie.';
    end if;
    -- an evening in progress: paid or in a package = the entry is used; an unpaid one still gives the seats back
    if coalesce(booking_start(p_booking) <= now(), false)
       and (v_other is not null or booking_pass(p_booking) is not null or booking_voucher(p_booking) is not null or booking_dukaty(p_booking) is not null) then
      raise exception 'Ten wieczór już się zaczął, więc nie odwołasz tego wejścia w aplikacji. Zadzwoń do nas.';
    end if;
    -- the window (0072, 0083, events since 0088); an evening alone has none
    if v_late and coalesce((v_rules->>'cancelEnforce')::boolean, false) then
      v_hours := nullif(v_rules->>'cancelHours', '')::int;
      v_massage := least(booking_massage_start(p_booking), booking_massage_start(v_other));
      select min(s.starts_at) into v_event from booking_items bi join sessions s on s.id = bi.session_id
        where bi.booking_id in (p_booking, v_other) and s.kind = 'event';
      if v_event < v_massage or v_massage is null then
        if booking_massage_start(p_booking) is not null then
          raise exception 'To pakiet z wydarzeniem. Odwołanie w aplikacji jest możliwe do % h przed wydarzeniem. Teraz zadzwoń do nas.', v_hours;
        end if;
        raise exception 'Odwołanie w aplikacji jest możliwe do % h przed wydarzeniem. Teraz zadzwoń do nas.', v_hours;
      end if;
      if booking_massage_start(p_booking) is null then
        raise exception 'To pakiet z masażem. Odwołanie w aplikacji jest możliwe do % h przed masażem. Teraz zadzwoń do nas.', v_hours;
      end if;
      raise exception 'Odwołanie w aplikacji jest możliwe do % h przed wizytą. Teraz zadzwoń do nas.', v_hours;
    end if;
  elsif b.client_id is distinct from auth.uid() and booking_start(p_booking) is not null then
    -- the owner cancels somebody's booking: one message, also about the other part (the trigger bookings_cancel_package cancels it)
    select 'Odwołana jest też druga część pakietu: ' || coalesce(booking_title(s.id) || ', ', '') || to_char(booking_start(s.id) at time zone push_tz(), 'DD.MM, HH24:MI')
      into v_also from bookings s
      where s.id = v_other and s.status in ('pending', 'confirmed') and s.settled_at is null and booking_start(s.id) > now();
    perform visit_tell(p_booking, case when booking_kind(p_booking) = 'masaz' then 'Wizyta odwołana' else 'Rezerwacja odwołana' end,
      nullif(concat_ws('. ', v_also, case when v_late then booking_kept_text(p_booking) end), ''), null, true, false);
  end if;

  update bookings set status = 'cancelled', cancelled_at = now(), late_cancel = v_late
    where id = p_booking and status in ('pending', 'confirmed');
  update resource_reservations set active = false where booking_id = p_booking;
end;
$$;
revoke all on function cancel_booking(uuid, boolean) from public, anon;
grant execute on function cancel_booking(uuid, boolean) to authenticated;

-- The same for a massage cancelled in the Panel by the therapist or by the owner.
drop function therapist_cancel_visit(uuid, text, boolean);
create or replace function therapist_cancel_visit(p_booking uuid, p_client_note text default null, p_notify boolean default null, p_by_client boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare
  b bookings := visit_for_edit(p_booking);
  v_note text := nullif(btrim(coalesce(p_client_note, '')), '');
  v_late boolean := coalesce(p_by_client, false) and coalesce(now() > booking_cancel_until(p_booking), false);
begin
  if length(v_note) > 300 then raise exception 'Wiadomość do klienta może mieć najwyżej 300 znaków.'; end if;
  if b.promotion_group is not null and not is_owner() then raise exception 'Ta wizyta jest w pakiecie z sauną — odwołuje ją właściciel Zapiecka.'; end if;
  perform visit_tell(b.id, 'Wizyta odwołana', case when v_late then booking_kept_text(b.id) end, v_note, p_notify, false); -- obsługę zawiadamia wyzwalacz (0022)
  update bookings set status = 'cancelled', cancelled_at = now(), late_cancel = v_late where id = b.id;
  update resource_reservations set active = false where booking_id = b.id;
end;
$$;
revoke all on function therapist_cancel_visit(uuid, text, boolean, boolean) from public, anon;
grant execute on function therapist_cancel_visit(uuid, text, boolean, boolean) to authenticated;

-- A massage without a therapist has no start for the client (booking_start), so no rule and no message works for it.
select pg_temp.patch('admin_edit_booking(uuid, jsonb)',
  $x$else m.provider_id end;$x$,
  $x$else m.provider_id end;
    if v_prov is null and m.provider_id is not null and b.client_id is not null then raise exception 'Wybierz masażystę. Wizyta klienta musi mieć przypisaną osobę.'; end if;$x$);

-- =====================================================================
-- 1. Taking a voucher or dukaty off a visit: the same window as cancel_booking, and like there an evening alone has none
create or replace function assert_unpay_in_time(p_booking uuid) returns void language plpgsql stable security definer set search_path = public as $$
declare
  v_rules jsonb := massage_rules();
begin
  if is_owner() then return; end if;
  -- the evening of a package is already on, whatever the hours are: the package cannot be cancelled any more, so the voucher stays too
  if booking_start(booking_package_sibling(p_booking)) <= now() then
    raise exception 'Część tego pakietu już się zaczęła, więc płatności nie zmienisz w aplikacji. Zadzwoń do nas.';
  end if;
  if coalesce((v_rules->>'cancelEnforce')::boolean, false) and now() > booking_cancel_until(p_booking) then
    raise exception 'Zmiana płatności w aplikacji jest możliwa do % h przed wizytą. Teraz zadzwoń do nas.', v_rules->>'cancelHours';
  end if;
end;
$$;
revoke all on function assert_unpay_in_time(uuid) from public, anon, authenticated;
select pg_temp.patch('unpay_booking_voucher(uuid)', $x$    raise exception 'Wizyta już się zaczęła — zmianę płatności załatwisz w recepcji.';
  end if;
$x$, $x$    raise exception 'Wizyta już się zaczęła — zmianę płatności załatwisz w recepcji.';
  end if;
  perform assert_unpay_in_time(p_booking);
$x$);
select pg_temp.patch('unpay_booking_dukaty(uuid)', $x$    raise exception 'Wizyta już się zaczęła — zmianę płatności załatwisz w recepcji.';
  end if;
$x$, $x$    raise exception 'Wizyta już się zaczęła — zmianę płatności załatwisz w recepcji.';
  end if;
  perform assert_unpay_in_time(p_booking);
$x$);

-- =====================================================================
-- 1. The client's history: late cancellations
select pg_temp.patch('admin_client_flags(uuid)', $x$'price', booking_price(x.id))$x$,
  $x$'price', booking_price(x.id),
                                          'cancelledAt', case when x.status = 'cancelled' then x.cancelled_at end, 'lateCancel', x.status = 'cancelled' and x.late_cancel)$x$);
select pg_temp.patch('admin_client_flags(uuid)', $x$b.settled_at, b.created_at, booking_start(b.id) as start$x$,
  $x$b.settled_at, b.created_at, booking_start(b.id) as start, b.cancelled_at, b.late_cancel$x$);
-- both parts of a package are cancelled at the same moment = one cancellation
select pg_temp.patch('admin_client_flags(uuid)', $x$    'settings', client_settings());$x$,
  $x$    'lateCancels', (select count(distinct b.cancelled_at)::int from bookings b where b.client_id = p_client and b.status = 'cancelled' and b.late_cancel),
    'settings', client_settings());$x$);

-- =====================================================================
-- 2. People of an event
-- Active bookings of an event, or those cancelled together with it. massage_at: the massage of the same package that is cancelled together with the ticket
-- (the same conditions as in the trigger bookings_cancel_package). The phone of a guest without an account is in the note (admin_add_guest).
create or replace function event_people(p_session uuid)
returns table (booking_id uuid, client_id uuid, seats int, name text, phone text, massage_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.id, b.client_id, coalesce(sum(bi.seats), 0)::int, coalesce(nullif(btrim(b.booked_for_name), ''), nullif(btrim(p.full_name), ''), 'Gość'),
         coalesce(b.contact_phone, btrim(substring(b.notes from '^tel\. ([^·\n]+)')), nullif(btrim(p.phone), '')),
         (select min(booking_massage_start(m.id)) from bookings m
          where m.promotion_group = b.promotion_group and m.id <> b.id and m.status in ('pending', 'confirmed') and m.settled_at is null
            and booking_massage_start(m.id) > now())
  from sessions s join booking_items bi on bi.session_id = s.id join bookings b on b.id = bi.booking_id left join profiles p on p.id = b.client_id
  where s.id = p_session and (b.status in ('pending', 'confirmed') or (s.cancelled and b.status = 'cancelled' and b.cancelled_at = s.cancelled_at))
  group by b.id, p.id;
$$;
revoke all on function event_people(uuid) from public, anon, authenticated;

-- guests: people (seats); notified: accounts whose phone shows the message before the event starts; toCall: everybody else, so the owner
-- rings them (no account, no notifications on the phone, or a message that leaves at 7:00, after the start); inPackage: accounts that lose
-- a massage too. After the event there is nobody to tell.
create or replace function event_contacts(p_session uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with s as (
    select ends_at > push_clock() as on_time,
           push_in_window('info') or ((l.at::date + case when l.at::time < time '07:00' then 0 else 1 end) + time '07:00') at time zone push_tz() < starts_at as in_time
      from sessions, lateral (select push_clock() at time zone push_tz() as at) l where id = p_session
  ), g as (
    select p.*, s.on_time, s.in_time and exists (select 1 from push_tokens t where t.user_id = p.client_id and t.disabled_at is null) as reached
      from s, event_people(p_session) p
  )
  select jsonb_build_object(
    'guests', coalesce(sum(g.seats), 0)::int,
    'notified', count(distinct g.client_id) filter (where g.on_time and g.reached),
    'toCall', coalesce(jsonb_agg(jsonb_build_object('name', g.name, 'phone', g.phone, 'seats', g.seats) order by g.name, g.booking_id) filter (where g.on_time and not g.reached), '[]'::jsonb),
    'inPackage', count(distinct g.client_id) filter (where g.on_time and g.massage_at is not null))
  from g;
$$;
revoke all on function event_contacts(uuid) from public, anon, authenticated;

-- For the owner's screen: before saving or removing an event, and after a change of its date.
create or replace function admin_event_contacts(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  if not exists (select 1 from sessions where id = p_session and kind = 'event') then raise exception 'Nie ma takiego wydarzenia.'; end if;
  return event_contacts(p_session);
end;
$$;
revoke all on function admin_event_contacts(uuid) from public, anon;
grant execute on function admin_event_contacts(uuid) to authenticated;

-- One message per person: p_change = 'cancel' (call it before the bookings are cancelled) or 'move' (after the new date is saved).
-- The dates are written in full, because a message from the night leaves at 7:00 ("info" in push_in_window).
create or replace function event_tell(p_session uuid, p_change text) returns void
language plpgsql security definer set search_path = public as $$
declare
  s sessions;
  r record;
  v_what text;
  v_key text := p_session || ':';
  v_now text := ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  select * into s from sessions where id = p_session;
  if not found or s.ends_at <= push_clock() then return; end if;
  v_what := '„' || coalesce(s.title, 'Wydarzenie') || '”';
  -- an earlier change of the date that still waits for the morning is out of date now
  update push_messages set status = 'inbox', note = 'nieaktualne: nowsza zmiana wydarzenia'
    where status = 'queued' and dedupe_key like 'evm:' || v_key || '%';
  for r in select p.client_id, min(p.massage_at) as massage_at from event_people(p_session) p where p.client_id is not null group by p.client_id loop
    if p_change = 'cancel' then
      perform push_personal(r.client_id, 'info', 'Wydarzenie odwołane',
        v_what || ' (' || (time_text_vars(s.starts_at, true)->>'kiedy') || ') się nie odbędzie. Twój bilet jest anulowany.'
          || coalesce(' Masaż z tego pakietu (' || (time_text_vars(r.massage_at, true)->>'kiedy') || ') też jest odwołany.', ''),
        '/konto', 'evx:' || v_key || r.client_id || v_now);
    else
      perform push_personal(r.client_id, 'info', 'Zmiana terminu',
        v_what || ' ma nowy termin: ' || (time_text_vars(s.starts_at, true)->>'kiedy') || ', koniec o ' || to_char(s.ends_at at time zone push_tz(), 'HH24:MI')
          || '. Twój bilet przechodzi na ten termin.',
        '/konto', 'evm:' || v_key || r.client_id || v_now);
    end if;
  end loop;
end;
$$;
revoke all on function event_tell(uuid, text) from public, anon, authenticated;

-- =====================================================================
-- 2. A cancelled or moved event
create or replace function admin_remove_event(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s sessions;
  n int;
  v_people jsonb;
begin
  perform assert_owner();
  select * into s from sessions where id = p_id and kind = 'event' for update;
  if not found then raise exception 'Nie ma takiego wydarzenia.'; end if;
  if not exists (select 1 from booking_items where session_id = p_id) then
    delete from sessions where id = p_id; -- lista oczekujących znika razem z nim
    return jsonb_build_object('deleted', true, 'cancelledBookings', 0, 'notified', 0, 'toCall', '[]'::jsonb);
  end if;
  -- before the bookings are cancelled: afterwards nobody would know what was in a package
  v_people := event_contacts(p_id);
  if s.cancelled and s.cancelled_at is not null then -- already done, the first answer was lost on the way
    select count(*) into n from event_people(p_id);
    return jsonb_build_object('deleted', false, 'cancelledBookings', n, 'notified', v_people->'notified', 'toCall', v_people->'toCall');
  end if;
  perform event_tell(p_id, 'cancel');
  with c as (
    update bookings b set status = 'cancelled', cancelled_at = now()
    where b.status in ('pending', 'confirmed')
      and exists (select 1 from booking_items bi where bi.booking_id = b.id and bi.session_id = p_id)
    returning b.id)
  select count(*) into n from c;
  update sessions set cancelled = true, cancelled_at = now() where id = p_id;
  delete from waitlist where session_id = p_id;
  return jsonb_build_object('deleted', false, 'cancelledBookings', n, 'notified', v_people->'notified', 'toCall', v_people->'toCall');
end;
$$;

select pg_temp.patch('admin_save_event(jsonb)', $x$with_rental = v_with
    where id = v_id;$x$, $x$with_rental = v_with
    where id = v_id;
  -- guests learn about a new date and get new reminders (0088)
  if (v_start <> s.starts_at or v_end <> s.ends_at) and v_start > push_clock() then
    update sessions set moved_at = now() where id = v_id; -- booking_cancel_until
    perform event_tell(v_id, 'move');
    perform reset_booking_reminders(g.booking_id) from event_people(v_id) g;
  end if;$x$);

-- =====================================================================
-- 3. Names
-- the new rule and the new trigger (4.) need the whole table for a moment: not in the queue, like above
do $$ begin
  for i in 1..200 loop
    begin lock table bookings in access exclusive mode nowait; return; exception when lock_not_available then perform pg_sleep(0.05); end;
  end loop;
  raise exception 'Baza jest zajęta. Spróbuj wgrać tę część jeszcze raz.';
end $$;
select pg_temp.patch('book_appointment(uuid, uuid, uuid, timestamptz, uuid[], text, uuid, uuid)',
  $x$perform client_blocked_check();$x$,
  $x$perform client_blocked_check();
  if length(btrim(coalesce(p_for_name, ''))) > 80 then raise exception 'Imię i nazwisko: najwyżej 80 znaków.'; end if;$x$);
select pg_temp.patch('book_appointment(uuid, uuid, uuid, timestamptz, uuid[], text, uuid, uuid)',
  $x$values (res.location_id, auth.uid(), p_for_name,$x$, $x$values (res.location_id, auth.uid(), nullif(btrim(coalesce(p_for_name, '')), ''),$x$);
select pg_temp.patch('session_book(uuid, int, uuid, text, text, text, boolean, int)',
  $x$begin
  -- blokada wiersza$x$, $x$begin
  if length(btrim(coalesce(p_for_name, ''))) > 80 then raise exception 'Imię i nazwisko: najwyżej 80 znaków.'; end if;
  -- blokada wiersza$x$);
-- 120, not 80: a rental writes the company name here (rental_booking_sync). Not on profiles: the name from Google must not stop a sign-in.
-- Longer names from before (the notes and the account keep the rest): a row that breaks the rule could not be changed or cancelled any more.
update bookings set booked_for_name = left(booked_for_name, 120) where length(booked_for_name) > 120;
alter table bookings add constraint bookings_booked_for_name_check check (length(booked_for_name) <= 120) not valid;

select pg_temp.patch('staff_booking_notice(uuid, text)',
  $x$select coalesce(nullif(btrim(b.booked_for_name), ''), nullif(btrim(p.full_name), ''), 'Gość')$x$,
  $x$select left(coalesce(nullif(btrim(b.booked_for_name), ''), nullif(btrim(p.full_name), ''), 'Gość'), 80)$x$);
select pg_temp.patch('handle_auth_user()',
  $x$nullif(btrim(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '')), '')$x$,
  $x$nullif(btrim(left(btrim(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '')), 80)), '')$x$);

-- =====================================================================
-- 4. Night: reminders are written in the sending hours only, so "dziś" and "jutro" are true when they leave
select pg_temp.patch('push_run_automations()', $x$if push_automation_on('reminder_24h') then$x$, $x$if push_automation_on('reminder_24h') and push_in_window('reminder') then$x$);
select pg_temp.patch('push_run_automations()', $x$if push_automation_on('reminder_2h') then$x$, $x$if push_automation_on('reminder_2h') and push_in_window('reminder') then$x$);
select pg_temp.patch('push_run_automations()', $x$if push_automation_on('waitlist') then$x$, $x$if push_automation_on('waitlist') and push_in_window('waitlist') then$x$);
-- one reminder: the shorter one is about to leave too
select pg_temp.patch('push_run_automations()', $x$        and t.starts_at - t.created_at >= interval '6 hours'
$x$, $x$        and t.starts_at - t.created_at >= interval '6 hours'
        and not (t.session_id is null and t.starts_at <= v_now + interval '2 hours' and push_automation_on('reminder_2h'))
$x$);
-- "Odwołaj w aplikacji" is not true any more when the last moment has passed (a visit booked in the evening for the next morning)
select pg_temp.patch('push_run_automations()', $x$      perform push_personal(r.client_id, 'reminder', m->>'title', m->>'body', '/konto', 'r24:' || r.booking_id);$x$,
  $x$      if coalesce((massage_rules()->>'cancelEnforce')::boolean, false) and v_now > booking_cancel_until(r.booking_id) then
        m := m || jsonb_build_object('body', replace(m->>'body', 'odwołaj w aplikacji', 'zadzwoń do nas'));
      end if;
      perform push_personal(r.client_id, 'reminder', m->>'title', m->>'body', '/konto', 'r24:' || r.booking_id);$x$);
-- The staff message is written at once: late in the evening with a date (the same limit as in client_booking_confirm).
select pg_temp.patch('staff_booking_notice(uuid, text)', $x$v_when := pl_when(v_start);$x$,
  $x$v_when := time_text_vars(v_start, (push_clock() at time zone push_tz())::time >= time '21:50')->>'kiedy';$x$);

-- Waiting messages about the old date are withdrawn; the sent r24 / r2 give their key back, so the new date gets its own.
create or replace function reset_booking_reminders(p_booking uuid) returns void
language sql security definer set search_path = public as $$
  update push_messages set status = 'inbox', note = 'nieaktualne: wizyta zmieniona'
    where status = 'queued' and dedupe_key in ('r24:' || p_booking, 'r2:' || p_booking, 'cf:' || p_booking);
  update push_messages set dedupe_key = dedupe_key || ':' || id
    where dedupe_key in ('r24:' || p_booking, 'r2:' || p_booking);
$$;

-- A trigger, because several functions cancel bookings. The message about the cancellation has another key (visit:, evx:), so it stays.
create or replace function bookings_cancel_reminders() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update push_messages set status = 'inbox', note = 'nieaktualne: wizyta odwołana'
    where status = 'queued' and dedupe_key in ('r24:' || new.id, 'r2:' || new.id, 'cf:' || new.id);
  return null;
end;
$$;
revoke all on function bookings_cancel_reminders() from public, anon, authenticated;
create trigger bookings_cancel_reminders after update of status on bookings for each row
  when (new.status = 'cancelled' and old.status is distinct from 'cancelled') execute function bookings_cancel_reminders();
