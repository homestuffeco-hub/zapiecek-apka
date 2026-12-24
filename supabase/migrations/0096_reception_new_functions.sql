-- The reception (0094) and the functions added by 0095, which was written at the same time and knew nothing about this role.
-- Needs both 0094 and 0095, in any order. Undo: supabase/rollback/0096_cofnij.sql, always before the undo of 0094 or 0095. Test: supabase/tests/reception_remarks.sql.
--
-- Opened for the reception:
-- * booking_remarks: the client's remarks and the staff's note apart. Without the switch "phones" numbers and e-mails are covered, like everywhere in 0094.
--   Only for bookings that are on; not for rentals.
-- * set_staff_note: with the limits of admin_edit_booking (not an own visit, not a rental, not a visit that is over).
-- * admin_cancel_package_part ("we cancel", the other part of the package stays): with the limits of cancel_booking. The client always gets the message,
--   and words of one's own in it stay with the owner.
-- Stay closed: delete_booking_remarks (it cannot be undone; the client, the therapist of the visit and the owner can use it as before),
--   admin_forum_decide, admin_client_notice, admin_warn_client, admin_block_client, set_promotion_lowest.
-- Closed further, so that the new functions have no way round:
-- * a covered phone could be erased by writing another text over it: desk_keep refuses now,
-- * the name, the note and the kind of massage of a visit that is over could still be changed (another massage = another amount to settle).
-- History of changes: since 0095 the note and the remarks have their own columns, and the trigger did not look at them. Only the fact is written, never the text.
create or replace function pg_temp.patch(p_fn regprocedure, variadic p text[]) returns void language plpgsql as $f$
declare
  d text := replace(pg_get_functiondef(p_fn), E'\r', '');
  v_old text;
begin
  for i in 1..cardinality(p) by 2 loop -- pairs: the text now, the text after
    v_old := replace(p[i], E'\r', '');
    if (length(d) - length(replace(d, v_old, ''))) / length(v_old) <> 1 then raise exception 'patch %: text not found exactly once: %', p_fn, p[i]; end if;
    d := replace(d, v_old, replace(p[i + 1], E'\r', ''));
  end loop;
  execute d;
end $f$;

-- =====================================================================
-- 1. Limits
-- A covered text sent back unchanged = the old text stays (0094). New: somebody who does not see the number cannot erase it with another text either,
-- and the words "(telefon ukryty)" copied to a place where nothing is covered give a message. 0094 kept the empty text there and the app said "saved".
create or replace function desk_keep(p_new text, p_old text) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not desk_only() or p_new is not distinct from p_old then return p_new; end if;
  if position('(telefon ukryty)' in coalesce(p_new, '')) > 0 or position('(e-mail ukryty)' in coalesce(p_new, '')) > 0 then
    if p_new = desk_hide_text(p_old) then return p_old; end if;
    if p_old is null or desk_hide_text(p_old) = p_old then
      raise exception 'Słowa „(telefon ukryty)” i „(e-mail ukryty)” zasłaniają dane klienta i nie da się ich skopiować w inne miejsce. Usuń te słowa i zapisz jeszcze raz.';
    end if;
  elsif p_old is null or desk_can('phones') or desk_hide_text(p_old) = p_old then
    return p_new;
  end if;
  raise exception 'W tym tekście jest ukryty telefon albo e-mail klienta. Zostaw go bez zmian albo poproś właściciela o poprawkę.';
end;
$$;

-- a visit that is over is changed only by the owner, now also its name and note
select pg_temp.patch('desk_check_edit(uuid, jsonb)',
  $x$  if not p ?| array['start', 'providerId', 'resourceId', 'seats', 'sessionId'] then return; end if;
  if desk_ended(p_booking) then raise exception 'Ta wizyta już się odbyła. Zmienić ją może tylko właściciel.' using errcode = '42501'; end if;
$x$, $x$  if desk_ended(p_booking) then raise exception 'Ta wizyta już się odbyła. Zmienić ją może tylko właściciel.' using errcode = '42501'; end if;
  if not p ?| array['start', 'providerId', 'resourceId', 'seats', 'sessionId'] then return; end if;
$x$);
select pg_temp.patch('admin_edit_massage(uuid, jsonb)',
  $x$  perform desk_not_own(b.client_id);
  -- a package$x$, $x$  perform desk_not_own(b.client_id);
  perform desk_check_edit(b.id, p);
  -- a package$x$);

-- =====================================================================
-- 2. The client's remarks and the staff's note
select pg_temp.patch('booking_remarks(jsonb)',
  $x$jsonb_agg(jsonb_build_object('bookingId', b.id, 'clientNote', b.client_note, 'staffNote', b.staff_note))$x$,
  $x$jsonb_agg(desk_view(jsonb_build_object('bookingId', b.id, 'clientNote', b.client_note, 'staffNote', b.staff_note), coalesce(booking_provider(b.id) = my_provider_id(), false)))$x$,
  $x$(is_owner() or booking_provider(b.id) = my_provider_id())$x$,
  $x$(is_owner() or booking_provider(b.id) = my_provider_id()
    or desk_can('desk') and b.status in ('pending', 'confirmed') and not exists (select 1 from venue_inquiries q where q.booking_id = b.id))$x$);

-- The text to save when the reception writes the note of somebody else's visit. A booking that is not there: set_staff_note says so itself.
create or replace function desk_staff_note(p_booking uuid, p_note text) returns text
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
begin
  select * into b from bookings where id = p_booking and location_id = current_location() and status in ('pending', 'confirmed') for update;
  if not found then return p_note; end if;
  perform desk_not_own(b.client_id);
  perform desk_check_edit(b.id, '{"note": true}');
  return desk_keep(p_note, b.staff_note);
end;
$$;
revoke all on function desk_staff_note(uuid, text) from public, anon, authenticated;

-- a therapist who also has this role writes in own visits as before
select pg_temp.patch('set_staff_note(uuid, text)',
  $x$  update bookings b set staff_note = v_note$x$,
  $x$  if desk_only() and not coalesce(booking_provider(p_booking) = my_provider_id(), false) then v_note := desk_staff_note(p_booking, v_note); end if;
  update bookings b set staff_note = v_note$x$,
  $x$(is_owner() or booking_provider(b.id) = my_provider_id())$x$, $x$(is_owner() or booking_provider(b.id) = my_provider_id() or desk_can('desk'))$x$);

-- =====================================================================
-- 3. We cancel one part of a package
-- cancel_booking knows the limits of the reception (settled, over, a rental) and tells the client about the part that stays (0095).
-- An own package: the reception would keep the other part for less by itself, so that is for the owner.
select pg_temp.patch('admin_cancel_package_part(uuid, text, boolean)',
  $x$  perform assert_owner();$x$, $x$  perform assert_desk();
  if desk_only() and (nullif(btrim(coalesce(p_client_note, '')), '') is not null or not coalesce(p_notify, true)) then
    raise exception 'Klient zawsze dostaje wiadomość o odwołaniu. Własny dopisek dodaje tylko właściciel.' using errcode = '42501';
  end if;$x$,
  $x$  perform set_config('zapiecek.package_part_stays', '1', true);
  if booking_kind(p_booking) = 'masaz' then$x$, $x$  perform desk_not_own((select client_id from bookings where id = p_booking));
  perform set_config('zapiecek.package_part_stays', '1', true);
  if booking_kind(p_booking) = 'masaz' and not desk_only() then$x$);

-- =====================================================================
-- 4. History of changes
-- "note" = the staff's note, "clientNote" = the client's remarks (somebody removed them on the client's request). change_write leaves out what a client
-- changes in the own booking and what the database does by itself, so the nightly cleaning (erase_old_remarks, nobody signed in) writes nothing.
select pg_temp.patch('change_on_booking()',
  $x$case when new.notes is distinct from old.notes then 'note' end,$x$,
  $x$case when new.staff_note is distinct from old.staff_note then 'note' end, case when new.client_note is distinct from old.client_note then 'clientNote' end,$x$);
drop trigger change_log_booking on bookings;
create trigger change_log_booking after insert or update of status, settled_at, booked_for_name, notes, contact_phone, client_note, staff_note on bookings
  for each row execute function change_on_booking();
