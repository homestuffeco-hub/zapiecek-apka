-- 0069_events_hide.sql - client feedback (Paweł, note no. 34, 21.12.2026): "Add a way to delete old events".
-- Hiding instead of deleting: a past or cancelled event has tickets, revenue and dukaty attached to its bookings,
-- so the row stays; it only disappears from the owner's list in the Panel. Clients never see it anyway
-- (app_events without p_all shows upcoming events only). Revenue, loyalty and reviews are counted from bookings, so nothing changes there.
-- The owner hides an event that is over (its end has passed) or cancelled. An upcoming one has to be removed first
-- with admin_remove_event (no tickets: deleted, with tickets: cancelled).

alter table sessions add column if not exists hidden_at timestamptz;
comment on column sessions.hidden_at is 'Owner removed this event from the Panel list (0069); the row stays for tickets, revenue and dukaty';

create or replace function admin_hide_event(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  e sessions;
begin
  perform assert_owner();
  select s.* into e from sessions s join services t on t.id = s.service_id
    where s.id = p_id and s.kind = 'event' and t.location_id = current_location() for update of s;
  if not found then raise exception 'Nie ma takiego wydarzenia.'; end if;
  if e.hidden_at is not null then return; end if;
  -- the same rule as the status in app_events: "past" from the moment the event ends
  if not (e.cancelled or e.ends_at <= now()) then raise exception 'Najpierw odwołaj to wydarzenie.'; end if;
  update sessions set hidden_at = now() where id = p_id;
end;
$$;
revoke all on function admin_hide_event(uuid) from public, anon;
grant execute on function admin_hide_event(uuid) to authenticated;

-- "Remove all past": the same rule for every event the owner's list shows (last 30 days), so the number matches the button.
create or replace function admin_hide_old_events() returns int
language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  perform assert_owner();
  update sessions e set hidden_at = now()
    from services t
    where t.id = e.service_id and t.location_id = current_location() and e.kind = 'event' and e.hidden_at is null
      and e.ends_at > now() - interval '30 days' and (e.cancelled or e.ends_at <= now());
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function admin_hide_old_events() from public, anon;
grant execute on function admin_hide_old_events() to authenticated;

-- Last definition: 0064. Only change: hidden events are left out (owner's list and clients).
CREATE OR REPLACE FUNCTION public.app_events(p_all boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_all boolean := coalesce(p_all, false) and is_owner();
begin
  return jsonb_build_object(
    'types', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.sort, t.name)
      from services t
      where t.location_id = current_location() and t.category = 'wydarzenie' and t.active and t.archived_at is null), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'typeId', q.service_id, 'type', q.type_name, 'title', q.title, 'description', q.description,
        'start', q.starts_at, 'end', q.ends_at, 'capacity', case when q.masked then 100 else q.capacity end, 'taken', case when q.masked then 100 - m.seats else q.taken end,
        'left', case when q.masked then m.seats else greatest(q.capacity - q.taken, 0) end, 'price', q.price, 'cancelled', q.cancelled,
        'mine', q.mine, 'waiting', q.waiting, 'meWaiting', q.me_waiting, 'photos', to_jsonb(q.photos), 'hideSeats', q.hide_seats,
        'withRental', case when v_all then q.with_rental and q.rented end, -- tylko dla właściciela (0056)
        'status', case
          when q.cancelled then 'cancelled'
          when now() >= q.ends_at then 'past'
          when q.private then 'private'
          when now() >= q.starts_at then 'started'
          when q.taken >= q.capacity then 'full'
          else 'open' end
      ) order by q.starts_at)
      from (
        select e.id, e.service_id, t.name as type_name, coalesce(e.title, t.name) as title,
               coalesce(e.description, '') as description, e.starts_at, e.ends_at, e.capacity,
               session_taken(e.id) as taken, coalesce(e.price, t.price) as price, e.cancelled, e.photos, e.hide_seats, e.hide_seats and not is_owner() as masked,
               e.is_private or (not e.with_rental and zone_rented(e.resource_id, e.starts_at, e.ends_at)) as private,
               e.with_rental, zone_rented(e.resource_id, e.starts_at, e.ends_at) as rented,
               coalesce((select sum(bi.seats) from booking_items bi join bookings b on b.id = bi.booking_id
                         where bi.session_id = e.id and b.client_id = auth.uid() and b.status in ('pending', 'confirmed')), 0)::int as mine,
               (select count(*) from waitlist wl where wl.session_id = e.id)::int as waiting,
               exists (select 1 from waitlist wl where wl.session_id = e.id and wl.client_id = auth.uid()) as me_waiting
        from sessions e join services t on t.id = e.service_id
        where e.kind = 'event' and t.location_id = current_location() and e.hidden_at is null -- usunięte z listy przez właściciela (0069)
          and case when v_all then e.ends_at > now() - interval '30 days'
                   else not e.cancelled and e.ends_at > now() end
      ) q
      -- hidden seats (0064): 20 = there are places, 5 = last places, 0 = none; the app turns it into words
      cross join lateral (select case when q.capacity - q.taken <= 0 then 0
                                      when q.capacity - q.taken <= least(5, ceil(q.capacity * 0.2)) then 5 else 20 end as seats) m), '[]'::jsonb)
  );
end;
$function$;
