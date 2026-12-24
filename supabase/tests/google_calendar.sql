-- Testy migracji 0032: kalendarz Google w obie strony (kolejka zmian, paczki do funkcji serwerowej,
-- odpowiedzi, zajęte terminy z kalendarza masażysty, uprawnienia). pg_net i Vault zastąpione atrapami.
\ir _helpers.sql

-- ===== Atrapy: pg_net (zapisuje wywołania, odpowiedzi wstawiamy ręcznie jak funkcja serwerowa) i Vault =====
create schema if not exists net;
create table net.calls (id bigserial primary key, url text, body jsonb, headers jsonb);
create table net._http_response (id bigint primary key, status_code int, content text, created timestamptz default now());
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                              headers jsonb default '{"Content-Type": "application/json"}', timeout_milliseconds int default 5000)
returns bigint language plpgsql as $$
declare v_id bigint;
begin
  insert into net.calls (url, body, headers) values (url, body, headers) returning id into v_id;
  return v_id;
end $$;
create schema if not exists vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
-- podgląd tabel (tylko w testach)
create function public.t_jobs() returns bigint language sql security definer as 'select count(*) from calendar_jobs';
create function public.t_events() returns setof calendar_events language sql security definer as 'select * from calendar_events';
create function public.t_busy(p uuid) returns bigint language sql security definer as
  $q$select count(*) from availability_exceptions where provider_id = p and source = 'google'$q$;
create function public.t_last_call() returns jsonb language sql security definer as 'select body from net.calls order by id desc limit 1';
create function public.t_last_call_id() returns bigint language sql security definer as 'select max(id) from net.calls';
-- odpowiedź „funkcji serwerowej”: wszystkie operacje z ostatniej paczki udane (albo z podanym kodem błędu)
create function public.t_respond(p_code int default 200, p_fail_code int default null, p_busy jsonb default '[]') returns void
language plpgsql security definer as $$
declare c record;
begin
  select * into c from net.calls order by id desc limit 1;
  insert into net._http_response (id, status_code, content) values (c.id, p_code, jsonb_build_object(
    'serviceEmail', 'zapiecek-kalendarz@sauna-zapiecek.iam.gserviceaccount.com',
    'results', coalesce((select jsonb_agg(o || jsonb_build_object('ok', p_fail_code is null, 'code', coalesce(p_fail_code, 200),
                                'error', case when p_fail_code is not null then 'Not Found' end))
                         from jsonb_array_elements(c.body->'ops') o), '[]'),
    'pulls', coalesce((select jsonb_agg(jsonb_build_object('targetId', p->>'targetId', 'from', p->>'from', 'to', p->>'to',
                                'ok', p_fail_code is null, 'code', coalesce(p_fail_code, 200), 'busy', p_busy,
                                'error', case when p_fail_code is not null then 'Not Found' end))
                       from jsonb_array_elements(c.body->'pulls') p), '[]'))::text);
end $$;
grant usage on schema net to public;
grant select on all tables in schema net to public;

insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now());
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}');
update profiles set phone = '+48600100200' where id = '00000000-0000-0000-0000-00000000c001';
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set A '00000000-0000-0000-0000-00000000c001'
\set ANIA '00000000-0000-0000-0000-00000000d001'
select md5('zapiecek:t-ania')::uuid as tania, md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 13 hours') at time zone 'Europe/Warsaw' as mon13,
       (date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '7 days 15 hours') at time zone 'Europe/Warsaw' as mon15,
       ((date_trunc('week', now() at time zone 'Europe/Warsaw') + interval '8 days')::date) as tue \gset

\c - tester
\ir _helpers.sql
set role authenticated;

-- ===== Bez kalendarza nic się nie kolejkuje =====
set test.uid = :'A';
select book_appointment(:'relaks'::uuid, md5('zapiecek:g1')::uuid, :'tania'::uuid, :'mon13'::timestamptz, '{}', null, :'v60'::uuid) as b1 \gset
select pg_temp.check(t_jobs() = 0, 'bez podłączonych kalendarzy rezerwacja nie tworzy zadań');

-- ===== Właściciel podłącza swój kalendarz =====
set test.uid = :'OWNER';
select pg_temp.check(admin_calendar()->'owner' = 'null'::jsonb and admin_calendar()->>'serviceEmail' is null, 'na start: brak kalendarza i e-maila robota');
select pg_temp.expect_error($q$select admin_save_calendar('{"calendarId": "nie-mail"}')$q$, 'Podaj adres kalendarza', 'zły adres kalendarza odrzucony');
select admin_save_calendar('{"calendarId": " Pawel.Saunowy@Gmail.com "}')->'owner'->>'calendarId' as cal \gset
select pg_temp.check(:'cal' = 'pawel.saunowy@gmail.com', 'adres kalendarza zapisany małymi literami, bez spacji');
select pg_temp.check(t_jobs() >= 1, 'podłączenie kalendarza dodaje istniejące wizyty do kolejki');

\c - postgres
\ir _helpers.sql
select pg_temp.check(calendar_tick() = 'no-secret', 'bez wspólnego sekretu nic nie wysyłamy');
insert into vault.decrypted_secrets values ('calendar_sync_secret', 's3kret-0123456789abcdef0123456789abcdef');
select calendar_tick() as r1 \gset
select pg_temp.check(:'r1' like 'sent 1 ops%', 'co minutę: wysłana paczka z 1 operacją (' || :'r1' || ')');
select t_last_call() as call1 \gset
select pg_temp.check((select headers->>'x-sync-secret' = 's3kret-0123456789abcdef0123456789abcdef' and url like '%/functions/v1/calendar-sync' from net.calls order by id desc limit 1),
  'paczka idzie do funkcji calendar-sync z sekretem');
select pg_temp.check((select o->>'op' = 'upsert' and o->>'calendarId' = 'pawel.saunowy@gmail.com'
    and o->>'eventId' = 'kb' || replace(:'b1', '-', '')
    and o->'event'->>'summary' like '💆 %(Ania) — Ala N.'
    and o->'event'->>'description' like 'Klient: Ala Nowak%Telefon: +48600100200%Masażysta: Ania%'
    and o->'event'->'start'->>'timeZone' = 'Europe/Warsaw'
    and o->'event'->'extendedProperties'->'private'->>'zapiecek' = '1'
  from jsonb_array_elements((:'call1'::jsonb)->'ops') o),
  'masaż w kalendarzu Pawła: usługa, masażystka, „Ala N.”, telefon, strefa Warszawa, znacznik Zapiecka');
select pg_temp.check((select o->>'eventId' ~ '^[0-9a-v]+$' and length(o->>'eventId') between 5 and 1024 from jsonb_array_elements((:'call1'::jsonb)->'ops') o),
  'identyfikator wydarzenia w formacie Google (0-9, a-v)');
select pg_temp.check(calendar_tick() = 'waiting', 'następna paczka dopiero po odpowiedzi na poprzednią');
select t_respond() is null as x \gset
select calendar_tick() as r2 \gset
select pg_temp.check((select count(*) from t_events()) = 1 and t_jobs() = 0, 'po odpowiedzi: wpis zapamiętany, kolejka pusta');
select pg_temp.check((select status = 'ok' and last_ok_at is not null from calendar_targets where kind = 'owner'), 'kalendarz Pawła: stan „działa”');
select pg_temp.check((select settings->'calendar'->>'serviceEmail' from locations limit 1) = 'zapiecek-kalendarz@sauna-zapiecek.iam.gserviceaccount.com',
  'e-mail robota zapisany (do pokazania w aplikacji)');
select pg_temp.check(calendar_tick() = 'idle', 'bez zmian — nic nie wysyłamy');
-- ta sama rezerwacja jeszcze raz w kolejce → identyczna treść → bez wysyłki
select calendar_enqueue('booking', :'b1'::uuid) is null as x \gset
select pg_temp.check(calendar_tick() = 'idle' and t_jobs() = 0, 'niezmieniona wizyta nie jest wysyłana drugi raz');

-- ===== Masażystka podłącza swój kalendarz =====
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_link_therapist_account(:'tania', 'ania@example.com') as x \gset
set test.uid = :'A';
select pg_temp.expect_error($q$select therapist_calendar()$q$, 'dla masażystów', 'klient nie ma ekranu kalendarza masażysty');
select pg_temp.expect_error($q$select admin_calendar()$q$, 'właściciel', 'klient nie widzi ustawień kalendarza Zapiecka');
set test.uid = :'ANIA';
select pg_temp.check(therapist_calendar()->>'serviceEmail' = 'zapiecek-kalendarz@sauna-zapiecek.iam.gserviceaccount.com',
  'masażystka widzi e-mail robota, któremu ma udostępnić kalendarz');
select therapist_save_calendar('ania.masaze@gmail.com')->'target'->>'status' as st \gset
select pg_temp.check(:'st' = 'pending', 'kalendarz masażystki zapisany, czeka na pierwsze połączenie');

\c - postgres
\ir _helpers.sql
select calendar_tick() as r3 \gset
select t_last_call() as call3 \gset
select pg_temp.check((select count(*) = 1 and bool_and(o->>'calendarId' = 'ania.masaze@gmail.com' and o->'event'->>'summary' like '💆 % — Ala N.'
    and o->'event'->>'summary' not like '%(Ania)%')
  from jsonb_array_elements((:'call3'::jsonb)->'ops') o), 'masaż dochodzi do kalendarza masażystki (Pawłowi nic nie wysyłamy drugi raz)');
select pg_temp.check(jsonb_array_length((:'call3'::jsonb)->'pulls') = 1
  and (:'call3'::jsonb)->'pulls'->0->>'calendarId' = 'ania.masaze@gmail.com', 'w paczce: sprawdzenie zajętych terminów masażystki');
-- odpowiedź: w kalendarzu Ani jest wizyta u lekarza w poniedziałek 15–16 i cały wtorek (urlop)
select t_respond(200, null, jsonb_build_array(
  jsonb_build_object('start', :'mon15', 'end', (:'mon15'::timestamptz + interval '1 hour')),
  jsonb_build_object('startDate', :'tue', 'endDate', (:'tue'::date + 1)))) is null as x \gset
select calendar_tick() as r4 \gset
select pg_temp.check(t_busy(:'tania') = 2, 'zajęte z kalendarza Google zapisane jako blokady masażystki');
select pg_temp.check((select bool_or((b->>'therapistId')::uuid = :'tania'::uuid and (b->>'start')::timestamptz = :'mon15'::timestamptz)
  from jsonb_array_elements(app_availability(now(), now() + interval '30 days')->'busy') b), 'aplikacja widzi te godziny jako zajęte');
select pg_temp.check((select count(*) = 1 from availability_exceptions where provider_id = :'tania' and source = 'google'
  and lower(during) = (:'tue'::date::timestamp at time zone 'Europe/Warsaw')
  and upper(during) = ((:'tue'::date + 1)::timestamp at time zone 'Europe/Warsaw')), 'wydarzenie całodniowe = cała doba czasu polskiego');

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error(format('select book_appointment(%L, %L, %L, %L, %L, null, %L)', :'relaks', md5('zapiecek:g2')::uuid, :'tania', :'mon15', '{}', :'v60'),
  'nie pracuje w tym czasie', 'klient nie zarezerwuje masażystki w godzinach zajętych w jej kalendarzu Google');

\c - postgres
\ir _helpers.sql
-- kolejne sprawdzenie: wizyta u lekarza zniknęła z kalendarza → blokada też znika
update calendar_targets set last_pull_at = null where kind = 'provider';
select calendar_tick() as r5 \gset
select t_respond(200, null, '[]') is null as x \gset
select calendar_tick() as r6 \gset
select pg_temp.check(t_busy(:'tania') = 0, 'usunięte z kalendarza Google → godziny znów wolne');

-- ===== Odwołanie wizyty usuwa ją z obu kalendarzy =====
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'A';
select cancel_booking(:'b1') is null as x \gset

\c - postgres
\ir _helpers.sql
select calendar_tick() as r7 \gset
select t_last_call() as call7 \gset
select pg_temp.check((select count(*) = 2 and bool_and(o->>'op' = 'delete') from jsonb_array_elements((:'call7'::jsonb)->'ops') o),
  'odwołana wizyta: usunięcie z kalendarza Pawła i masażystki');
select t_respond() is null as x \gset
select calendar_tick() as r8 \gset
select pg_temp.check((select count(*) from t_events()) = 0, 'po usunięciu: nic nie zostało w pamięci wpisów');

-- ===== Wydarzenie w kalendarzu Pawła; wyłączenie rodzaju „wydarzenia” je usuwa =====
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select app_events()->'types'->0->>'id' as t_noc \gset
select admin_save_event(jsonb_build_object('typeId', :'t_noc', 'title', 'Noc saunowa', 'description', 'Ceremonie',
  'start', :'mon13'::timestamptz + interval '6 hours', 'end', :'mon13'::timestamptz + interval '10 hours', 'capacity', 20, 'price', 120)) as ev1 \gset

\c - postgres
\ir _helpers.sql
select calendar_tick() as r9 \gset
select t_last_call() as call9 \gset
select pg_temp.check((select bool_or(o->>'eventId' = 'kc' || replace(:'ev1', '-', '') and o->'event'->>'summary' = '✨ Noc saunowa · 0/20 miejsc')
  from jsonb_array_elements((:'call9'::jsonb)->'ops') o), 'nowe wydarzenie w kalendarzu Pawła z liczbą miejsc');
select t_respond() is null as x \gset
select calendar_tick() as r10 \gset

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_save_calendar('{"calendarId": "pawel.saunowy@gmail.com", "send": {"event": false}}') is not null as x \gset

\c - postgres
\ir _helpers.sql
select calendar_tick() as r11 \gset
select t_last_call() as call11 \gset
select pg_temp.check((select bool_or(o->>'op' = 'delete' and o->>'eventId' = 'kc' || replace(:'ev1', '-', ''))
  from jsonb_array_elements((:'call11'::jsonb)->'ops') o), 'wyłączone „wydarzenia” → wydarzenie znika z kalendarza Pawła');
select t_respond() is null as x \gset
select calendar_tick() as r12 \gset

-- ===== Brak dostępu do kalendarza masażystki (nie udostępniła) =====
update calendar_targets set last_pull_at = null where kind = 'provider';
select calendar_tick() as r13 \gset
select t_respond(200, 404) is null as x \gset
select calendar_tick() as r14 \gset
select pg_temp.check((select status = 'no_access' and last_error is not null from calendar_targets where kind = 'provider'),
  'kalendarz nieudostępniony → stan „brak dostępu” z opisem');

-- ===== Zmiana kalendarza Pawła: stare wpisy sprzątane ze starego kalendarza =====
insert into calendar_events (calendar_id, event_id, kind, ref, hash) values ('stary@gmail.com', 'kbtest00001', 'booking', gen_random_uuid(), 'x');
select calendar_tick() as r15 \gset
select t_last_call() as call15 \gset
select pg_temp.check((select bool_or(o->>'op' = 'delete' and o->>'calendarId' = 'stary@gmail.com') from jsonb_array_elements((:'call15'::jsonb)->'ops') o),
  'wpisy w odłączonym kalendarzu są usuwane');
select t_respond() is null as x \gset
select calendar_tick() as r16 \gset

-- ===== Błąd funkcji: brak klucza Google =====
select calendar_enqueue('booking', :'b1'::uuid) is null as x \gset
update calendar_jobs set run_after = now();
insert into calendar_events (calendar_id, event_id, kind, ref, hash) values ('pawel.saunowy@gmail.com', 'kb' || replace(:'b1', '-', ''), 'booking', :'b1', 'x');
select calendar_tick() as r17 \gset
select (select max(id) from net.calls) as lastid \gset
insert into net._http_response (id, status_code, content) values (:lastid, 500, '{"error": "not-configured"}');
select calendar_tick() as r18 \gset
select pg_temp.check((select status = 'error' and last_error like 'Brak klucza Google%' from calendar_targets where kind = 'owner'),
  'brak klucza Google → czytelny błąd w ustawieniach');
select pg_temp.check((select attempts = 1 and run_after > now() from calendar_jobs where ref = :'b1'), 'zadanie wróci później (ponowienie z odstępem)');

-- ===== Chwilowy limit Google: funkcja zwraca wynik bez calendarId i targetId =====
-- (umowa z supabase/functions/calendar-sync/sync.ts: zadanie zostaje w kolejce, stan kalendarza się nie zmienia)
delete from calendar_jobs;
update calendar_targets set status = 'ok', last_error = null, last_pull_at = null;
insert into availability_exceptions (provider_id, during, reason, source)
  values (:'tania', tstzrange(:'mon15'::timestamptz, :'mon15'::timestamptz + interval '1 hour'), 'Kalendarz Google', 'google');
select calendar_enqueue('booking', :'b1'::uuid) is null as x \gset
select calendar_tick() as r19 \gset
select t_last_call() as call19 \gset
select pg_temp.check(jsonb_array_length((:'call19'::jsonb)->'ops') = 1 and jsonb_array_length((:'call19'::jsonb)->'pulls') = 1, 'paczka z jednym wpisem i jednym odczytem');
insert into net._http_response (id, status_code, content)
select max(id), 200, jsonb_build_object(
  'results', (select jsonb_agg((o - 'calendarId' - 'event') || '{"ok": false, "code": 429, "error": "Google chwilowo hamuje"}') from jsonb_array_elements((:'call19'::jsonb)->'ops') o),
  'pulls', (select jsonb_agg((p - 'targetId') || '{"ok": false, "code": 429, "error": "Google chwilowo hamuje", "busy": []}') from jsonb_array_elements((:'call19'::jsonb)->'pulls') p))::text
from net.calls;
select calendar_tick() as r20 \gset
select pg_temp.check((select count(*) = 2 and bool_and(status = 'ok' and last_error is null) from calendar_targets), 'chwilowy limit: oba kalendarze dalej „działa”');
select pg_temp.check((select attempts = 1 and run_after > now() and last_error = 'Google chwilowo hamuje' from calendar_jobs where ref = :'b1'),
  'chwilowy limit: zadanie zostaje w kolejce i wróci samo');
select pg_temp.check((select count(*) = 1 from t_events() where ref = :'b1'::uuid), 'chwilowy limit: niczego nie uznajemy za zrobione');
select pg_temp.check(t_busy(:'tania') = 1, 'chwilowy limit przy odczycie: zajęte godziny masażystki zostają');
-- o stanie decyduje ostatni wynik w paczce, dlatego funkcja daje udane zapisy na koniec
select calendar_apply_response(null::calendar_requests, 200, jsonb_build_object('results', jsonb_build_array(
  jsonb_build_object('op', 'delete', 'calendarId', 'pawel.saunowy@gmail.com', 'eventId', 'kbx1', 'kind', 'booking', 'ref', gen_random_uuid(), 'ok', false, 'code', 400, 'error', 'Bad Request'),
  jsonb_build_object('op', 'delete', 'calendarId', 'pawel.saunowy@gmail.com', 'eventId', 'kbx2', 'kind', 'booking', 'ref', gen_random_uuid(), 'ok', true, 'code', 204)))) is null as x \gset
select pg_temp.check((select status = 'ok' and last_error is null from calendar_targets where kind = 'owner'), 'jeden zły wpis i udany po nim: kalendarz „działa”');

-- ===== Samo prawo do odczytu: funkcja zwraca udany odczyt, a po nim drugi wynik „brak prawa zapisu” =====
select id as tid from calendar_targets where kind = 'provider' \gset
select jsonb_build_object('targetId', :'tid', 'from', :'mon13'::timestamptz - interval '1 day', 'to', :'mon13'::timestamptz + interval '2 days', 'ok', true, 'code', 200,
  'busy', jsonb_build_array(jsonb_build_object('start', :'mon15'::timestamptz, 'end', :'mon15'::timestamptz + interval '1 hour'))) as odczyt \gset
delete from availability_exceptions where source = 'google';
select calendar_apply_response(null::calendar_requests, 200, jsonb_build_object('pulls', jsonb_build_array(:'odczyt'::jsonb,
  jsonb_build_object('targetId', :'tid', 'ok', false, 'code', 403, 'error', 'Robot nie ma prawa zapisu')))) is null as x \gset
select pg_temp.check((select status = 'no_access' and last_error = 'Robot nie ma prawa zapisu' from calendar_targets where id = :'tid'),
  'samo prawo do odczytu: stan „brak dostępu” mimo udanego odczytu');
select pg_temp.check(t_busy(:'tania') = 1, 'samo prawo do odczytu: zajęte godziny nadal blokują rezerwacje');
select calendar_apply_response(null::calendar_requests, 200, jsonb_build_object('pulls', jsonb_build_array(:'odczyt'::jsonb))) is null as x \gset
select pg_temp.check((select status = 'ok' and last_error is null from calendar_targets where id = :'tid'), 'po daniu prawa zapisu „brak dostępu” znika przy następnym odczycie');

-- ===== Uprawnienia =====
\c - tester
\ir _helpers.sql
set role anon;
select pg_temp.expect_error($q$select calendar_tick()$q$, 'permission denied', 'anon nie uruchomi wysyłki');
select pg_temp.expect_error($q$select calendar_claim(5)$q$, 'permission denied', 'anon nie pobierze paczki zmian');
select pg_temp.check(calendar_check_secret('s3kret-0123456789abcdef0123456789abcdef'), 'funkcja serwerowa: prawdziwy sekret rozpoznany');
select pg_temp.check(not calendar_check_secret('zly-sekret-0123456789abcdef0123456789abcd') and not calendar_check_secret(''), 'zły albo pusty sekret odrzucony');
set role authenticated;
set test.uid = :'A';
select pg_temp.expect_error($q$select calendar_set_busy(gen_random_uuid(), now(), now() + interval '1 day', '[]')$q$, 'permission denied',
  'klient nie wpisze sobie blokad');
select pg_temp.expect_error($q$select admin_set_therapist_calendar(gen_random_uuid(), 'x@gmail.com')$q$, 'właściciel', 'klient nie zmieni kalendarza masażysty');
select pg_temp.expect_error($q$select count(*) from calendar_targets$q$, 'permission denied', 'klient nie czyta ustawień kalendarzy wprost');
set test.uid = :'OWNER';
select admin_set_therapist_calendar(:'tania', '') is not null as x \gset
select pg_temp.check((select count(*) = 1 from jsonb_array_elements(admin_calendar()->'therapists') t
  where t->>'id' = :'tania' and t->'target' = 'null'::jsonb), 'właściciel odłącza kalendarz masażystki');
