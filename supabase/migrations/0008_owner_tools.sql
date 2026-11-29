-- 0008: narzędzia właściciela — lista zadań i plan dnia (wszystko w jednym miejscu) + uwagi klienta do wizyty.

-- =========================================================
-- LISTA ZADAŃ (to-do)
-- =========================================================
alter table tasks
  add column location_id uuid references locations(id) on delete cascade,
  add column important boolean not null default false,
  add column done_at timestamptz,
  add constraint tasks_title_len check (length(btrim(title)) between 1 and 200);
update tasks set location_id = current_location() where location_id is null;
create index tasks_open on tasks (location_id, done, due_date);

-- Otwarte zadania (najpierw z terminem, potem ważne), opcjonalnie zrobione z ostatnich 14 dni.
create or replace function admin_tasks(p_include_done boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', t.id, 'title', t.title, 'dueDate', t.due_date, 'important', t.important,
      'done', t.done, 'doneAt', t.done_at, 'createdAt', t.created_at
    ) order by t.done, t.due_date nulls last, t.important desc, t.created_at)
    from tasks t
    where (t.location_id = current_location() or t.location_id is null)
      and (not t.done or (coalesce(p_include_done, false) and t.done_at > now() - interval '14 days'))), '[]'::jsonb);
end;
$$;

-- {id?, title, dueDate: 'RRRR-MM-DD' | null, important}
create or replace function admin_save_task(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := try_uuid(p->>'id');
  v_title text := btrim(coalesce(p->>'title', ''));
  v_due date;
  v_important boolean;
begin
  perform assert_owner();
  if length(v_title) < 1 then raise exception 'Wpisz, co trzeba zrobić.'; end if;
  if length(v_title) > 200 then raise exception 'Zadanie może mieć najwyżej 200 znaków.'; end if;
  begin
    v_due := nullif(btrim(coalesce(p->>'dueDate', '')), '')::date;
    v_important := coalesce((p->>'important')::boolean, false);
  exception when others then
    raise exception 'Nieprawidłowa data albo oznaczenie.';
  end;
  if v_id is null then
    insert into tasks (location_id, owner_id, title, due_date, important)
      values (current_location(), auth.uid(), v_title, v_due, v_important)
      returning id into v_id;
    return v_id;
  end if;
  update tasks set title = v_title, due_date = v_due, important = v_important
    where id = v_id and (location_id = current_location() or location_id is null);
  if not found then raise exception 'Nie ma takiego zadania.'; end if;
  return v_id;
end;
$$;

create or replace function admin_set_task_done(p_id uuid, p_done boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  update tasks set done = coalesce(p_done, false), done_at = case when p_done then now() end
    where id = p_id and (location_id = current_location() or location_id is null);
  if not found then raise exception 'Nie ma takiego zadania.'; end if;
end;
$$;

create or replace function admin_delete_task(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  delete from tasks where id = p_id and (location_id = current_location() or location_id is null);
  if not found then raise exception 'Nie ma takiego zadania.'; end if;
end;
$$;

-- =========================================================
-- UWAGI KLIENTA DO WIZYTY (np. uraz, ciąża, alergia na olejki) — widzi je właściciel i masażysta tej wizyty
-- =========================================================
create or replace function set_my_booking_note(p_booking uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  if length(v_note) > 500 then raise exception 'Uwagi mogą mieć najwyżej 500 znaków.'; end if;
  update bookings set notes = v_note
    where id = p_booking and client_id = auth.uid() and status in ('pending', 'confirmed');
  if not found then raise exception 'Nie ma takiej rezerwacji.'; end if;
end;
$$;

-- =========================================================
-- PLAN DNIA: masaże (z klientem), dyżury, sauna, wydarzenia, wynajem obiektu, zadania
-- =========================================================
-- Właściciel widzi wszystko; masażysta tylko swoje masaże i dyżury (bez sauny, wydarzeń i zadań).
create or replace function app_day_agenda(p_date date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_owner boolean := is_owner();
  v_me uuid := my_provider_id();
  v_tz text := coalesce((select timezone from locations where id = current_location()), 'Europe/Warsaw');
  v_day tstzrange;
begin
  if not v_owner and v_me is null then
    raise exception 'Plan dnia widzą tylko właściciel i masażyści.' using errcode = '42501';
  end if;
  if p_date is null then raise exception 'Wybierz dzień.'; end if;
  v_day := tstzrange(p_date::timestamp at time zone v_tz, (p_date + 1)::timestamp at time zone v_tz, '[)');
  return jsonb_build_object(
    'date', p_date,
    'owner', v_owner,
    'massages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'bookingId', b.id, 'start', lower(rr.during), 'end', upper(rr.during),
        'service', s.name, 'minutes', v.duration_minutes, 'price', it.unit_price,
        'therapistId', pr.id, 'therapist', pr.display_name, 'color', coalesce(pr.color, '#8A7B6E'),
        'room', r.name, 'status', b.status,
        'client', coalesce(b.booked_for_name, cl.full_name, cl.email, 'Gość'),
        'phone', cl.phone, 'email', cl.email, 'note', b.notes
      ) order by lower(rr.during), pr.display_name)
      from resource_reservations rr
      join bookings b on b.id = rr.booking_id
      join providers pr on pr.id = rr.provider_id
      join resources r on r.id = rr.resource_id
      left join profiles cl on cl.id = b.client_id
      left join lateral (select bi.* from booking_items bi
                         where bi.booking_id = b.id and bi.service_id is not null order by bi.id limit 1) it on true
      left join services s on s.id = it.service_id
      left join service_variants v on v.id = it.variant_id
      where rr.active and rr.provider_id is not null and rr.during && v_day
        and b.status in ('pending', 'confirmed')
        and (v_owner or rr.provider_id = v_me)), '[]'::jsonb),
    'shifts', coalesce((
      select jsonb_agg(jsonb_build_object('therapistId', ps.provider_id, 'therapist', pr.display_name,
                                          'start', lower(ps.during), 'end', upper(ps.during)) order by lower(ps.during))
      from provider_shifts ps join providers pr on pr.id = ps.provider_id
      where ps.during && v_day and (v_owner or ps.provider_id = v_me)), '[]'::jsonb),
    'sauna', case when v_owner then app_sauna_evenings(p_date, 1)->'evenings'->0 end,
    'events', case when v_owner then coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'title', coalesce(e.title, t.name), 'type', t.name,
                                          'start', e.starts_at, 'end', e.ends_at, 'taken', session_taken(e.id), 'capacity', e.capacity)
                       order by e.starts_at)
      from sessions e join services t on t.id = e.service_id
      where e.kind = 'event' and not e.cancelled and tstzrange(e.starts_at, e.ends_at, '[)') && v_day), '[]'::jsonb) end,
    'rentals', case when v_owner then coalesce((
      select jsonb_agg(jsonb_build_object('bookingId', b.id, 'name', coalesce(b.booked_for_name, 'Wynajem'),
                                          'start', lower(rr.during), 'end', upper(rr.during), 'note', b.notes)
                       order by lower(rr.during))
      from resource_reservations rr
      join resources r on r.id = rr.resource_id and r.kind = 'venue'
      join bookings b on b.id = rr.booking_id
      where rr.active and rr.during && v_day and b.status in ('pending', 'confirmed')), '[]'::jsonb) end,
    'tasks', case when v_owner then coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'dueDate', t.due_date, 'important', t.important)
                       order by t.due_date, t.important desc, t.created_at)
      from tasks t
      where not t.done and t.due_date <= p_date and (t.location_id = current_location() or t.location_id is null)), '[]'::jsonb) end
  );
end;
$$;

-- =========================================================
-- UPRAWNIENIA
-- =========================================================
do $$
declare f text;
begin
  foreach f in array array[
    'admin_tasks(boolean)', 'admin_save_task(jsonb)', 'admin_set_task_done(uuid, boolean)', 'admin_delete_task(uuid)',
    'set_my_booking_note(uuid, text)', 'app_day_agenda(date)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
