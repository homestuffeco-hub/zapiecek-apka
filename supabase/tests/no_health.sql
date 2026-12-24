-- Testy migracji 0098: nie ma tabeli z danymi o zdrowiu, a zabieg z prądem, impulsami albo ultradźwiękami klient umawia tylko przez telefon.
-- Bez 0098 większość pada. Uruchamiać z folderu supabase (tak robi run_local.sh), bo \copy czyta stamtąd pliki migracji i cofania.
\ir _helpers.sql

-- ---------- 1. Rozpoznawanie po słowach ----------
-- Lista „przez telefon / zwykły” z mobile/tests/booking-terms.test.mjs. Zmieniasz regułę w aplikacji (usesDevice)? Zmień też tutaj i w uses_device.
create function pg_temp.device(w text) returns boolean language plpgsql as $$
declare r boolean;
begin execute 'select uses_device($1)' into r using w; return r; exception when undefined_function then return null; end $$;
create temp table words (yes boolean, w text);
insert into words select true, unnest(array['BEM całe ciało + REM', 'Kapsuła TIM + kark i barki', 'Pierwszy raz z REM', 'Plecy z nasadką ultradźwiękową', 'Twarz i szyja ultradźwiękami',
  'Elektrostymulacja nóg', 'Zabieg impulsowy', 'Elektromasaż', 'Masaż elektryczny', 'Masaż TENS', 'Stymulacja EMS', 'Plecy ultradzwieki', 'Prady na kark', 'Galwanizacja',
  'Elektroterapia', 'Elektrody na kark', 'Elektroakupunktura', 'Elektropuls', 'ELEKTROSTYMULACJA MIĘŚNI', 'elektrostymulacja miesni', 'Elektronika zostaje w szatni, na plecy elektrody',
  'Masaż elektroniczny', 'Elektroniczna stymulacja mięśni', 'Stymulacja elektroniczna', 'Elektroniczny masażer karku', 'elektroniczna akupunktura', 'Masażer elektryczny', 'Zestaw do masażu elektrycznego', 'Mikroprądy na twarz', 'mikroprąd', 'Kąpiel elektrolityczna stóp']);
insert into words select false, unnest(array['Klasyczny', 'Sesja w kapsule', 'Masaż premium', 'Remedium na stres', 'Bemowo', 'Masaż gorącymi kamieniami', 'Intymny relaks', 'Pradawny rytuał',
  'Stół elektrycznie podnoszony', 'System relaksu', '',
  'Zostaw elektronikę w szatni', 'ELEKTRONIKĘ ZOSTAW W SZATNI', 'Zostaw elektronike w szafce', 'Szafka z elektronicznym zamkiem',
  'elektroniczny bilet', 'elektroniczny zamek w szafce', 'Po masażu elektroniczny zamek otworzysz kartą', 'Kup elektronicznie masaż', 'Masażysta elektronicznie potwierdza termin', 'Stół do masażu elektrycznie podnoszony', 'Woda z elektrolitami po masażu', 'Napój elektrolitowy']);
-- tylko w bazie: wielkie polskie litery (lower() zależy od ustawień serwera), nowe wiersze, twarda spacja, znaki przy słowie, odmiana, brak opisu
insert into words values (true, 'PLECY ULTRADŹWIĘKAMI'), (true, 'SŁABY PRĄD'), (true, E'Masaż\nelektryczny'), (true, U&'Masa\017C\00A0elektryczny'), (true, '(REM)'), (true, 'Zabieg/BEM/60'), (true, 'praca prądem.'),
  (true, 'Kark i barki. Masaż dłońmi w rękawicach, przez które płynie bardzo słaby prąd.'), (true, 'Rewitalizacja stóp. Platforma wysyła delikatne impulsy.'),
  (false, 'Prądnik Czerwony'), (false, 'Kremowy masaż'), (false, 'Czas dla ciała, timing dowolny'), (false, null);
select pg_temp.check(pg_temp.device(w) = yes, case when yes then 'przez telefon: ' else 'zwykły: ' end || coalesce(replace(w, E'\n', ' '), '(brak)')) from words;

-- ---------- 2. Tabela ze zdrowiem ----------
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{"full_name": "Paweł Właściciel"}', '{"provider": "google"}'),
  ('00000000-0000-0000-0000-00000000b001', 'recepcja@example.com', now(), '{"full_name": "Renata Recepcja"}', '{"provider": "google"}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Ala Nowak"}', '{"provider": "email"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Nowak"}', '{"provider": "email"}'),
  ('00000000-0000-0000-0000-00000000d001', 'ania@example.com', now(), '{"full_name": "Ania"}', '{"provider": "google"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set REC '00000000-0000-0000-0000-00000000b001'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set OLA '00000000-0000-0000-0000-00000000c002'
\set ANIA '00000000-0000-0000-0000-00000000d001'
select pg_temp.check(to_regclass('public.client_health_notes') is null, 'nie ma tabeli client_health_notes');
select pg_temp.check(not exists (select 1 from information_schema.columns where table_schema = 'public' and column_name ~ 'allerg|contraind'), 'żadna tabela nie ma kolumn na alergie ani przeciwwskazania');
select pg_temp.check(not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%client_health_notes%'), 'żadna funkcja o niej nie wspomina');
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, name text);
select backup_export()::jsonb->'tables' as bk \gset
select pg_temp.check(not :'bk'::jsonb ? 'client_health_notes' and :'bk'::jsonb ? 'bookings' and :'bk'::jsonb ? 'profiles', 'kopia bazy robi się dalej, już bez tej tabeli');

-- ---------- 3. Rezerwacja ----------
select (now() at time zone 'Europe/Warsaw')::date as today \gset
select (:'today'::date + 3)::text as d3, (:'today'::date + 4)::text as d4, md5('zapiecek:t-ania')::uuid as tania, md5('zapiecek:t-darek')::uuid as tdarek, md5('zapiecek:g1')::uuid as g1,
       md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60 \gset
select admin_link_therapist_account(:'tania', 'ania@example.com') as x \gset
delete from availability_rules where provider_id in (:'tania', :'tdarek');
insert into provider_shifts (provider_id, during) select p, tstzrange(pg_temp.at(d, '08:00'), pg_temp.at(d, '21:00'), '[)') from unnest(array[:'d3'::date, :'d4'::date]) d, unnest(array[:'tania', :'tdarek']::uuid[]) p;
-- Darek robi tylko to, co ma na liście: pozwala sprawdzić opis osoby, która danego zabiegu nie robi
update providers set all_services = false where id = :'tdarek';
create function public.t_svc(p_name text, p_short text, p_desc text, out s uuid, out v uuid) language plpgsql security definer set search_path = public as $$
begin
  insert into services (location_id, name, short_description, description, category, model, duration_minutes, price) values (current_location(), p_name, p_short, p_desc, 'masaz', 'appointment', 60, 200) returning id into s;
  insert into service_variants (service_id, duration_minutes, price) values (s, 60, 200) returning id into v;
end $$;
create function public.t_text(p_prov uuid, p_svc uuid, p_short text, p_desc text) returns void language sql security definer set search_path = public as $$
  insert into provider_service_texts (provider_id, service_id, short_description, description) values (p_prov, p_svc, p_short, p_desc)
  on conflict (provider_id, service_id) do update set short_description = excluded.short_description, description = excluded.description $$;
create function public.t_untext(p_svc uuid) returns void language sql security definer set search_path = public as 'delete from provider_service_texts where service_id = p_svc';
create function public.t_does(p_prov uuid, p_svc uuid) returns void language sql security definer set search_path = public as 'insert into service_providers (provider_id, service_id) values (p_prov, p_svc)';
create function public.t_active(p_prov uuid, p_on boolean) returns void language sql security definer set search_path = public as 'update providers set active = p_on where id = p_prov';
create function public.t_mine(p_user uuid) returns bigint language sql security definer set search_path = public as 'select count(*) from bookings where client_id = p_user';
create function public.t_item(p uuid) returns uuid language sql security definer set search_path = public as 'select service_id from booking_items where booking_id = p and service_id is not null';
create function public.t_status(p uuid) returns text language sql security definer set search_path = public as 'select status::text from bookings where id = p';
select s as rem, v as rem_v from t_svc('Pierwszy raz z REM', null, null) \gset
select s as sho, v as sho_v from t_svc('Plecy', 'Z użyciem BEM', null) \gset
select s as des, v as des_v from t_svc('Kark i barki', 'Krótko', 'Masaż delikatnymi impulsami, które prowadzi masażysta.') \gset
select s as own, v as own_v from t_svc('Plecy i ramiona', 'Ciepły olej', 'Spokojne tempo.') \gset

\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OWNER';
select admin_invite_desk('recepcja@example.com') as x \gset
select admin_save_promotion(jsonb_build_object('title', 'Zabieg i sauna', 'serviceId', :'des', 'variantId', :'des_v', 'eveningMode', 'any', 'eveningSeats', 1, 'price', 150, 'visible', true, 'maxUses', 1)) as pdev \gset
select admin_save_promotion(jsonb_build_object('title', 'Relaks i sauna', 'serviceId', :'relaks', 'variantId', :'v60', 'eveningMode', 'any', 'eveningSeats', 1, 'price', 150, 'visible', true)) as pok \gset

set test.uid = :'ALA';
\set MSG 'umówisz przez telefon'
select pg_temp.expect_error(format('select book_appointment(%L, %L, %L, %L::timestamptz, p_variant => %L)', :'rem', :'g1', :'tania', pg_temp.at(:'d3'::date, '09:00'), :'rem_v'), :'MSG', 'klient: urządzenie w nazwie');
select pg_temp.expect_error(format('select book_appointment(%L, %L, %L, %L::timestamptz, p_variant => %L)', :'sho', :'g1', :'tania', pg_temp.at(:'d3'::date, '09:00'), :'sho_v'), :'MSG', 'klient: urządzenie w krótkim opisie');
select pg_temp.expect_error(format('select book_appointment(%L, %L, %L, %L::timestamptz, p_variant => %L)', :'des', :'g1', :'tania', pg_temp.at(:'d3'::date, '09:00'), :'des_v'), :'MSG', 'klient: urządzenie w pełnym opisie');
select pg_temp.expect_error(format('select book_appointment(p_service => %L, p_resource => %L, p_provider => %L, p_start => %L::timestamptz, p_addons => ''{}'', p_for_name => ''Dla mamy'', p_variant => %L, p_pass => null)',
  :'rem', :'g1', :'tania', pg_temp.at(:'d3'::date, '09:00'), :'rem_v'), :'MSG', 'wywołanie tak, jak robi to aplikacja 1.1.0 i 1.2.0');
select pg_temp.expect_error(format('select book_appointment(%L, %L, null, %L::timestamptz, p_variant => %L)', :'rem', :'g1', pg_temp.at(:'d3'::date, '09:00'), :'rem_v'), :'MSG', 'bez wybranej osoby też');
select t_text(:'tania', :'own', 'U mnie inaczej', 'Pracuję ultradźwiękami.');
select pg_temp.expect_error(format('select book_appointment(%L, %L, %L, %L::timestamptz, p_variant => %L)', :'own', :'g1', :'tania', pg_temp.at(:'d3'::date, '09:00'), :'own_v'), :'MSG', 'klient: urządzenie we własnym opisie masażystki');
select t_does(:'tdarek', :'own');
select pg_temp.expect_error(format('select book_appointment(%L, %L, %L, %L::timestamptz, p_variant => %L)', :'own', :'g1', :'tdarek', pg_temp.at(:'d3'::date, '09:00'), :'own_v'), :'MSG', 'także u innej osoby, która robi ten zabieg (tak samo w aplikacji)');
select pg_temp.expect_error(format('select book_promotion(%L, %L, %L, %L::timestamptz, %L::date)', :'pdev', :'g1', :'tania', pg_temp.at(:'d3'::date, '09:00'), :'d3'), :'MSG', 'klient: zabieg w promocji');
select pg_temp.check(t_mine(:'ALA') = 0, 'po odmowach nic nie zostaje, także wieczór z promocji');

-- to, co ma działać dalej
select t_untext(:'own'); select t_text(:'tania', :'rem', 'BEM', 'BEM');
select book_appointment(:'own', :'g1', :'tania', pg_temp.at(:'d3'::date, '09:00'), p_variant => :'own_v') as b1 \gset
select pg_temp.check(t_item(:'b1') = :'own'::uuid, 'zwykły masaż klient rezerwuje; opis innego zabiegu się nie liczy');
select t_text(:'tdarek', :'relaks', '', 'Pracuję prądem.');
select book_appointment(:'relaks', :'g1', :'tania', pg_temp.at(:'d3'::date, '11:00'), p_variant => :'v60') as b2 \gset
select pg_temp.check(t_item(:'b2') = :'relaks'::uuid, 'opis osoby, która tego masażu nie robi, się nie liczy');
select t_does(:'tdarek', :'relaks'); select t_active(:'tdarek', false);
select (book_promotion(:'pok', :'g1', :'tania', pg_temp.at(:'d4'::date, '09:00'), :'d4'::date)->>'bookingId') as b3 \gset
select pg_temp.check(t_item(:'b3') = :'relaks'::uuid, 'promocja ze zwykłym masażem działa; opis osoby nieaktywnej się nie liczy');
select t_active(:'tdarek', true); select t_untext(:'relaks');

-- obsługa wpisuje ręcznie
set test.uid = :'ANIA';
select pg_temp.expect_error(format('select book_appointment(%L, %L, %L, %L::timestamptz, p_variant => %L)', :'rem', :'g1', :'tania', pg_temp.at(:'d3'::date, '13:00'), :'rem_v'), :'MSG', 'masażystka w rezerwacji dla klientów widzi to samo co klient');
select therapist_add_visit(jsonb_build_object('start', pg_temp.at(:'d3'::date, '13:00'), 'serviceId', :'rem', 'variantId', :'rem_v', 'name', 'Klient z telefonu')) as c1 \gset
select pg_temp.check(t_item(:'c1') = :'rem'::uuid, 'masażystka wpisuje taki zabieg w swoim grafiku');
set test.uid = :'REC';
select therapist_add_visit(jsonb_build_object('id', :'tania', 'start', pg_temp.at(:'d3'::date, '15:00'), 'serviceId', :'des', 'variantId', :'des_v', 'name', 'Klient z telefonu', 'phone', '600 700 833')) as c2 \gset
select pg_temp.check(t_item(:'c2') = :'des'::uuid, 'recepcja też');
set test.uid = :'OWNER';
select therapist_add_visit(jsonb_build_object('id', :'tania', 'start', pg_temp.at(:'d3'::date, '17:00'), 'serviceId', :'sho', 'variantId', :'sho_v', 'name', 'Klient z telefonu')) as c3 \gset
select pg_temp.check(t_item(:'c3') = :'sho'::uuid, 'właściciel też');
select book_appointment(:'rem', :'g1', :'tania', pg_temp.at(:'d3'::date, '19:00'), p_for_name => 'Gość', p_variant => :'rem_v') as c4 \gset
select pg_temp.check(t_item(:'c4') = :'rem'::uuid, 'właściciel może też zwykłą rezerwacją');
select therapist_edit_visit(:'b1', jsonb_build_object('serviceId', :'rem', 'variantId', :'rem_v')) as x \gset
select pg_temp.check(t_item(:'b1') = :'rem'::uuid, 'obsługa zmienia umówiony masaż na taki zabieg');

-- umówioną wizytę klient odwołuje, a konto usuwa jak dawniej
set test.uid = :'ALA';
select cancel_booking(:'b1') as x \gset
select pg_temp.check(t_status(:'b1') = 'cancelled', 'klient odwołuje wizytę na taki zabieg sam');
set test.uid = :'OLA';
select delete_my_account();
\c - postgres
\ir _helpers.sql
select pg_temp.check(not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-00000000c002') and not exists (select 1 from profiles where id = '00000000-0000-0000-0000-00000000c002'), 'usuwanie konta działa bez tej tabeli');

-- ---------- 4. Wgranie jeszcze raz, cofnięcie i dane w tabeli ----------
-- cała migracja i całe cofanie jako jeden tekst: jeden błąd = nic się nie zmienia, jak przy apply_migration
create temp table f (n serial, src text, line text);
\copy f (line) from 'migrations/0098_no_health_data.sql' with (format csv, delimiter E'\x01', quote E'\x02')
update f set src = 'up' where src is null;
\copy f (line) from 'rollback/0098_cofnij.sql' with (format csv, delimiter E'\x01', quote E'\x02')
update f set src = 'down' where src is null;
select (select string_agg(coalesce(line, ''), E'\n' order by n) from f where src = 'up') as up, (select string_agg(coalesce(line, ''), E'\n' order by n) from f where src = 'down') as down \gset
create function pg_temp.run(q text, name text) returns text language plpgsql as $$
begin execute q; return 'ok   ' || name; exception when others then return 'FAIL ' || name || ' (' || sqlerrm || ')'; end $$;
create function pg_temp.notes(q text) returns bigint language plpgsql as $$
declare r bigint; begin execute q into r; return r; exception when others then return -1; end $$;
create function pg_temp.fn() returns text language sql as $$
  select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = 'public.book_appointment(uuid,uuid,uuid,timestamptz,uuid[],text,uuid,uuid)'::regprocedure $$;
select pg_temp.fn() as after97 \gset
select pg_temp.run(:'up', 'ponowne wgranie niczego nie psuje');
select pg_temp.check(pg_temp.fn() = :'after97', 'ponowne wgranie nie dopisuje warunku drugi raz');
select pg_temp.run(:'down', 'cofnięcie przechodzi');
select pg_temp.fn() as before97 \gset
select pg_temp.check(:'before97' <> :'after97' and not exists (select 1 from pg_proc where proname = 'book_appointment' and prosrc like '%service_by_phone%') and to_regprocedure('uses_device(text)') is null and to_regprocedure('service_by_phone(uuid)') is null, 'po cofnięciu nie ma ani warunku w rezerwacji, ani funkcji pomocniczych');
select pg_temp.check((select relrowsecurity from pg_class where oid = to_regclass('public.client_health_notes'))
  and (select count(*) from pg_policy where polrelid = to_regclass('public.client_health_notes')) = 3
  and not has_table_privilege('authenticated', to_regclass('public.client_health_notes'), 'insert') and not has_table_privilege('anon', to_regclass('public.client_health_notes'), 'update'),
  'tabela wraca z ochroną wierszy, trzema regułami i bez prawa zapisu z aplikacji');
select pg_temp.run(format('insert into client_health_notes (user_id, preferences) values (%L, ''test'')', :'ALA'), 'wpis próbny');
select pg_temp.expect_error(:'up', 'nie jest pusta', 'tabela z danymi: migracja przerywa się z jasnym komunikatem');
select pg_temp.check(pg_temp.notes('select count(*) from client_health_notes') = 1 and pg_temp.fn() = :'before97' and to_regprocedure('uses_device(text)') is null, 'i nic się wtedy nie zmienia');
select pg_temp.run('delete from client_health_notes', 'wpis próbny usunięty');
select pg_temp.run(:'up', 'wgranie po cofnięciu przechodzi');
select pg_temp.check(to_regclass('public.client_health_notes') is null and pg_temp.fn() = :'after97' and pg_temp.fn() <> :'before97', 'i daje dokładnie to samo co za pierwszym razem');
select pg_temp.check((select count(*) = 2 and not bool_or(has_function_privilege(r, p.oid, 'execute')) from pg_proc p, unnest(array['anon', 'authenticated']) r
  where p.proname = 'service_by_phone' and p.pronamespace = 'public'::regnamespace), 'service_by_phone: niedostępna z aplikacji');
select pg_temp.check((select count(*) = 2 and not bool_or(has_function_privilege(r, p.oid, 'execute')) from pg_proc p, unnest(array['anon', 'authenticated']) r
  where p.proname = 'uses_device' and p.pronamespace = 'public'::regnamespace), 'uses_device: niedostępna z aplikacji');
