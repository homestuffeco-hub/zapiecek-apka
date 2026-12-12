-- 0039_rental_only_on_closed_evenings.sql — client feedback 12.12.2026 #6, confirmed by the owner 14:40.
-- An open sauna evening blocks a private-rental request even with no bookings. The owner frees a day by
-- closing that evening; the request then has to fit inside the hours set for that day.
-- NOT APPLIED to the live database yet (needs 0038 and the builder's approval).

create or replace function block_rental_on_open_evening() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_service uuid; v_zone uuid; v_tz text;
  v_date date;
  s sessions;
begin
  select c.service_id, c.zone_id, c.tz into v_service, v_zone, v_tz from sauna_config() c;
  if v_service is null then return new; end if;
  v_date := (lower(new.wanted) at time zone v_tz)::date;
  select * into s from sessions where service_id = v_service and kind = 'sauna_evening' and evening_date = v_date;
  if not found then
    raise exception 'Tego dnia sauna jest otwarta dla wszystkich albo nie ma godzin wynajmu — wybierz inny dzień.';
  end if;
  if not s.cancelled then
    raise exception 'Tego dnia jest wieczór w saunie dla wszystkich — wybierz inny dzień.';
  end if;
  if lower(new.wanted) < s.starts_at or upper(new.wanted) > s.ends_at then
    raise exception 'Tego dnia wynajem jest możliwy w godzinach %–%.',
      to_char(s.starts_at at time zone v_tz, 'HH24:MI'), to_char(s.ends_at at time zone v_tz, 'HH24:MI');
  end if;
  return new;
end;
$$;
revoke all on function block_rental_on_open_evening() from public, anon, authenticated;
drop trigger if exists venue_inquiries_evening_block on venue_inquiries;
create trigger venue_inquiries_evening_block before insert on venue_inquiries
  for each row when (new.kind = 'sauna' and new.wanted is not null) execute function block_rental_on_open_evening();
