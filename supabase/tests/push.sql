-- Testy migracji 0012: powiadomienia push — wybór klienta, wysyłka właściciela, nocna cisza, limity, automaty,
-- skrzynka w aplikacji i wysyłka do Expo partiami (pg_net zastąpiony atrapą).
\ir _helpers.sql

-- ===== Atrapa pg_net: zapisuje wywołania i od razu „odpowiada” jak Expo =====
create schema if not exists net;
create table net.calls (id bigserial primary key, url text, body jsonb);
create table net._http_response (id bigint primary key, status_code int, content text, created timestamptz default now());
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                              headers jsonb default '{"Content-Type": "application/json"}', timeout_milliseconds int default 5000)
returns bigint language plpgsql as $$
declare v_id bigint;
begin
  insert into net.calls (url, body) values (url, body) returning id into v_id;
  insert into net._http_response (id, status_code, content)
    select v_id, 200, jsonb_build_object('data', coalesce(jsonb_agg(
      case when e->>'to' like '%BAD%' then jsonb_build_object('status', 'error', 'message', 'not registered', 'details', jsonb_build_object('error', 'DeviceNotRegistered'))
           else jsonb_build_object('status', 'ok', 'id', 'ticket-' || ord) end order by ord), '[]'))::text
    from jsonb_array_elements(body) with ordinality as x(e, ord);
  return v_id;
end $$;
grant usage on schema net to public;
grant select on all tables in schema net to public;
grant execute on function push_tick() to tester;
-- podgląd tabel z pominięciem zasad dostępu (tylko w testach)
create function public.t_msgs() returns setof push_messages language sql security definer as 'select * from push_messages';
create function public.t_tokens() returns setof push_tokens language sql security definer as 'select * from push_tokens';

-- ===== Konta: właściciel, A (aplikacja), B (aplikacja, limit 1/tydzień, bez artykułów), C (bez aplikacji),
--       D (aplikacja, powiadomienia wyłączone przy rejestracji), E (był 40 dni temu) =====
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'a@example.com', now(), '{"full_name": "Ala"}'),
  ('00000000-0000-0000-0000-00000000c002', 'b@example.com', now(), '{"full_name": "Bartek"}'),
  ('00000000-0000-0000-0000-00000000c003', 'c@example.com', now(), '{"full_name": "Celina"}'),
  ('00000000-0000-0000-0000-00000000c004', 'd@example.com', now(), '{"full_name": "Darek K.", "consents": {"marketing_push": false}}'),
  ('00000000-0000-0000-0000-00000000c005', 'e@example.com', now(), '{"full_name": "Ewa"}');
-- Ewa: wizyta 40 dni temu
insert into bookings (id, location_id, client_id, status, created_at) values
  ('80000000-0000-0000-0000-000000000001', md5('zapiecek:location')::uuid, '00000000-0000-0000-0000-00000000c005', 'confirmed', now() - interval '41 days');
insert into booking_items (booking_id, service_id, unit_price) values ('80000000-0000-0000-0000-000000000001', md5('zapiecek:s-relaks')::uuid, 170);
insert into resource_reservations (booking_id, resource_id, provider_id, during) values ('80000000-0000-0000-0000-000000000001',
  md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid, tstzrange(now() - interval '40 days', now() - interval '40 days' + interval '1 hour'));
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set B '00000000-0000-0000-0000-00000000c002'
\set C '00000000-0000-0000-0000-00000000c003'
\set D '00000000-0000-0000-0000-00000000c004'
-- daty: jutro (dzień testów), najbliższy poniedziałek po jutrze (masaż Ani 14:00), najbliższy czwartek
select (now() at time zone 'Europe/Warsaw')::date + 1 as d1,
       pg_temp.next_dow(1) + 7 as mon, pg_temp.next_dow(4) + 7 as thu \gset

\c - tester
\ir _helpers.sql
create function pg_temp.clock(p_date date, p_time time) returns void language sql as $$
  select set_config('push.test_now', ((p_date + p_time) at time zone 'Europe/Warsaw')::text, false) $$;
set role authenticated;

-- ===== Klienci: telefony i wybór =====
set test.uid = :'A';
select register_push_token('ExponentPushToken[aaaaaaaaaaaa]', 'ios');
select pg_temp.expect_error($q$select register_push_token('to-nie-jest-token')$q$, 'Nieprawidłowy adres', 'zły adres powiadomień odrzucony');
select pg_temp.check((app_my_settings()->'push'->>'devices')::int = 1 and app_my_settings()->'push'->'weeklyCap' = 'null'::jsonb
  and (app_my_settings()->'push'->'topics'->>'recaps')::boolean, 'Ala: 1 telefon, bez limitu, wszystkie tematy włączone');
set test.uid = :'B';
select register_push_token('ExponentPushToken[bbbbbbbbbbbb]', 'android');
select set_my_push_settings('{"weeklyCap": 1, "topics": {"articles": false}}');
select pg_temp.check((app_my_settings()->'push'->>'weeklyCap')::int = 1 and not (app_my_settings()->'push'->'topics'->>'articles')::boolean
  and (app_my_settings()->'push'->'topics'->>'events')::boolean, 'Bartek: 1 w tygodniu, bez artykułów, reszta bez zmian');
select pg_temp.expect_error($q$select set_my_push_settings('{"weeklyCap": 0}')$q$, 'od 1 do 14', 'limit 0 odrzucony');
select pg_temp.expect_error($q$select set_my_push_settings('{"weeklyCap": 2.5}')$q$, 'od 1 do 14', 'limit ułamkowy odrzucony');
select pg_temp.expect_error($q$select set_my_push_settings('{"topics": {"polityka": true}}')$q$, 'Nieznany temat', 'nieznany temat odrzucony');
select pg_temp.expect_error($q$select set_my_push_settings('{"topics": {"events": "tak"}}')$q$, 'Nieprawidłowa wartość', 'temat musi być tak/nie');
set test.uid = :'D';
select register_push_token('ExpoPushToken[dddddddddddd]', 'ios');
select pg_temp.expect_error($q$select admin_send_push('{"topic": "events", "title": "x", "body": "y"}')$q$, 'Tylko właściciel', 'klient nie wyśle powiadomienia');
select pg_temp.expect_error($q$select admin_push_overview()$q$, 'Tylko właściciel', 'klient nie widzi statystyk');

-- ===== Właściciel: zasięg i wysyłka =====
set test.uid = :'OWNER';
-- automaty dzienne/tygodniowe włączamy dopiero w ich części testu (inaczej słusznie wysłałyby coś w innych dniach)
select admin_set_push_automation('last_minute', false);
select admin_set_push_automation('nudge', false);
select pg_temp.clock(:'d1', '12:00');
select pg_temp.check(admin_push_audience('articles', 'all') @> '{"total": 6, "push": 1, "inbox": 3, "noApp": 3, "pushOff": 0, "optedOut": 2}',
  'zasięg artykułu: 1 na telefon (Ala), 3 w aplikacji; Bartek nie chce artykułów, Darek żadnych promocji (0093)');
select admin_send_push('{"topic": "promotions", "title": "Coś miłego dla Ciebie 🎁", "body": "W tym tygodniu masaż + sauna taniej.", "route": "/masaz"}') as p1 \gset
select pg_temp.check((:'p1'::jsonb)->>'sentNow' = 'true' and ((:'p1'::jsonb)->>'recipients')::int = 5 and ((:'p1'::jsonb)->>'push')::int = 2,
  'promocja w południe: 5 osób (bez Darka), 2 na telefon (Ala, Bartek)');
select admin_send_push('{"topic": "promotions", "title": "Druga promocja", "body": "Jeszcze jedna okazja."}') as p2 \gset
select pg_temp.check(((:'p2'::jsonb)->>'push')::int = 1, 'limit tygodniowy: Bartek drugą promocję zobaczy tylko w aplikacji');
select pg_temp.check((admin_push_audience('promotions')->>'cap')::int = 1, 'zasięg pokazuje osoby z wyczerpanym limitem');
select pg_temp.expect_error($q$select admin_send_push('{"topic": "events", "title": " ", "body": "y"}')$q$, 'Wpisz tytuł', 'wiadomość bez tytułu');
select pg_temp.expect_error(format('select admin_send_push(%L)', jsonb_build_object('topic', 'events', 'title', 'x', 'body', repeat('y', 241))), 'najwyżej 240', 'za długa treść');
select pg_temp.expect_error($q$select admin_send_push('{"topic": "events", "title": "x", "body": "y", "route": "https://obce.pl"}')$q$, 'tylko do ekranów', 'obcy link odrzucony');
select pg_temp.expect_error($q$select admin_send_push('{"topic": "events", "title": "x", "body": "y", "audience": "wszyscy"}')$q$, 'grupa odbiorców', 'zła grupa odbiorców');
select pg_temp.expect_error($q$select admin_send_push('{"topic": "spam", "title": "x", "body": "y"}')$q$, 'Wybierz temat', 'zły temat');
select pg_temp.expect_error($q$select admin_send_push('{"topic": "articles", "title": "x", "body": "y", "route": "/artykul", "routeId": "nie-ma"}')$q$,
  'opublikowany artykuł', 'link do nieistniejącego artykułu odrzucony');
select pg_temp.expect_error(format('select admin_send_push(%L)', jsonb_build_object('topic', 'events', 'title', 'x', 'body', 'y',
  'scheduledFor', pg_temp.at(:'d1', '10:00'))), 'w przeszłości', 'wysyłka w przeszłości odrzucona');

-- nocna cisza: o 22:30 wiadomość czeka do 9:00
select pg_temp.clock(:'d1', '22:30');
select admin_send_push('{"topic": "events", "title": "Noc Kupały już w sobotę! 🔥", "body": "Wianki, ognisko i ceremonie do rana.", "route": "/wydarzenia"}') as p3 \gset
select pg_temp.check((:'p3'::jsonb)->>'sentNow' = 'false', 'po 21:00 nic nie wychodzi od razu');
reset role; select push_tick(); set role authenticated;
select pg_temp.check((select status from push_campaigns where id = ((:'p3'::jsonb)->>'id')::uuid) = 'scheduled', 'o 22:30 kampania dalej czeka');
select pg_temp.clock((:'d1'::date + 1), '09:05');
reset role; select push_tick(); set role authenticated;
select pg_temp.check((select status from push_campaigns where id = ((:'p3'::jsonb)->>'id')::uuid) = 'sent', 'o 9:05 rano kampania rozesłana');

-- zaplanowana i odwołana
select admin_send_push(jsonb_build_object('topic', 'recaps', 'title', 'Ale to był wieczór! 📸', 'body', 'Zobacz zdjęcia z wieczoru kakao.',
  'scheduledFor', pg_temp.at((:'d1'::date + 2), '18:00'))) as p4 \gset
select admin_send_push(jsonb_build_object('topic', 'recaps', 'title', 'Do odwołania', 'body', 'x', 'scheduledFor', pg_temp.at((:'d1'::date + 2), '18:00'))) as p5 \gset
select admin_cancel_push(((:'p5'::jsonb)->>'id')::uuid);
select pg_temp.expect_error(format('select admin_cancel_push(%L::uuid)', (:'p1'::jsonb)->>'id'), 'nie da się już odwołać', 'wysłanej nie odwołasz');
select pg_temp.clock((:'d1'::date + 2), '18:01');
reset role; select push_tick(); set role authenticated;
select pg_temp.check((select array_agg(status order by title) from push_campaigns where id in (((:'p4'::jsonb)->>'id')::uuid, ((:'p5'::jsonb)->>'id')::uuid))
  = array['sent', 'cancelled'], 'zaplanowana wyszła o czasie, odwołana nie');

-- ===== Wysyłka do Expo (atrapa): partie, odpowiedzi, wyłączenie odinstalowanej aplikacji =====
set test.uid = :'C';
select register_push_token('ExponentPushToken[BADBADBADBAD]', 'android');
set test.uid = :'OWNER';
select admin_send_push('{"topic": "events", "title": "Nordycka noc", "body": "Sobota, 19:00."}');
reset role; select push_tick(); set role authenticated;
select pg_temp.check((select count(*) from net.calls) >= 1 and (select bool_and(url = 'https://exp.host/--/api/v2/push/send') from net.calls),
  'wysyłka idzie do Expo');
reset role; select push_tick(); set role authenticated;
select pg_temp.check((select count(*) from t_msgs() where status = 'queued') = 0, 'po dwóch krokach kolejka pusta');
select pg_temp.check((select count(*) filter (where status = 'sent') > 0 and count(*) filter (where status = 'sending') = 0 from t_msgs()),
  'wiadomości oznaczone jako wysłane');
select pg_temp.check((select disabled_at is not null and last_error = 'DeviceNotRegistered' from t_tokens() where token = 'ExponentPushToken[BADBADBADBAD]'),
  'telefon bez aplikacji wyłączony po odpowiedzi Expo');
select pg_temp.check((admin_push_audience('events')->>'noApp')::int = 3, 'Celina znowu liczona jako „bez aplikacji”');

-- ===== Skrzynka w aplikacji =====
set test.uid = :'A';
select pg_temp.check((app_my_inbox()->>'unread')::int = jsonb_array_length(app_my_inbox()->'items') and jsonb_array_length(app_my_inbox()->'items') = 5,
  'Ala: 5 wiadomości w skrzynce, wszystkie nieprzeczytane');
select pg_temp.check(app_my_inbox()->'items'->0->>'title' = 'Nordycka noc', 'najnowsza na górze');
select mark_inbox_read((app_my_inbox()->'items'->0->>'id')::bigint);
select pg_temp.check((app_my_inbox()->>'unread')::int = 4, 'jedna przeczytana');
select mark_inbox_read();
select pg_temp.check((app_my_inbox()->>'unread')::int = 0, 'wszystkie przeczytane');
set test.uid = :'B';
select pg_temp.check(not exists (select 1 from jsonb_array_elements(app_my_inbox()->'items') x where x->>'topic' = 'articles'), 'Bartek nie dostaje artykułów');

-- ===== Automaty: przypomnienia =====
set test.uid = :'A';
select book_appointment(md5('zapiecek:s-plecy')::uuid, md5('zapiecek:g1')::uuid, md5('zapiecek:t-ania')::uuid,
  pg_temp.at(:'mon', '14:00'), '{}', null, md5('zapiecek:v-plecy-30')::uuid) as massage \gset
select book_sauna_evening(:'mon', 2) as sauna \gset
set test.uid = :'OWNER';
select pg_temp.clock((:'mon'::date - 1), '15:00');
reset role; select push_tick(); set role authenticated;
select pg_temp.check((select title = 'Masaż jutro 🙂' and body like 'Czekamy na Ciebie jutro o 14:00 — Masaż pleców%prowadzi Ania%' and kind = 'reminder'
  from t_msgs() where dedupe_key = 'r24:' || :'massage'), 'przypomnienie dzień przed masażem (jutro o 14:00, Ania)');
select pg_temp.check(not exists (select 1 from t_msgs() where dedupe_key = 'r24:' || :'sauna'), 'sauna (za 26 h) jeszcze bez przypomnienia');
select pg_temp.clock((:'mon'::date - 1), '18:00');
reset role; select push_tick(); set role authenticated;
reset role; select push_tick(); set role authenticated;
select pg_temp.check((select count(*) from t_msgs() where dedupe_key like 'r24:%') = 2
  and (select title from t_msgs() where dedupe_key = 'r24:' || :'sauna') = 'Wieczór w saunie — jutro 🔥', 'przypomnienie o saunie, bez duplikatów');
select pg_temp.clock(:'mon', '12:10');
reset role; select push_tick(); set role authenticated;
select pg_temp.check((select body like 'Masaż pleców i karku o 14:00, prowadzi Ania%' from t_msgs() where dedupe_key = 'r2:' || :'massage'), 'przypomnienie 2 h przed masażem');

-- ===== Automaty: zwolnione miejsce =====
select admin_save_event(jsonb_build_object('typeId', md5('zapiecek:e-ceremonia')::uuid, 'title', 'Ceremonia ognia',
  'start', pg_temp.at((:'mon'::date + 1), '18:00'), 'end', pg_temp.at((:'mon'::date + 1), '19:00'), 'capacity', 1)) as ev \gset
set test.uid = :'A';
select book_session(:'ev', 1) as ev_booking \gset
set test.uid = :'B';
select join_waitlist(:'ev', 1);
set test.uid = :'A';
select cancel_booking(:'ev_booking');
set test.uid = :'OWNER';
select pg_temp.clock(:'mon', '12:20');
reset role; select push_tick(); set role authenticated;
reset role; select push_tick(); set role authenticated;
select pg_temp.check((select count(*) from t_msgs() where user_id = :'B' and kind = 'waitlist') = 1
  and (select body like 'Ceremonia ognia — %' from t_msgs() where user_id = :'B' and kind = 'waitlist'), 'Bartek: zwolniło się miejsce (raz)');

-- ===== Automaty: wolne miejsca dziś, „dawno Cię nie było” =====
select admin_set_push_automation('last_minute', true);
select pg_temp.clock(:'mon', '13:30');
reset role; select push_tick(); set role authenticated;
reset role; select push_tick(); set role authenticated;
select pg_temp.check((select count(*) from push_campaigns where automation = 'last_minute') = 1, 'wolne miejsca dziś: jedna wiadomość dziennie');
select pg_temp.check((select body like 'Zostało 21 wolnych miejsc w saunie (17:00–23:00)%' from push_campaigns where automation = 'last_minute'), 'treść z liczbą miejsc');
select pg_temp.check(not exists (select 1 from t_msgs() m join push_campaigns c on c.id = m.campaign_id
  where c.automation = 'last_minute' and m.user_id = :'A'), 'kto już ma rezerwację na dziś, nie dostaje');
select admin_set_push_automation('last_minute', false);
select admin_set_push_automation('nudge', true);
select pg_temp.clock(:'thu', '11:30');
reset role; select push_tick(); set role authenticated;
reset role; select push_tick(); set role authenticated;
select pg_temp.check((select count(*) from push_campaigns where automation = 'nudge') = 1, '„dawno Cię nie było”: raz w tygodniu');
select pg_temp.check((select array_agg(p.full_name) from t_msgs() m join push_campaigns c on c.id = m.campaign_id join profiles p on p.id = m.user_id
  where c.automation = 'nudge') = array['Ewa'], 'tylko Ewa (była 40 dni temu)');
select pg_temp.clock((:'thu'::date + 1), '14:00');
reset role; select push_tick(); set role authenticated;
select pg_temp.check((select count(*) from push_campaigns where automation = 'last_minute') = 1, 'wyłączony automat nie wysyła');
select pg_temp.expect_error($q$select admin_set_push_automation('nudge', true, '{"weekday": 9}')$q$, 'poza zakresem', 'zły dzień tygodnia odrzucony');
select admin_set_push_automation('nudge', true, '{"weekday": 5, "hour": 10}');
select pg_temp.check((admin_push_overview()->'automations'->'nudge'->'params') = '{"weekday": 5, "hour": 10}'
  and not (admin_push_overview()->'automations'->'last_minute'->>'enabled')::boolean, 'ustawienia automatów zapisane');
select pg_temp.check((admin_push_overview()->>'people')::int = 3, 'statystyki: 3 osoby z aplikacją');
select pg_temp.check((select (x->>'recipients')::int = 5 and (x->>'delivered')::int = 2 from jsonb_array_elements(admin_push_campaigns()) x
  where x->>'id' = (:'p1'::jsonb)->>'id'), 'historia: odbiorcy i dostarczone');

-- ===== Wylogowanie: telefon przestaje dostawać =====
set test.uid = :'A';
select unregister_push_token('ExponentPushToken[aaaaaaaaaaaa]');
select pg_temp.check((app_my_settings()->'push'->>'devices')::int = 0, 'Ala bez telefonu po wylogowaniu');
reset role;
reset test.uid;
set role anon;
select pg_temp.expect_error($q$select app_my_inbox()$q$, 'permission denied', 'niezalogowany: brak skrzynki');
select pg_temp.expect_error($q$select push_tick()$q$, 'permission denied', 'harmonogram niedostępny z aplikacji');
reset role;
set role authenticated;
select pg_temp.expect_error($q$select push_tick()$q$, 'permission denied', 'zalogowany też nie uruchomi wysyłki');
select pg_temp.expect_error($q$select push_fanout(gen_random_uuid())$q$, 'permission denied', 'rozsyłanie tylko przez bazę');
reset role;

-- ===== Partie po 100 =====
\c - postgres
\ir _helpers.sql
select set_config('push.test_now', (((now() at time zone 'Europe/Warsaw')::date + 1 + time '12:00') at time zone 'Europe/Warsaw')::text, false);
insert into auth.users (id, email, email_confirmed_at)
  select ('00000000-0000-0000-0001-' || lpad(i::text, 12, '0'))::uuid, 'masa' || i || '@example.com', now() from generate_series(1, 150) i;
insert into push_tokens (token, user_id) select 'ExponentPushToken[masa' || lpad(i::text, 10, '0') || ']', ('00000000-0000-0000-0001-' || lpad(i::text, 12, '0'))::uuid
  from generate_series(1, 150) i;
truncate net.calls;
select admin_send_push('{"topic": "events", "title": "Dla wszystkich", "body": "Test partii."}');
select push_tick();
select pg_temp.check((select array_agg(jsonb_array_length(body) order by id) from net.calls) = array[100, 50], '150 telefonów = 2 partie (100 + 50)');
