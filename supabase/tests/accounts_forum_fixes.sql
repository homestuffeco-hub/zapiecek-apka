-- Testy migracji 0089: usunięcie masażysty odłącza konto, imię usuniętej osoby znika tylko z wiadomości obsługi, limit nowych kont
-- liczony po adresie, zastrzeżona nazwa i adresy stron w imieniu, powiadomienia z forum bez podpisu klienta, klucze w cenniku wynajmu.
-- Drogi logowania po obcej osobie: login_takeover.sql. Równoległe zakładanie kont: osobna próba (node), bo psql ma jedno połączenie.
\ir _helpers.sql
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000a001', 'wlasciciel@example.com', now(), '{"full_name": "Paweł Właściciel"}'),
  ('00000000-0000-0000-0000-00000000d001', 'darek@example.com', now(), '{"full_name": "Darek Masażysta"}'),
  ('00000000-0000-0000-0000-00000000d002', 'ania@example.com', now(), '{"full_name": "Ania Masażystka"}'),
  ('00000000-0000-0000-0000-00000000c001', 'ala@example.com', now(), '{"full_name": "Alicja Nowak"}'),
  ('00000000-0000-0000-0000-00000000c002', 'ola@example.com', now(), '{"full_name": "Ola Kot"}'),
  ('00000000-0000-0000-0000-00000000c003', 'jan@example.com', now(), '{"full_name": "Jan Zych"}'),
  ('00000000-0000-0000-0000-00000000c004', 'dowcip@example.com', now(), '{"full_name": "na Ciebie"}');
\set OWNER '00000000-0000-0000-0000-00000000a001'
\set DAREK '00000000-0000-0000-0000-00000000d001'
\set ANIA '00000000-0000-0000-0000-00000000d002'
\set ALA '00000000-0000-0000-0000-00000000c001'
\set OLA '00000000-0000-0000-0000-00000000c002'
\set JAN '00000000-0000-0000-0000-00000000c003'
\set DOWCIP '00000000-0000-0000-0000-00000000c004'
select md5('zapiecek:t-darek')::uuid as tdarek, md5('zapiecek:t-ania')::uuid as tania, md5('zapiecek:t-siergiej')::uuid as tsierg, md5('zapiecek:t-nowy-8')::uuid as tpusty,
       md5('zapiecek:s-relaks')::uuid as relaks, md5('zapiecek:v-relaks-60')::uuid as v60 \gset
update providers set profile_id = :'DAREK' where id = :'tdarek';
update providers set profile_id = :'ANIA' where id = :'tania';
update providers set profile_id = :'OWNER' where id = :'tsierg'; -- właściciel, który też masuje
update profiles set role = 'external_therapist' where id in (:'DAREK', :'ANIA');

-- wizyta wpisana wprost: godzina względem teraz, każda w osobnym gabinecie
create function public.t_visit(p_provider uuid, p_client uuid, p_start timestamptz) returns uuid language plpgsql security definer set search_path = public as $$
declare b uuid; r uuid;
begin
  insert into resources (location_id, kind, name) values (current_location(), 'massage_room', 'Gabinet ' || gen_random_uuid()) returning id into r;
  insert into bookings (location_id, client_id, status) values (current_location(), p_client, 'confirmed') returning id into b;
  insert into booking_items (booking_id, service_id, variant_id, unit_price) values (b, md5('zapiecek:s-relaks')::uuid, md5('zapiecek:v-relaks-60')::uuid, 170);
  insert into resource_reservations (booking_id, resource_id, provider_id, during) values (b, r, p_provider, tstzrange(p_start, p_start + interval '1 hour', '[)'));
  return b;
end $$;
-- dostęp testu do danych, których aplikacja nie czyta
create function public.t_text(q text) returns text language plpgsql security definer as $$ declare r text; begin execute q into r; return r; end $$;
grant execute on function public.t_text(text) to public;
create function pg_temp.passes(q text, name text) returns text language plpgsql as $$
begin
  execute q;
  return 'ok   ' || name;
exception when others then
  return 'FAIL ' || name || ' (' || sqlerrm || ')';
end $$;

-- ===== 1. usunięcie masażysty =====
select t_visit(:'tdarek', :'ALA', now() - interval '9 days') as past \gset
select pg_temp.at((now() at time zone 'Europe/Warsaw')::date + 5, '13:30') as next_visit \gset
select t_visit(:'tdarek', :'ALA', :'next_visit'::timestamptz) as f1 \gset
select t_visit(:'tdarek', :'OLA', :'next_visit'::timestamptz + interval '2 days') as f2 \gset
select pg_temp.expect_error(format('select admin_delete_therapist(%L)', :'tdarek'),
  'zaplanowane wizyty: 2, najbliższa ' || to_char(:'next_visit'::timestamptz at time zone 'Europe/Warsaw', 'DD.MM.YYYY') || ', 13:30',
  'osoba z przyszłymi wizytami: odmowa z ich liczbą i datą najbliższej');
select pg_temp.check((select active and profile_id = :'DAREK' from providers where id = :'tdarek'), 'po odmowie nic się nie zmienia');
select cancel_booking(:'f1') is null as x \gset
select pg_temp.expect_error(format('select admin_delete_therapist(%L)', :'tdarek'), 'zaplanowane wizyty: 1,', 'odwołana wizyta się nie liczy');
select cancel_booking(:'f2') is null as x \gset
insert into calendar_targets (location_id, kind, provider_id, calendar_id) values (current_location(), 'provider', :'tdarek', 'darek@example.com'), (current_location(), 'provider', :'tania', 'ania@example.com');
insert into availability_exceptions (provider_id, during, source) select p, tstzrange(now() + interval '20 days', now() + interval '20 days 2 hours', '[)'), 'google' from unnest(array[:'tdarek', :'tania']::uuid[]) p;
select admin_delete_therapist(:'tdarek') as r \gset
select pg_temp.check((select array_agg(provider_id) from calendar_targets where kind = 'provider') = array[:'tania']::uuid[]
  and (select array_agg(provider_id) from availability_exceptions where source = 'google') = array[:'tania']::uuid[], 'kalendarz Google usuniętej osoby odłączony, cudzy zostaje');
select pg_temp.check(:'r' = 'deactivated', 'z samą historią: wyłączony, nie skasowany');
begin;
delete from calendar_targets;
insert into calendar_events (calendar_id, event_id, kind, ref, hash) values ('darek@example.com', 'wpistestowy', 'booking', :'past', 'x');
select pg_temp.check(calendar_tick() <> 'no-targets', 'odłączony jedyny kalendarz: wpisy o wizytach jeszcze znikną z Google');
delete from calendar_events;
select pg_temp.check(calendar_tick() = 'no-targets', 'bez kalendarzy i bez wpisów automat nic nie robi');
rollback;
select pg_temp.check((select not active and profile_id is null from providers where id = :'tdarek'), 'konto odłączone od wyłączonej osoby');
select pg_temp.check((select count(*) from resource_reservations where booking_id = :'past' and provider_id = :'tdarek') = 1, 'historia wizyt zostaje');
select pg_temp.check((select role from profiles where id = :'DAREK') = 'external_therapist', 'rola konta bez zmian');
-- druga droga: brak wizyt, ale osoba prowadziła wydarzenie, więc bazie nie wolno jej skasować
insert into providers (location_id, display_name, profile_id) values (current_location(), 'Prowadząca', :'JAN') returning id as tprow \gset
insert into sessions (service_id, resource_id, title, starts_at, ends_at, capacity, price, kind, host_provider_id)
  select md5('zapiecek:e-ceremonia')::uuid, c.zone_id, 'Dawna ceremonia', now() - interval '20 days', now() - interval '20 days' + interval '2 hours', 20, 60, 'event', :'tprow' from sauna_config() c;
select admin_delete_therapist(:'tprow') as r \gset
select pg_temp.check(:'r' = 'deactivated' and (select not active and profile_id is null from providers where id = :'tprow'), 'osoba z prowadzonym wydarzeniem: też odłączona');
-- właściciel, który masuje, zostaje właścicielem
select t_visit(:'tsierg', :'ALA', now() - interval '3 days') as x \gset
select admin_delete_therapist(:'tsierg') as r \gset
select pg_temp.check((select profile_id is null from providers where id = :'tsierg') and (select role from profiles where id = :'OWNER') = 'admin',
  'właściciel usunięty z listy masażystów zostaje właścicielem');
select pg_temp.check(admin_delete_therapist(:'tpusty') = 'deleted', 'osoba bez historii znika jak dotąd');

\c - tester
\ir _helpers.sql
create function pg_temp.passes(q text, name text) returns text language plpgsql as $$
begin
  execute q;
  return 'ok   ' || name;
exception when others then
  return 'FAIL ' || name || ' (' || sqlerrm || ')';
end $$;
set role authenticated;
set test.uid = :'DAREK';
select pg_temp.check(my_provider_id() is null and app_me()->>'therapistId' is null, 'usunięty masażysta: aplikacja nie pokazuje mu Panelu');
select pg_temp.expect_error('select therapist_clients()', 'nie jest kontem masażysty', 'usunięty masażysta nie zobaczy klientów');
select pg_temp.expect_error('select therapist_revenue(current_date - 30, current_date)', 'nie jest kontem masażysty', 'usunięty masażysta nie zobaczy utargu');
select pg_temp.expect_error('select app_day_agenda(current_date)', 'tylko właściciel i masażyści', 'usunięty masażysta nie zobaczy planu dnia');
select pg_temp.expect_error('select therapist_calendar()', 'ekran dla masażystów', 'usunięty masażysta nie ustawi kalendarza');
select pg_temp.expect_error(format('select shift_add(%L, now() + interval ''6 days'', now() + interval ''6 days 4 hours'')', :'tdarek'), 'tylko swój grafik', 'usunięty masażysta nie zmieni grafiku');
set test.uid = :'ANIA';
select pg_temp.passes('select therapist_clients()', 'pozostali masażyści pracują jak dotąd');
reset role; reset test.uid;

-- ===== 2. imię usuniętej osoby =====
\c - postgres
\ir _helpers.sql
insert into push_messages (user_id, kind, title, body) values
  (:'OLA', 'info', 'Sauna', 'Czekamy na Ciebie w piątek.'),
  (:'OWNER', 'info', 'Nowa rezerwacja', 'na Ciebie · piątek 18:00'),
  (:'ANIA', 'info', 'Nowa wizyta', 'na Ciebie · sobota 12:00');
delete from auth.users where id = :'DOWCIP';
select pg_temp.check((select body from push_messages where user_id = :'OLA' and title = 'Sauna') = 'Czekamy na Ciebie w piątek.', 'usunięte konto: wiadomość innej klientki bez zmian');
select pg_temp.check((select body from push_messages where user_id = :'OWNER' and title = 'Nowa rezerwacja') = 'Konto usunięte · piątek 18:00', 'usunięte konto: imię znika u właściciela');
select pg_temp.check((select body from push_messages where user_id = :'ANIA' and title = 'Nowa wizyta') = 'Konto usunięte · sobota 12:00', 'usunięte konto: imię znika u masażystki');
insert into push_messages (user_id, kind, title, body) values
  (:'OLA', 'info', 'Wynajem', 'Prosto z sauny i do domu.'),
  (:'OWNER', 'info', 'Prośba o wynajem', 'Prosto z sauny · 4 osoby');
insert into venue_inquiries (location_id, contact_name, status, erase_after) values (current_location(), 'Prosto z sauny', 'accepted', now() - interval '1 minute');
select erase_due_inquiries() as x \gset
select pg_temp.check((select body from push_messages where user_id = :'OLA' and title = 'Wynajem') = 'Prosto z sauny i do domu.', 'wyczyszczony wynajem: wiadomość klientki bez zmian');
select pg_temp.check((select body from push_messages where user_id = :'OWNER' and title = 'Prośba o wynajem') = 'Konto usunięte · 4 osoby', 'wyczyszczony wynajem: imię znika u właściciela');

-- ===== 3. zakładanie konta: kto się liczy do limitu =====
delete from signup_attempts;
insert into signup_attempts (source_key, created_at) values ('ip:198.51.100.1', now() - interval '8 days'), ('ip:198.51.100.2', now() - interval '6 days');
insert into venue_inquiries (location_id, contact_name, status, source_key, created_at) values
  (current_location(), 'Stare A', 'new', 'ip:198.51.100.1', now() - interval '8 days'),
  (current_location(), 'Stare B', 'new', 'user:' || :'ALA', now() - interval '8 days'),
  (current_location(), 'Od właściciela', 'accepted', 'owner', now() - interval '8 days'),
  (current_location(), 'Nowe', 'new', 'ip:198.51.100.2', now() - interval '6 days');
\c - tester
\ir _helpers.sql
set role anon;
set "request.headers" = '{"cf-connecting-ip": "2001:db8:aa:bb::1"}';
select register_with_password('{"email": "v6a@example.com", "password": "tajnehaslo1", "name": "Seria"}') as x \gset
reset role;
\c - postgres
\ir _helpers.sql
select pg_temp.check((select array_agg(source_key order by created_at) from signup_attempts) = array['ip:198.51.100.2', 'ip:2001:db8:aa:bb::/64'],
  'próby starsze niż 7 dni skasowane, IPv6 zapisany jako sieć /64');
select pg_temp.check((select string_agg(contact_name || '=' || coalesce(source_key, '-'), ', ' order by contact_name) from venue_inquiries where contact_name <> 'Konto usunięte')
  = 'Nowe=ip:198.51.100.2, Od właściciela=owner, Stare A=-, Stare B=-', 'stare zapytania zostają bez adresu nadawcy, świeże i wpisane przez właściciela bez zmian');
\c - tester
\ir _helpers.sql
set role anon;
set "request.headers" = '{"cf-connecting-ip": "2001:db8:aa:bb:1111:2222:3333:4444"}';
select register_with_password(format('{"email": "v6%s@example.com", "password": "tajnehaslo1", "name": "Seria"}', g)::jsonb) as x from generate_series(1, 19) g \gset
set "request.headers" = '{"cf-connecting-ip": "2001:db8:aa:bb:ffff::9"}';
select pg_temp.expect_error($q$select register_with_password('{"email": "v6b@example.com", "password": "tajnehaslo1", "name": "Seria"}')$q$, 'Spróbuj za godzinę',
  'zmiana adresu w tej samej sieci IPv6 nie omija limitu 20');
set role authenticated;
set test.uid = :'ALA';
select pg_temp.expect_error($q$select register_with_password('{"email": "v6c@example.com", "password": "tajnehaslo1", "name": "Seria"}')$q$, 'Spróbuj za godzinę',
  'zalogowany z tego samego adresu też się liczy');
reset test.uid;
set role anon;
set "request.headers" = '{"cf-connecting-ip": "2001:db8:aa:cc::1"}';
select pg_temp.check(register_with_password('{"email": "v6d@example.com", "password": "tajnehaslo1", "name": "Seria"}') = 'ok', 'inna sieć IPv6 zakłada konto');
reset role;
\c - postgres
delete from signup_attempts;
insert into signup_attempts (source_key) select 'ip:192.0.2.' || g from generate_series(1, 200) g;
insert into signup_attempts (source_key) select 'ip:198.18.0.' || g from generate_series(1, 99) g;
\c - tester
\ir _helpers.sql
set role anon;
set "request.headers" = '{"cf-connecting-ip": "203.0.113.50"}';
select pg_temp.expect_error($q$do $d$ begin perform register_with_password('{"email": "wspolny1@example.com", "password": "tajnehaslo1", "name": "Trzechsetna"}'); raise exception 'weszło'; end $d$ $q$,
  'weszło', '300. konto w godzinie jeszcze przechodzi');
select register_with_password('{"email": "wspolny2@example.com", "password": "tajnehaslo1", "name": "Trzechsetna"}') as x \gset
set "request.headers" = '{"cf-connecting-ip": "203.0.113.51"}';
select pg_temp.expect_error($q$select register_with_password('{"email": "wspolny3@example.com", "password": "tajnehaslo1", "name": "Za dużo"}')$q$, 'Spróbuj za kilka minut',
  'wspólny limit 300 kont na godzinę');
reset role;
\c - postgres
\ir _helpers.sql
delete from signup_attempts;
insert into signup_attempts (source_key, created_at) values ('ip:198.51.100.9', now() - interval '8 days');
update venue_inquiries set created_at = now() - interval '8 days' where contact_name = 'Nowe';
select erase_due_inquiries() as x \gset
select pg_temp.check(not exists (select 1 from signup_attempts) and (select source_key is null from venue_inquiries where contact_name = 'Nowe'), 'to samo sprzątanie co noc');

-- ===== 5. imię i forum =====
update profiles set full_name = 'Sauna Zapiecek' where id = :'JAN'; -- zapisane przed 0089
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000f001', 'podszywacz@gmail.com', now(), '{"provider": "google"}', '{"full_name": "Z a p i e c e k"}'),
  ('00000000-0000-0000-0000-00000000f002', 'reklama@gmail.com', now(), '{"provider": "google"}', '{"full_name": "tanie-sauny.pl"}');
select pg_temp.check((select count(*) from profiles where id in ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000f002') and role = 'client') = 2,
  'wejście przez Google nigdy nie jest blokowane przez imię');
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'ALA';
select pg_temp.expect_error(format('select set_my_name(%L)', n), 'zarezerwowana', 'imię odrzucone: ' || n)
  from unnest(array['Zapiecek', 'SAUNA ZAPIECEK', 'Z a p i e c e k', 'Z.a.p.i.e.c.e.k', 'Z-a-p-i-e-c-e-k', 'Za-piecek', 'Sauna-Zapiecek', 'Żąpięćek', 'EkipaZapiecka', U&'Z\0430\0440i\0435\0441ek']) n;
select pg_temp.expect_error(format('select set_my_name(%L)', n), 'adresu strony', 'imię odrzucone: ' || n)
  from unnest(array['www.tanio.pl', 'Tanio.PL', 'https://x', 'ala@example.com', 'Ala tanio.pl.']) n;
select set_my_name('Eliza Piechota') as x \gset
select pg_temp.check(app_me()->>'fullName' = 'Eliza Piechota', 'zwykłe imię, które ma w środku „za piec”, przechodzi');
select set_my_name('Eliza-Piechota') as x \gset
select pg_temp.check(app_me()->>'fullName' = 'Eliza-Piechota', 'to samo z łącznikiem też');
select set_my_name('Eliza.Piechota') as x \gset
select pg_temp.check(app_me()->>'fullName' = 'Eliza.Piechota', 'i z kropką');
select set_my_name('Anna Brzoza-Piechota') as x \gset
select pg_temp.check(app_me()->>'fullName' = 'Anna Brzoza-Piechota', 'prawdziwe nazwisko przechodzi: Anna Brzoza-Piechota');
select set_my_name('Maria Róża-Piecuch') as x \gset
select pg_temp.check(app_me()->>'fullName' = 'Maria Róża-Piecuch', 'prawdziwe nazwisko przechodzi: Maria Róża-Piecuch');
select set_my_name('Z. A. Piechota') as x \gset
select pg_temp.check(app_me()->>'fullName' = 'Z. A. Piechota', 'prawdziwe nazwisko przechodzi: Z. A. Piechota');
select pg_temp.expect_error(format('select set_my_name(%L)', n), 'zarezerwowana', 'podszywanie się z łącznikiem odrzucone: ' || n)
  from unnest(array['SaunaZa-piecek', 'Ekipa Zapie-cek', 'Za–piecek', 'Z.a.p.i.e.c.e.k']) n;
select set_my_name('Róża Pieczka-Nowak') as x \gset
select pg_temp.check(app_me()->>'fullName' = 'Róża Pieczka-Nowak', 'imię z łącznikiem przechodzi');
select set_my_name('Alicja Nowak') as x \gset
set test.uid = :'OWNER';
select set_my_name('Sauna Zapiecek') as x \gset
select pg_temp.check(app_me()->>'fullName' = 'Sauna Zapiecek' and app_forum()->'me'->>'nick' = 'Sauna Z.', 'właściciel może się tak nazywać');
set test.uid = :'JAN';
select pg_temp.check(app_forum()->'me'->>'nick' = 'Gość', 'stare imię „Sauna Zapiecek” u klienta: na forum „Gość”');
set test.uid = '00000000-0000-0000-0000-00000000f001';
select pg_temp.check(app_forum()->'me'->>'nick' = 'Gość', 'imię „Z a p i e c e k” z Google: na forum „Gość”');
set test.uid = '00000000-0000-0000-0000-00000000f002';
select pg_temp.check(app_forum()->'me'->>'nick' = 'Gość', 'adres strony w imieniu z Google: na forum „Gość”');
reset test.uid;
set role anon;
set "request.headers" = '{"cf-connecting-ip": "203.0.113.60"}';
select pg_temp.expect_error($q$select register_with_password('{"email": "n1@example.com", "password": "tajnehaslo1", "name": "Sauna Z.a.p.i.e.c.e.k"}')$q$, 'zarezerwowana', 'nowe konto e-mailem: zastrzeżona nazwa odrzucona');
select pg_temp.expect_error($q$select register_with_password('{"email": "n2@example.com", "password": "tajnehaslo1", "name": "www.tanio.pl"}')$q$, 'adresu strony', 'nowe konto e-mailem: adres strony odrzucony');
select pg_temp.expect_error($q$select name_problem('x')$q$, 'permission denied', 'funkcje pomocnicze niedostępne z aplikacji');

-- powiadomienia o odpowiedziach
set role authenticated;
set test.uid = :'ALA';
select forum_new_topic('{"section": "masaze", "title": "Masaż gorącymi kamieniami", "body": "Ktoś próbował?"}') as t1 \gset
select forum_new_topic('{"section": "luzne", "title": "Sprawdzone miejsca na wieczór: taniej.planowanie w grupie", "body": "Polecacie coś?"}') as t2 \gset
set test.uid = :'JAN';
select forum_reply(:'t1', 'Oddzwoń na numer 500 600 700') as x \gset
select forum_reply(:'t2', 'Oddzwoń na numer 500 600 700') as x \gset
select pg_temp.check(app_forum_topic(:'t1')->'posts'->0->>'author' = 'Gość' and app_forum_topic(:'t1')->'posts'->0->>'badge' is null, 'odpowiedź podszywającego się: podpis „Gość”, bez oznaczenia');
set test.uid = :'ANIA';
select forum_reply(:'t1', 'Polecam, kamienie pięknie rozgrzewają.') as x \gset
set test.uid = :'OWNER';
select forum_reply(:'t1', 'Zapraszamy, szczegóły: zapiecek.pl', true) as x \gset
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check((select array_agg(body order by id) from push_messages where user_id = :'ALA' and title like 'Nowa odpowiedź na forum%' and route = '/lawka-temat?id=' || :'t1') =
  array['Ktoś odpowiedział w temacie „Masaż gorącymi kamieniami”.',
        'Ania w „Masaż gorącymi kamieniami”: Polecam, kamienie pięknie rozgrzewają.',
        'Sauna Zapiecek w „Masaż gorącymi kamieniami”: Zapraszamy, szczegóły: zapiecek.pl'],
  'odpowiedź klienta: bez podpisu i treści; masażystki i Zapiecka jak dotąd');
select pg_temp.check((select left(title, 40) like '%taniej.pl' from forum_topics where id = :'t2'), '(tytuł testowy ucięty po 40 znakach kończy się adresem)');
select pg_temp.check((select body from push_messages where user_id = :'ALA' and title like 'Nowa odpowiedź na forum%' and route = '/lawka-temat?id=' || :'t2') = 'Ktoś odpowiedział w temacie, w którym piszesz.',
  'tytuł, który po skróceniu daje adres strony, nie trafia do powiadomienia');
update forum_topics set title = 'Bardzo długi temat o tym, jak często warto chodzić do sauny' where id = :'t2';
\c - tester
\ir _helpers.sql
set role authenticated;
set test.uid = :'OLA';
select forum_reply(:'t2', 'Raz w tygodniu') as x \gset
reset role; reset test.uid;
\c - postgres
\ir _helpers.sql
select pg_temp.check((select body from push_messages where user_id = :'ALA' and route = '/lawka-temat?id=' || :'t2' order by id desc limit 1) =
  'Ktoś odpowiedział w temacie „Bardzo długi temat o tym, jak często war…”.', 'długi tytuł skrócony do 40 znaków');

-- ===== 6. cennik wynajmu: klucz nowej pozycji =====
select jsonb_build_object('packages', (select jsonb_agg(x) from jsonb_array_elements(rental_settings()->'packages') x)
  || '[{"name": "Pakiet cztery", "price": 100, "hours": 2}, {"name": "Pakiet pięć", "price": 100, "hours": 2, "key": ""}, {"name": "Pakiet sześć", "price": 100, "hours": 2, "key": null}]') as p \gset
select admin_save_rental_settings(:'p') as s1 \gset
select pg_temp.check((select array_agg(x->>'key' order by n) from jsonb_array_elements(:'s1'::jsonb->'packages') with ordinality t(x, n) where n <= 3) = array['dry', 'wet', 'jacuzzi']
  and (select count(distinct x->>'key') from jsonb_array_elements(:'s1'::jsonb->'packages') x) = 6, 'trzy nowe pozycje: różne klucze, dotychczasowe bez zmian');
-- usunięta czwarta, dopisana nowa: klucz z miejsca na liście był już zajęty i zapis padał
select admin_save_rental_settings(jsonb_build_object('packages', (:'s1'::jsonb->'packages' #- '{3}') || '[{"name": "Pakiet nowy", "price": 100, "hours": 2, "key": ""}]')) as s2 \gset s_
select pg_temp.check((select count(distinct x->>'key') from jsonb_array_elements(rental_settings()->'packages') x) = 6
  and rental_settings()->'packages'->5->>'name' = 'Pakiet nowy', 'nowa pozycja po usunięciu innej zapisuje się');
select rental_settings()->'packages'->5->>'key' as removed \gset
select admin_save_rental_settings(jsonb_build_object('packages', (rental_settings()->'packages' #- '{5}') || '[{"name": "Pakiet inny", "price": 100, "hours": 2}]')) as s3 \gset s_
select pg_temp.check(rental_settings()->'packages'->5->>'name' = 'Pakiet inny' and rental_settings()->'packages'->5->>'key' <> :'removed', 'nowa pozycja nie przejmuje klucza usuniętej');
select pg_temp.check(rental_settings()->'packages'->3->>'key' = :'s1'::jsonb->'packages'->4->>'key', 'klucz pozycji, która została, bez zmian');
