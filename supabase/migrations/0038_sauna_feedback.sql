-- 0038_sauna_feedback.sql — client feedback 12.12.2026.
-- #3 an event blocks that evening: no evening tickets and no private-rental request.
-- #4 the owner writes the sauna description and adds photos (locations.settings->'saunaPage').
-- #5 a price per single evening (sessions.price) and "copy this week's prices to the next week".

-- ============ #3 ============
create or replace function event_overlaps(p_start timestamptz, p_end timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select p_start is not null and exists (
    select 1 from sessions e
    where e.kind = 'event' and not e.cancelled and tstzrange(e.starts_at, e.ends_at, '[)') && tstzrange(p_start, p_end, '[)'));
$$;
revoke all on function event_overlaps(timestamptz, timestamptz) from public, anon, authenticated;

create or replace function block_evening_on_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from sessions s where s.id = new.session_id and s.kind = 'sauna_evening'
             and event_overlaps(s.starts_at, s.ends_at)) then
    raise exception 'Tego wieczoru jest wydarzenie — wybierz inny wieczór albo zapisz się na wydarzenie.';
  end if;
  return new;
end;
$$;
revoke all on function block_evening_on_event() from public, anon, authenticated;
drop trigger if exists booking_items_event_block on booking_items;
create trigger booking_items_event_block before insert on booking_items
  for each row when (new.session_id is not null) execute function block_evening_on_event();

create or replace function block_rental_on_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if event_overlaps(lower(new.wanted), upper(new.wanted)) then
    raise exception 'W tym terminie jest wydarzenie — wybierz inny dzień albo godzinę.';
  end if;
  return new;
end;
$$;
revoke all on function block_rental_on_event() from public, anon, authenticated;
drop trigger if exists venue_inquiries_event_block on venue_inquiries;
create trigger venue_inquiries_event_block before insert on venue_inquiries
  for each row when (new.kind = 'sauna' and new.wanted is not null) execute function block_rental_on_event();

-- ============ #4 ============
create or replace function app_sauna_page() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select settings->'saunaPage' from locations where id = current_location()), '{}'::jsonb);
$$;
revoke all on function app_sauna_page() from public;
grant execute on function app_sauna_page() to anon, authenticated;

create or replace function admin_save_sauna_page(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_text text := btrim(coalesce(p->>'text', ''));
  v_photos jsonb := coalesce(p->'photos', '[]'::jsonb);
  v_path text;
  v jsonb;
begin
  perform assert_owner();
  if length(v_text) > 2000 then raise exception 'Opis może mieć najwyżej 2000 znaków.'; end if;
  if jsonb_typeof(v_photos) <> 'array' or jsonb_array_length(v_photos) > 10 then raise exception 'Najwyżej 10 zdjęć.'; end if;
  for v_path in select jsonb_array_elements_text(v_photos) loop
    if v_path !~ '^site/[A-Za-z0-9._/-]{1,120}$' then raise exception 'Nieprawidłowe zdjęcie.'; end if;
  end loop;
  v := jsonb_build_object('text', v_text, 'photos', v_photos);
  update locations set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{saunaPage}', v) where id = current_location();
  return v;
end;
$$;
revoke all on function admin_save_sauna_page(jsonb) from public, anon;
grant execute on function admin_save_sauna_page(jsonb) to authenticated;

-- ============ #5 ============
create or replace function admin_set_evening_price(p_date date, p_price numeric) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_tz text := (select tz from sauna_config());
  v_id uuid;
begin
  perform assert_owner();
  if p_date is null or p_date < (now() at time zone v_tz)::date then raise exception 'Wybierz wieczór od dziś w przód.'; end if;
  if p_price is not null and (p_price < 0 or p_price > 10000) then raise exception 'Cena: od 0 do 10 000 zł.'; end if;
  v_id := ensure_sauna_evening(p_date);
  update sessions set price = p_price where id = v_id;
end;
$$;
revoke all on function admin_set_evening_price(date, numeric) from public, anon;
grant execute on function admin_set_evening_price(date, numeric) to authenticated;

-- Copies the prices set for p_from..p_from+6 onto the same weekdays one week later.
-- Closed evenings and days without their own price are skipped. Returns how many were set.
create or replace function admin_copy_week_prices(p_from date) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_service uuid; v_zone uuid; v_tz text;
  r record;
  v_id uuid;
  v_n int := 0;
begin
  perform assert_owner();
  select c.service_id, c.zone_id, c.tz into v_service, v_zone, v_tz from sauna_config() c;
  for r in select s.evening_date + 7 as d, s.price from sessions s
           where s.service_id = v_service and s.kind = 'sauna_evening' and s.price is not null
             and s.evening_date between p_from and p_from + 6 and s.evening_date + 7 >= (now() at time zone v_tz)::date
  loop
    select id into v_id from sessions where service_id = v_service and kind = 'sauna_evening' and evening_date = r.d and not cancelled;
    if v_id is null then
      if exists (select 1 from sessions where service_id = v_service and kind = 'sauna_evening' and evening_date = r.d)
         or (select w.starts_at from sauna_rule_window(v_zone, r.d, v_tz) w) is null then
        continue;
      end if;
      v_id := ensure_sauna_evening(r.d);
    end if;
    update sessions set price = r.price where id = v_id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function admin_copy_week_prices(date) from public, anon;
grant execute on function admin_copy_week_prices(date) to authenticated;
