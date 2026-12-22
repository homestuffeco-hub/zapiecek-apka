-- Release review of 22.12.2026 (notes no. 40-42, follow-up of 0075): saving the ordinary week could stretch a day that already has
-- guests over a confirmed private rental. admin_set_sauna_hours refuses that for a single day; now the week does too.
-- Last definition: 0075. Only change: the check before the days take the new hours. The app shows the message as it is (no OTA).
create or replace function admin_save_sauna_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_service uuid; v_zone uuid; v_tz text;
  v_price numeric(10,2); v_cap int; v_desc text;
  k text; v jsonb; t1 time; t2 time;
  v_kept int := 0;
  v_day date; v_rented tstzrange; v_taken int;
begin
  perform assert_owner();
  select c.service_id, c.zone_id, c.tz into v_service, v_zone, v_tz from sauna_config() c;
  if v_service is null then raise exception 'Sauna nie jest jeszcze skonfigurowana.'; end if;
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Brak ustawień.'; end if;

  if p ? 'price' then
    if jsonb_typeof(p->'price') = 'null' or btrim(p->>'price') = '' then
      v_price := null;
    else
      begin
        v_price := (p->>'price')::numeric(10,2);
      exception when others then
        raise exception 'Cena musi być liczbą.';
      end;
      if v_price < 0 or v_price > 10000 then raise exception 'Cena: od 0 do 10 000 zł.'; end if;
    end if;
    update services set price = v_price where id = v_service;
  end if;

  if p ? 'description' then
    v_desc := nullif(btrim(coalesce(p->>'description', '')), '');
    if length(v_desc) > 2000 then raise exception 'Opis może mieć najwyżej 2000 znaków.'; end if;
    update services set description = v_desc where id = v_service;
  end if;

  if p ? 'capacity' then
    begin
      v_cap := (p->>'capacity')::int;
    exception when others then
      raise exception 'Limit osób musi być liczbą.';
    end;
    if v_cap is null or v_cap < 1 or v_cap > 500 then raise exception 'Limit osób: od 1 do 500.'; end if;
    update resources set capacity = v_cap where id = v_zone;
  end if;

  if p ? 'hours' then
    if jsonb_typeof(p->'hours') <> 'object' then raise exception 'Nieprawidłowe godziny otwarcia.'; end if;
    delete from availability_rules where resource_id = v_zone;
    for k, v in select e.key, e.value from jsonb_each(p->'hours') e loop
      if k !~ '^[0-6]$' then raise exception 'Nieprawidłowy dzień tygodnia.'; end if;
      continue when jsonb_typeof(v) = 'null';
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) <> 2 then raise exception 'Nieprawidłowe godziny otwarcia.'; end if;
      begin
        t1 := (v->>0)::time; t2 := (v->>1)::time;
      exception when others then
        raise exception 'Godzinę wpisz jako GG:MM, np. 17:00.';
      end;
      if t1 is null or t2 is null or t2 <= t1 then
        raise exception 'Godziny otwarcia: koniec musi być później niż początek (tego samego dnia).';
      end if;
      insert into availability_rules (resource_id, weekday, start_time, end_time)
        values (v_zone, case when k = '0' then 7 else k::int end, t1, t2);
    end loop;
  end if;

  -- a day with guests must not reach into a confirmed private rental (the same rule as in admin_set_sauna_hours)
  if p ? 'hours' then
    perform 1 from sessions s where s.service_id = v_service and s.kind = 'sauna_evening' and s.starts_at > now() order by s.id for update;
    perform 1 from resources where id = v_zone for share;
    select s.evening_date, rr.during, session_taken(s.id) into v_day, v_rented, v_taken
      from sessions s
      cross join lateral sauna_rule_window(v_zone, s.evening_date, v_tz) w
      join resource_reservations rr on rr.resource_id = v_zone and rr.active and rr.during && tstzrange(w.starts_at, w.ends_at, '[)')
        and not rr.during && tstzrange(s.starts_at, s.ends_at, '[)')
      where s.service_id = v_service and s.kind = 'sauna_evening' and s.starts_at > now() and not s.own_hours
        and w.starts_at is not null and session_taken(s.id) > 0
      order by lower(rr.during) limit 1;
    if found then
      raise exception '% w godzinach %–% sauna jest wynajęta na wyłączność, a zapisanych jest już % os. Najpierw ustaw temu dniowi własne godziny (dotknij go na liście dni), potem zapisz zwykły tydzień.',
        to_char(v_day, 'DD.MM'), to_char(lower(v_rented) at time zone v_tz, 'HH24:MI'), to_char(upper(v_rented) at time zone v_tz, 'HH24:MI'), v_taken;
    end if;
  end if;

  -- wieczory założone przez rezerwacje (nie ręcznie), jeszcze przed rozpoczęciem: nowy limit i godziny;
  -- dzień z własnymi godzinami (0075) zachowuje je i zostaje otwarty
  with ev as (
    select s.id, session_taken(s.id) as taken, w.starts_at as ws, w.ends_at as we
    from sessions s
    left join lateral sauna_rule_window(v_zone, s.evening_date, v_tz) w on true
    where s.service_id = v_service and s.kind = 'sauna_evening' and not s.owner_override and s.starts_at > now()
  ), upd as (
    update sessions s set
      capacity = greatest((select capacity from resources where id = v_zone), ev.taken),
      starts_at = case when s.own_hours then s.starts_at else coalesce(ev.ws, s.starts_at) end,
      ends_at = case when s.own_hours then s.ends_at else coalesce(ev.we, s.ends_at) end,
      cancelled = case when s.own_hours then s.cancelled else ev.ws is null and ev.taken = 0 end
    from ev where s.id = ev.id
    returning ev.ws, ev.taken, s.own_hours
  )
  select count(*) into v_kept from upd where ws is null and taken > 0 and not own_hours;

  -- dni otwarte, zamknięte albo z limitem ustawionym ręcznie, ale bez własnych godzin: tylko nowe godziny dnia tygodnia
  if p ? 'hours' then
    update sessions s set starts_at = w.starts_at, ends_at = w.ends_at
      from sessions x cross join lateral sauna_rule_window(v_zone, x.evening_date, v_tz) w
      where s.id = x.id and x.service_id = v_service and x.kind = 'sauna_evening' and x.owner_override and not x.own_hours
        and x.starts_at > now() and w.starts_at is not null;
  end if;

  return jsonb_build_object('keptWithGuests', v_kept);
end;
$$;
revoke all on function admin_save_sauna_settings(jsonb) from public, anon;
grant execute on function admin_save_sauna_settings(jsonb) to authenticated;
