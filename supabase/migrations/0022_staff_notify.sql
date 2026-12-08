-- 0022: powiadomienia dla obsługi o nowych i odwołanych rezerwacjach (feedback klienta 08.12.2026:
-- „informację o rezerwacji wysłać do administratora i masażysty”).
--
-- Kto dostaje:
--   * masażysta (konto powiązane w Panel → Masażyści) — każda nowa i odwołana wizyta u niego;
--   * właściciele (profiles.role = 'admin') — masaże, wieczory w saunie, wydarzenia; każdy rodzaj osobno
--     do wyłączenia w Panel → Powiadomienia → Automaty (klucze staff_massage / staff_sauna / staff_event).
-- Nie dostaje ten, kto sam zrobił rezerwację albo odwołanie (właściciel przez connector / podgląd = właściciel).
-- Wysyłka przez kolejkę push jako 'info' — tylko 7–22, nocne czekają do rana; każda wiadomość trafia też do skrzynki.
-- Błąd powiadomienia nigdy nie blokuje rezerwacji (obsługa wyjątków w wyzwalaczach).

-- =====================================================================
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
  if v_kind = 'masaz' and v_t_profile is not null and v_t_profile is distinct from v_actor then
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
    for r in select id from profiles where role = 'admin' and id is distinct from v_actor and id is distinct from v_t_profile loop
      perform push_personal(r.id, 'info', v_head, v_body, '/plan', 'staff:' || p_event || ':' || p_booking || ':' || r.id);
      n := n + 1;
    end loop;
  end if;
  return n;
end;
$$;

-- Nowa rezerwacja: wyzwalacz odroczony do końca transakcji — wtedy są już pozycje rezerwacji i gabinet.
create or replace function bookings_staff_notice_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select status from bookings where id = new.id) is distinct from 'cancelled' then
    begin
      perform staff_booking_notice(new.id, 'new');
    exception when others then
      raise warning 'staff_booking_notice(new): %', sqlerrm;
    end;
  end if;
  return null;
end;
$$;
drop trigger if exists bookings_staff_notice_new on bookings;
create constraint trigger bookings_staff_notice_new after insert on bookings
  deferrable initially deferred for each row execute function bookings_staff_notice_new();

-- Odwołanie (klient, właściciel, odwołane wydarzenie, usunięte konto).
create or replace function bookings_staff_notice_cancel() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- rezerwacja założona i odwołana w tej samej transakcji — obsługa nie dostała „nowej”, więc nie ma czego odwoływać
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' and old.created_at <> now() then
    begin
      perform staff_booking_notice(new.id, 'cancel');
    exception when others then
      raise warning 'staff_booking_notice(cancel): %', sqlerrm;
    end;
  end if;
  return null;
end;
$$;
drop trigger if exists bookings_staff_notice_cancel on bookings;
create trigger bookings_staff_notice_cancel after update of status on bookings
  for each row execute function bookings_staff_notice_cancel();

-- =====================================================================
-- Automaty: 3 nowe przełączniki właściciela (domyślnie włączone).
alter table push_automations drop constraint push_automations_key_check;
alter table push_automations add constraint push_automations_key_check
  check (key in ('reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge', 'voucher_expiry', 'pass_expiry',
                 'staff_massage', 'staff_sauna', 'staff_event'));

create or replace function admin_set_push_automation(p_key text, p_enabled boolean, p_params jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  k text;
begin
  perform assert_owner();
  if p_key not in ('reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge', 'voucher_expiry', 'pass_expiry',
                   'staff_massage', 'staff_sauna', 'staff_event') then raise exception 'Nieznany automat.'; end if;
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
                        'staff_massage', 'staff_sauna', 'staff_event']) k
      left join push_automations a on a.location_id = current_location() and a.key = k));
end;
$$;

-- Funkcje wewnętrzne niedostępne z API (jak w 0019).
revoke all on function staff_booking_notice(uuid, text) from public, anon, authenticated;
revoke all on function bookings_staff_notice_new() from public, anon, authenticated;
revoke all on function bookings_staff_notice_cancel() from public, anon, authenticated;
