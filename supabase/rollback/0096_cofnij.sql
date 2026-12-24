-- Cofa 0096 (dostęp recepcji do funkcji z 0095). Wszystko albo nic. Puszczać przez apply_migration pod nazwą 0096_cofnij.
-- Gdy cofasz więcej: najpierw ten plik, dopiero potem 0095_cofnij albo 0094_cofnij.
-- Po cofnięciu recepcja dalej działa jak w 0094: plan dnia pokazuje jej jeden wspólny tekst uwag, a notatki z nowej aplikacji i odwołanie jednej części
-- pakietu kończą się u niej komunikatem. Notatki, uwagi i historia zmian zostają. Niczego nie kasuje.
create or replace function pg_temp.cofnij_0096(p_fn regprocedure, variadic p text[]) returns void language plpgsql as $f$
declare
  d text := replace(pg_get_functiondef(p_fn), E'\r', '');
  v_now text;
begin
  for i in 1..cardinality(p) by 2 loop
    v_now := replace(p[i], E'\r', '');
    if (length(d) - length(replace(d, v_now, ''))) / length(v_now) <> 1 then raise exception 'Funkcja % wygląda inaczej niż po 0096. Nic nie zmieniono.', p_fn; end if;
    d := replace(d, v_now, replace(p[i + 1], E'\r', ''));
  end loop;
  execute d;
end $f$;

drop trigger change_log_booking on bookings;
select pg_temp.cofnij_0096('change_on_booking()',
  $x$case when new.staff_note is distinct from old.staff_note then 'note' end, case when new.client_note is distinct from old.client_note then 'clientNote' end,$x$,
  $x$case when new.notes is distinct from old.notes then 'note' end,$x$);
create trigger change_log_booking after insert or update of status, settled_at, booked_for_name, notes, contact_phone on bookings
  for each row execute function change_on_booking();

select pg_temp.cofnij_0096('admin_cancel_package_part(uuid, text, boolean)',
  $x$  perform desk_not_own((select client_id from bookings where id = p_booking));
  perform set_config('zapiecek.package_part_stays', '1', true);
  if booking_kind(p_booking) = 'masaz' and not desk_only() then$x$, $x$  perform set_config('zapiecek.package_part_stays', '1', true);
  if booking_kind(p_booking) = 'masaz' then$x$,
  $x$  perform assert_desk();
  if desk_only() and (nullif(btrim(coalesce(p_client_note, '')), '') is not null or not coalesce(p_notify, true)) then
    raise exception 'Klient zawsze dostaje wiadomość o odwołaniu. Własny dopisek dodaje tylko właściciel.' using errcode = '42501';
  end if;$x$, $x$  perform assert_owner();$x$);

select pg_temp.cofnij_0096('set_staff_note(uuid, text)',
  $x$(is_owner() or booking_provider(b.id) = my_provider_id() or desk_can('desk'))$x$, $x$(is_owner() or booking_provider(b.id) = my_provider_id())$x$,
  $x$  if desk_only() and not coalesce(booking_provider(p_booking) = my_provider_id(), false) then v_note := desk_staff_note(p_booking, v_note); end if;
  update bookings b set staff_note = v_note$x$, $x$  update bookings b set staff_note = v_note$x$);
drop function desk_staff_note(uuid, text);

select pg_temp.cofnij_0096('booking_remarks(jsonb)',
  $x$(is_owner() or booking_provider(b.id) = my_provider_id()
    or desk_can('desk') and b.status in ('pending', 'confirmed') and not exists (select 1 from venue_inquiries q where q.booking_id = b.id))$x$,
  $x$(is_owner() or booking_provider(b.id) = my_provider_id())$x$,
  $x$jsonb_agg(desk_view(jsonb_build_object('bookingId', b.id, 'clientNote', b.client_note, 'staffNote', b.staff_note), coalesce(booking_provider(b.id) = my_provider_id(), false)))$x$,
  $x$jsonb_agg(jsonb_build_object('bookingId', b.id, 'clientNote', b.client_note, 'staffNote', b.staff_note))$x$);

select pg_temp.cofnij_0096('admin_edit_massage(uuid, jsonb)',
  $x$  perform desk_not_own(b.client_id);
  perform desk_check_edit(b.id, p);
  -- a package$x$, $x$  perform desk_not_own(b.client_id);
  -- a package$x$);
select pg_temp.cofnij_0096('desk_check_edit(uuid, jsonb)',
  $x$  if desk_ended(p_booking) then raise exception 'Ta wizyta już się odbyła. Zmienić ją może tylko właściciel.' using errcode = '42501'; end if;
  if not p ?| array['start', 'providerId', 'resourceId', 'seats', 'sessionId'] then return; end if;
$x$, $x$  if not p ?| array['start', 'providerId', 'resourceId', 'seats', 'sessionId'] then return; end if;
  if desk_ended(p_booking) then raise exception 'Ta wizyta już się odbyła. Zmienić ją może tylko właściciel.' using errcode = '42501'; end if;
$x$);

create or replace function desk_keep(p_new text, p_old text) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if position('(telefon ukryty)' in coalesce(p_new, '')) = 0 and position('(e-mail ukryty)' in coalesce(p_new, '')) = 0 then return p_new; end if;
  if not desk_only() then return p_new; end if;
  if p_old is null or p_new = desk_hide_text(p_old) then return p_old; end if;
  raise exception 'W tym tekście jest ukryty telefon albo e-mail klienta. Zostaw go bez zmian albo poproś właściciela o poprawkę.';
end;
$$;
