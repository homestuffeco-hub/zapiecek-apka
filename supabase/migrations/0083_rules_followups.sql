-- Small bugs confirmed on 22.12.2026, the database part (points 3, 7 and 10 of the list; the rest is in the app).
-- 1. A promotion for a group larger than eventMaxSeats (0072) could not be booked: book_promotion went through the client path.
--    session_book gets a last optional parameter p_max and book_promotion passes the number of people the owner set.
--    The total per client on one date stays guarded (by the larger of the two numbers).
-- 2. With cancelEnforce on, cancelling the sauna part of a package skipped the cancellation window of its massage, although
--    bookings_cancel_package cancels both parts. The window now looks at the massage of either part. app_my_bookings gets
--    packageMassageStart, so the app hides the button in time (older apps ignore the key and get the message from here).
-- 3. Closing a weekday left days with only a hand-set limit open without a word: admin_save_sauna_settings returns keptByHand.
-- Old apps work with this database without an update.
--
-- The functions are changed in place, like in 0061 and 0078, because their latest text is not in one file (0061 and 0078 patched
-- book_promotion). So this migration also keeps its order with 0077-0082. Changed functions:
--   session_book (0072), book_promotion (0057 + 0061 + 0078), cancel_booking (0072), app_my_bookings (0049),
--   admin_save_sauna_settings (0080).
-- Each text must occur exactly once, otherwise the migration stops. create or replace keeps the grants.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception 'patch %: text not found exactly once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $f$;

-- =====================================================================
-- Seats: the owner's number of people in a promotion
-- A new last parameter = a new function; the old one goes, calls with seven arguments work as before.
select pg_temp.patch('session_book(uuid, int, uuid, text, text, text, boolean)', 'p_by_owner boolean)', 'p_by_owner boolean, p_max integer default null)');
drop function session_book(uuid, int, uuid, text, text, text, boolean);
revoke all on function session_book(uuid, int, uuid, text, text, text, boolean, int) from public, anon, authenticated;
select pg_temp.patch('session_book(uuid, int, uuid, text, text, text, boolean, int)',
  $x$v_max int := (massage_rules()->>'eventMaxSeats')::int;$x$,
  $x$v_max int := greatest((massage_rules()->>'eventMaxSeats')::int, p_max); -- p_max: people in a promotion (0083), null = the rule$x$);

-- The seats are booked directly, so the two date rules of book_sauna_evening are repeated here.
select pg_temp.patch('book_promotion(uuid, uuid, uuid, timestamptz, date, text, uuid, int, numeric)',
  $x$if p_evening is null then raise exception 'Wybierz wieczór w saunie.'; end if;$x$,
  $x$if p_evening is null then raise exception 'Wybierz wieczór w saunie.'; end if;
    if p_evening < (now() at time zone push_tz())::date then raise exception 'Ten wieczór już minął.'; end if;
    if p_evening > (now() at time zone push_tz())::date + 180 then raise exception 'Zapisy są otwarte na pół roku do przodu.'; end if;$x$);
-- A query does not see the row it has just created: for the first booking of an evening "s" was empty, so a massage
-- "before the evening" was not checked. Two steps instead of one.
select pg_temp.patch('book_promotion(uuid, uuid, uuid, timestamptz, date, text, uuid, int, numeric)', $x$  v_day date;$x$, $x$  v_day date;
  v_evening uuid;$x$);
select pg_temp.patch('book_promotion(uuid, uuid, uuid, timestamptz, date, text, uuid, int, numeric)',
  $x$select * into s from sessions where id = ensure_sauna_evening(p_evening);$x$,
  $x$v_evening := ensure_sauna_evening(p_evening);
    select * into s from sessions where id = v_evening;$x$);
select pg_temp.patch('book_promotion(uuid, uuid, uuid, timestamptz, date, text, uuid, int, numeric)',
  $x$v_ev := case when pr.event_mode <> 'none' then book_session(p_event, v_seats, p_for_name) else book_sauna_evening(p_evening, v_seats, p_for_name) end;$x$,
  $x$v_ev := session_book(s.id, v_seats, auth.uid(), p_for_name, null, 'app', false, v_seats); -- s = the chosen event or evening$x$);

-- =====================================================================
-- Cancelling a package
-- Start of the massage in a booking (null = no massage, or no booking); internal.
create or replace function booking_massage_start(p_booking uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select min(lower(rr.during)) from resource_reservations rr where rr.booking_id = p_booking and rr.provider_id is not null;
$$;
revoke all on function booking_massage_start(uuid) from public, anon, authenticated;

select pg_temp.patch('cancel_booking(uuid)', $x$  v_hours int;$x$, $x$  v_hours int;
  v_massage timestamptz; -- the massage of this booking or of the other part of the package (0083)$x$);
select pg_temp.patch('cancel_booking(uuid)', $x$v_hours := nullif(v_rules->>'cancelHours', '')::int;$x$,
  $x$v_hours := nullif(v_rules->>'cancelHours', '')::int;
    v_massage := least(booking_massage_start(p_booking), booking_massage_start(booking_package_sibling(p_booking)));$x$);
select pg_temp.patch('cancel_booking(uuid)',
  $x$and exists (select 1 from resource_reservations rr where rr.booking_id = p_booking and rr.provider_id is not null)$x$,
  $x$and v_massage is not null$x$);
select pg_temp.patch('cancel_booking(uuid)', $x$and now() > v_start - make_interval(hours => v_hours) then$x$,
  $x$and now() > v_massage - make_interval(hours => v_hours) then
      if booking_massage_start(p_booking) is null then
        raise exception 'To pakiet z masażem — bezpłatne odwołanie było możliwe do % h przed masażem. Zadzwoń do nas — rozwiążemy to razem.', v_hours;
      end if;$x$);

select pg_temp.patch('app_my_bookings()', $x$'packageMain', b.promotion_main$x$,
  $x$'packageMain', b.promotion_main,
      'packageMassageStart', booking_massage_start(booking_package_sibling(b.id))$x$);

-- =====================================================================
-- Sauna week: days with a hand-set limit that stay open after their weekday was closed
select pg_temp.patch('admin_save_sauna_settings(jsonb)', $x$v_day date; v_rented tstzrange; v_taken int;$x$,
  $x$v_day date; v_rented tstzrange; v_taken int;
  v_open int[] := '{}'; -- weekdays (1-7) open before this save (0083)
  v_by_hand int := 0;$x$);
select pg_temp.patch('admin_save_sauna_settings(jsonb)', $x$delete from availability_rules where resource_id = v_zone;$x$,
  $x$select coalesce(array_agg(distinct r.weekday), '{}') into v_open from availability_rules r where r.resource_id = v_zone;
    delete from availability_rules where resource_id = v_zone;$x$);
-- Only counted, never closed: the owner decides. Days opened by hand on a weekday that was already closed do not count,
-- days with their own hours (0075) neither.
select pg_temp.patch('admin_save_sauna_settings(jsonb)', $x$return jsonb_build_object('keptWithGuests', v_kept);$x$,
  $x$if p ? 'hours' then
    select count(*) into v_by_hand from sessions s
      where s.service_id = v_service and s.kind = 'sauna_evening' and s.owner_override and not s.own_hours and not s.cancelled
        and s.starts_at > now() and extract(isodow from s.evening_date)::int = any (v_open)
        and not exists (select 1 from availability_rules r where r.resource_id = v_zone and r.weekday = extract(isodow from s.evening_date)::int);
  end if;

  return jsonb_build_object('keptWithGuests', v_kept, 'keptByHand', v_by_hand);$x$);
