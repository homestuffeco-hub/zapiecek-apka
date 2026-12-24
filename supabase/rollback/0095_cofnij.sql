-- Cofa 0095 (czego brakowało wobec regulaminu i polityki). Wszystko albo nic. Puszczać przez apply_migration pod nazwą 0095_cofnij.
-- Najpierw cofnij aplikację (OTA), bo nowe ekrany wołają funkcje, które tu znikają.
-- Zostają kolumny z danymi: client_flags.warned_at i client_reason, promotions.lowest_prices, bookings.part_left, tasks.booking_id. Nic ich wtedy nie czyta,
-- a ponowne wgranie 0095 znajdzie je bez zmian. Uwagi klienta i notatki obsługi są znowu jednym tekstem w bookings.notes, nic z nich nie ginie.
-- Nie przywraca uwag, które klient usunął albo które baza skasowała 30 dni po wizycie.
do $do$
declare
  r record;
  d text;
begin
  for r in select * from (values
    ('promotion_json(promotions)', $x$'massageTiming', pr.massage_timing, 'options', pr.options, 'lowest', pr.lowest_prices,$x$, $x$'massageTiming', pr.massage_timing, 'options', pr.options,$x$),
    ('automation_text_defaults()', $x$"sample": " (Masaż)"}$x$, $x$"sample": " (Masaż relaksacyjny)"}$x$),
    ('automation_text_defaults()', $x$"masaz": {"label": "Masaż (bez nazwy zabiegu)", "sample": "Masaż"}$x$, $x$"masaz": {"label": "Masaż", "sample": "Masaż relaksacyjny"}$x$),
    ('calendar_desired(text, uuid)', $x$v_title := 'Masaż';$x$, $x$v_title := coalesce(booking_title(p_ref), 'Masaż');$x$),
    ('visit_tell(uuid, text, text, text, boolean, boolean)', $x$    perform set_config('zapiecek.own_words', coalesce('Wiadomość: ' || p_note, ''), true);
    perform push_personal(b.client_id, 'info', m->>'title', m->>'body', '/konto', 'visit' || v_key);$x$, $x$    perform push_personal(b.client_id, 'info', m->>'title', m->>'body', '/konto', 'visit' || v_key);$x$),
    ('push_personal(uuid, text, text, text, text, text)', $x$select p_user, p_kind, case when p_route ~ '^/(admin/)?lawka' then p_title else massage_names_hidden(p_title) end,
         case when p_route ~ '^/(admin/)?lawka' then p_body else massage_names_hidden(p_body) end, p_route, p_dedupe,$x$, $x$select p_user, p_kind, p_title, p_body, p_route, p_dedupe,$x$),
    ('app_my_bookings()', $x$      'cancelUntil', booking_cancel_until(b.id),
      'partLeft', b.part_left
$x$, $x$      'cancelUntil', booking_cancel_until(b.id)
$x$),
    ('event_tell(uuid, text)', $x$|| ') zostaje. ' || replace(package_part_choice(), 'Możesz ją', 'Możesz go') || '.', ''),$x$, $x$|| ') też jest odwołany.', ''),$x$),
    ('event_tell(uuid, text)', $x$  if p_change = 'cancel' then perform set_config('zapiecek.package_part_stays', '1', true); end if;
  select * into s from sessions where id = p_session;
$x$, $x$  select * into s from sessions where id = p_session;
$x$),
    ('booking_cancel_until(uuid)', $x$  where h.before is not null and not coalesce((select b.part_left from bookings b where b.id = p_booking), false); -- we cancelled the other part: free until it starts$x$, $x$  where h.before is not null;$x$),
    ('therapist_cancel_visit(uuid, text, boolean, boolean)', $x$nullif(concat_ws('. ', package_other_text(b.id), case when v_late then booking_kept_text(b.id) end), ''), v_note$x$, $x$case when v_late then booking_kept_text(b.id) end, v_note$x$),
    ('cancel_booking(uuid, boolean)', $x$    v_also := package_other_text(p_booking);
$x$, $x$    select 'Odwołana jest też druga część pakietu: ' || coalesce(booking_title(s.id) || ', ', '') || to_char(booking_start(s.id) at time zone push_tz(), 'DD.MM, HH24:MI')
      into v_also from bookings s
      where s.id = v_other and s.status in ('pending', 'confirmed') and s.settled_at is null and booking_start(s.id) > now();
$x$),
    ('erase_due_inquiries()', $x$  perform erase_old_reports();
  perform erase_old_remarks();
$x$, $x$  perform erase_old_reports();
$x$),
    ('app_forum_topic(uuid)', $x$case when v_owner or p.author_id = auth.uid() then p.hidden_reason end$x$, $x$case when v_owner then p.hidden_reason end$x$),
    ('forum_topic_json(forum_topics)', $x$case when is_owner() or t.author_id = auth.uid() then t.hidden_reason end$x$, $x$case when is_owner() then t.hidden_reason end$x$)) t(fn, now_text, old_text)
  loop
    d := replace(pg_get_functiondef(r.fn::regprocedure), E'\r', '');
    r.now_text := replace(r.now_text, E'\r', '');
    if (length(d) - length(replace(d, r.now_text, ''))) / length(r.now_text) <> 1 then
      raise exception 'Funkcja % wygląda inaczej niż po 0095. Nic nie zmieniono.', r.fn;
    end if;
    execute replace(d, r.now_text, replace(r.old_text, E'\r', ''));
  end loop;
end $do$;

drop trigger forum_topics_reason on forum_topics;
drop trigger forum_posts_reason on forum_posts;
drop trigger forum_topics_tell on forum_topics;
drop trigger forum_posts_tell on forum_posts;
drop trigger forum_reports_tell on forum_reports;
drop trigger bookings_join_notes on bookings;
drop trigger bookings_forget_tasks on bookings;
drop trigger bookings_warn_no_show on bookings;
drop trigger client_flags_block on client_flags;
drop trigger client_flags_tell on client_flags;
drop trigger calendar_booking_person on bookings;

-- dwie funkcje podmienione w całości: treść sprzed 0095
CREATE OR REPLACE FUNCTION public.set_my_booking_note(p_booking uuid, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  if length(v_note) > 500 then raise exception 'Uwagi mogą mieć najwyżej 500 znaków.'; end if;
  -- one field for the client's remarks and the staff's note: the client fills it once and cannot overwrite the staff (0064)
  if exists (select 1 from bookings where id = p_booking and client_id = auth.uid() and status in ('pending', 'confirmed')
               and notes is not null and notes is distinct from v_note) then
    raise exception 'Uwagi do tej wizyty są już zapisane. Zmianę zgłoś nam telefonicznie.';
  end if;
  update bookings set notes = v_note
    where id = p_booking and client_id = auth.uid() and status in ('pending', 'confirmed');
  if not found then raise exception 'Nie ma takiej rezerwacji.'; end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.bookings_cancel_package()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  s bookings;
begin
  for s in select * from bookings where promotion_group = new.promotion_group and id <> new.id
             and status in ('pending', 'confirmed') and settled_at is null loop
    if coalesce(booking_start(s.id) > now(), true) then
      update bookings set status = 'cancelled', cancelled_at = now(), late_cancel = new.late_cancel where id = s.id and status in ('pending', 'confirmed');
      update resource_reservations set active = false where booking_id = s.id;
    elsif not s.promotion_main then
      if not booking_keeps_payment(new) then perform booking_return_vouchers(new.id); end if; -- before the price: it counts what is lost
      perform package_evening_alone(s.id);
    end if;
  end loop;
  return null;
end;
$function$;

drop function forum_excerpt(text),
  forum_appeal_text(),
  forum_set_reason(),
  forum_tell_author(),
  forum_tell_reporter(),
  admin_forum_decide(text, uuid, text, text, int),
  booking_staff_part(text, text),
  bookings_join_notes(),
  my_booking_remarks(),
  booking_remarks(jsonb),
  set_staff_note(uuid, text),
  delete_booking_remarks(uuid),
  erase_old_remarks(),
  package_part_stays(),
  booking_short_title(uuid),
  package_part_choice(),
  package_other_text(uuid),
  bookings_forget_tasks(),
  admin_cancel_package_part(uuid, text, boolean),
  client_contact_text(),
  client_no_show_text(int),
  client_send_warning(uuid, text),
  bookings_warn_no_show(),
  client_flags_block(),
  client_flags_tell(),
  client_reason_checked(uuid, text),
  admin_client_notice(uuid),
  admin_warn_client(uuid, text),
  admin_block_client(uuid, text),
  massage_names_hidden(text),
  set_promotion_lowest(uuid, jsonb),
  calendar_on_booking_person();
alter table bookings drop column client_note, drop column staff_note;
-- kalendarz Google wraca do pełnych nazw (kolejka wysyła tylko to, co się zmieniło)
select calendar_enqueue('booking', e.ref) from (select distinct ref from calendar_events where kind = 'booking') e;
