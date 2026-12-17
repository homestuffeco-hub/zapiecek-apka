-- 0050_notifications_feedback.sql — client feedback 17.12.2026 (Paweł, 18:23-18:30):
--   * "możliwość usuwania historii powiadomień" — the owner removes sent / cancelled messages from his list (one or all);
--   * "możliwość usuwania wiadomości odebranych klienta" — everybody removes messages from his own inbox (one or all);
--   * "oddzielić powiadomienia dla Pawła i masażystów" — therapists get their own switch (staff_therapist), only about their own visits.
-- Both deletions only hide the row: the automations use it to know what was already sent (a deleted message must not come back).

alter table push_campaigns add column if not exists hidden_at timestamptz;
alter table push_messages add column if not exists deleted_at timestamptz;

create or replace function admin_push_campaigns() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'topic', c.topic, 'title', c.title, 'body', c.body, 'route', c.route, 'audience', c.audience,
      'scheduledFor', c.scheduled_for, 'status', c.status, 'automation', c.automation, 'sentAt', c.sent_at,
      'recipients', s.recipients, 'pushed', s.pushed, 'delivered', s.delivered, 'inbox', s.inbox, 'failed', s.failed, 'read', s.read
    ) order by c.scheduled_for desc)
    from push_campaigns c
    cross join lateral (select count(*) as recipients,
                               count(*) filter (where m.status in ('queued', 'sending', 'sent')) as pushed,
                               count(*) filter (where m.status = 'sent') as delivered,
                               count(*) filter (where m.status = 'inbox') as inbox,
                               count(*) filter (where m.status = 'failed') as failed,
                               count(*) filter (where m.read_at is not null) as read
                        from push_messages m where m.campaign_id = c.id) s
    where c.location_id = current_location() and c.scheduled_for > now() - interval '60 days'
      and c.hidden_at is null), '[]'::jsonb);
end;
$$;

-- p_id = jedna wiadomość, null = cała historia. Zaplanowanych nie rusza (najpierw „Odwołaj”). Zwraca, ile usunięto.
create or replace function admin_delete_push(p_id uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  perform assert_owner();
  if p_id is not null and exists (select 1 from push_campaigns where id = p_id and status = 'scheduled' and location_id = current_location()) then
    raise exception 'Ta wiadomość dopiero czeka na wysłanie — najpierw ją odwołaj.';
  end if;
  update push_campaigns set hidden_at = now()
    where location_id = current_location() and hidden_at is null and status <> 'scheduled' and (p_id is null or id = p_id);
  get diagnostics n = row_count;
  if p_id is not null and n = 0 then raise exception 'Tej wiadomości już nie ma.'; end if;
  return n;
end;
$$;
revoke all on function admin_delete_push(uuid) from public, anon;
grant execute on function admin_delete_push(uuid) to authenticated;

create or replace function app_my_inbox() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'unread', (select count(*) from push_messages m where m.user_id = auth.uid() and m.read_at is null and m.not_before <= now() and m.deleted_at is null),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'title', m.title, 'body', m.body, 'route', m.route, 'routeId', m.route_id,
                                          'kind', m.kind, 'topic', m.topic, 'createdAt', m.created_at, 'read', m.read_at is not null)
                       order by m.created_at desc, m.id desc)
      from (select * from push_messages m where m.user_id = auth.uid() and m.not_before <= now() and m.deleted_at is null
            order by m.created_at desc, m.id desc limit 50) m), '[]'::jsonb));
$$;

-- Własna skrzynka: p_id = jedna wiadomość, null = wszystkie. Zwraca, ile usunięto.
create or replace function delete_my_message(p_id bigint default null) returns int
language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  update push_messages set deleted_at = now()
    where user_id = auth.uid() and deleted_at is null and not_before <= now() and (p_id is null or id = p_id);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function delete_my_message(bigint) from public, anon;
grant execute on function delete_my_message(bigint) to authenticated;

-- =====================================================================
-- Osobny przełącznik dla masażystów
alter table push_automations drop constraint if exists push_automations_key_check;
alter table push_automations add constraint push_automations_key_check
  check (key in ('reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge', 'voucher_expiry', 'pass_expiry',
                 'staff_massage', 'staff_sauna', 'staff_event', 'staff_therapist'));
create or replace function admin_set_push_automation(p_key text, p_enabled boolean, p_params jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  k text;
begin
  perform assert_owner();
  if p_key not in ('reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge', 'voucher_expiry', 'pass_expiry',
                   'staff_massage', 'staff_sauna', 'staff_event', 'staff_therapist') then raise exception 'Nieznany automat.'; end if;
  if p_enabled is null then raise exception 'Brak wartości.'; end if;
  if p_params is not null then
    if jsonb_typeof(p_params) <> 'object' then raise exception 'Nieprawidłowe ustawienia.'; end if;
    for k in select jsonb_object_keys(p_params) loop
      if jsonb_typeof(p_params->k) <> 'number' then raise exception 'Nieprawidłowe ustawienia.'; end if;
    end loop;
    if (p_params ? 'hour' and (p_params->>'hour')::int not between 9 and 19)
       or (p_params ? 'minFree' and (p_params->>'minFree')::int not between 1 and 100)
       or (p_params ? 'weekday' and (p_params->>'weekday')::int not between 1 and 7)
       or (p_params ? 'afterDays' and (p_params->>'afterDays')::int not between 7 and 365) then
      raise exception 'Ustawienie poza zakresem.';
    end if;
  end if;
  insert into push_automations (location_id, key, enabled, params)
    values (current_location(), p_key, p_enabled, coalesce(p_params, '{}'::jsonb))
  on conflict (location_id, key) do update set enabled = excluded.enabled,
    params = case when p_params is null then push_automations.params else push_automations.params || p_params end;
end;
$$;

create or replace function admin_push_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_owner();
  return jsonb_build_object(
    'devices', (select count(*) from push_tokens where disabled_at is null),
    'people', (select count(distinct user_id) from push_tokens where disabled_at is null),
    'accounts', (select count(*) from profiles),
    'topics', jsonb_build_object(
      'events', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.events, true)),
      'promotions', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.promotions, true)),
      'articles', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.articles, true)),
      'recaps', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.recaps, true)),
      'last_minute', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.last_minute, true)),
      'nudges', (select count(*) from profiles p left join notification_preferences np on np.user_id = p.id where coalesce(np.nudges, true))),
    'automations', (select jsonb_object_agg(k, jsonb_build_object(
        'enabled', coalesce(a.enabled, true),
        'params', coalesce(a.params, '{}'::jsonb)))
      from unnest(array['reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge', 'voucher_expiry', 'pass_expiry',
                        'staff_massage', 'staff_sauna', 'staff_event', 'staff_therapist']) k
      left join push_automations a on a.location_id = current_location() and a.key = k));
end;
$$;

create or replace function staff_booking_notice(p_booking uuid, p_event text) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_kind text := booking_kind(p_booking);
  v_title text := coalesce(booking_title(p_booking), 'Wizyta');
  v_start timestamptz := booking_start(p_booking);
  v_end timestamptz := booking_end(p_booking);
  v_actor uuid := auth.uid();
  v_owner_acts boolean := is_owner() and auth.uid() is null; -- właściciel przez connector / SQL
  v_client text;
  v_seats int;
  v_t_profile uuid;
  v_t_name text;
  v_when text;
  v_head text;
  v_body text;
  n int := 0;
  v_told uuid; -- masażysta, który już dostał tę wiadomość
  r record;
begin
  if p_event not in ('new', 'cancel') or v_kind not in ('masaz', 'sauna', 'wydarzenie') or v_start is null then return 0; end if;
  if v_end is not null and v_end < push_clock() then return 0; end if; -- po wizycie nikomu to już nie pomoże

  select coalesce(nullif(btrim(b.booked_for_name), ''), nullif(btrim(p.full_name), ''), 'Gość')
    into v_client
  from bookings b left join profiles p on p.id = b.client_id where b.id = p_booking;
  select coalesce(sum(bi.seats), 0) into v_seats from booking_items bi where bi.booking_id = p_booking and bi.session_id is not null;
  select pr.profile_id, pr.display_name into v_t_profile, v_t_name
  from resource_reservations rr join providers pr on pr.id = rr.provider_id
  where rr.booking_id = p_booking and rr.provider_id is not null order by lower(rr.during) limit 1;
  v_when := pl_when(v_start);

  -- 1) masażysta: tylko swoje wizyty
  if v_kind = 'masaz' and v_t_profile is not null and v_t_profile is distinct from v_actor and push_automation_on('staff_therapist') then
    v_told := v_t_profile;
    perform push_personal(v_t_profile, 'info',
      case p_event when 'new' then 'Nowa wizyta 💆' else 'Odwołana wizyta' end,
      v_title || ' · ' || v_when || ' · klient: ' || v_client,
      '/plan', 'staff:' || p_event || ':' || p_booking || ':' || v_t_profile);
    n := n + 1;
  end if;

  -- 2) właściciele (każdy rodzaj osobno do wyłączenia)
  if not v_owner_acts and push_automation_on(case v_kind when 'masaz' then 'staff_massage' when 'sauna' then 'staff_sauna' else 'staff_event' end) then
    v_head := case v_kind
      when 'masaz' then case p_event when 'new' then 'Nowa wizyta 💆' else 'Odwołana wizyta' end
      when 'sauna' then case p_event when 'new' then 'Rezerwacja: wieczór w saunie' else 'Odwołana rezerwacja: wieczór w saunie' end
      else case p_event when 'new' then 'Nowy bilet: ' || v_title else 'Odwołany bilet: ' || v_title end end;
    v_body := case v_kind
      when 'masaz' then v_title || ' · ' || v_when || coalesce(' · ' || v_t_name, '') || ' · klient: ' || v_client
      else v_when || ' · ' || v_seats || ' ' || pl_plural(v_seats, 'osoba', 'osoby', 'osób') || ' · ' || v_client end;
    for r in select id from profiles where role = 'admin' and id is distinct from v_actor and id is distinct from v_told loop
      perform push_personal(r.id, 'info', v_head, v_body, '/plan', 'staff:' || p_event || ':' || p_booking || ':' || r.id);
      n := n + 1;
    end loop;
  end if;
  return n;
end;
$$;
