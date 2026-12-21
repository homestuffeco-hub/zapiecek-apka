-- 0068_inquiries_hide.sql - client feedback (Paweł, note no. 33, 21.12.2026): "Add a way to delete old rental requests".
-- Hiding instead of deleting: an accepted rental is linked to the Google calendar, messages to the client and the blocked term,
-- and the automations remember by rows what they already sent. The row stays; it only disappears from the owner's list.
-- The owner hides a closed request (rejected or cancelled) and an accepted one whose term is over.
-- An active request (new, offer sent, accepted with a future term) has to be rejected or cancelled first.

alter table venue_inquiries add column if not exists hidden_at timestamptz;
comment on column venue_inquiries.hidden_at is 'Owner removed this request from the Panel list (0068); the row stays for the calendar, messages and history';

-- May the owner hide this request? "wanted" is a timestamptz range: its end is an absolute moment,
-- so comparing it with now() gives the same answer in Europe/Warsaw as anywhere else.
create or replace function inquiry_hideable(q venue_inquiries) returns boolean
language sql stable set search_path = public as $$
  select q.status in ('rejected', 'cancelled') or (q.status = 'accepted' and coalesce(upper(q.wanted) <= now(), false));
$$;
revoke all on function inquiry_hideable(venue_inquiries) from public, anon, authenticated;

create or replace function admin_hide_inquiry(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  q venue_inquiries;
begin
  perform assert_owner();
  select * into q from venue_inquiries where id = p_id and location_id = current_location() for update;
  if not found then raise exception 'Nie ma takiego zapytania.'; end if;
  if q.hidden_at is not null then return; end if;
  if not inquiry_hideable(q) then raise exception 'Najpierw odrzuć albo odwołaj to zapytanie.'; end if;
  update venue_inquiries set hidden_at = now() where id = p_id;
end;
$$;
revoke all on function admin_hide_inquiry(uuid) from public, anon;
grant execute on function admin_hide_inquiry(uuid) to authenticated;

-- "Remove all closed": the same rule for every request the list shows (last 180 days), so the number matches the button.
create or replace function admin_hide_closed_inquiries() returns int
language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  perform assert_owner();
  update venue_inquiries q set hidden_at = now()
    where q.location_id = current_location() and q.hidden_at is null and q.created_at > now() - interval '180 days' and inquiry_hideable(q);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function admin_hide_closed_inquiries() from public, anon;
grant execute on function admin_hide_closed_inquiries() to authenticated;

-- Last definition: 0059. Only change: hidden requests are left out.
create or replace function admin_inquiries() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', q.id, 'status', q.status, 'kind', q.kind, 'name', q.contact_name, 'company', q.company, 'phone', q.phone, 'email', q.email,
      'people', q.people, 'when', q.wanted_text, 'message', q.message, 'ownerNote', q.owner_note, 'price', q.price,
      'packages', q.packages, 'quote', q.quote, 'whisks', q.whisks, 'hasAccount', q.client_id is not null,
      'start', lower(q.wanted), 'end', upper(q.wanted), 'bookingId', q.booking_id, 'createdAt', q.created_at
    ) order by (q.status = 'new') desc, q.created_at desc)
    from venue_inquiries q
    where q.location_id = current_location() and q.created_at > now() - interval '180 days' and q.hidden_at is null), '[]'::jsonb);
end;
$$;
revoke all on function admin_inquiries() from public, anon;
grant execute on function admin_inquiries() to authenticated;
