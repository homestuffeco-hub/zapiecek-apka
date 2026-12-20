-- 0067_rental_closed_days.sql - client feedback (Paweł, 20.12.2026): 24.12 is closed in the Panel, but private rental was still offered.
-- A day the owner closed by hand blocks private rental for the whole day (app_rental "busy" + refusal on submit).
-- Days closed only by the weekly schedule stay available. The owner can still accept a request on a closed day.

create or replace function rental_closed_days() returns setof tstzrange
language sql stable security definer set search_path = public as $$
  select tstzrange(e.evening_date::timestamp at time zone c.tz, (e.evening_date + 1)::timestamp at time zone c.tz, '[)')
  from sauna_config() c join sessions e on e.service_id = c.service_id
  where e.kind = 'sauna_evening' and e.cancelled and e.owner_override;
$$;
revoke all on function rental_closed_days() from public, anon, authenticated;

-- Last definition: 0055.
create or replace function app_rental() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb := rental_settings();
  v_zone uuid := (select zone_id from sauna_config());
begin
  return jsonb_build_object(
    'enabled', coalesce((s->>'enabled')::boolean, true), 'intro', s->>'intro',
    'openFrom', s->>'openFrom', 'openTo', s->>'openTo', 'minHoursAhead', (s->>'minHoursAhead')::int, 'maxDaysAhead', (s->>'maxDaysAhead')::int,
    'packages', coalesce((select jsonb_agg(e) from jsonb_array_elements(s->'packages') e where coalesce((e->>'visible')::boolean, true)), '[]'::jsonb),
    -- potwierdzone wynajmy, wydarzenia (0055) i dni zamknięte ręcznie (0067); same godziny, bez nazw i nazwisk
    'busy', coalesce((select jsonb_agg(jsonb_build_object('start', lower(b.during), 'end', upper(b.during)) order by lower(b.during))
                      from (select rr.during from resource_reservations rr where rr.resource_id = v_zone and rr.active
                            union all
                            select tstzrange(e.starts_at, e.ends_at, '[)') from sessions e where e.kind = 'event' and not e.cancelled
                            union all
                            select d from rental_closed_days() d) b
                      where b.during && tstzrange(now(), now() + make_interval(days => (s->>'maxDaysAhead')::int + 1), '[)')), '[]'::jsonb));
end;
$$;

-- Last definition: 0038.
create or replace function block_rental_on_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if event_overlaps(lower(new.wanted), upper(new.wanted)) then
    raise exception 'W tym terminie jest wydarzenie — wybierz inny dzień albo godzinę.';
  end if;
  if exists (select 1 from rental_closed_days() d where d && new.wanted) then
    raise exception 'Tego dnia sauna jest zamknięta — wybierz inny dzień.';
  end if;
  return new;
end;
$$;
