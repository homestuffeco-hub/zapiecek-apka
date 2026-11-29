-- 0012: POWIADOMIENIA PUSH — najważniejszy kanał rozmowy z klientem.
--  * Klient wybiera: jak często (limit tygodniowy) i o czym (tematy). Domyślnie wszystko włączone (decyzja właściciela).
--  * Właściciel wysyła wiadomości (teraz albo zaplanowane), widzi, do ilu osób dotrą, i historię.
--  * Automaty: przypomnienie przed wizytą (dzień i 2 h przed masażem), zwolnione miejsce z listy oczekujących,
--    wolne miejsca dziś wieczorem, „dawno Cię nie było”.
--  * Każda wiadomość trafia też do skrzynki w aplikacji (także do osób bez zainstalowanej aplikacji).
--  * Bez nocnych powiadomień: promocje 9:00–21:00, przypomnienia 7:00–22:00 (wcześniej czekają w kolejce).
--  * Wysyłka: Expo Push (https://exp.host) partiami po 100, z bazy przez pg_net; harmonogram pg_cron (migracja 0013).
--    Funkcje tu działają też bez pg_net (np. w testach) — wtedy tylko kolejkują.

-- =========================================================
-- USTAWIENIA KLIENTA
-- =========================================================
alter table notification_preferences
  alter column promotions set default true,
  add column articles boolean not null default true,
  add column recaps boolean not null default true,
  add column last_minute boolean not null default true,
  add column nudges boolean not null default true,
  add column weekly_cap int check (weekly_cap is null or weekly_cap between 1 and 14),
  add column updated_at timestamptz not null default now();
update notification_preferences set promotions = true; -- wcześniej nie było wyboru; domyślnie włączone

alter table push_tokens
  add column last_seen_at timestamptz not null default now(),
  add column disabled_at timestamptz,
  add column last_error text;

-- =========================================================
-- WIADOMOŚCI
-- =========================================================
-- Kampania = jedna wiadomość właściciela (albo automatu) do wielu osób.
create table push_campaigns (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references locations(id) on delete cascade,
  topic text not null check (topic in ('events', 'promotions', 'articles', 'recaps', 'last_minute', 'nudges', 'info')),
  title text not null check (length(btrim(title)) between 1 and 65),
  body text not null check (length(btrim(body)) between 1 and 240),
  route text,
  route_id text,
  audience text not null default 'all',
  scheduled_for timestamptz not null default now(),
  status text not null default 'scheduled' check (status in ('scheduled', 'sent', 'cancelled')),
  automation text,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index push_campaigns_due on push_campaigns (status, scheduled_for);

-- Wiadomość do jednej osoby: kolejka wysyłki i skrzynka w aplikacji jednocześnie.
-- status: queued (czeka na wysyłkę) | sending | sent | inbox (tylko w aplikacji) | failed
create table push_messages (
  id bigserial primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  campaign_id uuid references push_campaigns(id) on delete cascade,
  kind text not null check (kind in ('campaign', 'info', 'reminder', 'waitlist')),
  topic text,
  title text not null,
  body text not null,
  route text,
  route_id text,
  dedupe_key text unique,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'inbox', 'failed')),
  note text,
  not_before timestamptz not null default now(),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  read_at timestamptz
);
create index push_messages_queue on push_messages (not_before) where status = 'queued';
create index push_messages_user on push_messages (user_id, created_at desc);
create index push_messages_campaign on push_messages (campaign_id);

-- Partie wysłane do Expo (odpowiedź przychodzi później — pg_net).
create table push_requests (
  request_id bigint primary key,
  message_ids bigint[] not null,
  tokens text[] not null,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);

-- Automaty (brak wiersza = włączony z ustawieniami domyślnymi).
create table push_automations (
  location_id uuid not null references locations(id) on delete cascade,
  key text not null check (key in ('reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge')),
  enabled boolean not null default true,
  params jsonb not null default '{}',
  primary key (location_id, key)
);

alter table push_campaigns enable row level security;
alter table push_messages enable row level security;
alter table push_requests enable row level security;
alter table push_automations enable row level security;
create policy admin_all on push_campaigns for all using (is_admin()) with check (is_admin());
create policy admin_all on push_automations for all using (is_admin()) with check (is_admin());
create policy own_inbox on push_messages for select using (user_id = auth.uid());
-- push_requests: tylko funkcje bazy (brak zasad = brak dostępu z API)

-- =========================================================
-- POMOCNICZE (wewnętrzne)
-- =========================================================
-- Zegar powiadomień (w testach można go przestawić: set push.test_now = '…').
create or replace function push_clock() returns timestamptz
language sql stable set search_path = public as $$
  select coalesce(nullif(current_setting('push.test_now', true), '')::timestamptz, now());
$$;

create or replace function push_tz() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select timezone from locations where id = current_location()), 'Europe/Warsaw');
$$;

-- Czy teraz wolno wysłać (bez nocnych powiadomień): promocje 9–21, przypomnienia i informacje 7–22.
create or replace function push_in_window(p_kind text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_kind in ('reminder', 'waitlist', 'info')
              then (push_clock() at time zone push_tz())::time between time '07:00' and time '22:00'
              else (push_clock() at time zone push_tz())::time between time '09:00' and time '21:00' end;
$$;

create or replace function pl_plural(n int, one text, few text, many text) returns text
language sql immutable set search_path = public as $$
  select case when n = 1 then one
              when n % 10 between 2 and 4 and not (n % 100 between 12 and 14) then few
              else many end;
$$;

-- „dziś o 17:00” / „jutro o 17:00” / „sob, 6 gru o 17:00”
create or replace function pl_when(p_ts timestamptz) returns text
language sql stable security definer set search_path = public as $$
  select case (p_ts at time zone push_tz())::date - (push_clock() at time zone push_tz())::date
           when 0 then 'dziś'
           when 1 then 'jutro'
           else (array['nd', 'pon', 'wt', 'śr', 'czw', 'pt', 'sob'])[extract(dow from p_ts at time zone push_tz())::int + 1] || ', '
                || extract(day from p_ts at time zone push_tz())::int || ' '
                || (array['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'])[extract(month from p_ts at time zone push_tz())::int]
         end || ' o ' || to_char(p_ts at time zone push_tz(), 'HH24:MI');
$$;

-- Początek każdej rezerwacji klienta (masaż: wizyta; sauna i wydarzenia: wieczór/wydarzenie).
create or replace function client_booking_times()
returns table (booking_id uuid, client_id uuid, starts_at timestamptz, session_id uuid, status booking_status, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.id, b.client_id, coalesce(mr.st, se.starts_at), se.id, b.status, b.created_at
  from bookings b
  left join lateral (select bi.session_id from booking_items bi
                     where bi.booking_id = b.id and bi.service_id is not null order by bi.id limit 1) it on true
  left join sessions se on se.id = it.session_id
  left join lateral (select min(lower(r.during)) as st from resource_reservations r
                     where r.booking_id = b.id and r.provider_id is not null) mr on true
  where b.client_id is not null and coalesce(mr.st, se.starts_at) is not null;
$$;

-- Kto dostanie wiadomość o danym temacie i jak: queued = push na telefon, inbox = tylko skrzynka w aplikacji.
-- Grupy (audience): all | recent (wizyta w ostatnich 60 dniach albo zaplanowana) | lapsed:<dni> |
-- session:<uuid> (uczestnicy wydarzenia / wieczoru) | free_tonight:<data> (wszyscy poza gośćmi tego wieczoru)
create or replace function push_recipients(p_topic text, p_audience text)
returns table (user_id uuid, wants boolean, deliver text, note text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_kind text := split_part(coalesce(p_audience, 'all'), ':', 1);
  v_arg text := nullif(split_part(coalesce(p_audience, 'all'), ':', 2), '');
  v_now timestamptz := push_clock();
  v_days int;
  v_session uuid;
  v_date date;
begin
  if v_kind = 'lapsed' then v_days := coalesce(v_arg::int, 30); end if;
  if v_kind = 'session' then v_session := try_uuid(v_arg); end if;
  if v_kind = 'free_tonight' then v_date := v_arg::date; end if;
  return query
  with aud as (
    select p.id from profiles p
    where case v_kind
      when 'all' then true
      when 'recent' then exists (select 1 from client_booking_times() t where t.client_id = p.id
                                  and t.status in ('pending', 'confirmed', 'completed') and t.starts_at > v_now - interval '60 days')
      when 'lapsed' then exists (select 1 from client_booking_times() t where t.client_id = p.id
                                   and t.status in ('confirmed', 'completed') and t.starts_at < v_now)
        and not exists (select 1 from client_booking_times() t where t.client_id = p.id
                          and t.status in ('pending', 'confirmed', 'completed') and t.starts_at > v_now - make_interval(days => v_days))
        and not exists (select 1 from push_messages m where m.user_id = p.id and m.topic = 'nudges'
                          and m.created_at > v_now - interval '30 days')
      when 'session' then exists (select 1 from booking_items bi join bookings b on b.id = bi.booking_id
                                   where bi.session_id = v_session and b.client_id = p.id and b.status in ('pending', 'confirmed'))
      when 'free_tonight' then not exists (
        select 1 from booking_items bi join bookings b on b.id = bi.booking_id join sessions s on s.id = bi.session_id
        where s.kind = 'sauna_evening' and s.evening_date = v_date and b.client_id = p.id and b.status in ('pending', 'confirmed'))
      else false end
  )
  select a.id,
         case p_topic
           when 'events' then coalesce(np.events, true)
           when 'promotions' then coalesce(np.promotions, true)
           when 'articles' then coalesce(np.articles, true)
           when 'recaps' then coalesce(np.recaps, true)
           when 'last_minute' then coalesce(np.last_minute, true)
           when 'nudges' then coalesce(np.nudges, true)
           else true end,
         case when not x.has_app then 'inbox'
              when p_topic <> 'info' and not x.push_ok then 'inbox'
              when p_topic <> 'info' and np.weekly_cap is not null and x.week_count >= np.weekly_cap then 'inbox'
              else 'queued' end,
         case when not x.has_app then 'brak aplikacji na telefonie'
              when p_topic <> 'info' and not x.push_ok then 'powiadomienia wyłączone'
              when p_topic <> 'info' and np.weekly_cap is not null and x.week_count >= np.weekly_cap then 'limit tygodniowy'
              end
  from aud a
  left join notification_preferences np on np.user_id = a.id
  cross join lateral (select
    exists (select 1 from push_tokens t where t.user_id = a.id and t.disabled_at is null) as has_app,
    coalesce((select c.granted from consents c where c.user_id = a.id and c.kind = 'marketing_push'
              order by c.created_at desc, c.id desc limit 1), true) as push_ok,
    (select count(*) from push_messages m where m.user_id = a.id and m.kind = 'campaign'
       and m.status in ('queued', 'sending', 'sent') and m.created_at > v_now - interval '7 days') as week_count) x;
end;
$$;

-- Rozesłanie kampanii (gdy nadejdzie jej czas i jesteśmy w godzinach wysyłki).
create or replace function push_fanout(p_campaign uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  c push_campaigns;
  n int;
begin
  select * into c from push_campaigns where id = p_campaign and status = 'scheduled' for update;
  if not found then return 0; end if;
  insert into push_messages (user_id, campaign_id, kind, topic, title, body, route, route_id, status, note)
    select r.user_id, c.id, case when c.topic = 'info' then 'info' else 'campaign' end, c.topic, c.title, c.body, c.route, c.route_id,
           r.deliver, r.note
    from push_recipients(c.topic, c.audience) r
    where r.wants;
  get diagnostics n = row_count;
  update push_campaigns set status = 'sent', sent_at = push_clock() where id = c.id;
  return n;
end;
$$;

-- Wiadomość do jednej osoby (przypomnienia, lista oczekujących). Raz na zdarzenie (dedupe_key).
create or replace function push_personal(p_user uuid, p_kind text, p_title text, p_body text, p_route text, p_dedupe text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into push_messages (user_id, kind, title, body, route, dedupe_key, status, note)
  select p_user, p_kind, p_title, p_body, p_route, p_dedupe,
         case when exists (select 1 from push_tokens t where t.user_id = p_user and t.disabled_at is null) then 'queued' else 'inbox' end,
         case when exists (select 1 from push_tokens t where t.user_id = p_user and t.disabled_at is null) then null else 'brak aplikacji na telefonie' end
  on conflict (dedupe_key) do nothing;
end;
$$;

create or replace function push_automation_on(p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from push_automations where location_id = current_location() and key = p_key), true);
$$;

create or replace function push_automation_param(p_key text, p_param text, p_default int) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select (params->>p_param)::int from push_automations where location_id = current_location() and key = p_key), p_default);
$$;

-- Automaty: przypomnienia, zwolnione miejsca, wolne miejsca dziś, „dawno Cię nie było”.
create or replace function push_run_automations() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz := push_clock();
  v_tz text := push_tz();
  v_local timestamp := v_now at time zone v_tz;
  r record;
  n_rem int := 0;
  n_wait int := 0;
  v_ev jsonb;
  v_left int;
  v_campaigns int := 0;
begin
  -- przypomnienie dzień przed (wizyty umówione co najmniej 6 h wcześniej)
  if push_automation_on('reminder_24h') then
    for r in
      select t.booking_id, t.client_id, t.starts_at, se.kind as skind, coalesce(se.title, s.name) as what,
             (select pr.display_name from resource_reservations rr join providers pr on pr.id = rr.provider_id
              where rr.booking_id = t.booking_id limit 1) as therapist
      from client_booking_times() t
      left join sessions se on se.id = t.session_id
      left join lateral (select bi.service_id from booking_items bi where bi.booking_id = t.booking_id and bi.service_id is not null
                         order by bi.id limit 1) it on true
      left join services s on s.id = it.service_id
      where t.status in ('pending', 'confirmed') and t.starts_at > v_now and t.starts_at <= v_now + interval '24 hours'
        and t.starts_at - t.created_at >= interval '6 hours'
        and not exists (select 1 from push_messages m where m.dedupe_key = 'r24:' || t.booking_id)
    loop
      if r.skind = 'sauna_evening' then
        perform push_personal(r.client_id, 'reminder', 'Wieczór w saunie — ' || split_part(pl_when(r.starts_at), ' o ', 1) || ' 🔥',
          'Czekamy na Ciebie ' || pl_when(r.starts_at) || '. Zabierz klapki, ręcznik i dobry humor — resztę mamy na miejscu.', '/konto', 'r24:' || r.booking_id);
      elsif r.skind = 'event' then
        perform push_personal(r.client_id, 'reminder', left(r.what, 50) || ' — ' || split_part(pl_when(r.starts_at), ' o ', 1),
          'Widzimy się ' || pl_when(r.starts_at) || '. Przyjdź kilka minut wcześniej — będzie pięknie!', '/konto', 'r24:' || r.booking_id);
      else
        perform push_personal(r.client_id, 'reminder', 'Masaż ' || split_part(pl_when(r.starts_at), ' o ', 1) || ' 🙂',
          'Czekamy na Ciebie ' || pl_when(r.starts_at) || ' — ' || coalesce(r.what, 'masaż') || coalesce(', prowadzi ' || r.therapist, '') ||
          '. Gdyby coś wypadło, odwołaj w aplikacji — ktoś inny skorzysta.', '/konto', 'r24:' || r.booking_id);
      end if;
      n_rem := n_rem + 1;
    end loop;
  end if;

  -- 2 godziny przed masażem
  if push_automation_on('reminder_2h') then
    for r in
      select t.booking_id, t.client_id, t.starts_at, s.name as what,
             (select pr.display_name from resource_reservations rr join providers pr on pr.id = rr.provider_id
              where rr.booking_id = t.booking_id limit 1) as therapist
      from client_booking_times() t
      left join lateral (select bi.service_id from booking_items bi where bi.booking_id = t.booking_id and bi.service_id is not null
                         order by bi.id limit 1) it on true
      left join services s on s.id = it.service_id
      where t.session_id is null and t.status in ('pending', 'confirmed')
        and t.starts_at > v_now and t.starts_at <= v_now + interval '2 hours'
        and t.starts_at - t.created_at >= interval '3 hours'
        and not exists (select 1 from push_messages m where m.dedupe_key = 'r2:' || t.booking_id)
    loop
      perform push_personal(r.client_id, 'reminder', 'Za 2 godziny masaż',
        coalesce(r.what, 'Masaż') || ' o ' || to_char(r.starts_at at time zone v_tz, 'HH24:MI') || coalesce(', prowadzi ' || r.therapist, '') ||
        '. Zjedz coś lekkiego i przyjdź 10 minut wcześniej 🙂', '/konto', 'r2:' || r.booking_id);
      n_rem := n_rem + 1;
    end loop;
  end if;

  -- zwolniło się miejsce (lista oczekujących)
  if push_automation_on('waitlist') then
    for r in
      select w.id, w.client_id, w.seats, s.id as sid, s.kind as skind, coalesce(s.title, sv.name) as what, s.starts_at, s.ends_at
      from waitlist w
      join sessions s on s.id = w.session_id
      join services sv on sv.id = s.service_id
      where w.notified_at is null and not s.cancelled
        and case when s.kind = 'sauna_evening' then s.ends_at - interval '2 hours' else s.starts_at end > v_now
        and s.capacity - session_taken(s.id) >= w.seats
    loop
      perform push_personal(r.client_id, 'waitlist', 'Zwolniło się miejsce! 🎉',
        coalesce(r.what, 'Wieczór w saunie') || ' — ' || pl_when(r.starts_at) || '. Kto pierwszy, ten lepszy: zarezerwuj w aplikacji.',
        case when r.skind = 'sauna_evening' then '/sauna' else '/wydarzenia' end, 'wl:' || r.id);
      update waitlist set notified_at = v_now where id = r.id;
      n_wait := n_wait + 1;
    end loop;
  end if;

  -- wolne miejsca dziś wieczorem (raz dziennie, od godziny z ustawień)
  if push_automation_on('last_minute')
     and extract(hour from v_local) >= push_automation_param('last_minute', 'hour', 13)
     and extract(hour from v_local) < 20
     and not exists (select 1 from push_campaigns c where c.automation = 'last_minute' and c.location_id = current_location()
                       and (c.scheduled_for at time zone v_tz)::date = v_local::date) then
    v_ev := app_sauna_evenings(v_local::date, 1)->'evenings'->0;
    v_left := coalesce((v_ev->>'left')::int, 0);
    if v_ev->>'status' = 'open' and v_left >= push_automation_param('last_minute', 'minFree', 5) then
      insert into push_campaigns (location_id, topic, title, body, route, audience, scheduled_for, automation)
        values (current_location(), 'last_minute', 'Dziś wieczorem jest jeszcze miejsce 🔥',
                pl_plural(v_left, 'Zostało', 'Zostały', 'Zostało') || ' ' || v_left || ' ' || pl_plural(v_left, 'wolne miejsce', 'wolne miejsca', 'wolnych miejsc')
                || ' w saunie (' || to_char((v_ev->>'start')::timestamptz at time zone v_tz, 'HH24:MI') || '–'
                || to_char((v_ev->>'end')::timestamptz at time zone v_tz, 'HH24:MI') || '). Wpadnij odsapnąć po pracy — rezerwacja zajmie minutę.',
                '/sauna', 'free_tonight:' || v_local::date, v_now, 'last_minute');
      v_campaigns := v_campaigns + 1;
    end if;
  end if;

  -- „dawno Cię nie było” (raz w tygodniu, w ustawiony dzień i godzinę)
  if push_automation_on('nudge')
     and extract(isodow from v_local) = push_automation_param('nudge', 'weekday', 4)
     and extract(hour from v_local) >= push_automation_param('nudge', 'hour', 11)
     and not exists (select 1 from push_campaigns c where c.automation = 'nudge' and c.location_id = current_location()
                       and c.scheduled_for > v_now - interval '6 days') then
    insert into push_campaigns (location_id, topic, title, body, route, audience, scheduled_for, automation)
      values (current_location(), 'nudges', 'Dawno Cię nie było 🌿',
              'Tydzień w biegu? Daj sobie wieczór w saunie albo masaż — odpoczynek też jest w planie dnia. Czekamy na Ciebie!',
              '/sauna', 'lapsed:' || push_automation_param('nudge', 'afterDays', 30), v_now, 'nudge');
    v_campaigns := v_campaigns + 1;
  end if;

  return jsonb_build_object('reminders', n_rem, 'waitlist', n_wait, 'campaigns', v_campaigns);
end;
$$;

-- Wiadomości gotowe do wysłania teraz (godziny wysyłki) × aktywne telefony; oznacza je „sending”.
create or replace function push_take_batch(p_limit int default 1000)
returns table (message_id bigint, token text, payload jsonb)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with due as (
    select m.id from push_messages m
    where m.status = 'queued' and m.not_before <= push_clock() and push_in_window(m.kind)
    order by m.id
    limit p_limit
    for update skip locked
  ), marked as (
    update push_messages m set status = 'sending' from due where m.id = due.id
    returning m.id, m.user_id, m.title, m.body, m.route, m.route_id
  )
  select mk.id, t.token,
         jsonb_build_object('to', t.token, 'title', mk.title, 'body', mk.body, 'sound', 'default',
                            'data', jsonb_build_object('route', coalesce(mk.route, '/'), 'routeId', mk.route_id, 'messageId', mk.id))
  from marked mk join push_tokens t on t.user_id = mk.user_id and t.disabled_at is null
  order by mk.id;
  -- wiadomości, których adresat nie ma już aktywnego telefonu: zostają w skrzynce
  update push_messages m set status = 'inbox', note = 'brak aplikacji na telefonie'
    where m.status = 'sending' and not exists (select 1 from push_tokens t where t.user_id = m.user_id and t.disabled_at is null)
      and not exists (select 1 from push_requests q where m.id = any (q.message_ids));
end;
$$;

-- Wysyłka do Expo przez pg_net (partie po 100). Bez pg_net (testy) nic nie robi.
create or replace function push_dispatch() returns int
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_batch jsonb := '[]';
  v_ids bigint[] := '{}';
  v_tokens text[] := '{}';
  v_req bigint;
  n int := 0;
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'net' and p.proname = 'http_post') then
    return 0;
  end if;
  for r in select * from push_take_batch(1000) loop
    v_batch := v_batch || jsonb_build_array(r.payload);
    v_ids := v_ids || r.message_id;
    v_tokens := v_tokens || r.token;
    n := n + 1;
    if jsonb_array_length(v_batch) = 100 then
      v_req := net.http_post(url := 'https://exp.host/--/api/v2/push/send', body := v_batch,
                             headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb);
      insert into push_requests (request_id, message_ids, tokens) values (v_req, v_ids, v_tokens);
      v_batch := '[]'; v_ids := '{}'; v_tokens := '{}';
    end if;
  end loop;
  if jsonb_array_length(v_batch) > 0 then
    v_req := net.http_post(url := 'https://exp.host/--/api/v2/push/send', body := v_batch,
                           headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb);
    insert into push_requests (request_id, message_ids, tokens) values (v_req, v_ids, v_tokens);
  end if;
  return n;
end;
$$;

-- Odpowiedzi Expo: wysłane / błąd; telefon, który odinstalował aplikację, wyłączamy.
create or replace function push_process_responses() returns int
language plpgsql security definer set search_path = public as $$
declare
  q record;
  v_resp record;
  v_data jsonb;
  i int;
  v_item jsonb;
  n int := 0;
begin
  if to_regclass('net._http_response') is null then return 0; end if;
  for q in select * from push_requests where processed_at is null order by created_at loop
    execute 'select status_code, content from net._http_response where id = $1' into v_resp using q.request_id;
    if v_resp is null then
      if q.created_at < now() - interval '30 minutes' then
        update push_messages set status = 'failed', note = 'brak odpowiedzi z Expo' where id = any (q.message_ids) and status = 'sending';
        update push_requests set processed_at = now() where request_id = q.request_id;
      end if;
      continue;
    end if;
    if v_resp.status_code = 200 then
      v_data := coalesce(v_resp.content::jsonb->'data', '[]'::jsonb);
      for i in 1 .. coalesce(array_length(q.tokens, 1), 0) loop
        v_item := v_data->(i - 1);
        if v_item->>'status' = 'ok' then
          update push_messages set status = 'sent', sent_at = now(), note = null where id = q.message_ids[i];
          update push_tokens set last_seen_at = now(), last_error = null where token = q.tokens[i];
        else
          update push_messages set status = 'failed', note = coalesce(v_item->>'message', 'błąd wysyłki')
            where id = q.message_ids[i] and status = 'sending';
          update push_tokens set last_error = coalesce(v_item->'details'->>'error', v_item->>'message'),
                                 disabled_at = case when v_item->'details'->>'error' = 'DeviceNotRegistered' then now() else disabled_at end
            where token = q.tokens[i];
        end if;
      end loop;
    else
      update push_messages set status = 'failed', note = 'Expo: HTTP ' || v_resp.status_code where id = any (q.message_ids) and status = 'sending';
    end if;
    update push_requests set processed_at = now() where request_id = q.request_id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Jeden krok harmonogramu (pg_cron co 2 minuty): automaty → kampanie → wysyłka → odpowiedzi.
create or replace function push_tick() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_auto jsonb;
  c record;
  v_fan int := 0;
  v_sent int;
  v_proc int;
begin
  if not pg_try_advisory_xact_lock(hashtext('zapiecek-push')) then return jsonb_build_object('skipped', true); end if;
  v_auto := push_run_automations();
  for c in select id, topic from push_campaigns where status = 'scheduled' and scheduled_for <= push_clock() order by scheduled_for loop
    if push_in_window(case when c.topic = 'info' then 'info' else 'campaign' end) then
      v_fan := v_fan + push_fanout(c.id);
    end if;
  end loop;
  v_proc := push_process_responses();
  v_sent := push_dispatch();
  return v_auto || jsonb_build_object('fanout', v_fan, 'dispatched', v_sent, 'processed', v_proc);
end;
$$;

-- =========================================================
-- KLIENT
-- =========================================================
-- Ustawienia z 0011 + push: limit tygodniowy i tematy.
create or replace function app_my_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'consents', (
      select coalesce(jsonb_object_agg(x.kind, x.granted), '{}'::jsonb) from (
        select distinct on (c.kind) c.kind::text as kind, c.granted
        from consents c
        where c.user_id = auth.uid() and c.kind in ('marketing_push', 'marketing_sms', 'marketing_email')
        order by c.kind, c.created_at desc, c.id desc) x),
    'notify', (
      select jsonb_build_object('events', coalesce(np.events, true))
      from (select 1) one left join notification_preferences np on np.user_id = auth.uid()),
    'push', (
      select jsonb_build_object(
        'weeklyCap', np.weekly_cap,
        'topics', jsonb_build_object('events', coalesce(np.events, true), 'promotions', coalesce(np.promotions, true),
                                     'articles', coalesce(np.articles, true), 'recaps', coalesce(np.recaps, true),
                                     'last_minute', coalesce(np.last_minute, true), 'nudges', coalesce(np.nudges, true)),
        'devices', (select count(*) from push_tokens t where t.user_id = auth.uid() and t.disabled_at is null))
      from (select 1) one left join notification_preferences np on np.user_id = auth.uid())
  ) end;
$$;

-- {weeklyCap: null | 1..14, topics: {events, promotions, articles, recaps, last_minute, nudges}} — zmienia tylko podane pola.
create or replace function set_my_push_settings(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  t jsonb := coalesce(p->'topics', '{}'::jsonb);
  k text;
  v_cap int;
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Brak ustawień.'; end if;
  for k in select jsonb_object_keys(t) loop
    if k not in ('events', 'promotions', 'articles', 'recaps', 'last_minute', 'nudges') then raise exception 'Nieznany temat: %', k; end if;
    if jsonb_typeof(t->k) <> 'boolean' then raise exception 'Nieprawidłowa wartość.'; end if;
  end loop;
  if p ? 'weeklyCap' then
    if jsonb_typeof(p->'weeklyCap') = 'null' then
      v_cap := null;
    elsif jsonb_typeof(p->'weeklyCap') <> 'number' or (p->>'weeklyCap')::numeric not between 1 and 14 or (p->>'weeklyCap')::numeric <> trunc((p->>'weeklyCap')::numeric) then
      raise exception 'Limit: od 1 do 14 wiadomości w tygodniu albo bez limitu.';
    else
      v_cap := (p->>'weeklyCap')::int;
    end if;
  end if;
  insert into notification_preferences (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  update notification_preferences set
    events = coalesce((t->>'events')::boolean, events),
    promotions = coalesce((t->>'promotions')::boolean, promotions),
    articles = coalesce((t->>'articles')::boolean, articles),
    recaps = coalesce((t->>'recaps')::boolean, recaps),
    last_minute = coalesce((t->>'last_minute')::boolean, last_minute),
    nudges = coalesce((t->>'nudges')::boolean, nudges),
    weekly_cap = case when p ? 'weeklyCap' then v_cap else weekly_cap end,
    updated_at = now()
  where user_id = auth.uid();
end;
$$;

-- Telefon zgłasza swój adres powiadomień (Expo push token) po zalogowaniu.
create or replace function register_push_token(p_token text, p_platform text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_token text := btrim(coalesce(p_token, ''));
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  if v_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,}\]$' then raise exception 'Nieprawidłowy adres powiadomień.'; end if;
  insert into push_tokens (token, user_id, platform, last_seen_at)
    values (v_token, auth.uid(), left(nullif(btrim(coalesce(p_platform, '')), ''), 20), now())
  on conflict (token) do update set user_id = excluded.user_id, platform = coalesce(excluded.platform, push_tokens.platform),
                                    last_seen_at = now(), disabled_at = null, last_error = null;
end;
$$;

-- Wylogowanie: ten telefon przestaje dostawać powiadomienia tego konta.
create or replace function unregister_push_token(p_token text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  delete from push_tokens where token = btrim(coalesce(p_token, '')) and user_id = auth.uid();
end;
$$;

-- Skrzynka w aplikacji: ostatnie 50 wiadomości (już wysłanych / widocznych).
create or replace function app_my_inbox() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'unread', (select count(*) from push_messages m where m.user_id = auth.uid() and m.read_at is null and m.not_before <= now()),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'title', m.title, 'body', m.body, 'route', m.route, 'routeId', m.route_id,
                                          'kind', m.kind, 'topic', m.topic, 'createdAt', m.created_at, 'read', m.read_at is not null)
                       order by m.created_at desc, m.id desc)
      from (select * from push_messages m where m.user_id = auth.uid() and m.not_before <= now()
            order by m.created_at desc, m.id desc limit 50) m), '[]'::jsonb));
$$;

create or replace function mark_inbox_read(p_id bigint default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Zaloguj się'; end if;
  update push_messages set read_at = now()
    where user_id = auth.uid() and read_at is null and (p_id is null or id = p_id);
end;
$$;

-- =========================================================
-- WŁAŚCICIEL
-- =========================================================
create or replace function push_validate_audience(p_audience text) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v text := coalesce(nullif(btrim(p_audience), ''), 'all');
begin
  if v in ('all', 'recent') then return v; end if;
  if v ~ '^lapsed:[0-9]{1,3}$' and split_part(v, ':', 2)::int between 7 and 365 then return v; end if;
  if v ~ '^session:' and exists (select 1 from sessions where id = try_uuid(split_part(v, ':', 2))) then return v; end if;
  if v ~ '^free_tonight:[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return v; end if;
  raise exception 'Nieprawidłowa grupa odbiorców.';
end;
$$;

-- Do ilu osób dotrze wiadomość: na telefon / tylko w aplikacji / nie chcą tego tematu.
create or replace function admin_push_audience(p_topic text, p_audience text default 'all') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_aud text;
begin
  perform assert_owner();
  if p_topic not in ('events', 'promotions', 'articles', 'recaps', 'last_minute', 'nudges', 'info') then raise exception 'Nieznany temat.'; end if;
  v_aud := push_validate_audience(p_audience);
  return (
    select jsonb_build_object(
      'total', count(*),
      'push', count(*) filter (where wants and deliver = 'queued'),
      'inbox', count(*) filter (where wants and deliver = 'inbox'),
      'noApp', count(*) filter (where wants and note = 'brak aplikacji na telefonie'),
      'cap', count(*) filter (where wants and note = 'limit tygodniowy'),
      'pushOff', count(*) filter (where wants and note = 'powiadomienia wyłączone'),
      'optedOut', count(*) filter (where not wants))
    from push_recipients(p_topic, v_aud));
end;
$$;

-- {topic, title, body, route, routeId, audience, scheduledFor} — wysyła od razu (w godzinach wysyłki) albo planuje.
create or replace function admin_send_push(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_topic text := coalesce(p->>'topic', '');
  v_title text := btrim(coalesce(p->>'title', ''));
  v_body text := btrim(coalesce(p->>'body', ''));
  v_route text := nullif(btrim(coalesce(p->>'route', '')), '');
  v_route_id text := nullif(btrim(coalesce(p->>'routeId', '')), '');
  v_aud text;
  v_at timestamptz;
  v_id uuid;
  v_n int := 0;
begin
  perform assert_owner();
  if v_topic not in ('events', 'promotions', 'articles', 'recaps', 'last_minute', 'nudges', 'info') then raise exception 'Wybierz temat wiadomości.'; end if;
  if length(v_title) < 1 then raise exception 'Wpisz tytuł.'; end if;
  if length(v_title) > 65 then raise exception 'Tytuł może mieć najwyżej 65 znaków (na telefonie i tak się nie zmieści więcej).'; end if;
  if length(v_body) < 1 then raise exception 'Wpisz treść.'; end if;
  if length(v_body) > 240 then raise exception 'Treść może mieć najwyżej 240 znaków.'; end if;
  if v_route is not null and v_route not in ('/', '/masaz', '/sauna', '/wydarzenia', '/wiedza', '/zapytanie', '/artykul', '/konto') then
    raise exception 'Przycisk może prowadzić tylko do ekranów aplikacji.';
  end if;
  if v_route = '/artykul' and not exists (select 1 from education_articles where id = try_uuid(v_route_id) and published) then
    raise exception 'Wybierz opublikowany artykuł.';
  end if;
  v_aud := push_validate_audience(p->>'audience');
  begin
    v_at := coalesce(nullif(btrim(coalesce(p->>'scheduledFor', '')), '')::timestamptz, push_clock());
  exception when others then
    raise exception 'Nieprawidłowa data wysyłki.';
  end;
  if v_at < push_clock() - interval '5 minutes' then raise exception 'Termin wysyłki jest w przeszłości.'; end if;
  if v_at > push_clock() + interval '60 days' then raise exception 'Wysyłkę można zaplanować najwyżej 60 dni naprzód.'; end if;

  insert into push_campaigns (location_id, topic, title, body, route, route_id, audience, scheduled_for, created_by)
    values (current_location(), v_topic, v_title, v_body, coalesce(v_route, '/'), v_route_id, v_aud, v_at, auth.uid())
    returning id into v_id;
  if v_at <= push_clock() and push_in_window(case when v_topic = 'info' then 'info' else 'campaign' end) then
    v_n := push_fanout(v_id);
  end if;
  return jsonb_build_object('id', v_id, 'scheduledFor', v_at, 'sentNow', v_n > 0 or exists (select 1 from push_campaigns where id = v_id and status = 'sent'),
    'recipients', v_n,
    'push', (select count(*) from push_messages where campaign_id = v_id and status = 'queued'),
    'inbox', (select count(*) from push_messages where campaign_id = v_id and status = 'inbox'));
end;
$$;

create or replace function admin_cancel_push(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_owner();
  update push_campaigns set status = 'cancelled' where id = p_id and status = 'scheduled' and location_id = current_location();
  if not found then raise exception 'Tej wiadomości nie da się już odwołać (została wysłana).'; end if;
end;
$$;

-- Historia (60 dni) ze statystykami: ile osób, ile na telefon, ile przeczytało.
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
    where c.location_id = current_location() and c.scheduled_for > now() - interval '60 days'), '[]'::jsonb);
end;
$$;

-- Ile osób ma aplikację z powiadomieniami, kto czego chce, stan automatów.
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
      from unnest(array['reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge']) k
      left join push_automations a on a.location_id = current_location() and a.key = k));
end;
$$;

-- Włącz / wyłącz automat i jego ustawienia (last_minute: hour, minFree; nudge: weekday 1–7, hour, afterDays).
create or replace function admin_set_push_automation(p_key text, p_enabled boolean, p_params jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  k text;
begin
  perform assert_owner();
  if p_key not in ('reminder_24h', 'reminder_2h', 'waitlist', 'last_minute', 'nudge') then raise exception 'Nieznany automat.'; end if;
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

-- =========================================================
-- UPRAWNIENIA
-- =========================================================
do $$
declare f text;
begin
  foreach f in array array[
    'push_clock()', 'push_tz()', 'push_in_window(text)', 'pl_plural(int, text, text, text)', 'pl_when(timestamptz)',
    'client_booking_times()', 'push_recipients(text, text)', 'push_fanout(uuid)', 'push_personal(uuid, text, text, text, text, text)',
    'push_automation_on(text)', 'push_automation_param(text, text, int)', 'push_run_automations()', 'push_take_batch(int)',
    'push_dispatch()', 'push_process_responses()', 'push_tick()', 'push_validate_audience(text)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'set_my_push_settings(jsonb)', 'register_push_token(text, text)', 'unregister_push_token(text)', 'app_my_inbox()',
    'mark_inbox_read(bigint)', 'admin_push_audience(text, text)', 'admin_send_push(jsonb)', 'admin_cancel_push(uuid)',
    'admin_push_campaigns()', 'admin_push_overview()', 'admin_set_push_automation(text, boolean, jsonb)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
-- app_my_settings: create or replace zachowuje uprawnienia z 0011 (tylko zalogowani).
